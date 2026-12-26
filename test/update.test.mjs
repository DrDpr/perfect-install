// Telling people a newer pfi is out, and pfi update. Every remote here is a folder on this PC.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newer, highest, quiet, ownClone, lookUp, updateNotice, readCheck, writeCheck } from '../lib/update.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), PFI = path.join(HERE, 'bin', 'pfi.mjs');
const made = [];
process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use */ } });
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi update ')); made.push(d); return d; };
const g = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
// A clone of a "pfi" whose remote has the given release tags.
function released(...tags) {
  const d = temp(), remote = path.join(d, 'remote'), me = path.join(d, 'pfi');
  fs.mkdirSync(remote); g(remote, 'init', '-q');
  fs.writeFileSync(path.join(remote, 'package.json'), '{"name":"perfect-install","version":"0.1.0"}');
  g(remote, 'add', '.'); g(remote, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one');
  for (const t of tags) g(remote, 'tag', t);
  g(d, 'clone', '-q', remote, me);
  return { d, me };
}

test('versions compare by number, and only plain releases count', () => {
  assert.ok(newer('0.1.10', '0.1.9')); assert.ok(newer('v1.0.0', '0.9.9')); assert.ok(!newer('0.1.0', '0.1.0')); assert.ok(!newer('0.1.0', '0.2.0'));
  assert.ok(!newer('1.0.0-beta', '0.1.0')); assert.ok(!newer(null, '0.1.0')); assert.ok(!newer('0.2.0', null));
  assert.equal(highest(['abc\trefs/tags/v0.1.0', 'abc\trefs/tags/v0.1.10', 'abc\trefs/tags/v0.1.9', 'abc\trefs/tags/v2.0.0-rc1', 'abc\trefs/tags/nightly']), '0.1.10');
  assert.equal(highest([]), null);
});

test('it stays quiet for scripts, agents and CI, and when turned off', () => {
  assert.ok(quiet({ interactive: false }, {}));
  for (const k of ['PFI_NO_UPDATE_CHECK', 'NO_UPDATE_NOTIFIER', 'CI']) assert.ok(quiet({ interactive: true }, { [k]: '1' }), k);
  assert.ok(!quiet({ interactive: true }, {}));
});

test("only a clone of pfi's own repo counts as updatable", () => {
  const { d, me } = released('v0.1.0');
  assert.ok(ownClone(me));
  const inside = path.join(me, 'perfect-install'); fs.mkdirSync(inside);
  assert.ok(!ownClone(inside), 'a copy carried inside another repo');
  assert.ok(!ownClone(d), 'a folder that is no clone');
  const link = path.join(d, 'link'); fs.symlinkSync(me, link, 'junction');
  assert.ok(ownClone(link), 'reached by another name, as with short Windows names');
});

test("the newest release comes from pfi's own remote", () => {
  assert.equal(lookUp(released('v0.1.0', 'v0.1.2', 'v0.1.1').me), '0.1.2');
  assert.equal(lookUp(released().me), null);
  assert.equal(lookUp(temp()), null);
});

test('a newer release is named from the last check, and a check runs once a day', async () => {
  const { d, me } = released('v0.1.0', 'v0.2.0'), env = { PFI_HOME: path.join(d, 'home') }, was = process.env.PFI_HOME;
  process.env.PFI_HOME = env.PFI_HOME;
  try {
    const now = Date.now();
    assert.equal(updateNotice({ interactive: true }, { now, env, dir: me, have: '0.1.0' }), null, 'nothing known yet');
    assert.equal(readCheck().checked, now, 'the check is marked as started');
    for (let i = 0; i < 100 && readCheck().latest !== '0.2.0'; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(readCheck().latest, '0.2.0', 'the background check wrote down the release');
    assert.match(updateNotice({ interactive: true }, { now: now + 1000, env, dir: me, have: '0.1.0' }), /pfi 0\.2\.0 is out, and you have 0\.1\.0\. Run pfi update/);
    assert.equal(readCheck().checked, now, 'not checked again within the day');
    assert.equal(updateNotice({ interactive: true }, { now: now + 1000, env, dir: me, have: '0.2.0' }), null, 'up to date');
    assert.equal(updateNotice({ interactive: false }, { now: now + 1000, env, dir: me, have: '0.1.0' }), null, 'agents get no notice');
    writeCheck('0.2.0', now - 2 * 24 * 3600 * 1000);
    updateNotice({ interactive: true }, { now, env, dir: temp(), have: '0.1.0' });
    assert.equal(readCheck().checked, now - 2 * 24 * 3600 * 1000, 'a copy that is no clone never checks');
  } finally { if (was === undefined) delete process.env.PFI_HOME; else process.env.PFI_HOME = was; }
});

test("pfi update refuses a copy that isn't a clone of its own", () => {
  const d = temp(), me = path.join(d, 'pfi');
  for (const f of ['bin', 'lib', 'package.json']) fs.cpSync(path.join(HERE, f), path.join(me, f), { recursive: true });
  const r = spawnSync('node', [path.join(me, 'bin', 'pfi.mjs'), 'update', '--plain'], { cwd: d, encoding: 'utf8', env: { ...process.env, PFI_HOME: path.join(d, 'home'), PFI_NO_PING: '1' } });
  assert.equal(r.status, 2, r.stdout + r.stderr); assert.match(r.stderr, /isn't a clone of its own repo, so it can't update itself/);
  assert.match(spawnSync('node', [PFI, '--help'], { encoding: 'utf8' }).stdout, /pfi update {8}get the newest pfi/);
});
