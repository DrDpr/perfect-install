import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tool } from './tools.mjs';

const PFI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pfi.mjs');
// Our own Start menu folder, so a repo named after another app can't replace that app's shortcut.
const folder = () => path.join(process.env.PFI_START_DIR || path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), 'perfect-install');
export const safeName = (s) => String(s || '').replace(/^@[^/]*\//, '').replace(/[^\p{L}\p{N} ._()-]/gu, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 60) || 'App';
// "web" or "app" says nothing in a Start menu, so those get the repo's name in front.
export const appName = (name, root) => (/^(web|app|site|frontend|backend|client|server|api|desktop|ui|main)$/i.test(safeName(name)) && safeName(name).toLowerCase() !== path.basename(path.resolve(root)).toLowerCase() ? safeName(`${path.basename(path.resolve(root))} ${safeName(name)}`) : safeName(name));
export const shortcutPath = (name) => path.join(folder(), `${safeName(name)}.lnk`);

// The repo an entry was made for, read from the file itself. Its text is UTF-16 and can start on an odd byte.
export function shortcutRepo(file) {
  try {
    const b = fs.readFileSync(file);
    for (const from of [0, 1]) { const m = b.subarray(from).toString('utf16le').match(/ run --repo "([^"]+)"/); if (m) return m[1]; }
  } catch { /* gone or unreadable */ }
  return null;
}

// A Start menu entry that runs "pfi run" for this app. Values travel as environment variables, never as script text.
export function makeShortcut(name, root, appPath, recipe) {
  const file = shortcutPath(name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const args = `"${PFI}" run --repo "${root}"${appPath && appPath !== '.' ? ` --path "${appPath}"` : ''} --recipe ${recipe}`;
  const ps = '$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:PFI_LNK); $s.TargetPath = $env:PFI_TARGET; $s.Arguments = $env:PFI_ARGS; $s.WorkingDirectory = $env:PFI_DIR; $s.Save()';
  spawnSync(tool('powershell'), ['-NoProfile', '-Command', ps], { windowsHide: true, env: { ...process.env, PFI_LNK: file, PFI_TARGET: process.execPath, PFI_ARGS: args, PFI_DIR: root } });
  return file;
}
