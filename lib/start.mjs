import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { tool } from './tools.mjs';
import { PNPM_ENV } from './packages.mjs';
import { markRunning, isMarkedRunning } from './running.mjs';

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', wasm: 'application/wasm', mp4: 'video/mp4', mp3: 'audio/mpeg', txt: 'text/plain; charset=utf-8' };
const URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?[^\s"'<>)\]]*/;

export function openUrl(url) {
  if (!process.env.PFI_NO_OPEN) spawn(tool('rundll32'), ['url.dll,FileProtocolHandler', url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

function open(url, json) {
  console.log(json ? JSON.stringify({ event: 'open', url }) : `\nOpening ${url}\nClose this window to stop the app.\n`);
  openUrl(url);
}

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
  // The same address each time, so the browser keeps the page's saved data.
  const port = 20000 + (createHash('sha256').update(path.resolve(appDir).toLowerCase()).digest().readUInt16BE(0) % 20000);
  return new Promise((ok, no) => {
    server.once('error', (e) => (e.code === 'EADDRINUSE' || e.code === 'EACCES' ? server.once('error', no).listen(0, '127.0.0.1') : no(e)));
    server.on('listening', () => ok({ server, url: `http://127.0.0.1:${server.address().port}/` }));
    server.listen(port, '127.0.0.1');
  });
}

// "pfi run": start the app, and open the first local address it prints.
export async function start({ recipe, ctx }, { json } = {}) {
  const say = json ? console.error : console.log;
  if (isMarkedRunning(ctx.appDir)) { say(`${ctx.name} is already open in another window.`); return 0; }
  markRunning(ctx.appDir);
  process.title = ctx.name;
  const pages = recipe.serves?.(ctx);
  if (pages) { const { url } = await serveFolder(pages, ctx.appDir); open(url, json); return new Promise(() => {}); }
  say(`${ctx.name}: ${ctx.start}`);
  const child = spawn(ctx.start, { cwd: ctx.appDir, shell: true, stdio: ['inherit', 'pipe', 'pipe'], env: { ...PNPM_ENV, ...process.env, PYTHONUNBUFFERED: '1' } });
  let seen = '', opened = false;
  const watch = (to) => (d) => {
    to.write(d);
    if (opened) return;
    seen = (seen + d).slice(-4000);
    const m = seen.replace(/\x1b\[[0-9;]*m/g, '').match(new RegExp(`${URL_RE.source}(?=\\s)`));
    if (m) { opened = true; open(m[0].replace('0.0.0.0', 'localhost').replace('[::]', 'localhost'), json); }
  };
  child.stdout.on('data', watch(json ? process.stderr : process.stdout)); child.stderr.on('data', watch(process.stderr));
  return new Promise((res) => { child.on('error', () => res(1)); child.on('close', (c) => res(c ?? 1)); });
}
