import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { EXIT } from './codes.mjs';
import { git, findRoot, ago, hhmm, dayLabel } from './app.mjs';
import { chooseApp } from './choose.mjs';
import { tool } from './tools.mjs';
import { isAllowed, allow } from './trust.mjs';
import { buildCommand, allowKey, followScripts, missingTools, clean } from './plan.mjs';
import { ping } from './ping.mjs';
import { temporary } from './keep.mjs';
import { recordInstall, installedElsewhere } from './history.mjs';
import { canWindow, wantsWindow } from './window.mjs';
import { PNPM_ENV, skippedScripts } from './packages.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// One log for each folder, so two installs at once don't write over each other.
export const logFor = (dir) => path.join(os.tmpdir(), `perfect-install-${path.basename(dir).replace(/[^\w.-]/g, '-')}-${createHash('sha256').update(path.resolve(dir).toLowerCase()).digest('hex').slice(0, 6)}.log`);

function build(appDir, cmd, emit, more, log) {
  const out = fs.createWriteStream(log, { flags: more ? 'a' : 'w' });
  const tail = [];
  const child = spawn(cmd, { cwd: appDir, shell: true, windowsHide: true, env: { ...PNPM_ENV, ...process.env, RUST_MIN_STACK: '67108864' } });
  let buf = '';
  const feed = (d) => {
    out.write(d); buf += d.toString();
    const parts = buf.split(/\r?\n/); buf = parts.pop();
    for (const line of parts.filter((l) => l.trim())) { tail.push(line); if (tail.length > 15) tail.shift(); emit({ event: 'log', line }); }
  };
  child.stdout.on('data', feed); child.stderr.on('data', feed);
  const done = new Promise((res) => child.on('close', (code) => { out.end(); res({ code: code ?? 1, tail }); }));
  return { done, kill: () => spawnSync(tool('taskkill'), ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }) };
}

