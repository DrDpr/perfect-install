// Uninstalling, and keeping an app out of folders people clean. Everything happens in temp folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { temporary, cantKeep } from '../lib/keep.mjs';
import { menuItems } from '../lib/menu.mjs';

const PFI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pfi.mjs');
const made = [];
process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use */ } });
const put = (root, files) => { for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), typeof t === 'string' ? t : JSON.stringify(t)); } };
function repo(files, more = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi un ')), root = path.join(d, 'my repo'); made.push(d); put(root, files);
  const env = { ...process.env, PFI_NO_PING: '1', PFI_NO_OPEN: '1', PFI_HOME: path.join(d, 'home'), PFI_START_DIR: path.join(d, 'start'), PFI_APPS_DIR: path.join(d, 'Apps'), PFI_INSTALL_DIR: path.join(d, 'programs'), ...more };
  const at = (dir, ...a) => spawnSync('node', [PFI, '--repo', dir, ...a], { encoding: 'utf8', env });
  return { d, root, env, at, pfi: (...a) => at(root, ...a), lnk: path.join(d, 'start', 'perfect-install', 'shop.lnk') };
}
const SHOP = { 'package.json': { name: 'shop', scripts: { start: 'node s.js' } }, 's.js': "require('http').createServer((q,s)=>s.end('hi')).listen(0,'127.0.0.1',function(){console.log('http://127.0.0.1:'+this.address().port+' up')})" };

