import { spawn } from 'node:child_process';
import path from 'node:path';
import { git, findRoot } from './app.mjs';
import { tool } from './tools.mjs';

// Where a checkout stands: { git, branch, edits, commit, main: { name, root, ahead, behind, remote, error } }.
export function gitState(dir) {
  const { root } = findRoot(dir, true);
  if (!git(root, ['rev-parse', '--git-dir']).ok) return { git: false, root };
  const m = findRoot(dir, false);
  const n = git(root, ['rev-list', '--left-right', '--count', `refs/heads/${m.branch}...refs/remotes/origin/${m.branch}`]);
  const [ahead, behind] = n.ok ? n.out[0].split(/\s+/).map(Number) : [null, null];
  return {
    git: true, root,
    branch: git(root, ['branch', '--show-current']).out[0] || null,
    edits: git(root, ['status', '--porcelain']).out.length,
    commit: (() => { const g = git(root, ['log', '-1', '--format=%h %s']); return (g.ok && g.out[0]) || null; })(),
    main: { name: m.branch, root: m.root, error: m.error || null, ahead, behind, remote: git(root, ['remote', 'get-url', 'origin']).ok },
  };
}

// Asks the remote what's new, without changing any files. Resolves false if it can't be reached.
export function checkForUpdates(s) {
  if (!s.git || !s.main.remote) return Promise.resolve(false);
  return new Promise((res) => {
    const c = spawn(tool('git'), ['fetch', '-q', 'origin', s.main.name], { cwd: path.resolve(s.root), stdio: 'ignore', windowsHide: true, timeout: 20000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    c.on('error', () => res(false)); c.on('close', (code) => res(code === 0));
  });
}

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export function stateLines(s, online) {
  if (!s.git) return ['Not a Git checkout, so there are no updates to get.'];
  const L = [`On ${s.branch || 'no branch'}${s.edits ? `, with ${count(s.edits, 'unsaved change')}` : ', no unsaved changes'}`];
  const { name, ahead, behind, remote } = s.main;
  if (!remote) L.push('No remote, so there are no updates to get.');
  else if (online === null) L.push('Checking for updates\u2026');
  else {
    const old = online ? '' : ' (offline: as of the last check)';
    if (ahead === null) L.push(`${name} hasn't been downloaded yet${old}`);
    else L.push(`${name} is ${!ahead && !behind ? 'up to date' : [behind && `${count(behind, 'commit')} behind`, ahead && `${count(ahead, 'commit')} ahead`].filter(Boolean).join(' and ')}${old}`);
  }
  return L;
}
