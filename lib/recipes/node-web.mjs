import fs from 'node:fs';
import path from 'node:path';
import { nodePackages, nodeManager, runScript, runBin } from '../packages.mjs';
import { makeShortcut, shortcutPath, appName } from '../shortcut.mjs';
import { isMarkedRunning } from '../running.mjs';

const OUT = ['dist', 'build', 'out', '_site', 'public', '.'];
const site = (dir) => OUT.map((d) => path.join(dir, d)).find((d) => fs.existsSync(path.join(d, 'index.html')));
const STATIC = 'pfi: serve the built pages';

// Node servers and websites. They run from the repo, so installing means: packages, build, Start menu shortcut.
export default {
  id: 'node-web',
  label: 'Node server or website',
  ready: true,
  opensInBrowser: true,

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
    return { root, appDir: dir, appPath: part.path, kind: part.kind, start, manager: m, hasBuild: !!s.build && !dev,
      name: appName(pkg?.displayName || pkg?.productName || pkg?.name || path.basename(dir), root), version: pkg?.version || null };
  },
  needs: () => [],
  packages: (ctx) => nodePackages(ctx.appDir, ctx.root),
  buildCommand: (ctx) => (ctx.hasBuild ? runScript(ctx.manager, 'build') : null),
  start: (ctx) => ctx.start,
  serves: (ctx) => (ctx.start === STATIC ? site(ctx.appDir) : null),
  installs: (ctx) => ({ note: `add "${ctx.name}" to the Start menu`, starts: ctx.start }),
  meta: (ctx) => ({ name: ctx.name, version: ctx.version, bin: null, exe: shortcutPath(ctx.name) }),
  artifact(ctx) {
    if (ctx.start !== STATIC) return { file: ctx.appDir, mtime: Date.now() };
    const d = site(ctx.appDir);
    return d ? { file: d, mtime: Date.now() } : null;
  },
  isRunning: (_meta, ctx) => isMarkedRunning(ctx.appDir),
  place: async (ctx) => { makeShortcut(ctx.name, ctx.root, ctx.appPath, 'node-web'); },
  verify: (meta, art) => fs.existsSync(meta.exe) && fs.statSync(meta.exe).mtimeMs >= art.mtime - 5000,
};
