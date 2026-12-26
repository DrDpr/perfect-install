import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { git } from './app.mjs';
import { home } from './running.mjs';

// Repos the user has allowed to build here. Kept in the home folder, never in a repo: a repo can't vouch for itself.
const file = () => path.join(home(), 'allowed.json');
const load = () => { try { const j = JSON.parse(fs.readFileSync(file(), 'utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { return {}; } };

// Worktrees of one repo share an answer. Another repo in the same folder doesn't: its remote differs.
// The remote is hashed because its address can hold a password.
function identity(root) {
  const common = git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  let key = common.ok ? path.resolve(common.out[0]) : path.resolve(root);
  try { key = fs.realpathSync.native(key); } catch { /* keep */ }
  if (process.platform === 'win32') key = key.toLowerCase();
  const remote = git(root, ['config', '--get', 'remote.origin.url']);
  return { key, remote: createHash('sha256').update(remote.ok ? remote.out[0] : '').digest('hex').slice(0, 16) };
}

const commandsOf = (e) => (Array.isArray(e.commands) ? e.commands : [e.command]);

// 'yes', 'new' (never allowed), or 'changed' (allowed, but pfi would now run a different command).
export function isAllowed(root, command) {
  const { key, remote } = identity(root);
  const e = load()[key];
  if (!e || e.remote !== remote) return 'new';
  return commandsOf(e).includes(command) ? 'yes' : 'changed';
}

// The folders of the repos the user allowed that are still there.
export function allowedRoots() {
  return Object.keys(load()).map((k) => (path.basename(k) === '.git' ? path.dirname(k) : k)).flatMap((d) => { try { return [fs.realpathSync.native(d)]; } catch { return []; } });
}

export function allow(root, command) {
  const { key, remote } = identity(root);
  const all = load();
  const e = all[key];
  // One repo can hold several apps, so it can have several allowed commands.
  all[key] = { remote, commands: [...new Set([...(e?.remote === remote ? commandsOf(e) : []), command])], allowed: new Date().toISOString().slice(0, 10) };
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.${process.pid}.tmp`, JSON.stringify(all, null, 2) + '\n');
  fs.renameSync(`${f}.${process.pid}.tmp`, f);
}
