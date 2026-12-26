#!/usr/bin/env node
import { parseArgs, HELP } from '../lib/args.mjs';
import { run } from '../lib/pipeline.mjs';
import { plainReporter } from '../lib/plain.mjs';
import { tuiReporter } from '../lib/tui.mjs';
import { EXIT } from '../lib/codes.mjs';
import path from 'node:path';
import { detect, describe, report } from '../lib/detect.mjs';
import { findRoot, ago } from '../lib/app.mjs';
import { chooseApp } from '../lib/choose.mjs';
import { gitState, checkForUpdates } from '../lib/gitstate.mjs';
import { choose, menuView } from '../lib/menu.mjs';
import { publishing } from '../lib/published.mjs';
import { start, openUrl } from '../lib/start.mjs';
import { isAllowed } from '../lib/trust.mjs';
import { makePlan, planText, allowKey } from '../lib/plan.mjs';
import { ping } from '../lib/ping.mjs';
import { init } from '../lib/init.mjs';
import { installState, uninstall } from '../lib/uninstall.mjs';
import { temporary, cantKeep, keep, keepPath } from '../lib/keep.mjs';
import { appBrowser, relaunchHidden, logOf, canWindow, offerWindow, wantsWindow } from '../lib/window.mjs';
import { shortcutPath } from '../lib/shortcut.mjs';
import { parseAddress, download } from '../lib/download.mjs';
import { apps, installedElsewhere, readHistory, newCommits, listRows, historyLines, lastLog, statusOf, byName, when, recordUninstall } from '../lib/history.mjs';
import { clean } from '../lib/plan.mjs';
import { updateNotice, updateTarget } from '../lib/update.mjs';
import fs from 'node:fs';
import os from 'node:os';

const p = parseArgs(process.argv.slice(2));
if (p.error) { console.error(p.error + '\n\n' + HELP); process.exit(p.code ?? EXIT.usage); }
const o = p.opts;
if (o.help) { console.log(HELP); process.exit(0); }

// A newer pfi is named once this run ends, so it never sits in the middle of the display.
const notice = o.cmd === 'update' ? null : updateNotice(o);
if (notice) process.on('exit', () => console.error(`\n  ${notice}\n`));
// pfi update is pfi install, in pfi's own folder.
if (o.cmd === 'update') {
  const t = updateTarget();
  if (t.error) { if (o.mode === 'json') console.log(JSON.stringify({ event: 'result', ok: false, code: EXIT.usage, message: t.error })); else console.error(t.error); process.exit(EXIT.usage); }
  o.cmd = 'install'; o.repo = t.repo; o.elsewhere = true;
}

// A GitHub address stands for a folder with that repo in it, downloaded if it isn't here yet.
const address = o.name && ['install', 'try', 'plan'].includes(o.cmd) ? parseAddress(o.name) : null;
if (address) {
  const json = o.mode === 'json';
  const got = address.error ? address : await download(address, apps().filter((a) => a.folder).map((a) => a.root), { say: json ? undefined : console.error, progress: o.interactive ? process.stderr : null });
  if (got.error) {
    const code = address.error ? EXIT.usage : EXIT.noDownload;
    if (json) console.log(JSON.stringify({ event: 'result', ok: false, code, message: got.error })); else console.error(got.error);
    process.exit(code);
  }
  if (got.fresh && json && o.cmd !== 'plan') console.log(JSON.stringify({ event: 'downloaded', from: address.url, to: got.root }));
  if (got.fresh && !json) process.on('exit', (c) => { if (c) console.error(`The downloaded code is still in ${got.root}`); });
  o.repo = got.root; o.elsewhere = true; o.name = null;
}

// An app's name stands for the repo it was installed from.
if (o.name) {
  const { app, error } = byName(apps(), o.name);
  const gone = app && !app.folder && o.cmd !== 'history';
  if (error || gone) {
    const message = error || `${app.name} was installed from ${app.root}, and that folder is gone.`;
    if (o.mode === 'json') console.log(JSON.stringify({ event: 'result', ok: false, code: EXIT.usage, message })); else console.error(message);
    process.exit(EXIT.usage);
  }
  o.repo = app.root; o.path ??= app.path;
}

