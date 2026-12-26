// Start menu icons. Everything happens in temp folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findIcon } from '../lib/icon.mjs';
import { ownIcon } from '../lib/ping.mjs';

const PFI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pfi.mjs');
const made = [];
process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use */ } });
const put = (root, files) => { for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), t); } };
function repo(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi icon ')), root = path.join(d, 'shop'); made.push(d); put(root, files);
  const env = { ...process.env, PFI_NO_PING: '1', PFI_NO_OPEN: '1', PFI_HOME: path.join(d, 'home'), PFI_START_DIR: path.join(d, 'start') };
  const lnk = path.join(d, 'start', 'perfect-install', 'shop.lnk'), icons = path.join(d, 'home', 'icons');
  return { d, root, lnk, pfi: (...a) => spawnSync('node', [PFI, '--repo', root, ...a], { encoding: 'utf8', env }), icons: () => (fs.existsSync(icons) ? fs.readdirSync(icons).map((f) => path.join(icons, f)) : []),
    icon: () => spawnSync('powershell', ['-NoProfile', '-Command', '(New-Object -ComObject WScript.Shell).CreateShortcut($env:L).IconLocation'], { encoding: 'utf8', env: { ...process.env, L: lnk } }).stdout.trim() };
}
const SHOP = { 'package.json': '{"name":"shop","scripts":{"start":"node s.js"}}', 's.js': "require('http').createServer().listen(0)" };
const svg = (color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="${color}"/></svg>`;
// A one-color PNG, w by h.
function png(w, h, rgba) {
  const part = (t, b) => { const x = Buffer.concat([Buffer.from(t), b]), o = Buffer.alloc(8); o.writeUInt32BE(b.length); o.writeUInt32BE(crc(x), 4); return Buffer.concat([o.subarray(0, 4), x, o.subarray(4)]); };
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  const rows = Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), ...Array.from({ length: w }, () => Buffer.from(rgba))])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', zlib.deflateSync(rows)), part('IEND', Buffer.alloc(0))]);
}
// What Windows sees: the color in the middle and in the corner of the icon at 32 pixels, as "r,g,b,a".
const seen = (file) => spawnSync('powershell', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Drawing; $b = (New-Object Drawing.Icon $env:F, 32, 32).ToBitmap(); foreach ($p in 16, 0) { $c = $b.GetPixel($p, $p); \"$($c.R),$($c.G),$($c.B),$($c.A)\" }"], { encoding: 'utf8', env: { ...process.env, F: file } }).stdout.trim().split(/\r?\n/);

test('finding the icon', () => {
  const find = (files) => { const { root } = repo(files); const f = findIcon(root, root); return f && path.relative(fs.realpathSync.native(root), f).replace(/\\/g, '/'); };
  const page = (links) => `<html><head>${links}</head></html>`;
  assert.equal(find(SHOP), null);
  assert.equal(find({ 'index.html': page('<link rel="icon" type="image/svg+xml" href="/logo.svg">'), 'public/logo.svg': 'x' }), 'public/logo.svg');
  assert.equal(find({ 'index.html': page("<link rel='icon' href='a.ico'><link sizes=180x180 href=./b.png?v=2 rel=apple-touch-icon>"), 'a.ico': 'x', 'b.png': 'x' }), 'b.png');
  assert.equal(find({ 'public/index.html': page('<link rel="shortcut icon" href="%PUBLIC_URL%/f.ico">'), 'public/f.ico': 'x' }), 'public/f.ico');
  assert.equal(find({ 'index.html': page('<!-- <link rel="icon" href="old.png"> --><link rel="mask-icon" href="m.svg"><link rel="icon" href="https://x.y/z.png">'), 'old.png': 'x', 'm.svg': 'x', 'static/favicon.ico': 'x' }), 'static/favicon.ico');
  assert.equal(find({ 'index.html': page('<link rel="icon" href="../../secret.png">') }), null);
  assert.equal(find({ 'src/app/icon.png': 'x' }), 'src/app/icon.png');
  const { root, d } = repo(SHOP); put(d, { 'secret.png': 'x' }); put(root, { 'index.html': page('<link rel="icon" href="../secret.png">') }); assert.equal(findIcon(root, root), null, 'never from outside the repo');
});
test("an SVG becomes the entry's icon, a new one replaces it, and uninstall removes it", () => {
  const r = repo({ ...SHOP, 'public/icon.svg': svg('#ff0000') }), go = () => { const i = r.pfi('--here', '--yes'); assert.equal(i.status, 0, i.stdout + i.stderr); assert.equal(r.icons().length, 1); assert.equal(r.icon().toLowerCase(), `${r.icons()[0]},0`.toLowerCase()); return r.icons()[0]; };
  const first = go(); assert.deepEqual(seen(first), ['255,0,0,255', '0,0,0,0']);
  assert.equal(fs.readFileSync(first).readUInt16LE(4), 6, 'every size');
  put(r.root, { 'public/icon.svg': svg('#0000ff') }); const second = go(); assert.notEqual(second, first); assert.deepEqual(seen(second), ['0,0,255,255', '0,0,0,0']);
  fs.rmSync(path.join(r.root, 'public'), { recursive: true }); assert.equal(r.pfi('--here', '--yes').status, 0); assert.equal(r.icon(), ',0', 'an app that drops its icon'); assert.deepEqual(r.icons(), []);
  put(r.root, { 'icon.svg': svg('#00ff00') }); go(); assert.equal(r.pfi('uninstall').status, 0); assert.deepEqual(r.icons(), []); assert.ok(!fs.existsSync(r.lnk));
});
test('a PNG keeps its shape, and an .ico is used as it is', () => {
  const r = repo({ ...SHOP, 'icon.png': png(80, 40, [0, 128, 255, 255]) }); assert.equal(r.pfi('--here', '--yes').status, 0);
  assert.deepEqual(seen(r.icons()[0]), ['0,128,255,255', '0,0,0,0']);
  const ico = fs.readFileSync(r.icons()[0]), s = repo({ ...SHOP, 'app.ico': ico }); assert.equal(s.pfi('--here', '--yes').status, 0);
  assert.ok(fs.readFileSync(s.icons()[0]).equals(ico)); assert.equal(seen(s.icons()[0])[0], '0,128,255,255');
});
test('a missing, broken or empty icon never stops an install', () => {
  for (const files of [{}, { 'icon.png': 'not a picture' }, { 'icon.svg': '<svg' }, { 'favicon.ico': 'not an icon, but long enough to look at' }, { 'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"/>' }]) {
    const r = repo({ ...SHOP, ...files }), i = r.pfi('--here', '--yes'); assert.equal(i.status, 0, i.stdout + i.stderr);
    assert.ok(fs.existsSync(r.lnk)); assert.equal(r.icon(), ',0', JSON.stringify(files)); assert.deepEqual(r.icons(), []);
  }
});
test("pfi's own icon is kept where a moved repo can't break it", () => {
  const { d } = repo({}), was = process.env.PFI_HOME; process.env.PFI_HOME = path.join(d, 'home');
  try {
    const mine = fs.readFileSync(path.join(path.dirname(PFI), '..', 'assets', 'icon.png'));
    assert.equal(ownIcon(), path.join(d, 'home', 'pfi.png')); assert.ok(fs.readFileSync(ownIcon()).equals(mine));
    fs.writeFileSync(ownIcon(), 'old'); assert.ok(fs.readFileSync(ownIcon()).equals(mine), 'a new version replaces it');
    process.env.PFI_HOME = path.join(PFI, 'x'); assert.equal(ownIcon(), '', 'a folder it cannot make is no reason to fail');
  } finally { if (was === undefined) delete process.env.PFI_HOME; else process.env.PFI_HOME = was; }
});
