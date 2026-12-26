import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { git } from './app.mjs';
import { tool } from './tools.mjs';
import { appsDir } from './keep.mjs';

// PFI_GITHUB is a test hook: a local folder that stands in for GitHub.
const HOST = () => process.env.PFI_GITHUB || 'https://github.com';

// "owner/repo", "github.com/owner/repo" or the full link. Null when the text is something else, such as an app's name.
export function parseAddress(text) {
  const link = /^(?:https?:\/\/|git@|ssh:\/\/git@)?(?:www\.)?github\.com[/:]/i, t = String(text).trim();
  const isLink = link.test(t);
  if (!isLink && !/^[^/\\\s:]+\/[^/\\\s:]+$/.test(t)) return null;
  const [owner, name, ...more] = t.replace(link, '').replace(/[?#].*$/, '').replace(/\/+$/, '').split('/');
  const repo = (name || '').replace(/\.git$/i, '');
  if (!/^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(owner) || !/^[\w.-]+$/.test(repo) || /^\.+$/.test(repo)) return { error: `"${text}" isn't a GitHub repo's address. It looks like this: owner/repo` };
  if (more.length) return { error: `Use the address of the repo itself: ${owner}/${repo}` };
  return { owner, repo, id: `${owner}/${repo}`, url: `${HOST()}/${owner}/${repo}` };
}

// Was this folder cloned from that address?
function cameFrom(dir, address) {
  const top = git(dir, ['rev-parse', '--show-toplevel']), o = git(dir, ['config', '--get', 'remote.origin.url']);
  if (!top.ok || !o.ok || !o.out[0]) return false;
  // A folder inside another repo answers with that repo's origin.
  try { if (fs.realpathSync.native(top.out[0]) !== fs.realpathSync.native(dir)) return false; } catch { return false; }
  const from = process.env.PFI_GITHUB ? o.out[0] : parseAddress(o.out[0].replace(/^(https?:\/\/)[^/@]*@/i, '$1'))?.url;
  return !!from && from.toLowerCase() === address.url.toLowerCase();
}

// Finds the repo on this PC, or downloads it to the Apps folder. known: folders of installed apps.
// Cloning runs none of the repo's code. Resolves with { root, fresh } or { error }.
export async function download(address, known, { say = () => {}, progress = null } = {}) {
  const spots = [path.join(appsDir(), address.repo), path.join(appsDir(), `${address.owner}-${address.repo}`)];
  const had = [...known, ...spots].find((d) => fs.existsSync(d) && cameFrom(d, address));
  if (had) { say(`Using the copy in ${had}`); return { root: had, fresh: false }; }
  const to = spots.find((d) => !fs.existsSync(d));
  if (!to) return { error: `There are already other folders at ${spots.join(' and ')}. Rename one, then try again.` };
  say(`Downloading ${address.id} to ${to}`);
  const part = `${to}.downloading-${process.pid}`;
  fs.mkdirSync(appsDir(), { recursive: true });
  let text = '';
  const code = await new Promise((res) => {
    const p = spawn(tool('git'), ['-c', 'core.longpaths=true', 'clone', ...(progress ? ['--progress'] : []), '--', address.url, part],
      { cwd: os.homedir(), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: '0' } });
    p.stderr.on('data', (d) => { text = (text + d).slice(-4000); progress?.write(d); });
    p.on('error', (e) => { text = e.message; res(1); }); p.on('close', res);
  });
  try {
    if (code === 0) { fs.renameSync(part, to); return { root: to, fresh: true }; }
  } catch (e) { text = e.message; }
  fs.rmSync(part, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const why = /not found|does not exist|could not read Username|Authentication failed|terminal prompts disabled|interactivity has been disabled/i.test(text) ? "It doesn't exist, or it's private and you don't have access."
    : /Could not resolve host|unable to access|timed out/i.test(text) ? "GitHub couldn't be reached." : text.trim().split(/[\r\n]+/).pop() || '';
  return { error: `${address.id} couldn't be downloaded. ${why}`.trim() };
}