const allApps = () => { const list = apps(); return { list, fresh: new Map(list.filter((a) => !a.folder || !a.commit).map((a) => [a, null])) }; };
// Asks each repo's remote what's new. Nothing is downloaded into the folders.
const checkAll = ({ list, fresh }, each) => Promise.all(list.filter((a) => !fresh.has(a)).map(async (a) => { fresh.set(a, await newCommits(a)); each?.(); }));

// The list of installed apps. Resolves with the chosen one, or null.
async function pickApp() {
  const all = allApps();
  if (!all.list.length) return null;
  const shown = all.list.slice(0, Math.max(3, (process.stdout.rows || 30) - 9)), more = all.list.length - shown.length;
  const view = () => ({ at: 0, title: 'Your apps', lines: ['Choose one to reinstall it, run it, or see its past installs.', ...(more ? [`${more} more: pfi list --plain`] : [])],
    items: listRows(shown, all.fresh).map(([label, detail], i) => ({ id: String(i), label, detail, off: shown[i].folder ? null : detail })).concat({ id: 'quit', label: 'Close', detail: '' }) });
  const id = await choose(view, (redraw) => checkAll(all, redraw));
  return id === 'quit' ? null : shown[Number(id)];
}
const noApps = "pfi hasn't installed anything yet. Open a repo's folder and run pfi there.";

if (o.cmd === 'history' || (o.cmd === 'list' && !o.interactive)) {
  if (o.cmd === 'list') {
    const all = allApps(); await checkAll(all);
    if (o.mode === 'json') console.log(JSON.stringify({ apps: all.list.map((a) => ({ name: a.name, version: a.version, installed: a.installed, at: new Date(a.at).toISOString(), commit: a.commit ?? null, new_commits: all.fresh.get(a), status: statusOf(a, all.fresh.get(a)), root: a.root, path: a.path, last_code: a.last?.code ?? null })) }));
    else if (!all.list.length) console.log(noApps);
    else listRows(all.list, all.fresh).forEach(([l, d], i) => console.log([l, d].filter(Boolean).join('  ') + `\n  ${clean(all.list[i].root)}`));
    process.exit(0);
  }
  const every = readHistory();
  let mine = every;
  if (o.name) mine = byName(apps(), o.name).app.installs;
  else {
    const { root } = findRoot(o.repo, true);
    const here = every.filter((e) => path.resolve(e.root).toLowerCase() === root.toLowerCase());
    if (here.length || o.elsewhere) mine = here;
  }
  if (o.mode === 'json') console.log(JSON.stringify({ installs: [...mine].reverse() }));
  else {
    console.log(mine.length ? historyLines(mine).join('\n') : 'No installs yet.');
    const log = lastLog(mine); if (log) console.log(`\nThe last build's log: ${log}`);
  }
  process.exit(0);
}

if (o.cmd === 'run') {
  const gone = !fs.existsSync(o.repo);
  const { root } = gone ? { root: o.repo } : findRoot(o.repo, true);
  const target = gone ? { code: EXIT.noProject, error: `The folder this app runs from is gone: ${o.repo}\nPut it back, or delete this Start menu entry and install the app again.` } : chooseApp(root, o);
  const window = !!o.window && !!appBrowser() && (!!target.error || canWindow(target)), dir = target.ctx?.appDir || root;
  // The Start menu gives every program a terminal window. Continue without one.
  const hidden = window && !!process.env.PFI_HIDDEN;
  if (window && !hidden) { relaunchHidden(dir); process.exit(0); }
  delete process.env.PFI_HIDDEN; // not for the app
  if (hidden) console.log(`\n--- ${new Date().toISOString()}`);
  const stop = async (m, code) => { console.error(m); if (hidden) { ping(o.ping, `${target.ctx?.name || path.basename(root)} couldn't start`, m.trim(), { bad: true, log: logOf(dir) }); process.exit(code); } if (process.stdin.isTTY) { console.error('Press Enter to close.'); await new Promise((r) => process.stdin.once('data', r)); } process.exit(code); };
  if (target.error) await stop(target.error, target.code);
  if (target.recipe.id === 'node-cli') await stop(`This is a command. Run ${target.ctx.commands[0]} in a terminal.`, EXIT.usage);
  if (!target.recipe.start) await stop('This app has its own installer. Open it from the Start menu.', EXIT.usage);
  if (isAllowed(root, allowKey(target)) !== 'yes' && !o.yes) await stop('This repo, or the way it starts, has changed since you allowed it. Install it again to check it.', EXIT.notAllowed);
  const code = await start(target, { json: o.mode === 'json', window, hidden });
  if (typeof code === 'string') await stop(code, EXIT.failed);
  if (code) await stop(`\n${target.ctx.name} stopped with an error (${code}).`, EXIT.failed);
  process.exit(0);
}

