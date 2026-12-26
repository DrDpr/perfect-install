// Command-line tools. npm's global folder, the Start menu and pfi's own folder are all temporary.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), PFI = path.join(HERE, 'bin', 'pfi.mjs');
const made = [];
process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use */ } });
function world() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi cli ')), npm = path.join(d, 'npm'); made.push(d); fs.mkdirSync(npm);
  const env = { ...process.env, PFI_NO_PING: '1', PFI_HOME: path.join(d, 'home'), PFI_START_DIR: path.join(d, 'start'), PFI_NPM_PREFIX: npm };
  const put = (folder, files) => { const root = path.join(d, folder); for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), typeof t === 'string' ? t : JSON.stringify(t)); } return root; };
  const pfi = (cwd, ...a) => spawnSync('node', [PFI, ...a], { cwd, encoding: 'utf8', env });
  return { d, env, put, pfi, lnk: (n) => path.join(d, 'start', 'perfect-install', `${n}.lnk`), has: (c) => fs.existsSync(path.join(npm, `${c}.cmd`)), run: (c, ...a) => spawnSync(`"${path.join(npm, `${c}.cmd`)}" ${a.join(' ')}`, { shell: true, cwd: d, encoding: 'utf8', env }).stdout.trim() };
}
const TOOL = { 'package.json': { name: '@me/greeter', version: '1.0.0', bin: { greet: 'g.js', 'greet-all': 'g.js' }, scripts: { build: 'exit 1', postinstall: 'exit 1' } }, 'g.js': '#!/usr/bin/env node\nconsole.log("hello", process.argv.slice(2).join(" "));' };

