import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { git } from './app.mjs';
import { home } from './running.mjs';

// pfi's own folder, and the version in it.
export const OWN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ownVersion = () => { try { return JSON.parse(fs.readFileSync(path.join(OWN, 'package.json'), 'utf8')).version; } catch { return null; } };

const DAY = 24 * 60 * 60 * 1000;
const CHECK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'update-check.mjs');
const file = () => path.join(home(), 'update.json');

// 1.2.3 as [1, 2, 3], or null. Pre-releases such as 1.2.3-beta aren't offered.
const parts = (v) => { const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim()); return m ? m.slice(1).map(Number) : null; };
export function newer(a, b) {
  const x = parts(a), y = parts(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
// The highest release among `git ls-remote --tags` lines.
export function highest(lines) {
  let best = null;
  for (const l of lines) {
    const tag = (l.match(/\trefs\/tags\/(v?\d+\.\d+\.\d+)$/) || [])[1];
    if (tag && (!best || newer(tag, best))) best = tag.replace(/^v/, '');
  }
  return best;
}

// Only a copy of pfi that is a clone of its own can be updated by pulling. A copy carried inside another
// repo (pfi init --portable) belongs to that repo, and its owner updates it.
export function ownClone(dir = OWN) {
  const top = git(dir, ['rev-parse', '--show-toplevel'], 10000);
  // Git answers with the full name, and this path may be a short one (RUNNER~1) or go through a link.
  const real = (p) => { try { return fs.realpathSync.native(p).toLowerCase(); } catch { return path.resolve(p).toLowerCase(); } };
  if (!top.ok || real(top.out[0]) !== real(dir)) return false;
  return git(dir, ['remote', 'get-url', 'origin'], 10000).ok;
}

export function readCheck() { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } }
export function writeCheck(latest, now = Date.now()) {
  try { fs.mkdirSync(home(), { recursive: true }); fs.writeFileSync(file(), JSON.stringify({ checked: now, latest })); } catch { /* checked again next time */ }
}

// Asks pfi's own remote for its releases. Sync, so only run in the background (update-check.mjs) or in a test.
export function lookUp(dir = OWN) {
  const r = git(dir, ['ls-remote', '--tags', '--refs', 'origin'], 15000);
  return r.ok ? highest(r.out) : null;
}

// Off for scripts, agents and CI, and when asked: the usual NO_UPDATE_NOTIFIER, or PFI_NO_UPDATE_CHECK.
export const quiet = (o, env = process.env) => !o.interactive || !!(env.PFI_NO_UPDATE_CHECK || env.NO_UPDATE_NOTIFIER || env.CI || env.PFI_HIDDEN);

// What to say about the last check, then a fresh check in the background if a day has passed.
// The check never makes pfi wait, so its answer shows on the next run.
export function updateNotice(o, { now = Date.now(), env = process.env, dir = OWN, have = ownVersion() } = {}) {
  if (quiet(o, env)) return null;
  const last = readCheck();
  if (!(last.checked > now - DAY) && ownClone(dir)) {
    writeCheck(last.latest ?? null, now); // one check at a time, even if this one fails
    try { spawn(process.execPath, [CHECK, dir], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); } catch { /* checked again tomorrow */ }
  }
  return newer(last.latest, have) ? `pfi ${last.latest} is out, and you have ${have}. Run pfi update to get it.` : null;
}

// pfi update: what to install, or why it can't.
export function updateTarget() {
  if (ownClone()) return { repo: OWN };
  return { error: `This copy of pfi in ${OWN} isn't a clone of its own repo, so it can't update itself. If it came inside another repo, that repo's owner updates it with pfi init --portable. Otherwise, get a fresh copy: git clone https://github.com/DrDpr/perfect-install` };
}
