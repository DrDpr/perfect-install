import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const inside = (dir, parent) => { const r = path.relative(parent.toLowerCase(), dir.toLowerCase()); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
// The full name of a folder. Windows may give a short one, like RUNNER~1. The end of the path may not exist yet.
const real = (d) => { try { return fs.realpathSync.native(d); } catch { const p = path.resolve(d), up = path.dirname(p); return up === p ? p : path.join(real(up), path.basename(p)); } };

// Folders people clean out. An app that runs from one would stop working.
export function temporary(root) {
  const d = real(root);
  if (d.split(path.sep).some((x) => /^downloads$/i.test(x))) return 'your Downloads folder';
  if (inside(d, real(os.tmpdir()))) return 'a temporary folder';
  return null;
}

export const appsDir = () => process.env.PFI_APPS_DIR || path.join(os.homedir(), 'Apps');
export const keepPath = (root) => path.join(appsDir(), path.basename(path.resolve(root)));

// Why this repo can't be copied, or null.
export function cantKeep(root) {
  // A worktree's .git is a file that points at the main checkout; a copy would share it and confuse both.
  try { if (fs.statSync(path.join(root, '.git')).isFile()) return 'This folder is a Git worktree. Copy the main checkout instead.'; } catch { /* not a Git repo */ }
  if (inside(real(appsDir()), real(root))) return `${appsDir()} is inside this folder.`;
  if (fs.existsSync(keepPath(root))) return `There is already a folder at ${keepPath(root)}. Install from there, or rename it.`;
  return null;
}

// Copies the repo somewhere permanent and returns the new folder. The original stays as it is.
// Installed packages are left out: they are installed again, and a Python folder doesn't survive a move.
export async function keep(root) {
  const no = cantKeep(root);
  if (no) throw new Error(no);
  const to = keepPath(root), part = `${to}.copying-${process.pid}`;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    await fs.promises.cp(root, part, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true,
      filter: (f) => !/^(node_modules|\.venv|venv)$/i.test(path.basename(f)) || path.resolve(f) === path.resolve(root) });
    fs.renameSync(part, to);
  } catch (e) { fs.rmSync(part, { recursive: true, force: true }); throw e; }
  return to;
}
