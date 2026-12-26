import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { nodePackages, nodeManager, runScript } from '../packages.mjs';
import { git } from '../app.mjs';
import { tool, which } from '../tools.mjs';
import { appName, safeName, shortcutPath, makeEntry, removeEntry } from '../shortcut.mjs';

const npmFolder = () => path.join(path.dirname(tool('npm')), 'node_modules', 'npm');
// Before version 11, npm runs a linked folder's "prepare" script even when told to run none.
const runsPrepare = () => { try { return parseInt(JSON.parse(fs.readFileSync(path.join(npmFolder(), 'package.json'), 'utf8')).version, 10) < 11; } catch { return true; } };

// npm, started without cmd.exe in between. It runs in the home folder, so a repo's own .npmrc can't redirect it.
function npm(args) {
  const cmd = tool('npm'), js = path.join(npmFolder(), 'bin', 'npm-cli.js');
  return fs.existsSync(js) ? [process.execPath, [js, ...args], { cwd: os.homedir(), windowsHide: true }]
    : [`"${cmd}" ${args.map((a) => `"${a}"`).join(' ')}`, [], { cwd: os.homedir(), windowsHide: true, shell: true }];
}
let found = null;
// Where npm keeps global commands. PFI_NPM_PREFIX is a test hook.
const prefix = () => process.env.PFI_NPM_PREFIX || (found ??= (spawnSync(...npm(['prefix', '-g'])).stdout || '').toString().trim());
const where = () => (process.env.PFI_NPM_PREFIX ? ['--prefix', process.env.PFI_NPM_PREFIX] : []);
const change = (args) => new Promise((res) => {
  const p = spawn(...npm([...args, '--global', '--ignore-scripts', '--no-audit', '--no-fund', ...where()])); let text = '';
  p.stdout.on('data', (d) => { text += d; }); p.stderr.on('data', (d) => { text += d; });
  p.on('error', (e) => res({ ok: false, text: e.message })); p.on('close', (c) => res({ ok: c === 0, text }));
});

const command = (name) => path.join(prefix(), `${name}.cmd`);
const real = (f) => { try { return fs.realpathSync.native(f); } catch { return null; } };
// The folder npm's link for this package leads to, or null.
const linkedTo = (ctx) => real(path.join(prefix(), 'node_modules', ctx.id));
const mine = (ctx) => linkedTo(ctx) === real(ctx.appDir) && ctx.commands.every((c) => fs.existsSync(command(c)));

// Node command-line tools. npm links the command to the repo, so it runs from there.
export default {
  id: 'node-cli',
  label: 'Node command-line tool',
  ready: true,
  fromRepo: true,

  resolve(dir, _part, root, cfg = {}) {
    let pkg = null;
    try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
    if (typeof pkg.name !== 'string' || !/^(@[\w.~-]+\/)?[\w.~-]+$/.test(pkg.name) || !pkg.bin) return null;
    const bins = typeof pkg.bin === 'string' ? { [pkg.name.replace(/^.*\//, '')]: pkg.bin } : pkg.bin;
    const commands = Object.keys(bins).filter((c) => /^[\w.-]+$/.test(c) && typeof bins[c] === 'string');
    if (!commands.length) return null;
    // Many tools have a build for something else, such as a site. Only a command that is itself built needs one.
    const files = commands.map((c) => path.join(dir, bins[c]));
    const made = !!pkg.scripts?.build && files.some((f) => !fs.existsSync(f) || git(dir, ['check-ignore', '-q', f]).ok);
    const name = appName(pkg.displayName || pkg.productName || pkg.name, root);
    // "open" in the settings: what to start the tool with from the Start menu. For tools with a screen of their own.
    const open = typeof cfg.open === 'string' && /^[\w .:/=-]*$/.test(cfg.open) ? cfg.open.trim() : null;
    return { root, appDir: dir, id: pkg.name, name, version: pkg.version || null, commands, files, main: files[0], prepare: typeof pkg.scripts?.prepare === 'string' ? pkg.scripts.prepare : null, open, manager: nodeManager(dir, root), hasBuild: made,
      entry: safeName(commands[0] === name ? name : `${name} (${commands[0]})`) };
  },
  needs: () => [],
  packages: (ctx) => nodePackages(ctx.appDir, ctx.root),
  buildCommand: (ctx) => (ctx.hasBuild ? runScript(ctx.manager, 'build') : null),
  installs: (ctx) => ({ note: `add ${ctx.commands.map((c) => `"${c}"`).join(' and ')} to your terminals${ctx.open === null ? '' : `, and "${ctx.entry}" to the Start menu`}`, runs: [`npm.cmd install --global --ignore-scripts "${ctx.appDir}"`],
    ...(ctx.prepare && runsPrepare() ? { sets_off: [{ command: ctx.prepare, from: 'package.json "prepare"' }] } : {}) }),
  meta: (ctx) => ({ name: ctx.name, version: ctx.version, bin: null, exe: command(ctx.commands[0]), commands: ctx.commands }),
  artifact: (ctx) => (fs.existsSync(ctx.main) ? { file: ctx.appDir, mtime: Date.now() } : null),
  isRunning: () => false,
  // null when it isn't installed, else the folder it was installed from.
  owner: (ctx) => (fs.existsSync(command(ctx.commands[0])) ? linkedTo(ctx) : null),
  async place(ctx) {
    // Already linked here means the new code is already what runs. This also keeps pfi from replacing itself while it's open.
    if (!mine(ctx)) {
      // npm changes the line endings in a command's file, which would show up as an edit in the repo. Put them back.
      const was = ctx.files.map((f) => { try { return [f, fs.readFileSync(f)]; } catch { return null; } }).filter(Boolean);
      const r = await change(['install', ctx.appDir]);
      for (const [f, bytes] of was) try { if (!fs.readFileSync(f).equals(bytes)) fs.writeFileSync(f, bytes); } catch { /* it still runs either way */ }
      ctx.problem = r.ok ? null : /EEXIST/.test(r.text) ? `Another program already has the command ${ctx.commands.join(' or ')}. Remove that one first.` : ctx.prepare && runsPrepare() && /command failed/.test(r.text) ? `Its "prepare" script failed, so npm couldn't add the command. npm 11 or later doesn't run that script here.` : `npm couldn't add the command. ${(r.text.match(/npm (?:error|ERR!) (?!code|A complete log)(.+)/) || [])[1] || ''}`.trim();
    }
    if (ctx.problem) return;
    if (ctx.open !== null) await makeEntry(ctx.entry, { args: `"${ctx.main}"${ctx.open ? ` ${ctx.open}` : ''}`, dir: os.homedir(), from: ctx.appDir, root: ctx.root });
    else removeEntry(ctx.entry);
  },
  verify: (_meta, _art, ctx) => mine(ctx),
  failed: (ctx) => ctx.problem || "The command wasn't added.",
  done: (ctx) => `${ctx.open === null ? 'Run' : 'Open it from the Start menu, or run'} ${ctx.commands.join(' or ')} in a terminal.`,
  shows: (ctx) => (ctx.open === null ? '' : shortcutPath(ctx.entry)),
  async remove(ctx) {
    const r = await change(['uninstall', ctx.id]);
    if (!r.ok) return `npm couldn't remove ${ctx.name}.`;
    removeEntry(ctx.entry);
    return null;
  },
};
