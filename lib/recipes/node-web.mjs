import fs from 'node:fs';
import path from 'node:path';
import { nodePackages, nodeManager, runScript, runBin } from '../packages.mjs';
import { makeShortcut, shortcutPath, appName } from '../shortcut.mjs';
import { isMarkedRunning } from '../running.mjs';

const OUT = ['dist', 'build', 'out', '_site', 'public', '.'];
const site = (dir) => OUT.map((d) => path.join(dir, d)).find((d) => fs.existsSync(path.join(d, 'index.html')));
const STATIC = 'pfi: serve the built pages';

// Vite takes the next free port when its usual one is taken, and a page's saved data belongs to its port.
// Returns port => the start command with that port, or null when the app sets its own or isn't started by plain Vite.
function vitePort(dir, start, scripts, manager) {
  const name = start.match(/ run ([\w:.-]+)$/)?.[1], script = name && Object.hasOwn(scripts, name) ? String(scripts[name]) : null;
  const vite = (script ?? start).match(/(?:^|&&|\s)\s*vite(?:\s+(preview|dev|serve))?((?:\s+--?[\w-]+(?:[= ][\w./-]+)?)*)\s*$/);
  if (!vite || /--port\b/.test(vite[2])) return null;
  let conf = '';
  for (const x of ['js', 'mjs', 'ts', 'cjs', 'mts', 'cts']) try { conf += fs.readFileSync(path.join(dir, `vite.config.${x}`), 'utf8'); } catch { /* not this one */ }
  if (vite[1] === 'preview' ? /\bpreview\s*:\s*(?!\{)|\bpreview\s*:\s*\{[^}]*\bport\b/.test(conf) : /\bport\b/.test(conf)) return null;
  return (port) => `${start}${script !== null && manager === 'npm' ? ' --' : ''} --port ${port}`;
}

// Node servers and websites. They run from the repo, so installing means: packages, build, Start menu shortcut.
export default {
  id: 'node-web',
  label: 'Node server or website',
  ready: true,
  opensInBrowser: true,
  done: (ctx) => `Open it from the Start menu.${ctx.window ? ' It opens in its own window, which keeps its own data.' : ''}`,
  fromRepo: true,

  resolve(dir, part, root, cfg) {
    let pkg = null;
    try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { /* a plain page or server.js */ }
    const s = pkg?.scripts || {}, m = nodeManager(dir, root);
    const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
    let start = cfg.start;
    // The dev server is the backend here, so a build isn't used.
    const dev = !start && part.devServer;
    if (dev) start = s.dev ? runScript(m, 'dev') : runBin(m, 'vite');
    if (!start && part.kind === 'server') start = s.start ? runScript(m, 'start') : part.entry ? `node ${part.entry}` : s.serve ? runScript(m, 'serve') : s.dev ? runScript(m, 'dev') : null;
    // Vite knows the address the pages were built for; a plain file server doesn't.
    if (!start && part.kind === 'site') start = s.preview ? runScript(m, 'preview') : deps.vite ? runBin(m, 'vite preview') : STATIC;
    if (!start) return null;
    return { root, appDir: dir, appPath: part.path, kind: part.kind, start, manager: m, withPort: cfg.start ? null : vitePort(dir, start, s, m), hasBuild: !!s.build && !dev,
      name: appName(pkg?.displayName || pkg?.productName || pkg?.name || path.basename(dir), root), version: pkg?.version || null };
  },
  needs: () => [],
  packages: (ctx) => nodePackages(ctx.appDir, ctx.root),
  buildCommand: (ctx) => (ctx.hasBuild ? runScript(ctx.manager, 'build') : null),
  start: (ctx) => ctx.start,
  serves: (ctx) => (ctx.start === STATIC ? site(ctx.appDir) : null),
  installs: (ctx) => ({ note: `add "${ctx.name}" to the Start menu${ctx.window ? ", opening in its own window" : ""}`, starts: ctx.start }),
  meta: (ctx) => ({ name: ctx.name, version: ctx.version, bin: null, exe: shortcutPath(ctx.name) }),
  artifact(ctx) {
    if (ctx.start !== STATIC) return { file: ctx.appDir, mtime: Date.now() };
    const d = site(ctx.appDir);
    return d ? { file: d, mtime: Date.now() } : null;
  },
  isRunning: (_meta, ctx) => isMarkedRunning(ctx.appDir),
  place: async (ctx) => { await makeShortcut(ctx.name, ctx.root, ctx.appPath, 'node-web', ctx.window); },
  verify: (meta, art) => fs.existsSync(meta.exe) && fs.statSync(meta.exe).mtimeMs >= art.mtime - 5000,
};
