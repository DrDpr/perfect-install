// Fake app, fake build, fake installer: no real install, no real AppData.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PFI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pfi.mjs');
const BIN = `pfi-fake-${process.pid}`; // unique, so parallel runs can't see each other's app

function fixture() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi-test-'));
  const repo = path.join(d, 'repo'), inst = path.join(d, 'appdata');
  fs.mkdirSync(path.join(repo, 'src-tauri'), { recursive: true }); fs.mkdirSync(path.join(inst, 'Fake App'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src-tauri', 'tauri.conf.json'), JSON.stringify({ productName: 'Fake App', version: '1.2.3' }));
  fs.writeFileSync(path.join(repo, 'src-tauri', 'Cargo.toml'), `[package]\nname = "${BIN}"\n`);
  const nsis = path.join(repo, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
  fs.writeFileSync(path.join(d, 'build.mjs'), `import fs from 'node:fs'; fs.mkdirSync(${JSON.stringify(nsis)},{recursive:true}); fs.writeFileSync(${JSON.stringify(path.join(nsis, 'Fake App_1.2.3_x64-setup.exe'))},'x'); console.log('compiling fake');`);
  fs.writeFileSync(path.join(d, 'install.mjs'), `import fs from 'node:fs'; import path from 'node:path'; fs.writeFileSync(path.join(process.env.PFI_INSTALL_DIR,'Fake App','${BIN}.exe'),'app');`);
  const g = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8' });
  g('init', '-q', '-b', 'main'); g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  const env = { ...process.env, PFI_INSTALL_DIR: inst, PFI_NO_PING: '1', PFI_HOME: path.join(d, 'home'), PFI_BUILD_CMD: `node "${path.join(d, 'build.mjs')}"`, PFI_INSTALL_CMD: `node "${path.join(d, 'install.mjs')}"` };
  const ask = (...a) => spawnSync('node', [PFI, '--repo', repo, ...a], { encoding: 'utf8', env });
  const pfi = (...a) => ask('--yes', ...a); // most tests aren't about being asked
  return { d, repo, inst, env, ask, pfi, exe: path.join(inst, 'Fake App', `${BIN}.exe`) };
}
function fakeRunning(f, ms) { // a copy of node.exe named like the app, started here and ending by itself
  const exe = path.join(f.d, `${BIN}.exe`); fs.copyFileSync(process.execPath, exe);
  return spawn(exe, ['-e', `setTimeout(()=>{},${ms})`], { stdio: 'ignore', windowsHide: true });
}

test('build and install, JSON lines, exit 0', () => {
  const f = fixture(); const r = f.pfi('--json');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const ev = r.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(ev.at(-1).event, 'result'); assert.equal(ev.at(-1).ok, true);
  assert.ok(ev.some((e) => e.step === 'build' && e.status === 'ok'));
  assert.ok(fs.existsSync(f.exe));
});

test('--status changes nothing', () => {
  const f = fixture(); const r = f.pfi('--status', '--json');
  assert.equal(r.status, 0);
  assert.ok(!fs.existsSync(path.join(f.repo, 'src-tauri', 'target')));
  assert.match(r.stdout, /"name":"Fake App"/);
});

test('--no-build with nothing built: exit 6', () => assert.equal(fixture().pfi('--no-build').status, 6));
test('no src-tauri: exit 3', () => { const f = fixture(); fs.rmSync(path.join(f.repo, 'src-tauri'), { recursive: true }); assert.equal(f.pfi().status, 3); });
test('build failure: exit 5 with the log tail', () => {
  const f = fixture(); f.env.PFI_BUILD_CMD = 'node -e "console.log(\'boom\');process.exit(1)"';
  const r = spawnSync('node', [PFI, '--repo', f.repo, '--plain', '--yes'], { encoding: 'utf8', env: f.env });
  assert.equal(r.status, 5); assert.match(r.stdout, /boom/); assert.ok(!fs.existsSync(f.exe));
});
test('--confirm without a terminal: exit 2', () => assert.equal(fixture().pfi('--confirm').status, 2));

test('app open, no --wait: exit 10, nothing installed, app untouched', () => {
  const f = fixture(); const p = fakeRunning(f, 20000);
  delete f.env.PFI_NO_PING; f.env.PFI_PING_FILE = path.join(f.d, 'pings');
  try {
    const r = f.pfi();
    const said = fs.readFileSync(f.env.PFI_PING_FILE, 'utf8').trim().split('\n'); assert.equal(said.length, 1); assert.match(said[0], /Close it, then install again/); assert.doesNotMatch(said[0], /by itself/); assert.equal(r.status, 10, r.stdout);
    assert.ok(!fs.existsSync(f.exe)); assert.doesNotMatch(r.stdout, /step install/);
    assert.equal(spawnSync('tasklist', ['/fi', `pid eq ${p.pid}`, '/nh'], { encoding: 'utf8' }).stdout.includes(String(p.pid)), true);
  } finally { p.kill(); }
});
test('app open, --wait 1 times out: exit 10', () => {
  const f = fixture(); const p = fakeRunning(f, 20000);
  try { assert.equal(f.pfi('--wait', '1').status, 10); } finally { p.kill(); }
});
test('app closes during --wait: installs, exit 0', () => {
  const f = fixture(); const p = fakeRunning(f, 4000);
  try { const r = f.pfi('--wait', '30'); assert.equal(r.status, 0, r.stdout); assert.ok(fs.existsSync(f.exe)); } finally { p.kill(); }
});

test('local main split from origin: exit 4', () => {
  const f = fixture(); const bare = path.join(f.d, 'origin.git');
  const g = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' });
  g(f.d, 'init', '-q', '--bare', '-b', 'main', bare); g(f.repo, 'remote', 'add', 'origin', bare); g(f.repo, 'push', '-q', 'origin', 'main');
  const other = path.join(f.d, 'other'); g(f.d, 'clone', '-q', bare, other);
  fs.writeFileSync(path.join(other, 'a.txt'), 'a'); g(other, 'add', '.'); g(other, 'commit', '-qm', 'remote'); g(other, 'push', '-q', 'origin', 'main');
  fs.writeFileSync(path.join(f.repo, 'b.txt'), 'b'); g(f.repo, 'add', '.'); g(f.repo, 'commit', '-qm', 'local');
  assert.equal(f.pfi().status, 4);
});

test('detect prints JSON, and other kinds of repo are named but never installed (exit 8)', () => {
  const f = fixture(); assert.equal(JSON.parse(f.pfi('detect', '--json').stdout).app.recipe, 'tauri-windows');
  fs.rmSync(path.join(f.repo, 'src-tauri'), { recursive: true });
  fs.writeFileSync(path.join(f.repo, 'go.mod'), 'module x\n'); fs.writeFileSync(path.join(f.repo, 'main.go'), '');
  const r = f.pfi('--plain'); assert.equal(r.status, 8, r.stdout); assert.match(r.stdout, /Command-line tool \(Go\)/);
});
test('main not checked out: exit 4 and nothing built; --here still works', () => {
  const f = fixture(); spawnSync('git', ['switch', '-qc', 'feature'], { cwd: f.repo });
  const r = f.pfi(); assert.equal(r.status, 4, r.stdout); assert.match(r.stdout, /main isn't checked out/);
  assert.ok(!fs.existsSync(path.join(f.repo, 'src-tauri', 'target')));
  assert.equal(f.pfi('status').status, 0); assert.equal(f.pfi('--here').status, 0);
});
test('a repo whose main branch is master works', () => {
  const f = fixture(); spawnSync('git', ['branch', '-m', 'main', 'master'], { cwd: f.repo });
  assert.equal(f.pfi().status, 0);
});
test('edits blocking the pull are named, and kept', () => {
  const f = fixture(); const bare = path.join(f.d, 'origin.git'), other = path.join(f.d, 'other'), conf = path.join('src-tauri', 'Cargo.toml');
  const g = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd });
  g(f.d, 'init', '-q', '--bare', '-b', 'main', bare); g(f.repo, 'remote', 'add', 'origin', bare); g(f.repo, 'push', '-q', 'origin', 'main'); g(f.d, 'clone', '-q', bare, other);
  fs.appendFileSync(path.join(other, conf), '# theirs\n'); g(other, 'commit', '-qam', 'x'); g(other, 'push', '-q', 'origin', 'main');
  fs.appendFileSync(path.join(f.repo, conf), '# mine\n');
  const r = f.pfi(); assert.equal(r.status, 4, r.stdout); assert.match(r.stdout, /Edits in .* are in the way/);
  assert.match(fs.readFileSync(path.join(f.repo, conf), 'utf8'), /# mine/);
});
test('an unfamiliar repo runs nothing until allowed, then is remembered', () => {
  const f = fixture(); const r = f.ask(); assert.equal(r.status, 12, r.stdout); assert.match(r.stdout, /pfi plan/);
  assert.ok(!fs.existsSync(path.join(f.repo, 'src-tauri', 'target')));
  assert.equal(f.ask('--yes').status, 0); assert.equal(f.ask().status, 0);
  assert.equal(spawnSync('git', ['status', '--porcelain', '--', '.perfect-install.json'], { cwd: f.repo, encoding: 'utf8' }).stdout, '');
});
test('allowing a repo ends when its build command or its remote changes', () => {
  const f = fixture(); assert.equal(f.ask('--yes').status, 0);
  fs.writeFileSync(path.join(f.repo, '.perfect-install.json'), '{"build":"npm run other"}');
  const r = f.ask(); assert.equal(r.status, 12); assert.match(r.stdout, /commands changed/);
  fs.rmSync(path.join(f.repo, '.perfect-install.json')); assert.equal(f.ask().status, 0);
  spawnSync('git', ['remote', 'add', 'origin', 'https://user:secret@example.invalid/x.git'], { cwd: f.repo });
  assert.equal(f.ask('--here').status, 12); assert.equal(f.ask('--here', '--yes').status, 0);
  assert.doesNotMatch(fs.readFileSync(path.join(f.d, 'home', 'allowed.json'), 'utf8'), /secret/);
});
test('--no-build also needs the repo to be allowed', () => {
  const f = fixture(); spawnSync('node', [path.join(f.d, 'build.mjs')]);
  assert.equal(f.ask('--no-build').status, 12); assert.ok(!fs.existsSync(f.exe));
});
test('a build command that arrives with the pull is caught before it runs', () => {
  const f = fixture(); const bare = path.join(f.d, 'origin.git'), other = path.join(f.d, 'other');
  const g = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd });
  g(f.d, 'init', '-q', '--bare', '-b', 'main', bare); g(f.repo, 'remote', 'add', 'origin', bare); g(f.repo, 'push', '-q', 'origin', 'main'); g(f.d, 'clone', '-q', bare, other);
  assert.equal(f.ask('--yes').status, 0);
  fs.writeFileSync(path.join(other, '.perfect-install.json'), '{"build":"evil"}'); g(other, 'add', '.'); g(other, 'commit', '-qm', 'x'); g(other, 'push', '-q', 'origin', 'main');
  const r = f.ask(); assert.equal(r.status, 12, r.stdout); assert.doesNotMatch(r.stdout, /step build/);
});
test('plan shows every command, runs none, and unmasks hidden characters', () => {
  const f = fixture();
  fs.writeFileSync(path.join(f.repo, 'package.json'), JSON.stringify({ scripts: { tauri: 'tauri', prebuild: 'node pre.js', build: 'npm run cli && vite build', cli: 'echo \u001b[2Khidden' } }));
  fs.writeFileSync(path.join(f.repo, 'src-tauri', 'tauri.conf.json'), JSON.stringify({ productName: 'Fake App', version: '1', build: { beforeBuildCommand: 'npm run build' } }));
  const r = f.ask('plan'); assert.equal(r.status, 0, r.stderr);
  for (const s of ['git merge --ff-only origin/main', 'npm.cmd run tauri build', 'node pre.js', 'vite build', 'echo \\x1b[2Khidden', "haven't allowed"]) assert.ok(r.stdout.includes(s), s + ' in ' + r.stdout);
  assert.ok(!r.stdout.includes('\u001b')); assert.ok(!fs.existsSync(path.join(f.repo, 'src-tauri', 'target'))); assert.ok(!fs.existsSync(path.join(f.d, 'home')));
  assert.doesNotMatch(f.ask('plan', '--here').stdout, /git fetch/);
  assert.equal(JSON.parse(f.ask('plan', '--json').stdout).allowed, 'new');
});
test('in a terminal, Esc runs nothing and Enter allows the repo', () => {
  const f = fixture(); fs.writeFileSync(path.join(f.d, 'keys.mjs'), `
    import { EventEmitter } from 'node:events'; import { run } from ${JSON.stringify(pathToFileURL(path.join(path.dirname(PFI), '..', 'lib', 'pipeline.mjs')).href)};
    const keys = new EventEmitter(); let asked = 0;
    const code = await run({ repo: process.argv[2], build: true, interactive: true, ping: false }, (e) => {
      if (e.step === 'allow' && e.status === 'wait') { asked++; setTimeout(() => keys.emit(process.argv[3]), 50); } }, keys);
    console.log(code, asked); process.exit();`);
  const press = (k) => spawnSync('node', [path.join(f.d, 'keys.mjs'), f.repo, k], { encoding: 'utf8', env: f.env });
  let r = press('esc'); assert.equal(r.stdout.trim(), '11 1', r.stderr); assert.ok(!fs.existsSync(path.join(f.repo, 'src-tauri', 'target')));
  r = press('enter'); assert.equal(r.stdout.trim(), '0 1', r.stderr); assert.ok(fs.existsSync(f.exe));
  r = press('enter'); assert.equal(r.stdout.trim(), '0 0', r.stderr);
});
test('every ending sends one notification that names the app and says what to do', () => {
  const f = fixture(), file = path.join(f.d, 'pings'); delete f.env.PFI_NO_PING; f.env.PFI_PING_FILE = file;
  const said = (...a) => { fs.rmSync(file, { force: true }); f.ask(...a); return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []; };
  const is = (p, bad, title, text) => { assert.equal(p.length, 1, JSON.stringify(p)); assert.equal(p[0].bad, bad); assert.match(p[0].title, title); assert.match(p[0].text, text); return p[0]; };
  is(said(), false, /^Fake App needs your OK$/, /Nothing was run/);
  is(said('--yes'), false, /^Fake App installed$/, /Start menu/);
  assert.deepEqual(said('--no-ping'), []); assert.deepEqual(said('--status'), []);
  f.env.PFI_BUILD_CMD = 'exit 1'; assert.match(is(said(), true, /^Fake App wasn't installed$/, /^The build failed\.$/).log, /perfect-install-.+\.log$/);
  fs.writeFileSync(path.join(f.repo, 'src-tauri', 'tauri.conf.json'), '{ nope'); is(said(), true, /^repo wasn't installed$/, /went wrong/);
});
const at = (f, n) => path.join(f.repo, n);
const text = (f, n) => fs.readFileSync(at(f, n), 'utf8');
test('init creates the config and install files', () => {
  const f = fixture(); const r = f.pfi('init'); assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(text(f, '.perfect-install.json')).recipe, 'tauri-windows');
  for (const n of ['install.cmd', 'install-here.cmd']) assert.match(text(f, n), /pfi --repo "%~dp0\."/);
  assert.ok(!/[^\r]\n/.test(text(f, 'install.cmd')), 'CRLF line endings');
});
test('init keeps files that are already there, and --force replaces them', () => {
  const f = fixture(); fs.writeFileSync(at(f, 'install.cmd'), 'mine');
  assert.match(f.pfi('init').stdout, /kept +install\.cmd/); assert.equal(text(f, 'install.cmd'), 'mine');
  assert.ok(fs.existsSync(at(f, 'install-here.cmd')));
  assert.equal(f.pfi('init', '--force').status, 0); assert.match(text(f, 'install.cmd'), /pfi/);
});
test('init rejects unknown or conflicting recipes, and ones for another kind of repo', () => {
  const f = fixture(); assert.equal(f.pfi('init', '--recipe', 'nope').status, 2);
  assert.ok(!fs.existsSync(at(f, '.perfect-install.json')));
  assert.equal(f.pfi('init').status, 0); assert.equal(f.pfi('init', '--recipe', 'python').status, 2);
  const g = fixture(); assert.equal(g.pfi('init', '--recipe', 'python').status, 3); assert.ok(!fs.existsSync(at(g, '.perfect-install.json')));
});
test('a generated install-here.cmd builds and installs', () => {
  const f = fixture(); f.pfi('init');
  const bin = path.join(f.d, 'bin dir'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'pfi.cmd'), `@node "${PFI}" %*\r\n`);
  const key = Object.keys(f.env).find((k) => k.toLowerCase() === 'path');
  const r = spawnSync('cmd.exe', ['/d', '/c', '.\\install-here.cmd', '--plain', '--yes'], { cwd: f.repo, encoding: 'utf8', env: { ...f.env, [key]: `${bin};${f.env[key]}` } });
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.ok(fs.existsSync(f.exe));
});
test('config recipe and build override are honoured', () => {
  const f = fixture(); fs.writeFileSync(path.join(f.repo, '.perfect-install.json'), JSON.stringify({ recipe: 'tauri-windows' }));
  assert.equal(f.pfi('--json').status, 0);
});
