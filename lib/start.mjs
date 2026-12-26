import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { tool } from './tools.mjs';
import { PNPM_ENV } from './packages.mjs';
import { markRunning, isMarkedRunning, markAddress, markedAddress } from './running.mjs';
import { openWindow } from './window.mjs';

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', wasm: 'application/wasm', mp4: 'video/mp4', mp3: 'audio/mpeg', txt: 'text/plain; charset=utf-8' };
const URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?[^\s"'<>)\]]*/;

export function openUrl(url) {
  if (!process.env.PFI_NO_OPEN) spawn(tool('rundll32'), ['url.dll,FileProtocolHandler', url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

function open(url, json) {
  console.log(json ? JSON.stringify({ event: 'open', url }) : `\nOpening ${url}\nClose this window to stop the app.\n`);
  openUrl(url);
}

// The same port each time, so the browser keeps the page's saved data: it belongs to the address.
const portFor = (appDir) => 20000 + (createHash('sha256').update(path.resolve(appDir).toLowerCase()).digest().readUInt16BE(0) % 20000);
// "localhost" can mean either address, so both have to be free. A PC without IPv6 has only the first.
const isFree = async (port) => {
  for (const host of ['127.0.0.1', '::1']) {
    const ok = await new Promise((res) => { const s = http.createServer(); s.once('error', (e) => res(e.code === 'EADDRNOTAVAIL' || e.code === 'EAFNOSUPPORT')); s.listen(port, host, () => s.close(() => res(true))); });
    if (!ok) return false;
  }
  return true;
};

// Serves one folder to this PC only.
export function serveFolder(dir, appDir) {
  const base = fs.realpathSync(dir);
  const server = http.createServer((req, res) => {
    // Only for pages opened from this PC, not a website pointing its own name here.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) { res.writeHead(403).end(); return; }
    let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    let f = path.join(base, p);
    try { if (fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); f = fs.realpathSync(f); } catch { res.writeHead(404).end('Not found'); return; }
    // Inside the folder, and no dotfiles such as .env or .git.
    const rel = path.relative(base, f);
    if (rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).some((x) => x.startsWith('.'))) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(f).on('error', () => res.destroy()).pipe(res);
  });
  const port = portFor(appDir);
  return new Promise((ok, no) => {
    server.once('error', (e) => (e.code === 'EADDRINUSE' || e.code === 'EACCES' ? server.once('error', no).listen(0, '127.0.0.1') : no(e)));
    server.on('listening', () => ok({ server, url: `http://127.0.0.1:${server.address().port}/` }));
    server.listen(port, '127.0.0.1');
  });
}

// "pfi run": start the app, and open the first local address it prints.
// window: show it in a window of its own, and stop the app when that closes. hidden: there is no terminal window.
// Resolves with an exit code, or with a sentence that says what went wrong.
export async function start({ recipe, ctx }, { json, window, hidden } = {}) {
  const say = json ? console.error : console.log;
  if (isMarkedRunning(ctx.appDir)) {
    const url = window && markedAddress(ctx.appDir);
    if (!url) { say(`${ctx.name} is already open in another window.`); return 0; }
    // The browser that has the window open takes this over, so it ends by itself.
    return new Promise((res) => openWindow(url, ctx.appDir).on('error', () => res(1)).on('close', () => res(0)));
  }
  markRunning(ctx.appDir);
  process.title = ctx.name;
  let finish; const finished = new Promise((res) => { finish = res; });
  let shown = null, child = null;
  const show = (url) => {
    markAddress(ctx.appDir, url);
    if (!window) return open(url, json);
    console.log(json ? JSON.stringify({ event: 'open', url }) : `\nOpening ${url}\nClose its window to stop the app.\n`);
    shown = openWindow(url, ctx.appDir).on('error', () => finish("The browser couldn't be started.")).on('close', () => finish(0));
  };
  const pages = recipe.serves?.(ctx);
  if (pages) show((await serveFolder(pages, ctx.appDir)).url);
  else {
    // Only for windows: in a browser, a new port would hide what's already saved there.
    const port = window && ctx.withPort ? portFor(ctx.appDir) : 0;
    const command = port && await isFree(port) ? ctx.withPort(port) : ctx.start;
    say(`${ctx.name}: ${command}`);
    // BROWSER=none: some dev servers open a browser tab of their own.
    child = spawn(command, { cwd: ctx.appDir, shell: true, windowsHide: !!hidden, stdio: [hidden ? 'ignore' : 'inherit', 'pipe', 'pipe'], env: { ...PNPM_ENV, ...process.env, PYTHONUNBUFFERED: '1', ...(window ? { BROWSER: 'none' } : {}) } });
    let seen = '', opened = false;
    const watch = (to) => (d) => {
      to.write(d);
      if (opened) return;
      seen = (seen + d).slice(-4000);
      const m = seen.replace(/\x1b\[[0-9;]*m/g, '').match(new RegExp(`${URL_RE.source}(?=\\s)`));
      if (m) { opened = true; show(m[0].replace('0.0.0.0', 'localhost').replace('[::]', 'localhost')); }
    };
    child.stdout.on('data', watch(json ? process.stderr : process.stdout)); child.stderr.on('data', watch(process.stderr));
    child.on('error', () => finish(1)); child.on('close', (c) => { child = null; finish(c ?? 1); });
    // Nothing would show that a hidden app is running, so it can't be left like that.
    if (hidden) setTimeout(() => { if (!opened) finish("It started, but didn't say which address it's on, so there was nothing to show. Install it again with --browser."); }, Number(process.env.PFI_OPEN_WAIT) || 90000).unref();
  }
  const code = await finished;
  if (window) {
    const end = (pid, ...how) => spawnSync(tool('taskkill'), ['/pid', String(pid), '/T', ...how], { windowsHide: true });
    // The server and whatever it started. The window, when the server stopped first, is asked to close.
    if (child) end(child.pid, '/F');
    if (shown && shown.exitCode === null) { end(shown.pid); await new Promise((r) => setTimeout(r, 1000)); }
  }
  return code;
}
