// Installing from a GitHub address. A local folder stands in for GitHub; everything else is temporary.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseAddress } from '../lib/download.mjs';

const PFI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pfi.mjs');
const made = [];
process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use */ } });
const git = (cwd, ...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
function world() {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pfi get '))); made.push(d);
  const hub = path.join(d, 'hub').replace(/\\/g, '/');
  const env = { ...process.env, PFI_NO_PING: '1', PFI_NO_OPEN: '1', PFI_HOME: path.join(d, 'home'), PFI_START_DIR: path.join(d, 'start'), PFI_APPS_DIR: path.join(d, 'Apps'), PFI_GITHUB: hub };
  // What GitHub has: a page called "page", version 1.
  const publish = (id, version) => { const r = path.join(hub, id); if (!fs.existsSync(r)) { fs.mkdirSync(r, { recursive: true }); git(r, 'init', '-q', '-b', 'main'); } fs.writeFileSync(path.join(r, 'package.json'), JSON.stringify({ name: 'page', version, scripts: { start: 'node s.js' } })); fs.writeFileSync(path.join(r, 's.js'), "require('http').createServer()"); git(r, 'add', '-A'); git(r, 'commit', '-qm', version); return r; };
  const pfi = (...a) => spawnSync('node', [PFI, ...a], { cwd: d, encoding: 'utf8', env });
  return { d, hub, env, publish, pfi, at: (...p) => path.join(d, 'Apps', ...p) };
}

test('which texts are GitHub addresses', () => {
  for (const t of ['me/app', 'github.com/me/app', 'https://github.com/me/app', 'http://www.github.com/me/app.git/', 'git@github.com:me/app.git', 'https://github.com/me/app?tab=readme#top']) assert.equal(parseAddress(t)?.id, 'me/app', t);
  for (const t of ['app', 'My App', 'C:\\me\\app', 'https://example.com/me/app', 'a/b/c']) assert.equal(parseAddress(t), null, t);
  for (const t of ['github.com/me', 'github.com/me/app/tree/x', 'me/..', '--upload-pack=x/y', '-x/y']) assert.ok(parseAddress(t)?.error, t);
});
test('downloads, asks before running anything, installs, and updates the same copy later', () => {
  const w = world(); w.publish('me/page', '1.0.0');
  const no = w.pfi('install', 'me/page'); assert.equal(no.status, 12, no.stdout + no.stderr); assert.match(no.stderr, /Downloading me\/page to .*still in/s); assert.ok(fs.existsSync(w.at('page', '.git')));
  const i = w.pfi('install', 'github.com/me/page', '--yes', '--json'); assert.equal(i.status, 0, i.stdout); assert.doesNotMatch(i.stdout, /downloaded/, 'the copy is used again');
  w.publish('me/page', '1.1.0'); assert.match(w.pfi('list').stdout, /1 new commit/);
  assert.match(w.pfi('install', 'me/page').stdout, /page 1\.1\.0 is installed/); assert.deepEqual(fs.readdirSync(w.at()), ['page']);
});
test('a folder of the same name is left alone, and an installed copy elsewhere is used', () => {
  const w = world(); w.publish('me/page', '1.0.0'); fs.mkdirSync(w.at('page'), { recursive: true }); fs.writeFileSync(w.at('page', 'mine.txt'), 'x');
  const p = JSON.parse(w.pfi('plan', 'me/page', '--json').stdout); assert.equal(p.root, w.at('me-page')); assert.deepEqual(fs.readdirSync(w.at('page')), ['mine.txt']);
  const v = world(); v.publish('me/page', '1.0.0'); git(v.d, 'clone', '-q', `${v.hub}/me/page`, 'work'); assert.equal(v.pfi('install', '--yes', '--repo', path.join(v.d, 'work')).status, 0);
  assert.equal(JSON.parse(v.pfi('plan', 'me/page', '--json').stdout).root, path.join(v.d, 'work')); assert.ok(!fs.existsSync(v.at()));
});
test('a failed download leaves nothing behind', () => {
  const w = world(), r = w.pfi('install', 'me/none', '--yes', '--json'); assert.equal(r.status, 14, r.stdout); assert.match(JSON.parse(r.stdout).message, /me\/none couldn't be downloaded/); assert.deepEqual(fs.readdirSync(w.at()), []);
});
test("an app from another repo is replaced only with --replace, and a worktree isn't another repo", () => {
  const w = world(), mine = w.publish('me/page-dev', '2.0.0'); w.publish('me/page', '1.0.0'); assert.equal(w.pfi('install', '--yes', '--repo', mine).status, 0);
  const no = w.pfi('install', 'me/page', '--yes'); assert.equal(no.status, 15, no.stdout); assert.match(no.stdout, /page is already installed from .*page-dev.*--replace/); assert.match(w.pfi('list').stdout, /page 2\.0\.0/);
  assert.match(w.pfi('plan', 'me/page').stdout, /this would replace it/);
  git(mine, 'worktree', 'add', '-q', '-b', 'try', path.join(w.d, 'wt')); assert.equal(w.pfi('--here', '--yes', '--repo', path.join(w.d, 'wt')).status, 0);
  const yes = w.pfi('install', 'me/page', '--replace'); assert.equal(yes.status, 12, 'replacing is not allowing'); assert.equal(w.pfi('install', 'me/page', '--yes', '--replace').status, 0); assert.match(w.pfi('list').stdout, /page 1\.0\.0/);
});