test('a tool gets its commands, is found by any of its names, and can be removed', () => {
  const w = world(), root = w.put('my tool', TOOL);
  const plan = JSON.parse(w.pfi(root, 'plan', '--json').stdout); assert.equal(plan.recipe, 'node-cli'); assert.ok(!plan.steps.some((s) => s.step === 'build'), "a build that doesn't make the command is left alone");
  assert.match(plan.steps.find((s) => s.step === 'install').note, /add "greet" and "greet-all" to your terminals$/);
  assert.equal(w.pfi(root, 'install').status, 12); assert.ok(!w.has('greet'));
  const i = w.pfi(root, 'install', '--yes'); assert.equal(i.status, 0, i.stdout + i.stderr); assert.match(i.stdout, /greeter 1\.0\.0 is installed\. Run greet or greet-all in a terminal\./);
  assert.equal(w.run('greet', 'you'), 'hello you'); assert.ok(w.has('greet-all')); assert.ok(!fs.existsSync(w.lnk('greeter (greet)')));
  assert.equal(JSON.parse(w.pfi(w.d, 'list', '--json').stdout).apps[0].name, 'greeter');
  fs.writeFileSync(path.join(root, 'g.js'), 'console.log("changed")'); assert.equal(w.run('greet'), 'changed', 'it runs from the repo');
  for (const n of ['greet', 'greeter', 'my tool']) assert.equal(w.pfi(w.d, 'install', n).status, 0, n);
  const u = w.pfi(w.d, 'uninstall', 'greet'); assert.equal(u.status, 0, u.stderr); assert.match(u.stdout, /This folder is still here/); assert.ok(!w.has('greet') && !w.has('greet-all') && fs.existsSync(path.join(root, 'g.js')));
});
test("npm's changes to the repo's files are undone", () => {
  const w = world(), text = '#!/usr/bin/env node\r\nconsole.log("still runs");\r\n', root = w.put('crlf', { 'package.json': { name: 'crlf', bin: 'c.js' }, 'c.js': text });
  assert.equal(w.pfi(root, '--here', '--yes').status, 0); assert.equal(fs.readFileSync(path.join(root, 'c.js'), 'utf8'), text); assert.equal(w.run('crlf'), 'still runs');
});
test('a command that is built gets built, and a failed build adds nothing', () => {
  const w = world(), files = { 'package.json': { name: 'made', bin: './dist/m.js', scripts: { build: 'node b.js' } }, 'b.js': "const fs=require('fs');fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/m.js','#!/usr/bin/env node\\nconsole.log('+require('./n.json')+')')", 'n.json': '1', '.gitignore': 'dist\n' };
  const root = w.put('made', files); spawnSync('git', ['init', '-q'], { cwd: root });
  assert.equal(w.pfi(root, '--here', '--yes').status, 0); assert.equal(w.run('made'), '1');
  fs.writeFileSync(path.join(root, 'n.json'), '2'); assert.equal(w.pfi(root, '--here').status, 0); assert.equal(w.run('made'), '2', 'and built again next time');
  const bad = w.put('bad', { 'package.json': { name: 'bad', bin: 'dist/x.js', scripts: { build: 'exit 1' } } }); assert.equal(w.pfi(bad, '--here', '--yes').status, 5); assert.ok(!w.has('bad'));
});
test('a "prepare" script: older npm runs it, and then the plan says so', () => {
  const w = world(), root = w.put('p', { 'package.json': { name: 'p', bin: 'p.js', scripts: { prepare: 'exit 1' } }, 'p.js': '#!/usr/bin/env node\nconsole.log("p")' });
  const old = parseInt(spawnSync('npm -v', { shell: true, encoding: 'utf8' }).stdout, 10) < 11;
  assert.deepEqual(JSON.parse(w.pfi(root, 'plan', '--json').stdout).steps.find((s) => s.step === 'install').sets_off, old ? [{ command: 'exit 1', from: 'package.json "prepare"' }] : undefined);
  const i = w.pfi(root, '--here', '--yes'); assert.equal(i.status, old ? 7 : 0, i.stdout); if (old) { assert.match(i.stdout, /Its "prepare" script failed/); assert.ok(!w.has('p')); }
});
test("it never takes another program's command, and only removes its own", () => {
  const w = world(), a = w.put('a', TOOL), b = w.put('b', TOOL), c = w.put('c', { ...TOOL, 'package.json': { name: 'other', bin: { greet: 'g.js' } } });
  assert.equal(w.pfi(a, '--here', '--yes').status, 0);
  const no = w.pfi(c, '--here', '--yes'); assert.equal(no.status, 7, no.stdout); assert.match(no.stdout + no.stderr, /Another program already has the command greet/); assert.equal(w.run('greet', 'a'), 'hello a');
  const u = w.pfi(b, 'uninstall'); assert.equal(u.status, 7); assert.match(u.stderr, /was installed from .*[\\/]a, not from here/); assert.ok(w.has('greet'));
});
test('pfi installs itself, with its own Start menu entry', () => {
  const w = world(), me = path.join(w.d, 'pfi'); for (const f of ['bin', 'lib', 'assets', 'shims', 'package.json', '.perfect-install.json']) fs.cpSync(path.join(HERE, f), path.join(me, f), { recursive: true });
  const i = w.pfi(me, '--here', '--yes'); assert.equal(i.status, 0, i.stdout + i.stderr); assert.match(i.stdout, /Open it from the Start menu, or run pfi in a terminal/);
  assert.match(w.run('pfi', 'list'), /^perfect-install \d/); assert.ok(fs.existsSync(w.lnk('perfect-install (pfi)'))); assert.equal(fs.readdirSync(path.join(w.d, 'home', 'icons')).length, 1);
  // The installed copy updates itself.
  assert.match(w.run('pfi', 'install', 'pfi', '--here', '--plain'), /is installed/); assert.match(w.run('pfi', '--help'), /^pfi:/);
  assert.match(w.run('pfi', 'uninstall', 'pfi', '--plain'), /is uninstalled/); assert.ok(!w.has('pfi') && !fs.existsSync(path.join(w.d, 'start', 'perfect-install')) && !fs.existsSync(path.join(w.d, 'home', 'icons')));
});
test('a tool without a name or a command is explained', () => {
  const w = world(), r = w.pfi(w.put('x', { 'package.json': { bin: 'x.js' }, 'x.js': '' }), '--here', '--yes'); assert.equal(r.status, 8, r.stdout + r.stderr); assert.match(r.stdout + r.stderr, /needs a name/);
});
