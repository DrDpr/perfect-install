import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tool } from './tools.mjs';

export const home = () => process.env.PFI_HOME || path.join(os.homedir(), '.perfect-install');
// "pfi run" leaves a note while an app is open, since a server has no program name of its own to look for.
const note = (dir) => path.join(home(), 'running', `${createHash('sha256').update(path.resolve(dir).toLowerCase()).digest('hex').slice(0, 16)}.json`);

export function markRunning(dir) {
  const f = note(dir);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ pid: process.pid }));
  process.once('exit', () => { try { fs.unlinkSync(f); } catch { /* gone */ } });
}
// The address an open app is on, so opening it again can show it again.
export const markAddress = (dir, url) => { try { fs.writeFileSync(note(dir), JSON.stringify({ pid: process.pid, url })); } catch { /* it still runs */ } };
export const markedAddress = (dir) => { try { return JSON.parse(fs.readFileSync(note(dir), 'utf8')).url || null; } catch { return null; } };

export function isMarkedRunning(dir) {
  let pid;
  try { pid = Number(JSON.parse(fs.readFileSync(note(dir), 'utf8')).pid); } catch { return false; }
  if (!Number.isInteger(pid) || pid <= 0) return false;
  // Windows reuses process numbers, so it must also still be Node.
  const r = spawnSync(tool('tasklist'), ['/fi', `pid eq ${pid}`, '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
  return (r.stdout || '').toLowerCase().includes(path.basename(process.execPath).toLowerCase());
}
