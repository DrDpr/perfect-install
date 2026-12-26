import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tool } from './tools.mjs';
import { makeIcon, removeIcons } from './icon.mjs';

const PFI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pfi.mjs');
// Our own Start menu folder, so a repo named after another app can't replace that app's shortcut.
const folder = () => path.join(process.env.PFI_START_DIR || path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), 'perfect-install');
export const safeName = (s) => String(s || '').replace(/^@[^/]*\//, '').replace(/[^\p{L}\p{N} ._()-]/gu, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 60) || 'App';
// "web" or "app" says nothing in a Start menu, so those get the repo's name in front.
export const appName = (name, root) => (/^(web|app|site|frontend|backend|client|server|api|desktop|ui|main)$/i.test(safeName(name)) && safeName(name).toLowerCase() !== path.basename(path.resolve(root)).toLowerCase() ? safeName(`${path.basename(path.resolve(root))} ${safeName(name)}`) : safeName(name));
export const shortcutPath = (name) => path.join(folder(), `${safeName(name)}.lnk`);

// The repo an entry was made for, read from the file itself. Its text is UTF-16 and can start on an odd byte.
function argsIn(file) {
  try {
    const b = fs.readFileSync(file);
    for (const from of [0, 1]) { const m = b.subarray(from).toString('utf16le').match(/ run --repo "([^"]+)"(?: --path "[^"]+")? --recipe [\w-]+( --window)?/); if (m) return m; }
  } catch { /* gone or unreadable */ }
  return null;
}
export const shortcutRepo = (file) => argsIn(file)?.[1] ?? null;
// Does this entry open the app in its own window? Null when there is no entry.
export const shortcutWindow = (file) => { const m = argsIn(file); return m ? !!m[2] : null; };

// A Start menu entry that runs "pfi run" for this app.
export const makeShortcut = (name, root, appPath, recipe, window) => makeEntry(name, { root, quiet: window, from: path.join(root, appPath || '.'), dir: root,
  args: `"${PFI}" run --repo "${root}"${appPath && appPath !== '.' ? ` --path "${appPath}"` : ''} --recipe ${recipe}${window ? ' --window' : ''}` });

// An entry that starts Node with args in dir. from, root: where to look for its icon.
// quiet: its terminal window starts minimized, because it closes again at once.
// Values travel as environment variables, never as script text.
export async function makeEntry(name, { args, dir, from, root, quiet }) {
  const file = shortcutPath(name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const icon = await makeIcon(safeName(name), from, root);
  const ps = `$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:PFI_LNK); $s.TargetPath = $env:PFI_TARGET; $s.Arguments = $env:PFI_ARGS; $s.WorkingDirectory = $env:PFI_DIR; if ($env:PFI_LNK_ICON) { $s.IconLocation = $env:PFI_LNK_ICON } elseif ($s.IconLocation -ne ',0') { $s.IconLocation = ',0' }; $s.WindowStyle = [int]$env:PFI_STYLE; $s.Save()`;
  spawnSync(tool('powershell'), ['-NoProfile', '-Command', ps], { windowsHide: true, env: { ...process.env, PFI_LNK: file, PFI_TARGET: process.execPath, PFI_ARGS: args, PFI_DIR: dir, PFI_STYLE: quiet ? '7' : '1', PFI_LNK_ICON: icon ? `${icon},0` : '' } });
  removeIcons(safeName(name), icon && path.basename(icon)); // the ones from earlier installs
  return file;
}

export function removeEntry(name) {
  fs.rmSync(shortcutPath(name), { force: true });
  try { fs.rmdirSync(folder()); } catch { /* other apps are still in it, or it was never made */ }
  removeIcons(safeName(name));
}
