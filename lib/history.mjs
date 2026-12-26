import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { EXIT } from './codes.mjs';
import { git, hhmm, dayLabel, sameRepo } from './app.mjs';
import { tool } from './tools.mjs';
import { chooseApp } from './choose.mjs';
import { installState } from './uninstall.mjs';
import { allowedRoots } from './trust.mjs';
import { home } from './running.mjs';
import { clean } from './plan.mjs';

// Every install that got as far as running something: one JSON line each, oldest first, in the home folder.
const file = () => path.join(home(), 'history.jsonl');
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

export function readHistory() {
  let text = '';
  try { text = fs.readFileSync(file(), 'utf8'); } catch { return []; }
  return text.split('\n').flatMap((l) => {
    try { const e = JSON.parse(l); return e && typeof e.name === 'string' && typeof e.root === 'string' && Number.isFinite(e.at) ? [e] : []; } catch { return []; }
  });
}
function add(entry) {
  try { fs.mkdirSync(home(), { recursive: true }); fs.appendFileSync(file(), JSON.stringify({ at: Date.now(), ...entry }) + '\n'); } catch { /* a missed note must never fail an install */ }
}

// Endings worth remembering. The others ran nothing: bad options, not allowed, stopped, something missing.
const KEPT = [EXIT.installed, EXIT.mainNotReady, EXIT.buildFailed, EXIT.notTaken, EXIT.appRunning];
export function recordInstall(root, target, { code, message, log, build }) {
  if (!KEPT.includes(code)) return;
  try {
    const { recipe, ctx, app } = target, meta = recipe.meta(ctx);
    const built = recipe.leavesFile ? recipe.artifact(ctx)?.mtime : undefined;
    const head = git(root, ['log', '-1', '--format=%H %s']);
    let made = { version: meta.version, commit: head.ok && head.out[0] ? head.out[0] : undefined, edits: git(root, ['status', '--porcelain']).out.length > 0 && head.ok ? true : undefined };
    // An older build installed again wasn't made from the code that's in the folder now.
    if (!build && recipe.leavesFile) { const was = readHistory().findLast((e) => e.built === built && same(e.root, root)); made = { version: was?.version ?? meta.version, commit: was?.commit, edits: was?.edits }; }
    add({ name: meta.name, ...made, root, path: app.path, recipe: recipe.id, exe: meta.exe || undefined, commands: meta.commands, built, ok: code === EXIT.installed, code, message, log: code === EXIT.buildFailed ? log : undefined });
  } catch { /* the install itself is what counts */ }
}
export function recordUninstall(root, target) {
  const meta = target.recipe.meta(target.ctx);
  add({ name: meta.name, version: meta.version, root, path: target.app.path, recipe: target.recipe.id, exe: meta.exe || undefined, removed: true, ok: true, code: 0 });
}

// The same app can be installed from several folders, such as worktrees. What's installed tells them apart.
const keyOf = (e) => (e.exe || `${e.root}|${e.path}`).toLowerCase();

// One entry for each app, the latest first: { name, version, at, commit, root, path, installed, folder, last, installs }.
export function apps(entries = readHistory()) {
  const by = new Map();
  for (const e of entries) by.set(keyOf(e), [...(by.get(keyOf(e)) || []), e]);
  const list = [...by.values()].flatMap((all) => {
    const last = all.at(-1), good = all.findLast((e) => e.ok);
    if (last.removed) return [];
    const from = all.findLast((e) => fs.existsSync(e.root)) || last;
    const installed = !!good && !good.removed && (good.exe ? fs.existsSync(good.exe) : true), folder = fs.existsSync(from.root);
    if (!installed && !folder) return [];
    return [{ name: last.name, version: installed ? good.version : null, at: installed ? good.at : last.at, commands: last.commands || [], commit: installed ? good.commit : undefined, edits: installed && good.edits, root: from.root, path: from.path || '.', installed, folder, last, installs: all }];
  });
  // Apps installed before pfi kept a history. Only repos the user allowed are looked at.
  for (const root of allowedRoots()) {
    if (list.some((a) => same(a.root, root))) continue;
    try {
      const target = chooseApp(root, {});
      if (target.error || !installState(target, root).installed) continue;
      const { name, exe } = target.recipe.meta(target.ctx);
      if (!by.has(keyOf({ exe }))) list.push({ name, version: null, at: fs.statSync(exe).mtimeMs, root, path: target.app.path, installed: true, folder: true, last: null, installs: [] });
    } catch { /* a broken repo isn't a reason to hide the others */ }
  }
  return list.sort((a, b) => b.at - a.at);
}