if (o.cmd === 'menu' || o.cmd === 'list') {
  // Outside a repo there is nothing to install, so show what's installed. New terminals open in the home folder, whatever is in it.
  const nowhere = !o.elsewhere && !o.path && !o.recipe && (path.resolve(o.repo).toLowerCase() === os.homedir().toLowerCase() || chooseApp(findRoot(o.repo, true).root, o).code === EXIT.noProject);
  let fromList = o.cmd === 'list' || (nowhere && apps().length > 0);
  o.cmd = 'menu';
  let s0, s, online, checking;
  const open = () => { s0 = s = gitState(o.repo); online = s0.git && s0.main.remote ? null : false; checking = null; };
  const back = async () => {
    const a = await pickApp();
    if (!a) { if (!apps().length) console.log(`\n  ${noApps}\n`); process.exit(EXIT.stopped); }
    o.repo = a.root; o.path = a.path; open();
  };
  if (fromList) await back(); else open();
  for (;;) {
    let target = chooseApp(s.root, o);
    if (target.choices) {
      const items = target.choices.map((c, i) => ({ id: String(i), label: c.path === '.' ? 'The top folder' : c.path, detail: describe(c) })).concat({ id: 'quit', label: 'Close', detail: '' });
      const picked = await choose(() => ({ items, at: 0, title: path.basename(s.root), lines: ['This repo has more than one app. Which one?'] }));
      if (picked === 'quit') process.exit(EXIT.stopped);
      const c = target.choices[Number(picked)]; o.path = c.path; if (c.ready) o.recipe = c.recipe; target = chooseApp(s.root, o);
    }
    const built = target.recipe?.leavesFile ? target.recipe.artifact(target.ctx) : null;
    const mine = target.error ? null : apps().find((a) => a.installs.length && a.name === target.recipe.meta(target.ctx).name && a.installs.some((e) => path.resolve(e.root).toLowerCase() === s.root.toLowerCase()));
    const has = !target.error && installState(target, s.root).installed;
    const info = { window: has && offerWindow(target) ? wantsWindow({}, target) : null, past: mine && `${mine.installs.length}, the last ${when(mine.last.at)}`, app: target.app, ready: !target.error, problem: target.error, recipe: target.recipe?.id, kind: target.app?.kind, hasBuild: built && `built ${ago(built.mtime)}`,
      runs: !!target.recipe?.start, installed: has, published: target.app?.kind === 'site' ? publishing(s.root, path.join(s.root, target.app.path)) : null,
      name: target.error ? path.basename(s.root) : target.recipe.meta(target.ctx).name };
    const id = await choose(() => menuView(s, online, info), online === null ? async (redraw) => { online = await (checking ??= checkForUpdates(s0)); s = gitState(o.repo); redraw(); } : null);
    if (id === 'quit' && fromList) { await back(); continue; }
    if (id === 'quit') process.exit(target.error ? target.code : EXIT.stopped);
    if (id === 'history') { const log = lastLog(mine.installs); console.log('\n' + historyLines(mine.installs).slice(0, 20).map((l) => `  ${l}`).join('\n') + (log ? `\n\n  The last build's log: ${log}` : '')); continue; }
    if (id === 'plan') { console.log('\n' + planText(makePlan({ root: s.root }, target, { ...o, here: true })).join('\n')); continue; }
    if (id === 'window') {
      target.ctx.window = !info.window;
      await target.recipe.place(target.ctx);
      const done = fs.existsSync(shortcutPath(target.ctx.name)) && wantsWindow({}, target) === target.ctx.window;
      console.log(`\n  ${!done ? "The Start menu entry couldn't be changed." : target.ctx.window ? `${info.name} opens in its own window from now on. It keeps its own data there, so what you saved in your browser stays in your browser.` : `${info.name} opens in your browser from now on.`}`);
      continue;
    }
    if (id === 'uninstall') { o.cmd = 'uninstall'; o.repo = s.root; break; }
    if (id === 'latest') await checking; // two fetches at once would trip over each other
    if (id === 'web') { openUrl(info.published.url); process.exit(0); }
    if (id === 'try') { o.cmd = 'try'; o.here = true; }
    if (id === 'here') o.here = true;
    if (id === 'again') { o.here = true; o.build = false; }
    break;
  }
}