// keys: an EventEmitter with 'enter' / 'esc' (terminal display only), or null.
export async function run(o, emit, keys) {
  let stop = false, recheck = false;
  keys?.on('esc', () => { stop = true; });
  keys?.on('enter', () => { recheck = true; });
  const step = (s, status, detail, extra) => emit({ event: 'step', step: s, status, detail, ...extra });
  let known = null; // the repo and app, once pfi can tell what it is
  const end = (ok, code, message, extra) => { if (known && !o.status && o.cmd !== 'try') recordInstall(known.root, known.target, { code, message, log: extra?.log, build: o.build }); emit({ event: 'result', ok, code, message, ...extra }); return code; };
  // The display's header needs a name from the first screen, before anything is built.
  const failEnd = (s, code, message, extra) => { step(s, 'fail', message, s === 'locate' ? { name: path.basename(path.resolve(o.repo)) } : undefined); return end(false, code, message, extra); };

  // Every way an install can fail ends in one of these, naming the app. Stopping it yourself doesn't.
  let name = path.basename(path.resolve(o.repo));
  const failPing = (m, exe, log) => ping(o.ping, o.cmd === 'try' ? `${name} couldn't start` : `${name} wasn't installed`, m, { bad: true, exe, log });

  const place = findRoot(o.repo, o.here);
  const { root, branch } = place;
  // Status only looks, so it can describe whatever is checked out.
  if (place.error && !o.status) {
    failPing(place.error);
    return failEnd('locate', EXIT.mainNotReady, place.error);
  }
  let target = chooseApp(root, o);
  const cantInstall = () => {
    failPing(target.error);
    return failEnd('locate', target.code, target.error);
  };
  if (target.error) return cantInstall();
  known = { root, target };
  let { recipe, ctx, cfg } = target;
  step('locate', 'ok', `${root} (${recipe.id})`, { name: recipe.meta(ctx).name });
  name = recipe.meta(ctx).name;
  // Empty for a downloaded ZIP, which has no Git history.
  const getCommit = () => { const g = git(root, ['log', '-1', '--format=%h %s']); return (g.ok && g.out[0]) || ''; };

  if (o.status) {
    const m = recipe.meta(ctx); const s = recipe.leavesFile ? recipe.artifact(ctx) : null;
    emit({ event: 'app', ...m, recipe: recipe.id, root, commit: getCommit(), built: s?.mtime, builtAgo: s ? ago(s.mtime) : null, running: recipe.isRunning(m, ctx), installed: fs.existsSync(m.exe) });
    return end(true, EXIT.installed, 'nothing was changed');
  }

  const tryOnly = o.cmd === 'try';
  if (tryOnly && !recipe.start) { const m = 'This kind of app has to be installed before it can run.'; return failEnd('locate', EXIT.usage, m); }

  if (o.build) {
    if (o.here) step('pull', 'skip', 'using this checkout as it is');
    else {
      step('pull', 'start', branch);
      const remote = `origin/${branch}`;
      if (!branch) step('pull', 'skip', 'not a Git checkout; building what is here');
      else if (!git(root, ['fetch', '-q', 'origin', branch], 60000).ok) step('pull', 'skip', "couldn't reach the remote; building what is here");
      else if (!git(root, ['merge', '-q', '--ff-only', remote]).ok) {
        const blocked = git(root, ['merge-base', '--is-ancestor', 'HEAD', remote]).ok;
        const m = blocked ? `Edits in ${root} are in the way of updating ${branch}. Commit or move them, then run this again.`
          : `Local ${branch} and ${remote} have diverged in ${root}. Merge or rebase, then run this again.`;
        failPing(m); return failEnd('pull', EXIT.mainNotReady, m);
      } else step('pull', 'ok', getCommit());
    }
  } else step('pull', 'skip', '--no-build');

  // The pull may have changed what the repo is or how it builds, so look again before running anything.
  target = chooseApp(root, o);
  if (target.error) return cantInstall();
  known = { root, target };
  ({ recipe, ctx, cfg } = target);

  if (o.window && !canWindow(target)) { const m = `${recipe.meta(ctx).name} doesn't open in a browser, so --window doesn't apply to it.`; return failEnd('locate', EXIT.usage, m); }

  // Never replace an app from another repo without being told to. In a terminal this was asked already.
  const other = tryOnly || o.replace ? null : installedElsewhere(target, root);
  if (other) {
    const m = `${recipe.meta(ctx).name} is already installed from ${other}. Installing from ${root} would replace it. To do that, run again with --replace.`;
    failPing(m); return failEnd('locate', EXIT.elsewhere, m);
  }

  // Say what's missing now, not after a long build.
  if (o.build && !process.env.PFI_BUILD_CMD) {
    const missing = missingTools(target).concat(recipe.blocked?.() || []);
    if (missing.length) { const m = missing.join(' '); failPing(m); return failEnd('build', EXIT.missing, m); }
  }

  // Installing and starting run the repo's code as much as building does, so --no-build asks too.
  const { command, from } = buildCommand(target);
  const key = allowKey(target);
  const packs = o.build ? recipe.packages(ctx) : null;
  const allowed = isAllowed(root, key);
  if (allowed !== 'yes' && !o.yes) {
    const why = allowed === 'changed' ? 'The commands changed since you allowed this repo.' : "You haven't allowed this repo to build yet.";
    ping(o.ping, `${name} needs your OK`, o.interactive ? 'pfi is waiting for you to allow this repo.' : 'This repo has to be allowed before pfi builds it. Nothing was run.');
    if (!o.interactive) {
      const m = `${why} Building runs its code. Check it with "pfi plan", then run again with --yes to allow it.`;
      return failEnd('allow', EXIT.notAllowed, m);
    }
    recheck = false;
    const start = recipe.start?.(ctx);
    step('allow', 'wait', why, { hint: 'Enter allows this repo from now on \u00B7 Esc stops', lines: [
      'This runs code from the repo. Only continue if you trust it.',
      packs && `Packages: ${packs.command}`,
      command && `Build: ${command}  (from ${from})`,
      ...(command ? followScripts(ctx.appDir, command, recipe.alsoRuns?.(ctx)).map((x) => `Then: ${x.command}  (${x.from})`) : []),
      ...(recipe.installs(ctx).sets_off || []).map((x) => `Install runs: ${x.command}  (${x.from})`),
      start && `Start: ${start}`].filter(Boolean).map(clean) });
    while (!recheck && !stop) await sleep(100);
    if (stop) { const m = 'Stopped; nothing from this repo was run.'; step('allow', 'fail', m); return end(false, EXIT.stopped, m); }
  }
  if (allowed !== 'yes') { allow(root, key); step('allow', 'ok', 'allowed from now on'); }

  // Runs one command with its output in the log. Resolves with an exit code when the install must end, else null.
  const work = async (s, cwd, cmd, more, ok) => {
    const started = Date.now();
    step(s, 'start', cmd);
    const LOG = logFor(root);
    const b = build(cwd, cmd, emit, more, LOG);
    const onStop = () => { stop = true; b.kill(); };
    process.once('SIGINT', onStop); keys?.on('esc', onStop);
    const r = await b.done;
    process.off('SIGINT', onStop); keys?.off('esc', onStop);
    if (stop) { const m = 'Stopped; nothing was installed.'; step(s, 'fail', m); return end(false, EXIT.stopped, m); }
    // Some builds make a good installer and still end in an error.
    let fine = false; try { fine = s === 'build' && r.code !== 0 && !!recipe.finished?.(fs.readFileSync(LOG, 'utf8')); } catch { /* treat it as failed */ }
    if ((r.code !== 0 && !fine) || !ok(started)) {
      let advice = null; try { const text = fs.readFileSync(LOG, 'utf8'); advice = recipe.advice?.(ctx, text) || skippedScripts(text); } catch { /* the log is still there to read */ }
      const m = `${s === 'packages' ? "The packages couldn't be installed" : 'The build failed'}; nothing was installed.${advice ? ` ${advice}` : ''} Full log: ${LOG}`;
      failPing(s === 'packages' ? "The packages it needs couldn't be installed." : 'The build failed.', null, LOG); step(s, 'fail', 'failed', { tail: r.tail, log: LOG });
      return end(false, EXIT.buildFailed, m, { tail: r.tail, log: LOG });
    }
    step(s, 'ok', `${Math.round((Date.now() - started) / 1000)}s`);
    return null;
  };

  // The gate: never install over a running app, never kill it. Resolves with an exit code to end on, else null.
  async function gate() {
    const meta = recipe.meta(ctx);
    const limit = o.interactive ? Infinity : (o.wait ?? 0);
    const t0 = Date.now();
    step('wait', 'wait', `${meta.name} is open. Close it to continue.`, { limit: Number.isFinite(limit) ? limit : null });
    if (limit === 0) {
      const m = `${meta.name} is open; nothing was installed. Close it and run again, or pass --wait.`;
      failPing(`${meta.name} is open. Close it, then install again.`, meta.exe);
      return failEnd('wait', EXIT.appRunning, m);
    }
    ping(o.ping, `${meta.name} is ready to install`, `Close ${meta.name} and it installs by itself.`, { exe: meta.exe });
    while (recipe.isRunning(meta, ctx)) {
      if (stop) { const m = 'Stopped; nothing was installed.'; step('wait', 'fail', m); return end(false, EXIT.stopped, m); }
      if ((Date.now() - t0) / 1000 >= limit) {
        const m = `${meta.name} was still open after ${limit}s; nothing was installed.`;
        failPing(m, meta.exe); return failEnd('wait', EXIT.appRunning, m);
      }
      recheck = false; await sleep(250);
    }
    step('wait', 'ok', 'was open, now closed'); await sleep(800);
    return null;
  }

  // Changing packages under an open server would break it, so those wait here, before anything is touched.
  const early = o.build && recipe.start && recipe.isRunning(recipe.meta(ctx), ctx);
  if (early && tryOnly) return failEnd('wait', EXIT.appRunning, `${recipe.meta(ctx).name} is already open.`);
  if (early) { const e = await gate(); if (e !== null) return e; }
  if (packs) {
    const e = await work('packages', packs.cwd, process.env.PFI_PACKAGES_CMD || packs.command, false, () => true);
    if (e !== null) return e;
    recipe.packagesDone?.(ctx);
  }
  if (o.build && command) {
    const e = await work('build', ctx.appDir, process.env.PFI_BUILD_CMD || command, !!packs, (t0) => !!recipe.artifact(ctx, t0));
    if (e !== null) return e;
  } else step('build', 'skip', o.build ? 'nothing to build' : 'installing the last build');

  const meta = recipe.meta(ctx);
  const setup = recipe.artifact(ctx);
  if (!setup) { const m = o.build ? 'The build left nothing pfi knows how to open. Set "start" in .perfect-install.json to the command that starts the app.' : 'There is no build to install yet. Run again without --no-build.'; failPing(m); return failEnd('install', EXIT.noInstaller, m); }
  const built = setup.mtime;
  const info = { event: 'app', ...meta, recipe: recipe.id, root, commit: getCommit(), ...(recipe.leavesFile ? { built, builtAt: `${hhmm(built)} ${dayLabel(built)}`, builtAgo: ago(built) } : {}) };
  if (recipe.leavesFile && fs.existsSync(meta.exe)) {
    const was = fs.statSync(meta.exe).mtimeMs;
    info.replaces = Math.abs(was - built) < 120000 ? 'the same build, reinstalling' : `the ${hhmm(was)}, ${dayLabel(was)} build`;
  }
  emit(info);

  if (tryOnly) {
    step('wait', 'skip', 'nothing to replace'); step('install', 'skip', 'only running it');
    return end(true, EXIT.installed, `${meta.name} is ready. Starting it.`);
  }

  if (recipe.isRunning(meta, ctx)) {
    const e = await gate(); if (e !== null) return e;
  } else if (o.confirm) {
    step('wait', 'wait', 'Press Enter to install.', { confirm: true });
    recheck = false;
    while (!recheck && !stop) await sleep(100);
    if (stop) { const m = 'Stopped; nothing was installed.'; step('wait', 'fail', m); return end(false, EXIT.stopped, m); }
    step('wait', 'ok', 'confirmed');
  } else step('wait', 'skip', 'app is closed');

  step('install', 'start', setup.file);
  if (recipe.isRunning(meta, ctx)) { // opened again during the last second: still never over it
    const m = `${meta.name} was opened again; nothing was installed.`;
    failPing(m, meta.exe); return failEnd('install', EXIT.appRunning, m);
  }
  ctx.window = wantsWindow(o, target);
  await recipe.place(ctx, setup);
  if (!recipe.verify(meta, setup, ctx)) {
    const m = recipe.failed ? recipe.failed(ctx) : recipe.start ? "The Start menu entry couldn't be made." : "The installer ran, but the app didn't change. Try running the installer by hand.";
    failPing(m, meta.exe); return failEnd('install', EXIT.notTaken, m);
  }
  step('install', 'ok', meta.exe);
  const open = (typeof recipe.done === 'function' ? recipe.done(ctx) : recipe.done) || 'Open it from the Start menu.';
  const what = [meta.name, meta.version].filter(Boolean).join(' ');
  // In a terminal this was asked before the install.
  const temp = recipe.fromRepo && !o.interactive && temporary(root);
  const msg = `${what} is installed${recipe.leavesFile ? ` (built ${hhmm(built)})` : ''}. ${open}${temp ? ` It runs from ${root}, which is in ${temp}, so don't delete that folder. To copy it somewhere permanent, install with --keep.` : ''}`;
  ping(o.ping, `${meta.name} installed`, `${meta.version ? `Version ${meta.version}. ` : ''}${open}`, { exe: recipe.shows?.(ctx) || meta.exe });
  return end(true, EXIT.installed, msg);
}
