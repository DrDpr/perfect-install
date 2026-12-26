import fs from 'node:fs';
import path from 'node:path';

// Full path of a program on the PATH, or null. Windows looks in the current folder before the PATH,
// so running a bare "git" inside a downloaded repo could start that repo's own git.exe. Always go through this.
const cache = new Map();
// Microsoft Store programs, such as its Python, are links that only lstat can read.
const isProgram = (f) => { try { return fs.statSync(f).isFile(); } catch { /* try the link itself */ } try { return fs.lstatSync(f).isSymbolicLink() && /[\\/]WindowsApps[\\/]/i.test(f); } catch { return false; } };
export function which(name) {
  if (cache.has(name)) return cache.get(name);
  const dirs = (process.env.PATH || process.env.Path || '').split(path.delimiter).map((d) => d.replace(/^"|"$/g, '')).filter((d) => path.isAbsolute(d));
  const exts = process.platform === 'win32' ? ['.exe', '.cmd'] : [''];
  let hit = null;
  for (const d of dirs) {
    hit = exts.map((e) => path.join(d, name + e)).find(isProgram) || null;
    if (hit) break;
  }
  cache.set(name, hit);
  return hit;
}
// For programs pfi can't work without: a missing one fails to start instead of falling back to the current folder.
// Windows' own programs are found even when the PATH leaves their folder out.
const inWindows = (name) => ['System32', 'System32\\WindowsPowerShell\\v1.0'].map((d) => path.join(process.env.SystemRoot || 'C:\\Windows', d, `${name}.exe`)).find(isProgram);
export const tool = (name) => which(name) || (process.platform === 'win32' && inWindows(name)) || path.resolve(path.parse(process.execPath).root, `missing-${name}`);
