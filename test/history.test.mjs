// The history of installs, and the list of apps made from it. Everything happens in temp folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PFI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pfi.mjs');
const made = [];
process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use */ } });
const git = (cwd, ...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };

// Two Tauri apps with a remote each, a build that takes no time, and an empty folder to run pfi from.
function world() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi hist ')); made.push(d);
  const empty = path.join(d, 'empty'); fs.mkdirSync(empty);
  const env = { ...process.env, PFI_NO_PING: '1', PFI_NO_OPEN: '1', PFI_HOME: path.join(d, 'home'), PFI_INSTALL_DIR: path.join(d, 'programs'), PFI_START_DIR: path.join(d, 'start'),
    PFI_BUILD_CMD: `node "${path.join(d, 'build.mjs')}"`, PFI_INSTALL_CMD: `node "${path.join(d, 'install.mjs')}"` };
  fs.writeFileSync(path.join(d, 'build.mjs'), "import fs from 'node:fs'; const n='src-tauri/target/release/bundle/nsis'; fs.mkdirSync(n,{recursive:true}); fs.writeFileSync(n+'/a-setup.exe','x');");
  fs.writeFileSync(path.join(d, 'install.mjs'), "import fs from 'node:fs'; import path from 'node:path'; const c=JSON.parse(fs.readFileSync(path.join(path.dirname(process.env.PFI_SETUP),'../../../../tauri.conf.json'),'utf8')); const p=path.join(process.env.PFI_INSTALL_DIR,c.productName); fs.mkdirSync(p,{recursive:true}); fs.writeFileSync(path.join(p,c.mainBinaryName+'.exe'),'app');");
  const conf = (root, name, version) => fs.writeFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), JSON.stringify({ productName: name, mainBinaryName: `pfi-hist-${name.replace(/ /g, '')}`, version }));
  const app = (folder, name) => {
    const root = path.join(d, folder), bare = path.join(d, `${folder}.git`);
    fs.mkdirSync(path.join(root, 'src-tauri'), { recursive: true }); conf(root, name, '1.0.0');
    fs.writeFileSync(path.join(root, 'src-tauri', 'Cargo.toml'), '[package]\nname = "x"\n'); fs.writeFileSync(path.join(root, '.gitignore'), 'target\n');
    git(root, 'init', '-q', '-b', 'main'); git(root, 'add', '.'); git(root, 'commit', '-qm', 'First'); git(d, 'clone', '-q', '--bare', root, bare); git(root, 'remote', 'add', 'origin', bare);
    return { root, bare, exe: path.join(d, 'programs', name, `pfi-hist-${name.replace(/ /g, '')}.exe`),
      push: (version) => { const o = path.join(d, `other-${version}`); git(d, 'clone', '-q', bare, o); conf(o, name, version); git(o, 'commit', '-qam', `Version ${version}`); git(o, 'push', '-q', 'origin', 'main'); } };
  };
  const pfi = (cwd, ...a) => spawnSync('node', [PFI, ...a], { cwd, encoding: 'utf8', env });
  const list = () => JSON.parse(pfi(empty, 'list', '--json').stdout).apps;
  return { d, empty, env, app, pfi, list };
}
// Runs pfi as if in a terminal, pressing each key once its text is on screen.
async function screen(w, cwd, args, keys) {
  const tty = path.join(w.d, 'tty.mjs'); fs.writeFileSync(tty, 'for (const s of [process.stdin, process.stdout]) s.isTTY = true; process.stdout.columns = 110; process.stdin.setRawMode = () => process.stdin;');
  const p = spawn('node', ['--import', pathToFileURL(tty).href, PFI, ...args], { cwd, env: w.env }); let out = '', from = 0;
  p.stdout.on('data', (x) => { out += x; }); p.stderr.on('data', (x) => { out += x; });
  let ended = null; const end = new Promise((ok) => p.on('close', (c) => { ended = c; ok(c); }));
  for (const [text, key] of keys) {
    for (let i = 0; i < 300 && ended === null && !out.slice(from).includes(text); i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(out.slice(from).includes(text), `never showed "${text}":\n${out}`);
    from = out.length; p.stdin.write(key);
  }
  const code = await Promise.race([end, new Promise((r) => setTimeout(r, 30000, 'still open'))]); if (code === 'still open') p.kill();
  return { code, out };
}

test('installs are remembered, and an app is reinstalled by name from any folder', () => {
  const w = world(), a = w.app('one-repo', 'Alpha App'), b = w.app('two', 'Beta');
  assert.deepEqual(w.list(), []);
  assert.match(w.pfi(w.empty, 'list').stdout, /hasn't installed anything yet/);
  for (const x of [a, b]) assert.equal(w.pfi(x.root, 'install', '--yes').status, 0);
  assert.deepEqual(w.list().map((x) => [x.name, x.version, x.new_commits, x.status]), [['Beta', '1.0.0', 0, 'up to date'], ['Alpha App', '1.0.0', 0, 'up to date']]);
  a.push('1.1.0');
  assert.deepEqual(w.list().map((x) => [x.name, x.status]), [['Beta', 'up to date'], ['Alpha App', '1 new commit']]);
  for (const name of ['alpha app', 'one-repo', 'alph']) assert.match(w.pfi(w.empty, 'plan', name).stdout, /one-repo/, name);
  const r = w.pfi(w.empty, 'install', 'alphaapp'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(w.list().map((x) => [x.name, x.version, x.status]), [['Alpha App', '1.1.0', 'up to date'], ['Beta', '1.0.0', 'up to date']]);
  const past = JSON.parse(w.pfi(w.empty, 'history', 'alpha', '--json').stdout).installs;
  assert.deepEqual(past.map((e) => [e.version, e.commit.slice(41), e.ok]), [['1.1.0', 'Version 1.1.0', true], ['1.0.0', 'First', true]]);
  assert.match(w.pfi(a.root, 'history').stdout, /1\.1\.0 +\w{7} Version 1\.1\.0 +installed\n.*1\.0\.0/);
  const no = w.pfi(w.empty, 'install', 'gamma'); assert.equal(no.status, 2); assert.match(no.stderr, /It knows: Alpha App, Beta/);
  assert.equal(w.pfi(w.empty, 'install', 'beta', '--repo', a.root).status, 2);
});
test('a failed build is remembered with its log, and the installed version stays the older one', () => {
  const w = world(), a = w.app('one', 'Alpha'); assert.equal(w.pfi(a.root, 'install', '--yes').status, 0);
  a.push('1.1.0'); w.env.PFI_BUILD_CMD = 'exit 1';
  assert.equal(w.pfi(w.empty, 'install', 'alpha').status, 5);
  const [x] = w.list(); assert.equal(x.version, '1.0.0'); assert.equal(x.new_commits, 1); assert.match(x.status, /^last try today .*: the build failed$/);
  assert.match(w.pfi(w.empty, 'history', 'alpha').stdout, /the build failed\n.*installed\n\nThe last build's log: .*\.log/);
});
test('installing the last build again keeps the commit it was built from', () => {
  const w = world(), a = w.app('one', 'Alpha'); assert.equal(w.pfi(a.root, 'install', '--yes').status, 0);
  a.push('1.1.0'); git(a.root, 'pull', '-q', 'origin', 'main');
  assert.equal(w.pfi(w.empty, 'install', 'alpha', '--no-build').status, 0);
  const [x] = w.list(); assert.equal(x.version, '1.0.0'); assert.match(x.commit, / First$/); assert.equal(x.new_commits, 1);
});
test('what is not an install is not remembered', () => {
  const w = world(), a = w.app('one', 'Alpha');
  assert.equal(w.pfi(a.root, 'install').status, 12); w.pfi(a.root, 'plan'); w.pfi(a.root, 'status');
  assert.ok(!fs.existsSync(path.join(w.d, 'home', 'history.jsonl')));
});
test('apps that are gone, uninstalled or older than the history', () => {
  const w = world(), a = w.app('one', 'Alpha'), b = w.app('two', 'Beta'), log = path.join(w.d, 'home', 'history.jsonl');
  for (const x of [a, b]) assert.equal(w.pfi(x.root, 'install', '--yes').status, 0);
  fs.rmSync(a.exe); assert.equal(w.list().find((x) => x.name === 'Alpha').status, 'not installed any more');
  fs.rmSync(a.root, { recursive: true, force: true, maxRetries: 3 }); assert.deepEqual(w.list().map((x) => x.name), ['Beta']);
  fs.rmSync(log); assert.deepEqual(w.list().map((x) => [x.name, x.version, x.status]), [['Beta', null, 'installed before pfi kept a history']]);
  fs.writeFileSync(log, 'not json\n{"name":5}\n\n'); assert.equal(w.list().length, 1);
  assert.equal(w.pfi(b.root, 'install').status, 0); fs.rmSync(b.root, { recursive: true, force: true, maxRetries: 3 });
  assert.equal(w.list()[0].status, 'its folder is gone'); const r = w.pfi(w.empty, 'install', 'beta'); assert.equal(r.status, 2); assert.match(r.stderr, /that folder is gone/);
});
test('an uninstalled app leaves the list', () => {
  const w = world(), root = path.join(w.d, 'shop'); fs.mkdirSync(root); delete w.env.PFI_BUILD_CMD;
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"shop","scripts":{"start":"node s.js"}}'); fs.writeFileSync(path.join(root, 's.js'), "require('http').createServer().listen(0)");
  assert.equal(w.pfi(root, 'install', '--yes').status, 0); assert.deepEqual(w.list().map((x) => [x.name, x.status]), [['shop', '']]);
  assert.equal(w.pfi(w.empty, 'uninstall', 'shop').status, 0); assert.deepEqual(w.list(), []); assert.match(w.pfi(root, 'history').stdout, /uninstalled\n.*installed/);
});
test('in a terminal outside a repo, pfi lists the apps and reinstalls the chosen one', async () => {
  const w = world(), a = w.app('one', 'Alpha'); assert.equal(w.pfi(a.root, 'install', '--yes').status, 0); a.push('1.1.0');
  const r = await screen(w, w.empty, [], [['1 new commit', '\r'], ['Get the latest main', '\x1b'], ['Your apps', '\r'], ['Get the latest main', '\r']]);
  assert.equal(r.code, 0, r.out); assert.equal(w.list()[0].version, '1.1.0');
});
test('names from a repo cannot write to the screen', () => {
  const w = world(); fs.mkdirSync(path.join(w.d, 'home'));
  fs.writeFileSync(path.join(w.d, 'home', 'history.jsonl'), JSON.stringify({ at: Date.now(), name: 'a\u001b[2Jb', version: '1', commit: `${'a'.repeat(40)} x\u001b[31m`, root: w.empty, path: '.', ok: true, code: 0 }) + '\n');
  for (const c of ['list', 'history']) assert.ok(!w.pfi(w.empty, c).stdout.includes('\u001b'), c);
});
