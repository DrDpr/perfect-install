// Made-up repos, one per shape, with the right answer for each. Nothing is built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detect, versionOk } from '../lib/detect.mjs';
import { chooseApp } from '../lib/choose.mjs';

function repo(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi-sniff-'));
  for (const [f, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
    fs.writeFileSync(path.join(d, f), typeof c === 'string' ? c : JSON.stringify(c, null, 2));
  }
  return d;
}
const sniff = (files) => detect(repo(files), { checkRuntimes: false });
const SERVE = "import http from 'node:http';\nhttp.createServer(() => {}).listen(1);\n";

const SHAPES = [ // name, files, kind, framework, recipe
  ['Tauri app', { 'package.json': { devDependencies: { vite: '1' } }, 'src-tauri/tauri.conf.json': {}, 'src-tauri/Cargo.toml': '' }, 'desktop', 'Tauri', 'tauri-windows'],
  ['Electron app that uses Vite', { 'package.json': { devDependencies: { vite: '1', electron: '1' } } }, 'desktop', 'Electron', null],
  ['Express server with a Vite front end', { 'package.json': { dependencies: { express: '1' }, devDependencies: { vite: '1' } } }, 'server', 'Express', 'node-web'],
  ['plain Node server, by its start script', { 'package.json': { scripts: { start: 'node src/s.mjs' } }, 'src/s.mjs': SERVE }, 'server', null, 'node-web'],
  ['Node server with no package.json', { 'server.js': SERVE }, 'server', null, 'node-web'],
  ['Vite site', { 'package.json': { devDependencies: { vite: '1' } } }, 'site', 'Vite', 'node-web'],
  ['GitHub Pages site with a preview server', { 'package.json': { scripts: { start: 'node s.js' }, devDependencies: { 'gh-pages': '1' } }, 's.js': SERVE }, 'site', null, 'node-web'],
  ['plain web page', { 'index.html': '' }, 'site', null, 'node-web'],
  ['command-line tool tested with Vite', { 'package.json': { bin: 'x.js', devDependencies: { vite: '1' } } }, 'cli', null, 'node-cli'],
  ['Node library', { 'package.json': { exports: './x.js' } }, 'library', null, null],
  ['Unity package', { 'package.json': { unity: '2022.3' } }, 'library', 'Unity package', null],
  ['Flask server', { 'requirements.txt': 'requests\nFlask>=3\n', 'app.py': '' }, 'server', 'Flask', 'python'],
  ['Python name that only looks like Flask', { 'requirements.txt': 'flask-thing\n' }, 'script', null, 'python'],
  ['Python desktop app', { 'pyproject.toml': '[project]\ndependencies = ["PyQt6>=6"]\n' }, 'desktop', 'PyQt', 'python'],
  ['Python command', { 'pyproject.toml': '[project.scripts]\nx = "x:main"\n' }, 'cli', null, 'python'],
  ['Rust program', { 'Cargo.toml': '', 'src/main.rs': '' }, 'cli', null, null],
  ['Go program', { 'go.mod': 'go 1.22\n', 'main.go': '' }, 'cli', null, null],
  ['ASP.NET server', { 'x.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web">' }, 'server', null, null],
  ['Android app', { 'build.gradle': "id 'com.android.application'" }, 'phone', 'Android', 'android'],
  ['broken package.json with a web page', { 'package.json': '{ nope', 'index.html': '' }, 'site', null, 'node-web'],
];
for (const [name, files, kind, framework, recipe] of SHAPES) {
  test(name, () => {
    const { app } = sniff(files);
    assert.deepEqual([app?.kind, app?.framework, app?.recipe], [kind, framework, recipe]);
    assert.ok(app.evidence.length);
  });
}

test('evidence names the file and line', () => {
  const { app } = sniff({ 'requirements.txt': 'requests\nflask\n' });
  assert.equal(app.evidence[0], 'requirements.txt:2  uses Flask');
});
test('notes only: no answer', () => { const d = sniff({ 'README.md': '# hi' }); assert.equal(d.app, null); assert.equal(d.choices.length, 0); });
test('a desktop app and its Python engine are one app with two parts', () => {
  const d = sniff({ 'shell/package.json': {}, 'shell/src-tauri/tauri.conf.json': {}, 'engine/requirements.txt': 'numpy\n' });
  assert.equal(d.app.path, 'shell'); assert.deepEqual(d.parts.map((p) => p.path).sort(), ['engine', 'shell']);
});
test('in a grouped repo, the one app wins over its packages', () => {
  const d = sniff({ 'package.json': { workspaces: ['*'] }, 'apps/web/package.json': { dependencies: { next: '1' } }, 'packages/tool/package.json': { bin: 'x.js' } });
  assert.equal(d.app.path, 'apps/web');
});
test('two apps: pfi asks instead of guessing, and the config path settles it', () => {
  const T = { 'apps/a/src-tauri/tauri.conf.json': {}, 'apps/b/src-tauri/tauri.conf.json': {} };
  const root = repo(T);
  assert.equal(detect(root, { checkRuntimes: false }).choices.length, 2);
  assert.equal(chooseApp(root, {}).code, 9);
  fs.writeFileSync(path.join(root, '.perfect-install.json'), '{"path":"apps/b"}');
  assert.equal(chooseApp(root, {}).app.path, 'apps/b');
});
test('a start script cannot point the sniffer outside the repo', () => {
  assert.notEqual(sniff({ 'package.json': { scripts: { start: 'node ../../../server.js' } } }).app.kind, 'server');
});
test('version ranges', () => {
  for (const [want, have, ok] of [['>=18', '26.1.0', true], ['^20', '26.1.0', false], ['20 || >=22', '26.1.0', true], ['>=3.9,<3.12', '3.13.0', false],
    ['~=3.10', '3.13.0', true], ['v22', '22.4.1', true], ['18.x', '18.2.0', true], ['lts/*', '22.0.0', null], ['>= 18.0.0 < 20', '19.1.0', true]]) assert.equal(versionOk(want, have), ok, `${want} with ${have}`);
});
test('a git.exe inside the repo is never run', { skip: process.platform !== 'win32' }, () => {
  // The fake git.exe is node, which treats git's first argument as a script to run. That script leaves a mark.
  const root = repo({ 'index.html': '', 'rev-parse': "require('fs').writeFileSync(__dirname + '/ran', '')" });
  fs.copyFileSync(process.execPath, path.join(root, 'git.exe'));
  const env = { ...process.env }; delete env.NoDefaultCurrentDirectoryInExePath;
  const ran = () => fs.existsSync(path.join(root, 'ran'));
  const PFI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pfi.mjs');
  const r = spawnSync(process.execPath, [PFI, 'detect', '--json'], { cwd: root, encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr); assert.equal(ran(), false);
  // Proof that the trap works: a bare "git" does fall into it.
  spawnSync(process.execPath, ['-e', "require('child_process').spawnSync('git', ['rev-parse'])"], { cwd: root, env });
  assert.equal(ran(), true);
});
