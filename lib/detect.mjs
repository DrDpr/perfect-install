import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { NODE_DEPS, PYTHON_DEPS, SERVES, NODE_LOCKS, RUNTIMES, KIND_NAMES, SKIP_DIRS } from './rules.mjs';
import { byId } from './recipes/index.mjs';
import { which } from './tools.mjs';
import { devBackend, backendNeeds } from './backend.mjs';
import { readConfig } from './config.mjs';

// Reads files only. Nothing from the repo is ever run.
const MAX = 1024 * 1024;
const read = (f) => { try { const s = fs.statSync(f); return s.isFile() && s.size <= MAX ? fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '') : null; } catch { return null; } };
const entries = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const lineOf = (text, re) => { const i = text.search(re); return i < 0 ? 0 : text.slice(0, i).split('\n').length; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// One folder -> the parts it holds. A part: { kind, runtime, framework, manager, recipe, evidence, wants }.
function sniffFolder(root, dir) {
  const files = entries(dir).filter((e) => e.isFile()).map((e) => e.name);
  const has = (f) => files.includes(f);
  const rel = (f) => path.relative(root, path.join(dir, f)).replace(/\\/g, '/');
  const at = (f, line, why) => `${rel(f)}${line ? ':' + line : ''}  ${why}`;
  const parts = [];
  const add = (p) => parts.push({ path: path.relative(root, dir).replace(/\\/g, '/') || '.', framework: null, manager: null, recipe: null, wants: {}, ...p });

  const pkgText = read(path.join(dir, 'package.json'));
  let pkg = null;
  try { pkg = JSON.parse(pkgText); } catch { /* absent or broken */ }
  if (pkg && typeof pkg !== 'object') pkg = null;
  const lock = NODE_LOCKS.find(([f]) => has(f));
  const node = { runtime: 'node', manager: lock?.[1] || 'npm', wants: { node: pkg?.engines?.node || read(path.join(dir, '.nvmrc'))?.trim() || null } };

  if (read(path.join(dir, 'src-tauri', 'tauri.conf.json')) !== null) {
    add({ ...node, kind: 'desktop', framework: 'Tauri', recipe: 'tauri-windows', wants: { ...node.wants, rust: null }, evidence: [at('src-tauri/tauri.conf.json', 0, 'Tauri app')] });
  } else if (pkg) add({ ...node, ...nodeKind() });
  else {
    const server = files.find((f) => /^(server|index|app|main)\.[cm]?js$/.test(f) && SERVES.node.test(read(path.join(dir, f)) || ''));
    if (server) add({ ...node, manager: null, kind: 'server', entry: server, evidence: [at(server, lineOf(read(path.join(dir, server)), SERVES.node), 'answers web requests')] });
  }

  function nodeKind() {
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const where = (key) => lineOf(pkgText, new RegExp(`"${esc(key)}"\\s*:`));
    if (pkg.unity) return { runtime: 'unity', manager: null, wants: {}, kind: 'library', framework: 'Unity package', evidence: [at('package.json', where('unity'), 'made for Unity')] };
    if (deps['gh-pages'] && !pkg.workspaces) return { kind: 'site', framework: NODE_DEPS.find(([d, k]) => k === 'site' && deps[d])?.[2] || null, evidence: [at('package.json', where('gh-pages'), 'set up for GitHub Pages')], devServer: !!devBackend(dir) };
    // A start script says how it is run; read (never run) the file it names.
    for (const s of ['start', 'dev', 'serve']) {
      const cmd = pkg.scripts?.[s];
      const f = typeof cmd === 'string' && (cmd.match(/\bnode\s+(?:--\S+\s+)*([\w./\\-]+\.[cm]?js)\b/) || [])[1];
      const full = f && path.resolve(dir, f);
      const src = full && full.startsWith(dir + path.sep) ? read(full) : null;
      if (src && SERVES.node.test(src)) {
        const fw = NODE_DEPS.find(([d, k]) => k === 'server' && deps[d]);
        return { kind: 'server', framework: fw?.[2] || null, evidence: [at('package.json', where(s), `"${s}" runs ${f}`), at(f, lineOf(src, SERVES.node), 'answers web requests')] };
      }
    }
    const dev = deps.vite && devBackend(dir);
    if (dev) return { kind: 'server', framework: 'Vite', devServer: true, evidence: [at(dev.file, dev.line, 'answers web requests while it runs')] };
    const hit = NODE_DEPS.find(([d]) => deps[d]);
    // A framework only used while developing or testing a tool doesn't make the tool a website.
    // Vite at the top of a grouped repo, with no page there, only serves the packages.
    const groups = pkg.workspaces || has('pnpm-workspace.yaml');
    const strong = hit && !(groups && hit[0] === 'vite' && !has('index.html')) && (pkg.dependencies?.[hit[0]] || !pkg.bin);
    if (strong) return { kind: hit[1], framework: hit[2], evidence: [at('package.json', where(hit[0]), `uses ${hit[2]}`)] };
    if (pkg.bin) return { kind: 'cli', evidence: [at('package.json', where('bin'), 'adds a command')] };
    if (groups) return { kind: 'library', framework: 'workspace', evidence: [pkg.workspaces ? at('package.json', where('workspaces'), 'groups several packages') : at('pnpm-workspace.yaml', 0, 'groups several packages')] };
    if (pkg.main || pkg.exports || pkg.module) return { kind: 'library', evidence: [at('package.json', where(pkg.exports ? 'exports' : pkg.main ? 'main' : 'module'), 'meant to be imported')] };
    if (has('index.html')) return { kind: 'site', evidence: [at('index.html', 0, 'a web page')] };
    return { kind: 'script', evidence: [at('package.json', where('scripts'), 'only runs scripts')] };
  }

  const pyFiles = ['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile'].filter(has);
  const pySource = files.filter((f) => f.endsWith('.py') && f !== 'setup.py');
  if (pyFiles.length || pySource.length) {
    const wants = { python: (read(path.join(dir, 'pyproject.toml'))?.match(/^requires-python\s*=\s*"([^"]+)"/m) || [])[1] || read(path.join(dir, '.python-version'))?.trim() || null };
    const base = { runtime: 'python', manager: pyFiles.length ? (has('uv.lock') ? 'uv' : has('poetry.lock') ? 'poetry' : 'pip') : null, recipe: 'python', wants,
      venv: ['.venv', 'venv'].map((v) => (read(path.join(dir, v, 'pyvenv.cfg'))?.match(/^version(?:_info)?\s*=\s*(\d+\.\d+(?:\.\d+)?)/m) || [])[1]).find(Boolean) };
    let found = null;
    for (const [dep, kind, name] of PYTHON_DEPS) {
      const re = new RegExp(`^[\\s"'\\[]*${esc(dep)}(?![\\w-])|["']${esc(dep)}(?![\\w-])`, 'im');
      const f = pyFiles.find((x) => re.test(read(path.join(dir, x)) || ''));
      if (f) { found = { kind, framework: name, evidence: [at(f, lineOf(read(path.join(dir, f)), re), `uses ${name}`)] }; break; }
    }
    if (!found) {
      const f = pySource.find((x) => SERVES.python.test(read(path.join(dir, x)) || ''));
      if (f) found = { kind: 'server', evidence: [at(f, lineOf(read(path.join(dir, f)), SERVES.python), 'answers web requests')] };
    }
    const toml = read(path.join(dir, 'pyproject.toml')) || '';
    if (!found && /^\[project\.scripts\]/m.test(toml)) found = { kind: 'cli', evidence: [at('pyproject.toml', lineOf(toml, /^\[project\.scripts\]/m), 'adds a command')] };
    const setup = ['setup.cfg', 'setup.py'].find((f) => /\bconsole_scripts\b/.test(read(path.join(dir, f)) || ''));
    if (!found && setup) found = { kind: 'cli', evidence: [at(setup, lineOf(read(path.join(dir, setup)), /\bconsole_scripts\b/), 'adds a command')] };
    if (!found && /^\[build-system\]/m.test(toml) && !pySource.length) found = { kind: 'library', evidence: [at('pyproject.toml', lineOf(toml, /^\[build-system\]/m), 'a Python package')] };
    if (found?.kind === 'library') base.recipe = null;
    add({ ...base, ...(found || { kind: 'script', evidence: [at(pyFiles[0] || pySource[0], 0, 'Python code')] }) });
  }

  const cargo = parts.some((p) => p.framework === 'Tauri') ? null : read(path.join(dir, 'Cargo.toml'));
  if (cargo !== null) {
    const cli = fs.existsSync(path.join(dir, 'src', 'main.rs')) || /^\[\[bin\]\]/m.test(cargo);
    add({ runtime: 'rust', manager: 'cargo', kind: cli ? 'cli' : 'library', wants: { rust: null }, evidence: [at('Cargo.toml', 0, cli ? 'builds a program' : 'Rust code')] });
  }
  const gomod = read(path.join(dir, 'go.mod'));
  if (gomod !== null) {
    const cli = has('main.go') || fs.existsSync(path.join(dir, 'cmd'));
    add({ runtime: 'go', manager: 'go', kind: cli ? 'cli' : 'library', wants: { go: (gomod.match(/^go\s+(\S+)/m) || [])[1] || null }, evidence: [at('go.mod', 0, cli ? 'builds a program' : 'Go code')] });
  }
  const proj = files.find((f) => /\.(cs|fs|vb)proj$/.test(f));
  if (proj) {
    const t = read(path.join(dir, proj)) || '';
    const kind = /Sdk="Microsoft\.NET\.Sdk\.Web"/.test(t) ? 'server' : /<Use(WPF|WindowsForms|Maui)>true/i.test(t) ? 'desktop' : /<OutputType>Exe/i.test(t) ? 'cli' : 'library';
    add({ runtime: 'dotnet', manager: 'nuget', kind, wants: { dotnet: null }, evidence: [at(proj, 0, '.NET project')] });
  }
  const jvm = ['pom.xml', 'build.gradle', 'build.gradle.kts'].find(has);
  if (jvm) {
    const t = read(path.join(dir, jvm)) || '';
    const android = /(com\.android\.application|libs\.plugins\.android\.application)(?!.*apply false)/.test(t), spring = /spring-boot/.test(t);
    add({ runtime: 'java', manager: jvm === 'pom.xml' ? 'maven' : 'gradle', recipe: android ? 'android' : null, kind: android ? 'phone' : spring ? 'server' : 'library', framework: android ? 'Android' : spring ? 'Spring Boot' : null, wants: { java: null }, evidence: [at(jvm, 0, android ? 'Android app' : spring ? 'uses Spring Boot' : 'Java project')] });
  }
  if (!parts.length && has('index.html')) add({ runtime: null, kind: 'site', evidence: [at('index.html', 0, 'a web page')] });
  if (!parts.length) {
    const ps = files.find((f) => f.endsWith('.ps1'));
    if (ps) add({ runtime: 'powershell', kind: 'script', evidence: [at(ps, 0, 'PowerShell script')] });
  }
  for (const p of parts) if (!p.recipe && (p.runtime === 'node' || !p.runtime) && (p.kind === 'server' || p.kind === 'site')) p.recipe = 'node-web';
  return parts;
}

// The root, its folders, and one level into the usual monorepo folders.
function sniffAll(root) {
  const dirs = [root];
  for (const e of entries(root)) {
    if (!e.isDirectory() || SKIP_DIRS.test(e.name)) continue;
    const d = path.join(root, e.name);
    dirs.push(d);
    if (/^(apps|packages|services|crates)$/i.test(e.name)) for (const c of entries(d)) if (c.isDirectory() && !SKIP_DIRS.test(c.name)) dirs.push(path.join(d, c.name));
  }
  return dirs.flatMap((d) => sniffFolder(root, d));
}

const RUNS = new Set(['desktop', 'phone', 'server', 'site', 'cli']);
// Which part is the app? A desktop app owns the parts around it; otherwise the root speaks for the repo,
// unless the root only groups or supports things that run.
function pick(parts) {
  const only = (list) => (list.length === 1 ? { app: list[0], choices: [] } : { app: null, choices: list });
  const desktop = parts.filter((p) => p.kind === 'desktop' || p.kind === 'phone');
  const top = parts.filter((p) => p.path === '.');
  if (desktop.length) return only(desktop.some((p) => p.path === '.') ? desktop.filter((p) => p.path === '.') : desktop);
  const topRuns = top.filter((p) => RUNS.has(p.kind));
  if (topRuns.length) return only(topRuns);
  if (top.length && !top.some((p) => p.framework === 'workspace')) return only(top);
  const runs = parts.filter((p) => RUNS.has(p.kind));
  const inApps = runs.filter((p) => /^apps\//i.test(p.path));
  if (runs.length) return only(inApps.length ? inApps : runs);
  if (top.length) return only(top);
  return parts.length ? only(parts) : { app: null, choices: [] };
}

const nums = (s) => (String(s).match(/\d+(\.\d+)*/) || [''])[0].split('.').map(Number);
const cmp = (a, b) => { for (let i = 0; i < 3; i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
// Enough of version ranges to warn: true, false, or null when unsure.
export function versionOk(want, have) {
  if (!want || !have) return null;
  const h = nums(have);
  const one = (c) => {
    const m = c.match(/^(>=|<=|>|<|\^|~=|~|==|=)?\s*v?(\d+(?:\.\d+)*)(?:\.[x*])*$/i);
    if (!m) return null;
    const w = nums(m[2]), d = cmp(h, w), n = m[2].split('.').length;
    if (m[1] === '>=') return d >= 0;
    if (m[1] === '>') return d > 0;
    if (m[1] === '<') return d < 0;
    if (m[1] === '<=') return d <= 0;
    if (m[1] === '^') return d >= 0 && h[0] === w[0];
    if (m[1] === '~') return d >= 0 && h[0] === w[0] && (n < 2 || h[1] === w[1]);
    if (m[1] === '~=') return d >= 0 && w.slice(0, n - 1).every((x, i) => h[i] === x);
    return w.every((x, i) => (h[i] || 0) === x);
  };
  const sets = String(want).split('||').map((alt) => alt.trim().replace(/([<>=^~])\s+/g, '$1').split(/[\s,]+/).filter(Boolean).map(one));
  if (sets.some((s) => s.length && s.every((r) => r === true))) return true;
  return sets.some((s) => !s.length || (s.includes(null) && !s.includes(false))) ? null : false;
}

export function runtimeCheck(key, want, known) {
  const r = RUNTIMES[key];
  let have = known || null;
  if (key === 'node') have = process.version.slice(1);
  else if (!have) {
    for (const name of [r.bin, ...(r.also || [])]) {
      const bin = !have && which(name);
      if (!bin) continue;
      const p = spawnSync(bin, r.args || ['--version'], { cwd: os.tmpdir(), encoding: 'utf8', timeout: 10000, windowsHide: true });
      const m = p.status === 0 && `${p.stdout}${p.stderr}`.match(/\d+\.\d+(\.\d+)?/);
      have = m ? m[0] : null;
    }
  }
  // go.mod and Go both mean "at least".
  const range = key === 'go' && want ? `>=${want}` : want;
  return { runtime: r.name, want: want || null, have, ok: have ? versionOk(range, have) !== false : false, get: r.get };
}

export function describe(p) {
  const extra = [p.framework, RUNTIMES[p.runtime]?.name].filter(Boolean).filter((x) => x !== 'workspace').join(', ');
  return `${KIND_NAMES[p.kind]}${extra ? ` (${extra})` : ''}`;
}

// { root, app, parts, choices, needs }. app is null when nothing fits, or when choices has more than one.
export function detect(root, { only, checkRuntimes = true } = {}) {
  const parts = sniffAll(root).map((p) => ({ ...p, ready: !!byId(p.recipe)?.ready }));
  const { app, choices } = only ? { app: parts.find((p) => p.path === only) || null, choices: [] } : pick(parts);
  // A saved start command turns a Node command-line tool or library into something that runs.
  if (app?.runtime === 'node' && !app.recipe) {
    let cfg = {}; try { cfg = readConfig(root); } catch { /* the install will say */ }
    if (cfg.start && (cfg.path || '.') === app.path) Object.assign(app, { recipe: 'node-web', ready: true });
    else if (app.kind === 'cli') Object.assign(app, { recipe: 'node-cli', ready: true });
  }
  const wants = {};
  if (app) for (const p of [app, ...parts.filter((x) => x !== app && app.kind === 'desktop')]) for (const [k, v] of Object.entries(p.wants)) wants[k] = wants[k] || v;
  const needs = checkRuntimes ? Object.entries(wants).map(([k, v]) => runtimeCheck(k, v, k === 'python' && parts.find((p) => p.venv)?.venv)) : [];
  const strip = ({ wants: _w, venv: _v, ...p }) => p;
  // More files are read for this, so only for the one app.
  if (app) app.backend = backendNeeds(root, app, parts);
  // Recognizing a repo isn't enough: say so when there is no clear way to start it.
  if (app?.ready) { try { app.ready = !!byId(app.recipe).resolve(path.join(root, app.path), app, root, readConfig(root)); app.unclear = !app.ready && app.kind !== 'cli'; } catch { /* the install will say */ } }
  return { root, app: app && strip(app), parts: parts.map(strip), choices: choices.map(strip), needs };
}

// The plain-text version of detect's result.
export function report(d) {
  const L = [];
  const show = (p) => { L.push(`${describe(p)}${p.path === '.' ? '' : `, in ${p.path}`}`); for (const e of p.evidence) L.push(`  ${e}`); };
  if (!d.app && !d.choices.length) return ["pfi can't tell what this repo is."];
  if (!d.app) { L.push('This repo has more than one app:', ''); d.choices.forEach(show); return L; }
  show(d.app);
  L.push(d.app.ready ? '  pfi can install this.' : d.app.kind === 'library' ? '  This is code for other projects to use, so there is nothing to install.' : d.app.unclear ? '  pfi can\'t tell how to start this. Set "start" in .perfect-install.json to the command that does.' : "  pfi can't install this yet.");
  if (d.app.backend.length) { L.push('', 'Works with'); for (const b of d.app.backend) L.push(`  ${b.evidence}  ${b.needs}`); }
  const others = d.parts.filter((p) => p.path !== d.app.path || p.runtime !== d.app.runtime);
  if (others.length) { L.push('', 'Also in this repo'); for (const p of others) L.push(`  ${p.path === '.' ? 'top folder' : p.path}  ${describe(p)}`); }
  if (d.needs.length) {
    L.push('', 'Needs');
    for (const n of d.needs) L.push(`  ${n.runtime}${n.want ? ' ' + n.want : ''}: ${n.have ? `you have ${n.have}${n.ok ? '' : ', which doesn\'t match'}` : `not found, get it at ${n.get}`}`);
  }
  return L;
}