if (o.cmd === 'uninstall') {
  const { root } = findRoot(o.repo, true);
  const target = chooseApp(root, o);
  let r = target.error && { ok: false, code: target.code, message: target.error };
  if (!r && o.interactive && !o.yes && installState(target, root).installed) {
    const name = target.recipe.meta(target.ctx).name;
    const id = await choose(() => ({ at: 0, title: `Uninstall ${name}?`, lines: ["This folder and the app's data stay where they are."], items: [{ id: 'quit', label: 'Keep it', detail: '' }, { id: 'yes', label: 'Uninstall it', detail: '' }] }));
    if (id !== 'yes') process.exit(EXIT.stopped);
  }
  r ||= await uninstall(target, root, recordUninstall);
  if (o.mode === 'json') console.log(JSON.stringify({ event: 'result', ...r }));
  else (r.ok ? console.log : console.error)(o.interactive ? `\n  ${r.message}\n` : `result ${r.ok ? 'ok' : 'failed'} code=${r.code}: ${r.message}`);
  if (!r.ok && o.interactive) { console.error('  Press Enter to close.'); await new Promise((ok) => { process.stdin.resume(); process.stdin.once('data', ok); }); }
  process.exit(r.code);
}

// An app that runs from its repo stops working when the repo is cleaned out, so settle where it lives first.
if (['install', 'menu'].includes(o.cmd) && !o.status) {
  const place = findRoot(o.repo, o.here);
  const target = place.error ? null : chooseApp(place.root, o);
  const other = target && !target.error && o.interactive && !o.replace ? installedElsewhere(target, place.root) : null;
  if (other) {
    const name = target.recipe.meta(target.ctx).name;
    const id = await choose(() => ({ at: 0, title: `Replace the ${name} you have?`, lines: [`It was installed from ${other}.`, `This would install it from ${place.root} instead.`], items: [{ id: 'quit', label: 'Keep the one I have', detail: '' }, { id: 'yes', label: 'Replace it', detail: '' }] }));
    if (id !== 'yes') process.exit(EXIT.stopped);
    o.replace = true;
  }
  const temp = target?.recipe?.fromRepo && temporary(place.root);
  if (temp && o.interactive && !o.keep && !o.yes && !installState(target, place.root).installed) {
    const off = cantKeep(place.root);
    const id = await choose(() => ({ at: off ? 1 : 0, title: target.ctx.name, lines: [`This app runs from its folder, which is in ${temp}. If you clean that out, the app stops working.`],
      items: [{ id: 'keep', label: 'Copy it somewhere permanent, then install', detail: off || keepPath(place.root), off }, { id: 'stay', label: 'Install it from here', detail: "don't delete this folder" }, { id: 'quit', label: 'Close', detail: '' }] }));
    if (id === 'quit') process.exit(EXIT.stopped);
    o.keep = id === 'keep';
  }
  // Asked once: later installs keep the answer.
  if (target && !target.error && o.interactive && !o.yes && o.window === null && target.cfg.window === undefined && offerWindow(target) && !installState(target, place.root).installed) {
    const id = await choose(() => ({ at: 0, title: `How should ${target.ctx.name} open?`, lines: ['You can change this later in the menu.'],
      items: [{ id: 'window', label: 'In its own window', detail: 'like a desktop app' }, { id: 'browser', label: 'In your browser', detail: 'with a terminal window that runs it' }, { id: 'quit', label: 'Close', detail: '' }] }));
    if (id === 'quit') process.exit(EXIT.stopped);
    o.window = id === 'window';
  }
  if (o.keep && !place.error && !target.error) {
    const fail = (code, message) => { if (o.mode === 'json') console.log(JSON.stringify({ event: 'result', ok: false, code, message })); else console.error(message); process.exit(code); };
    if (!target.recipe.fromRepo) fail(EXIT.usage, 'This app has its own installer, so it doesn\'t need --keep.');
    if (target.recipe.isRunning(target.recipe.meta(target.ctx), target.ctx)) fail(EXIT.appRunning, `${target.ctx.name} is open; nothing was copied. Close it, then try again.`);
    if (o.mode !== 'json') console.log(`Copying to ${keepPath(place.root)}`);
    try { o.repo = await keep(place.root); } catch (e) { fail(EXIT.usage, `The folder couldn't be copied; nothing was installed. ${e.message}`); }
    if (o.mode === 'json') console.log(JSON.stringify({ event: 'copied', from: place.root, to: o.repo }));
  }
}

