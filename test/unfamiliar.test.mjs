// Shapes found in well-known public repos that pfi first got wrong. Nothing is built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detect, report } from '../lib/detect.mjs';
import { chooseApp } from '../lib/choose.mjs';
import { readMeta } from '../lib/app.mjs';
import { followScripts, makePlan } from '../lib/plan.mjs';
import python, { pythonStart } from '../lib/recipes/python.mjs';
import { nodePackages, runBin, skippedScripts } from '../lib/packages.mjs';
import tauri from '../lib/recipes/tauri-windows.mjs';
import { hud, rows } from '../lib/tui.mjs';
import { logFor } from '../lib/pipeline.mjs';

function repo(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi-new-'));
  for (const [f, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
    fs.writeFileSync(path.join(d, f), typeof c === 'string' ? c : JSON.stringify(c, null, 2));
  }
  return d;
}
const sniff = (files) => detect(repo(files), { checkRuntimes: false });
const TAURI1 = { 'package.json': { scripts: { tauri: 'tauri' } }, 'src-tauri/Cargo.toml': '[package]\nname = "crate"\n',
  'src-tauri/tauri.conf.json': { package: { productName: 'Old App', version: '3.0.7' }, tauri: { bundle: {} } } };

test('Tauri 1 keeps its name elsewhere, and names the program after the app', () => {
  const m = readMeta(path.join(repo(TAURI1), 'src-tauri'));
  assert.deepEqual([m.name, m.version, m.bin, m.admin], ['Old App', '3.0.7', 'Old App', false]);
});
test('an app installed for everyone goes to Program Files, and the plan says Windows will ask', () => {
  const d = repo({ ...TAURI1, 'src-tauri/tauri.windows.conf.json': { tauri: { bundle: { windows: { nsis: { installMode: 'perMachine' } } } } } });
  const m = readMeta(path.join(d, 'src-tauri'));
  assert.equal(m.admin, true); assert.ok(m.exe.startsWith(process.env.PFI_INSTALL_DIR || process.env.ProgramFiles));
  assert.match(makePlan({ root: d }, chooseApp(d, {}), { build: true, here: true }).steps.at(-1).note, /ask for permission/);
});
test('a Flask app starts the way its own settings say, never from its tests', () => {
  assert.equal(pythonStart(repo({ '.flaskenv': 'FLASK_APP=blog.py\nFLASK_DEBUG=1\n', 'blog.py': '', 'tests.py': "if __name__ == '__main__':\n  x()" }), 'Flask'), '-m flask --app blog.py run');
  assert.equal(pythonStart(repo({ 'blog.py': 'from app import create_app\napp = create_app()\n', 'config.py': '' }), 'Flask'), '-m flask --app blog run');
  assert.equal(pythonStart(repo({ 'a.py': '', 'b.py': '', 'tests.py': "if __name__ == '__main__':\n  x()" })), null);
  assert.doesNotMatch(pythonStart(repo({ '.flaskenv': 'FLASK_APP=x & calc\n', 'app.py': '' }), 'Flask'), /calc/);
});
test('in a pnpm repo, the app wins over the Vite its top folder uses for tests', () => {
  const d = sniff({ 'pnpm-workspace.yaml': '', 'package.json': { devDependencies: { vite: '1' } }, 'my-app/package.json': { devDependencies: { vite: '1' } }, 'packages/a/package.json': { main: 'x' } });
  assert.equal(d.app.path, 'my-app');
});
test('databases are optional when the app can use SQLite', () => {
  const node = sniff({ 'package.json': { dependencies: { express: '4', pg: '1', mysql2: '1', 'better-sqlite3': '1' }, scripts: { start: 'node s.js' } } });
  assert.equal(node.app.backend.length, 1); assert.match(node.app.backend[0].needs, /^Can use PostgreSQL or MySQL, but/);
  const extra = sniff({ 'package.json': { dependencies: { express: '4', mysql2: '1' }, optionalDependencies: { 'better-sqlite3': '1' }, scripts: { start: 'node s.js' } } });
  assert.match(extra.app.backend[0].needs, /^Can use MySQL, but/);
  const py = sniff({ 'requirements.txt': 'flask\npsycopg2\n', 'app.py': '', 'config.py': "DB = 'sqlite:///x'" });
  assert.match(py.app.backend[0].needs, /^Can use PostgreSQL, but/);
});
test('a Python command says it is one, and says so again when installing', () => {
  const d = repo({ 'setup.py': 'setup()', 'setup.cfg': '[options.entry_points]\nconsole_scripts =\n  x = x:main\n' });
  const s = detect(d, { checkRuntimes: false });
  assert.equal(s.app.kind, 'cli'); assert.match(report(s).join('\n'), /can't install this yet/);
  assert.equal(chooseApp(d, {}).code, 8);
});
test("no clear way to start it: the first look says so, and a saved start settles it", () => {
  const files = { 'requirements.txt': 'requests\n', 'a.py': '', 'b.py': '' };
  assert.match(report(sniff(files)).join('\n'), /can't tell how to start this/);
  assert.equal(sniff({ ...files, '.perfect-install.json': { start: 'python a.py' } }).app.ready, true);
});
test('a saved start turns a Node command into an app that keeps running', () => {
  const files = { 'package.json': { name: 'squid', bin: 'app.js' }, 'app.js': '', 'src/index.js': '' };
  assert.equal(sniff(files).app.recipe, 'node-cli');
  const d = repo({ ...files, '.perfect-install.json': { start: 'node app.js' } });
  assert.match(report(detect(d, { checkRuntimes: false })).join('\n'), /pfi can install this/);
  const c = chooseApp(d, {});
  assert.deepEqual([c.recipe.id, c.ctx.start, c.ctx.name, c.app.path], ['node-web', 'node app.js', 'squid', '.']);
});
test('the plan follows "node --run" and scripts in inner folders, and never leaves the repo', () => {
  const d = repo({ 'package.json': { scripts: { a: 'node --run b', b: 'echo b', c: 'pnpm --dir web go', out: 'pnpm --dir ../.. x' } }, 'web/package.json': { scripts: { go: 'echo web' } } });
  const see = (n) => followScripts(d, `npm.cmd run ${n}`).map((x) => `${x.from}: ${x.command}`);
  assert.deepEqual(see('a'), ['package.json "a": node --run b', 'package.json "b": echo b']);
  assert.deepEqual(see('c').at(-1), 'web/package.json "go": echo web');
  assert.equal(see('out').length, 1);
});
test('--path takes a full path inside the repo, and explains one outside it', () => {
  const d = repo({ 'web/package.json': { devDependencies: { vite: '1' } } });
  assert.equal(chooseApp(d, { path: path.join(d, 'web') }).app.path, 'web');
  const out = chooseApp(d, { path: os.homedir() });
  assert.equal(out.code, 2); assert.match(out.error, /use --repo/);
});
test('packages too old for this Python: the message says what to do', () => {
  const d = repo({ '.venv/pyvenv.cfg': 'version = 3.13.14\n' }), old = repo({ '.venv/pyvenv.cfg': 'version = 3.11.2\n' });
  assert.match(python.advice({ appDir: d }, "ERROR: Failed to build 'psycopg2-binary' when getting requirements to build wheel"), /^psycopg2-binary couldn't be built for Python 3\.13.*py -3\.12 -m venv --clear \.venv/);
  assert.match(python.advice({ appDir: d }, '  ERROR: Failed building wheel for multidict'), /^multidict/);
  assert.equal(python.advice({ appDir: d }, 'No matching distribution'), null);
  assert.equal(python.advice({ appDir: old }, 'Failed building wheel for multidict'), null);
});
test('each repo has its own log', () => {
  assert.notEqual(logFor('C:/a/app'), logFor('C:/b/app'));
});
test('pnpm and yarn finish an install that stopped halfway; npm is left alone when complete', () => {
  const pkg = { dependencies: { a: '1' } };
  const see = (lock) => nodePackages(...Array(2).fill(repo({ 'package.json': pkg, [lock]: '{}', 'node_modules/a/x': '' })));
  assert.match(see('pnpm-lock.yaml').command, /install --frozen-lockfile/); assert.match(see('yarn.lock').command, /install --frozen-lockfile/);
  assert.equal(see('package-lock.json'), null);
});
test('a failure after pnpm skipped setup scripts names them', () => {
  assert.match(skippedScripts('x\nIgnored build scripts: esbuild@0.21.5, sharp@1.\nhelp'), /esbuild@0\.21\.5, sharp@1\. If you trust them/);
  assert.equal(skippedScripts('fine'), null);
});
test('yarn starts a package command with run, since exec fails on Windows', () => assert.match(runBin('yarn', 'tauri build'), /^yarn(\.cmd)? run tauri build$/));
test("a missing update-signing key doesn't spoil a finished installer, but any other error does", () => {
  const key = '\x1b[31m       Error\x1b[0m A public key has been found, but no private key. Make sure to set `TAURI_PRIVATE_KEY`\n[ELIFECYCLE] Command failed with exit code 1.\n';
  assert.equal(tauri.finished(`Finished 2 bundles at:\n${key}`), true);
  assert.equal(tauri.finished(`${key}error Command failed with exit code 1.\n`), true);
  assert.equal(tauri.finished(`error[E0425]: cannot find value\n${key}`), false);
  assert.equal(tauri.finished('error: could not compile'), false);
});
test('the header bar follows the window width and never wraps', () => {
  const size = (n) => hud(n).replace(/\x1b\[[0-9;]*m/g, '').length;
  assert.deepEqual([size(120), size(80), size(undefined), size(30), size(3)], [116, 76, 76, 26, 2]);
  // Drawn at 80 columns, then narrowed to 50: the bar takes two rows, so the redraw starts higher.
  const drawn = ['', '  ' + hud(80), 'ok'];
  assert.deepEqual([rows(drawn, 80), rows(drawn, 50)], [3, 4]);
});

test('a Tauri app whose package.json is at the top of the repo', async () => {
  const d = repo({ 'package.json': { scripts: { tauri: 'tauri' }, devDependencies: { '@tauri-apps/cli': '2' } }, 'package-lock.json': {}, 'Cargo.toml': '[workspace]\nmembers = ["app/src-tauri"]\n',
    'app/index.html': '', 'app/src-tauri/tauri.conf.json': { productName: 'x', version: '1' }, 'app/src-tauri/Cargo.toml': '[package]\nname = "x"\n' });
  const { default: recipe } = await import('../lib/recipes/tauri-windows.mjs');
  const ctx = recipe.resolve(path.join(d, 'app'), null, d);
  assert.equal(ctx.appDir, d);
  assert.deepEqual([recipe.packages(ctx).command, recipe.packages(ctx).cwd], ['npm.cmd ci --no-audit --no-fund', d]);
  const at = (...p) => path.join(d, ...p, 'release', 'bundle', 'nsis');
  assert.ok(recipe.installs(ctx).runs[0].startsWith(at('target')), 'a Rust workspace builds at its top');
  fs.mkdirSync(at('target'), { recursive: true }); fs.writeFileSync(path.join(at('target'), 'x-setup.exe'), '');
  assert.ok(recipe.artifact(ctx));
  fs.mkdirSync(path.join(d, '.cargo')); fs.writeFileSync(path.join(d, '.cargo', 'config.toml'), '[build]\ntarget-dir = "app/out"\n');
  assert.ok(recipe.installs(ctx).runs[0].startsWith(at('app', 'out')), 'or where .cargo/config.toml says');
});
test('a package.json further up that has nothing to do with Tauri is left alone', async () => {
  const d = repo({ 'package.json': { devDependencies: { eslint: '9' } }, 'app/src-tauri/tauri.conf.json': {}, 'app/src-tauri/Cargo.toml': '' });
  const { default: recipe } = await import('../lib/recipes/tauri-windows.mjs');
  assert.equal(recipe.resolve(path.join(d, 'app'), null, d).appDir, path.join(d, 'app'));
});
