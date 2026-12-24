import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { nodePackages, nodeManager, runScript, runBin } from '../packages.mjs';
import { readMeta, findSetup, isRunning } from '../app.mjs';
import { tool } from '../tools.mjs';

// Tauri 2 desktop app, built to an NSIS installer and installed silently on this PC.
export default {
  id: 'tauri-windows',
  label: 'Tauri desktop app (Windows installer)',
  ready: true,

  // dir: the folder that holds src-tauri.
  resolve(dir, _part, root) {
    const tauri = path.join(dir, 'src-tauri');
    return fs.existsSync(path.join(tauri, 'tauri.conf.json')) ? { tauri, appDir: dir, root, manager: nodeManager(dir, root) } : null;
  },
  leavesFile: true,
  needs: () => ['node', 'rust'],
  packages: (ctx) => nodePackages(ctx.appDir, ctx.root),
  buildCommand(ctx) {
    const m = nodeManager(ctx.appDir, ctx.root);
    let scripts = {};
    try { scripts = JSON.parse(fs.readFileSync(path.join(ctx.appDir, 'package.json'), 'utf8').replace(/^\uFEFF/, '')).scripts || {}; } catch { return 'npm.cmd run tauri build'; }
    return scripts.tauri ? `${runScript(m, 'tauri')} build` : runBin(m, 'tauri build');
  },
  // Commands in tauri.conf.json that a build sets off.
  alsoRuns(ctx) {
    let build = {};
    try { build = JSON.parse(fs.readFileSync(path.join(ctx.tauri, 'tauri.conf.json'), 'utf8').replace(/^\uFEFF/, '')).build || {}; } catch { /* the build will say */ }
    return ['beforeBuildCommand', 'beforeBundleCommand'].flatMap((k) => {
      const c = typeof build[k] === 'object' ? build[k]?.script : build[k];
      return c ? [{ command: String(c), from: `tauri.conf.json "${k}"` }] : [];
    });
  },
  // An app that updates itself needs its developers' private key to sign updates. That comes last,
  // after the installer is made, so without the key only the update files are missing.
  finished(log) {
    const errors = log.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).filter((l) => /^\s*(error\b|failed to\b)/i.test(l) && !/^\s*error Command failed|^\s*error: script /i.test(l));
    return errors.length === 1 && /public key has been found, but no private key/i.test(errors[0]);
  },
  installs: (ctx) => ({ ...(readMeta(ctx.tauri).admin && { note: 'for everyone on this PC, so Windows will ask for permission' }), runs: [`${path.join(ctx.tauri, 'target', 'release', 'bundle', 'nsis')}${path.sep}*-setup.exe /S`] }),
  meta: (ctx) => readMeta(ctx.tauri),
  artifact: (ctx, notBefore = 0) => findSetup(ctx.tauri, notBefore),
  isRunning: (meta) => isRunning(meta.bin),
  // Test hook: PFI_INSTALL_CMD replaces the real installer (it gets PFI_SETUP). Never set outside tests.
  place: (ctx, art) => new Promise((res) => {
    const p = process.env.PFI_INSTALL_CMD
      ? spawn(process.env.PFI_INSTALL_CMD, { shell: true, windowsHide: true, env: { ...process.env, PFI_SETUP: art.file } })
      : readMeta(ctx.tauri).admin
        ? spawn(tool('powershell'), ['-NoProfile', '-Command', "Start-Process -FilePath $env:PFI_SETUP -ArgumentList '/S' -Verb RunAs -Wait"], { windowsHide: true, env: { ...process.env, PFI_SETUP: art.file } })
        : spawn(art.file, ['/S'], { windowsHide: true });
    p.on('close', res); p.on('error', res);
  }),
  // Runs the app's own uninstaller, which leaves its data alone when it runs silently. Resolves with a problem, or null.
  async remove(ctx) {
    const meta = readMeta(ctx.tauri), dir = path.dirname(meta.exe), file = path.join(dir, 'uninstall.exe');
    // The name comes from the repo: it must be one folder, not a path to somewhere else.
    if (!meta.name || /[\\/:]|^\.+$/.test(meta.name)) return "This app's name isn't one pfi can uninstall safely.";
    if (!fs.existsSync(file)) return `${meta.name} has no uninstaller in ${dir}. Remove it in Windows Settings, under Apps.`;
    const env = { ...process.env, PFI_SETUP: file };
    // Test hook, like PFI_INSTALL_CMD.
    const p = process.env.PFI_UNINSTALL_CMD ? spawn(process.env.PFI_UNINSTALL_CMD, { shell: true, windowsHide: true, env })
      : meta.admin ? spawn(tool('powershell'), ['-NoProfile', '-Command', "Start-Process -FilePath $env:PFI_SETUP -ArgumentList '/S' -Verb RunAs -Wait"], { windowsHide: true, env })
      : spawn(file, ['/S'], { windowsHide: true });
    const code = await new Promise((res) => { p.on('close', res); p.on('error', () => res(1)); });
    return code ? `The uninstaller for ${meta.name} didn't finish; it may still be installed.` : null;
  },
  verify: (meta, art) => fs.existsSync(meta.exe) && fs.statSync(meta.exe).mtimeMs >= art.mtime - 120000,
};
