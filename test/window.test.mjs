// Web apps in their own window. A small script stands in for the browser, so no window opens.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { shortcutWindow } from '../lib/shortcut.mjs';
import { menuItems } from '../lib/menu.mjs';
import web from '../lib/recipes/node-web.mjs';

const PFI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pfi.mjs');
const made = [];
process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use */ } });
const until = async (f, what) => { for (let i = 0; i < 150; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`waited for ${what}`); };
const answers = (url) => new Promise((ok) => http.get(url, (r) => { r.resume(); ok(true); }).on('error', () => ok(false)));
// The server starts another process, as npm and dev servers do.
const PAGE = "require('http').createServer((q,s)=>s.end('hi')).listen(0,'127.0.0.1',function(){console.log('http://127.0.0.1:'+this.address().port+'/ ready '+process.env.BROWSER)})";
function app(server = PAGE, extra = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi win ')), root = path.join(d, 'my repo'); made.push(d); fs.mkdirSync(root);
  const files = { 'package.json': JSON.stringify({ name: 'shop', scripts: { start: 'node server.js' } }), 'server.js': server, ...extra }; for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(root, f), t);
  // Stays open until the file "close" appears.
  fs.writeFileSync(path.join(d, 'browser.mjs'), `import fs from 'node:fs'; fs.appendFileSync(${JSON.stringify(path.join(d, 'opened.txt'))}, process.argv.slice(2).join('|') + '\\n'); setInterval(() => { if (fs.existsSync(${JSON.stringify(path.join(d, 'close'))})) process.exit(0); }, 50); setTimeout(() => process.exit(0), 60000);`);
  const env = { ...process.env, PFI_NO_OPEN: '1', PFI_PING_FILE: path.join(d, 'pings.txt'), PFI_HOME: path.join(d, 'home'), PFI_START_DIR: path.join(d, 'start'), PFI_WINDOW_SCRIPT: path.join(d, 'browser.mjs') };
  const read = (f) => { try { return fs.readFileSync(path.join(d, f), 'utf8'); } catch { return ''; } };
  return { d, root, env, read, lnk: path.join(d, 'start', 'perfect-install', 'shop.lnk'), pfi: (...a) => spawnSync('node', [PFI, '--repo', root, ...a], { encoding: 'utf8', env }), close: () => fs.writeFileSync(path.join(d, 'close'), '') };
}

test('the choice is kept by later installs, until it is changed', () => {
  const a = app(); assert.equal(a.pfi('--here', '--yes').status, 0); assert.equal(shortcutWindow(a.lnk), false);
  assert.match(a.pfi('plan', '--here', '--window').stdout, /opening in its own window/);
  assert.match(a.pfi('--here', '--window').stdout, /opens in its own window/); assert.equal(shortcutWindow(a.lnk), true);
  a.pfi('--here'); assert.equal(shortcutWindow(a.lnk), true); a.pfi('--here', '--browser'); assert.equal(shortcutWindow(a.lnk), false);
  const b = app(PAGE, { '.perfect-install.json': '{"window":true}' }); b.pfi('--here', '--yes'); assert.equal(shortcutWindow(b.lnk), true); assert.equal(b.pfi('uninstall').status, 0); assert.ok(!fs.existsSync(b.lnk));
  const items = (window) => menuItems({ git: false, main: {} }, { ready: true, kind: 'server', window }).map((i) => i.id); assert.ok(items(false).includes('window')); assert.ok(!items(null).includes('window'));
});
test('runs without a terminal window, and closing the window stops the server', async () => {
  const a = app(); assert.equal(a.pfi('--here', '--yes', '--window').status, 0);
  const t = Date.now(); assert.equal(a.pfi('run', '--window').status, 0); assert.ok(Date.now() - t < 8000, 'hands over at once');
  const line = await until(() => a.read('opened.txt').trim(), 'the window'); const url = line.match(/--app=([^|]+)/)[1]; assert.match(line, /--user-data-dir=.*home.windows/);
  assert.ok(await answers(url)); assert.equal(a.pfi('--here').status, 10, 'counts as open');
  // Opened again: the same address, and no second server.
  const again = spawn('node', [PFI, 'run', '--window', '--repo', a.root], { env: a.env }); await until(() => a.read('opened.txt').trim().split('\n').length === 2, 'the second window'); again.kill(); assert.equal(a.read('opened.txt').split(url).length, 3);
  a.close(); await until(async () => !(await answers(url)), 'the server to stop'); await until(() => fs.readdirSync(path.join(a.d, 'home', 'running')).length === 0, 'the note to go');
  const [w] = fs.readdirSync(path.join(a.d, 'home', 'windows')); assert.match(a.read(`home/windows/${w}/app.log`), /ready none/, 'the log has what the server printed'); assert.equal(a.read('pings.txt').split('\n').filter((l) => /couldn't start/.test(l)).length, 0);
});
test('with no terminal window, problems arrive as a notification', async () => {
  const bad = app("require('http').createServer(); console.error('no database'); process.exit(3)"); bad.pfi('--here', '--yes', '--window'); bad.pfi('run', '--window');
  const p = await until(() => bad.read('pings.txt').split('\n').find((l) => /couldn't start/.test(l)), 'a notification'); assert.match(p, /stopped with an error \(3\)/); assert.match(fs.readFileSync(JSON.parse(p).log, 'utf8'), /no database/);
  const mute = app("require('http').createServer(); setInterval(()=>{},1000)"); mute.env.PFI_OPEN_WAIT = '1500'; mute.pfi('--here', '--yes', '--window'); mute.pfi('run', '--window');
  assert.match(await until(() => mute.read('pings.txt').split('\n').find((l) => /couldn't start/.test(l)), 'a notification'), /didn't say which address/); await until(() => fs.readdirSync(path.join(mute.d, 'home', 'running')).length === 0, 'it to stop');
});
test('Vite apps get a port of their own, unless they set one', () => {
  const cmd = (scripts, files = {}, kind = 'site') => { const { root } = app('', { 'package.json': JSON.stringify({ name: 'v', scripts, devDependencies: { vite: '6' } }), ...files }); return web.resolve(root, { path: '.', kind }, root, {}).withPort?.(25000) ?? null; };
  assert.equal(cmd({ preview: 'vite preview' }), 'npm.cmd run preview -- --port 25000'); assert.equal(cmd({ preview: 'npm run build && vite preview --open' }), 'npm.cmd run preview -- --port 25000');
  assert.equal(cmd({ preview: 'vite preview' }, { 'pnpm-lock.yaml': '' }), 'pnpm.cmd run preview --port 25000'); assert.match(cmd({}), /vite preview --port 25000$/);
  assert.equal(cmd({ preview: 'vite preview --port 80' }), null); assert.equal(cmd({ preview: 'node serve.js' }), null);
  assert.equal(cmd({ preview: 'vite preview' }, { 'vite.config.ts': 'export default { preview: { port: 5320, strictPort: true } }' }), null);
  assert.match(cmd({ preview: 'vite preview' }, { 'vite.config.ts': 'export default { server: { port: 5321 } }' }), /25000/, "the dev server's port isn't the preview's");
  assert.equal(cmd({ dev: 'vite' }, { 'vite.config.js': 'export default { server: { port: 5321 } }' }, 'server'), null);
});
test('--window is refused for an app with no page', () => {
  const a = app('', { 'package.json': '{"name":"shop","bin":"server.js"}' }); const r = a.pfi('--here', '--yes', '--window'); assert.equal(r.status, 2, r.stdout); assert.match(r.stdout, /doesn't open in a browser/);
});
