import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tool } from './tools.mjs';

export function git(cwd, args, timeout = 120000) {
  const r = spawnSync(tool('git'), args, { cwd, encoding: 'utf8', timeout, windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}`.trim().split(/\r?\n/).filter(Boolean) };
}

// Two folders of one repo: the same folder, or worktrees that share their Git history.
export function sameRepo(a, b) {
  const id = (d) => { const g = git(d, ['rev-parse', '--path-format=absolute', '--git-common-dir']); const p = g.ok ? g.out[0] : path.resolve(d); try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  return id(a).toLowerCase() === id(b).toLowerCase();
}

// The repo's main branch: main if there is one, else what the remote calls its default, else master.
function mainName(start) {
  const has = (ref) => git(start, ['rev-parse', '--verify', '-q', ref]).ok;
  if (has('refs/heads/main') || has('refs/remotes/origin/main')) return 'main';
  const head = git(start, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  if (head.ok) return head.out[0].replace(/^origin\//, '');
  return has('refs/heads/master') ? 'master' : 'main';
}

// { root, branch, error }. The folder (this one or a worktree) with the main branch checked out;
// here keeps this checkout. Never falls back to another branch: that would build the wrong thing.
export function findRoot(dir, here) {
  const start = path.resolve(dir);
  const top = git(start, ['rev-parse', '--show-toplevel']);
  if (!top.ok) return { root: start };
  const root = path.resolve(top.out[0]);
  if (here) return { root };
  const branch = mainName(start);
  let p = null;
  for (const l of git(start, ['worktree', 'list', '--porcelain']).out) {
    if (l.startsWith('worktree ')) p = l.slice(9);
    else if (l === `branch refs/heads/${branch}` && p && fs.existsSync(p)) return { root: path.resolve(p), branch };
  }
  return { root, branch, error: `${branch} isn't checked out anywhere, so there is nothing to update. Switch to it, or use --here to install this checkout as it is.` };
}

export function readMeta(tauri) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(tauri, f), 'utf8').replace(/^\uFEFF/, ''));
  const conf = read('tauri.conf.json');
  // Settings for Windows only, which Tauri lays over the main file.
  let win = {}; try { win = read('tauri.windows.conf.json'); } catch { /* most apps have none */ }
  // Tauri 1 kept the name and version under "package", and named the program after the app.
  const old = { ...conf.package, ...win.package };
  const crate = (fs.readFileSync(path.join(tauri, 'Cargo.toml'), 'utf8').match(/^name\s*=\s*"(.+)"/m) || [])[1];
  const name = win.productName || conf.productName || old.productName || crate;
  let version = win.version || conf.version || old.version;
  if (!version || String(version).endsWith('.json')) {
    try { version = JSON.parse(fs.readFileSync(path.join(path.dirname(tauri), 'package.json'), 'utf8')).version; } catch { /* keep */ }
  }
  const bin = win.mainBinaryName || conf.mainBinaryName || old.productName || crate;
  // An app installed for everyone goes to Program Files, and Windows asks for permission first.
  const mode = [win, conf].map((c) => (c.bundle || c.tauri?.bundle)?.windows?.nsis?.installMode).find(Boolean);
  const admin = mode === 'perMachine';
  const base = process.env.PFI_INSTALL_DIR || (admin ? process.env.ProgramFiles : process.env.LOCALAPPDATA) || '';
  return { name, version: version || '?', bin, admin, exe: path.join(base, name, `${bin}.exe`) };
}

// Where Cargo puts what it builds. It reads files only: asking cargo itself could run the repo's own programs.
export function targetDir(tauri, root = tauri) {
  if (process.env.CARGO_TARGET_DIR) return path.resolve(tauri, process.env.CARGO_TARGET_DIR);
  const text = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
  const up = [];
  for (let d = path.resolve(tauri); ; d = path.dirname(d)) { up.push(d); if (d === path.resolve(root) || path.dirname(d) === d) break; }
  for (const d of up) {
    const section = `\n${text(path.join(d, '.cargo', 'config.toml')) || text(path.join(d, '.cargo', 'config'))}`.match(/\n\s*\[build\]([\s\S]*?)(?=\n\s*\[|$)/)?.[1];
    const m = section?.match(/^\s*target-dir\s*=\s*(?:"([^"\n]+)"|'([^'\n]+)')/m);
    if (m) return path.resolve(d, m[1]?.replace(/\\\\/g, '\\') ?? m[2]);
  }
  // A Rust workspace builds all its parts into one folder at its top.
  const top = up.find((d) => /^\s*\[workspace[\].]/m.test(text(path.join(d, 'Cargo.toml'))));
  return path.join(top || tauri, 'target');
}

export function findSetup(tauri, notBefore = 0, root = tauri) {
  const dir = path.join(targetDir(tauri, root), 'release', 'bundle', 'nsis');
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('-setup.exe')); } catch { return null; }
  const list = files.map((f) => ({ file: path.join(dir, f), mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
    .filter((f) => f.mtime >= notBefore).sort((a, b) => a.mtime - b.mtime);
  return list.length ? list[list.length - 1] : null;
}

// tasklist, not process handles: it only asks, and never touches the app.
export function isRunning(bin) {
  const r = spawnSync(tool('tasklist'), ['/fi', `imagename eq ${bin}.exe`, '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
  return (r.stdout || '').toLowerCase().includes(`"${bin.toLowerCase()}.exe"`);
}

export function ago(ms) {
  const m = (Date.now() - ms) / 60000;
  if (m < 1) return 'just now';
  if (m < 60) return `${Math.floor(m)} min ago`;
  if (m < 1440) return `${Math.floor(m / 60)} h ago`;
  return `${Math.floor(m / 1440)} days ago`;
}
export const hhmm = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const dayLabel = (ms) => new Date(ms).toDateString() === new Date().toDateString() ? 'today'
  : new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
