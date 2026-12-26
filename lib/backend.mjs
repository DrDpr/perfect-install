import fs from 'node:fs';
import path from 'node:path';
import { SKIP_DIRS, DATABASES, HOSTED } from './rules.mjs';

const read = (f) => { try { const s = fs.statSync(f); return s.isFile() && s.size < 400000 ? fs.readFileSync(f, 'utf8') : null; } catch { return null; } };
const lineOf = (t, re) => t.slice(0, Math.max(0, t.search(re))).split('\n').length;
const CALLS = /\b(?:fetch|axios(?:\.\w+)?|EventSource)\(\s*[`"']\/?api\//;

// Comments mention servers that aren't there. Good enough for config files; "//" inside a URL is left alone.
const uncomment = (t) => t.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|\s)\/\/[^\n]*/g, '$1');
export function viteConfig(dir) {
  for (const f of ['ts', 'js', 'mts', 'mjs', 'cts', 'cjs'].map((x) => `vite.config.${x}`)) { const t = read(path.join(dir, f)); if (t !== null) return { file: f, text: uncomment(t) }; }
  return null;
}
// Some projects answer /api from inside Vite's own dev server. A build leaves that part out.
export function devBackend(dir) {
  const v = viteConfig(dir);
  if (!v || !/\bconfigureServer\b/.test(v.text) || /\bconfigurePreviewServer\b/.test(v.text) || !/[`"']\/api\b/.test(v.text)) return null;
  return { file: v.file, line: lineOf(v.text, /\bconfigureServer\b/) };
}

// The first page or script that asks /api for something.
function findCall(dir) {
  let left = 400;
  const walk = (d, deep) => {
    let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return null; }
    for (const e of list) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (deep < 5 && !(SKIP_DIRS.test(e.name) && e.name !== 'public')) { const hit = walk(f, deep + 1); if (hit) return hit; } }
      else if (/\.([cm]?[jt]sx?|html|vue|svelte)$/.test(e.name) && !/\.(test|spec|config|min)\./.test(e.name) && left-- > 0) { const t = read(f); if (t && CALLS.test(t)) return { file: f, line: lineOf(t, CALLS) }; }
      if (left <= 0) return null;
    }
    return null;
  };
  return walk(dir, 0);
}

function usesSqlite(dir, runtime) {
  if (runtime === 'node') { try { const p = JSON.parse(read(path.join(dir, 'package.json')).replace(/^\uFEFF/, '')); return Object.keys({ ...p.dependencies, ...p.optionalDependencies }).some((d) => /(^|[/-])(better-)?sqlite3?$/.test(d)); } catch { return false; } }
  const list = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
  const py = (d) => list(d).some((e) => e.isFile() && e.name.endsWith('.py') && !/^tests?[._]/.test(e.name) && /sqlite:\/\/|backends\.sqlite3/.test(read(path.join(d, e.name)) || ''));
  return py(dir) || list(dir).some((e) => e.isDirectory() && !SKIP_DIRS.test(e.name) && py(path.join(dir, e.name)));
}

// What an app needs besides itself: [{ needs, evidence }]. parts are the repo's other parts.
export function backendNeeds(root, app, parts) {
  const dir = path.join(root, app.path), out = [];
  const rel = (f) => path.relative(root, f).replace(/\\/g, '/');
  const add = (needs, file, line) => out.push({ needs, evidence: `${rel(file)}${line ? `:${line}` : ''}` });
  const has = (f) => fs.existsSync(path.join(dir, f));

  const manifests = app.runtime === 'python' ? ['requirements.txt', 'pyproject.toml', 'Pipfile'] : app.runtime === 'node' ? ['package.json'] : [];
  const seen = new Set(), dbs = [];
  for (const m of manifests) {
    const t = read(path.join(dir, m)); if (!t) continue;
    let deps = null;
    if (m === 'package.json') { try { deps = JSON.parse(t.replace(/^\uFEFF/, '')).dependencies || {}; } catch { continue; } }
    for (const [list, say] of [[DATABASES, null], [HOSTED, (n) => `Uses ${n}, so it needs the internet and that project's keys.`]]) {
      for (const [dep, name] of list) {
        const re = deps ? new RegExp(`"${dep}"\\s*:`) : new RegExp(`^[\\s"']*${dep}(?![\\w-])`, 'im');
        if (seen.has(name) || (deps ? !Object.hasOwn(deps, dep) : !re.test(t))) continue;
        seen.add(name); 
        if (say) add(say(name), path.join(dir, m), lineOf(t, re)); else dbs.push([name, path.join(dir, m), lineOf(t, re)]);
      }
    }
  }

  // An app that can keep its data in a file usually only offers the others as a choice.
  if (dbs.length && usesSqlite(dir, app.runtime)) {
    const names = dbs.map(([n]) => n), last = names.pop();
    add(`Can use ${names.length ? `${names.join(', ')} or ` : ''}${last}, but can also keep its data in a file (SQLite), so it may run without.`, dbs[0][1], dbs[0][2]);
  } else for (const [n, f, l] of dbs) add(`Needs ${n}, installed and running.`, f, l);

  if (app.kind === 'site' && !app.devServer) {
    const v = viteConfig(dir);
    const target = v?.text.match(/\bproxy\s*:[\s\S]{0,400}?(https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?)/);
    const server = parts.find((p) => p.kind === 'server' && p.path !== app.path);
    const beside = server ? ` That looks like the ${server.path} folder.` : '';
    if (target) add(`Gets its data from ${target[1]}, so that has to be running too.${beside}`, path.join(dir, v.file), lineOf(v.text, /\bproxy\s*:/));
    else {
      const call = findCall(dir);
      const host = has('netlify/functions') || has('netlify.toml') ? 'Netlify' : has('vercel.json') || has('api') ? 'Vercel' : null;
      if (call) add(server ? `Asks a server for its data.${beside} Start it too.` : host ? `Its backend is made to run on ${host}, so parts of it won't work on this PC alone.` : "Asks a server for its data, but nothing in this repo answers. Parts of it won't work on their own.", call.file, call.line);
    }
  }
  const example = ['.env.example', '.env.sample', '.env.template'].find(has);
  if (example && !has('.env') && !has('.env.local')) add(`Has settings to fill in: copy ${example} to .env.`, path.join(dir, example));
  return out;
}
