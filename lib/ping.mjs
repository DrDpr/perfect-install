import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { home } from './running.mjs';

const SEND = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ping-send.mjs');

// Windows refuses the whole notification over a single control character.
const plain = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\ufffe\uffff]+/g, ' ').trim();

// pfi's own icon, for Windows to show beside its name. Windows keeps the path, so it gets a copy that stays when a repo moves.
export function ownIcon() {
  const from = path.join(path.dirname(SEND), '..', 'assets', 'icon.png'), to = path.join(home(), 'pfi.png');
  try {
    const bytes = fs.readFileSync(from);
    if (!fs.existsSync(to) || !fs.readFileSync(to).equals(bytes)) { fs.mkdirSync(home(), { recursive: true }); fs.writeFileSync(to, bytes); }
    return to;
  } catch { return ''; }
}

// A Windows notification with a sound. The install never waits for it.
// log: a file the notification offers to open.
export function ping(enabled, title, text, { bad = false, exe = '', log = '' } = {}) {
  if (!enabled) return;
  try {
    const note = { title: plain(title), text: plain(text), bad, log };
    // Test hook: write the notification down instead of showing it.
    if (process.env.PFI_PING_FILE) { fs.appendFileSync(process.env.PFI_PING_FILE, JSON.stringify(note) + '\n'); return; }
    fs.mkdirSync(home(), { recursive: true });
    spawn(process.execPath, [SEND], {
      detached: true, stdio: 'ignore', windowsHide: true,
      env: { ...process.env, PFI_TITLE: note.title, PFI_TEXT: note.text, PFI_BAD: bad ? '1' : '', PFI_EXE: exe, PFI_OWN_ICON: ownIcon(), PFI_ICON: path.join(home(), 'icon.png'), PFI_LOG: log && pathToFileURL(log).href },
    }).on('error', () => {}).unref();
  } catch { /* a missed ping must never fail an install */ }
}