if (o.cmd === 'plan') {
  const place = findRoot(o.repo, o.here);
  const target = place.error ? { code: EXIT.mainNotReady, error: place.error } : chooseApp(place.root, o);
  if (target.error) { console.error(target.error); process.exit(target.code); }
  const plan = makePlan(place, target, o);
  console.log(o.mode === 'json' ? JSON.stringify(plan) : planText(plan).join('\n'));
  process.exit(0);
}

if (o.cmd === 'detect' || o.cmd === 'init') {
  const { root } = findRoot(o.repo, true); // this checkout, never another worktree
  const d = detect(root, { only: o.path?.replace(/\\/g, '/'), checkRuntimes: o.cmd === 'detect' });
  if (o.cmd === 'detect') {
    console.log(o.mode === 'json' ? JSON.stringify(d) : report(d).join('\n'));
    process.exit(d.app ? 0 : d.choices.length ? EXIT.whichApp : EXIT.noProject);
  }
  const r = init(root, d, o);
  for (const l of r.lines) (r.code ? console.error : console.log)(l);
  process.exit(r.code);
}

let code = EXIT.failed;
const crashed = (e) => ping(o.ping && !o.status, `${path.basename(path.resolve(o.repo))} wasn't installed`, `Something went wrong: ${e.message}`, { bad: true });
if (o.mode === 'tui') {
  const t = tuiReporter();
  process.on('SIGINT', () => t.keys.emit('esc'));
  try { code = await run(o, t.emit, t.keys); }
  catch (e) { crashed(e); t.emit({ event: 'result', ok: false, code: EXIT.failed, message: e.message }); }
  await t.close();
} else {
  const emit = plainReporter(o.mode, o.verbose);
  try { code = await run(o, emit, null); }
  catch (e) { crashed(e); emit({ event: 'result', ok: false, code: EXIT.failed, message: e.message }); }
}
if (o.cmd === 'try' && code === EXIT.installed) {
  process.removeAllListeners('SIGINT'); // Ctrl+C stops the app now
  const target = chooseApp(findRoot(o.repo, true).root, o);
  const r = await start(target, { json: o.mode === 'json', window: !!o.window && canWindow(target) && !!appBrowser() });
  if (typeof r === 'string') console.error(r);
  code = r ? EXIT.failed : 0;
}
process.exit(code);