test('uninstall removes the entry, keeps the folder, and is fine with nothing to remove', () => {
  const r = repo(SHOP);
  assert.equal(r.pfi('--here', '--yes').status, 0); assert.ok(fs.existsSync(r.lnk));
  const u = r.pfi('uninstall'); assert.equal(u.status, 0, u.stderr); assert.match(u.stdout, /shop is uninstalled\. This folder is still here/);
  assert.ok(!fs.existsSync(path.dirname(r.lnk)), 'its empty Start menu folder goes too'); assert.ok(fs.existsSync(path.join(r.root, 's.js')));
  const again = r.pfi('uninstall', '--json'); assert.equal(again.status, 0); assert.match(JSON.parse(again.stdout).message, /nothing to remove/);
});
test("uninstall leaves another repo's app with the same name alone", () => {
  const r = repo(SHOP), other = path.join(r.d, 'other'); put(other, SHOP);
  assert.equal(r.pfi('--here', '--yes').status, 0);
  const u = r.at(other, 'uninstall'); assert.equal(u.status, 7); assert.match(u.stderr, /installed from .*my repo, not from here/); assert.ok(fs.existsSync(r.lnk));
});
test('uninstall never touches an open app', async () => {
  const r = repo(SHOP); assert.equal(r.pfi('--here', '--yes').status, 0);
  const p = spawn('node', [PFI, 'run', '--repo', r.root], { env: r.env });
  try {
    await new Promise((ok) => p.stdout.on('data', (x) => /Opening/.test(x) && ok()));
    const u = r.pfi('uninstall'); assert.equal(u.status, 10, u.stdout); assert.ok(fs.existsSync(r.lnk));
  } finally { spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F']); }
});
const TAURI = (name) => ({ 'package.json': { scripts: { tauri: 'tauri' } }, 'src-tauri/Cargo.toml': '[package]\nname = "pfi-fake-none"\n', 'src-tauri/tauri.conf.json': { productName: name, version: '1.0.0' } });
function installed(name, cmd) {
  const r = repo(TAURI(name), { PFI_BUILD_CMD: 'node mk.js', PFI_PACKAGES_CMD: 'echo ok', PFI_INSTALL_CMD: 'node mk.js in' });
  const dir = path.join(r.d, 'programs', name); put(r.root, { 'mk.js': `const fs=require('fs');const d=process.argv[2]?${JSON.stringify(dir)}:'src-tauri/target/release/bundle/nsis';fs.mkdirSync(d,{recursive:true});for(const f of process.argv[2]?['pfi-fake-none.exe','uninstall.exe']:['a-setup.exe'])fs.writeFileSync(d+'/'+f,'x')` });
  r.env.PFI_INSTALL_CMD = `node "${path.join(r.root, 'mk.js')}" in`; if (cmd) r.env.PFI_UNINSTALL_CMD = cmd(dir);
  return { ...r, exe: path.join(dir, 'pfi-fake-none.exe') };
}
const RM = (dir) => `node -e "require('fs').rmSync(process.argv[1])" "${path.join(dir, 'pfi-fake-none.exe')}"`;
test("a desktop app goes through its own uninstaller, and only from a repo that was allowed", () => {
  const r = installed('Fake Un', RM);
  put(path.dirname(r.exe), { 'pfi-fake-none.exe': 'x', 'uninstall.exe': 'x' });
  assert.match(r.pfi('uninstall').stdout, /nothing to remove/); assert.ok(fs.existsSync(r.exe), 'a repo nobody allowed removes nothing');
  const i = r.pfi('--here', '--yes'); assert.equal(i.status, 0, i.stdout + i.stderr);
  const u = r.pfi('uninstall'); assert.equal(u.status, 0, u.stderr); assert.match(u.stdout, /app's data are still here/); assert.ok(!fs.existsSync(r.exe));
});
test('an uninstaller that fails is reported', () => {
  const r = installed('Fake Un', () => 'exit 1'); assert.equal(r.pfi('--here', '--yes').status, 0);
  const u = r.pfi('uninstall'); assert.equal(u.status, 7); assert.match(u.stderr, /didn't finish/); assert.ok(fs.existsSync(r.exe));
});
test("an app name that is really a path isn't followed", () => {
  const r = installed('Fake Un', RM); assert.equal(r.pfi('--here', '--yes').status, 0);
  put(r.root, { 'src-tauri/tauri.conf.json': { productName: '..\\programs\\Fake Un', version: '1' } });
  const u = r.pfi('uninstall'); assert.equal(u.status, 7); assert.match(u.stderr, /isn't one pfi can uninstall safely/); assert.ok(fs.existsSync(r.exe));
});

test('temporary folders are recognized, ordinary ones are not', () => {
  assert.match(temporary('C:\\Users\\x\\Downloads\\app-main'), /Downloads/); assert.match(temporary('D:\\downloads\\a\\b'), /Downloads/);
  assert.match(temporary(path.join(os.tmpdir(), 'x')), /temporary/); assert.equal(temporary('C:\\code\\my-downloads-app'), null);
});
test('--keep installs from a copy that works without the original', () => {
  const r = repo({ ...SHOP, '.env': 'A=1', 'node_modules/big/x.js': '1', '.venv/pyvenv.cfg': '1' });
  assert.match(r.pfi('plan', '--here').stdout, /in a temporary folder.*--keep/);
  const i = r.pfi('--here', '--yes', '--keep'); assert.equal(i.status, 0, i.stdout + i.stderr);
  const to = path.join(r.d, 'Apps', 'my repo');
  assert.ok(fs.existsSync(path.join(to, '.env')) && fs.existsSync(path.join(r.root, 's.js')));
  assert.ok(!fs.existsSync(path.join(to, 'node_modules')) && !fs.existsSync(path.join(to, '.venv')));
  assert.deepEqual(fs.readdirSync(path.join(r.d, 'Apps')), ['my repo'], 'no half copies left');
  assert.match(r.pfi('uninstall').stderr, /installed from .*Apps/);
  const twice = r.pfi('--here', '--yes', '--keep'); assert.equal(twice.status, 2); assert.match(twice.stderr, /already a folder/);
  assert.equal(r.at(to, 'uninstall').status, 0);
});
test('installing from a temporary folder says so', () => {
  const out = repo(SHOP).pfi('--here', '--yes').stdout;
  assert.match(out, /in a temporary folder, so don't delete that folder.*--keep/);
  assert.doesNotMatch(out, /fatal/, 'a folder without Git shows no Git error');
});
test("a worktree isn't copied, and --keep needs an install", () => {
  const r = repo({ ...SHOP, '.git': 'gitdir: x' }); assert.match(cantKeep(r.root), /worktree/);
  assert.equal(repo(SHOP).pfi('try', '--keep').status, 2);
});
test('opening an app whose folder is gone says what happened', () => {
  const r = repo(SHOP); const x = r.at(path.join(r.d, 'gone'), 'run'); assert.equal(x.status, 3); assert.match(x.stderr, /is gone.*\n.*install the app again/);
});
test('the menu offers uninstall only when installed', () => {
  const s = { git: false, main: {} }, ids = (installed) => menuItems(s, { ready: true, kind: 'server', runs: true, installed }).map((i) => i.id);
  assert.ok(ids(true).includes('uninstall') && !ids(false).includes('uninstall'));
});