// Runs git without holding up the screen. Resolves with its lines, or null.
const ask = (cwd, ...args) => new Promise((res) => execFile(tool('git'), args, { cwd, windowsHide: true, timeout: 20000, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
  (e, out) => res(e ? null : out.trim().split('\n').filter(Boolean))));

// Asks the remote how many commits an install would add now. Null when that can't be told. Changes no files.
export async function newCommits(a) {
  const hash = a.commit?.split(' ')[0];
  if (!a.folder || !/^[0-9a-f]{40,64}$/.test(hash || '')) return null;
  const refs = async () => (await ask(a.root, 'for-each-ref', '--format=%(refname) %(symref)', 'refs/heads', 'refs/remotes/origin') || []).map((l) => l.split(' '));
  const all = await refs(), has = (b) => all.some(([r]) => r === `refs/heads/${b}` || r === `refs/remotes/origin/${b}`);
  // The same choice findRoot makes: main, else what the remote calls its default, else master.
  const branch = has('main') ? 'main' : all.find(([r]) => r === 'refs/remotes/origin/HEAD')?.[1]?.replace('refs/remotes/origin/', '') || 'master';
  await ask(a.root, 'fetch', '-q', 'origin', branch);
  const both = (await refs()).map(([r]) => r).filter((r) => r === `refs/heads/${branch}` || r === `refs/remotes/origin/${branch}`);
  const n = both.length && await ask(a.root, 'rev-list', '--count', ...both, `^${hash}`);
  return n ? Number(n[0]) : null;
}

// The folder an installed app came from, when that is another repo's and still there. Installing here would replace it.
export function installedElsewhere(target, root) {
  const { recipe, ctx } = target;
  let from = null;
  if (recipe.start || recipe.owner) from = installState(target, root).elsewhere;
  else {
    const { exe } = recipe.meta(ctx);
    const last = exe && fs.existsSync(exe) ? readHistory().findLast((e) => e.ok && e.exe && same(e.exe, exe)) : null;
    from = last && !last.removed ? last.root : null;
  }
  return from && fs.existsSync(from) && !sameRepo(from, root) ? from : null;
}

export const when = (ms) => `${dayLabel(ms)} ${hhmm(ms)}`;
const RESULT = { [EXIT.mainNotReady]: "main wasn't ready", [EXIT.buildFailed]: 'the build failed', [EXIT.notTaken]: "the app didn't change", [EXIT.appRunning]: 'the app was open' };
export function statusOf(a, fresh) {
  if (!a.folder) return 'its folder is gone';
  if (a.last && !a.last.ok) return `last try ${when(a.last.at)}: ${RESULT[a.last.code] || 'failed'}`;
  if (!a.installed) return 'not installed any more';
  if (!a.last) return 'installed before pfi kept a history';
  if (fresh === undefined) return 'checking\u2026';
  if (fresh === null) return '';
  return fresh ? `${fresh} new commit${fresh === 1 ? '' : 's'}` : a.edits ? 'up to date, with unsaved changes' : 'up to date';
}

const pad = (rows) => { const w = []; for (const r of rows) r.forEach((c, i) => { w[i] = Math.max(w[i] || 0, c.length); }); return rows.map((r) => r.map((c, i) => c.padEnd(w[i])).join('  ').trimEnd()); };
const title = (e) => clean([e.name, e.version].filter(Boolean).join(' '));
export const listRows = (list, fresh) => { // [label, detail] for each app
  const labels = pad(list.map((a) => [title(a), when(a.at)]));
  const w = Math.max(0, ...labels.map((l) => l.length));
  return list.map((a, i) => [labels[i].padEnd(w), clean(statusOf(a, fresh.get(a)))]);
};
export const historyLines = (installs) => pad([...installs].reverse().map((e) => [when(e.at), title(e),
  clean(e.commit ? `${e.commit.slice(0, 7)} ${e.commit.split(' ').slice(1).join(' ')}`.slice(0, 48) : ''),
  e.removed ? 'uninstalled' : e.ok ? `installed${e.edits ? ', with unsaved changes' : ''}` : RESULT[e.code] || 'failed']));
export const lastLog = (installs) => { const e = installs.at(-1); return e?.log && fs.existsSync(e.log) ? e.log : null; };

// The app someone means by a name: its own name, else its folder's or its command's, else the only one that starts that way.
export function byName(list, wanted) {
  const flat = (s) => s.toLowerCase().replace(/[\s_-]+/g, '');
  const is = (f) => list.filter((a) => flat(f(a)) === flat(wanted));
  const named = is((a) => a.name), exact = named.length ? named : list.filter((a) => flat(path.basename(a.root)) === flat(wanted) || a.commands?.some((c) => flat(c) === flat(wanted)));
  const fits = exact.length ? exact : list.filter((a) => flat(wanted) && flat(a.name).startsWith(flat(wanted)));
  if (fits.length === 1) return { app: fits[0] };
  const names = (l) => l.map((a) => clean(a.name)).join(', ');
  return { error: fits.length ? `More than one app fits "${wanted}": ${names(fits)}. Use --repo with the folder instead.`
    : `pfi hasn't installed an app called "${wanted}".${list.length ? ` It knows: ${names(list)}.` : ''} To install a repo, open its folder and run pfi, or give its GitHub address: pfi install owner/repo` };
}
