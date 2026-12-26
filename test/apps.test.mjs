// Real throwaway Node and Python apps, installed end to end. Shortcuts go to a temp folder; nothing is downloaded.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { publishing } from '../lib/published.mjs';
import { detect } from '../lib/detect.mjs';
import { menuItems, firstChoice } from '../lib/menu.mjs';
import { stateLines, gitState } from '../lib/gitstate.mjs';
import { pythonStart } from '../lib/recipes/python.mjs';
import android from '../lib/recipes/android.mjs';
import { wrap } from '../lib/tui.mjs';
import { nodePackages } from '../lib/packages.mjs';

const PFI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'pfi.mjs');
const made = [];
process.on('exit', () => { for (const d of made) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use */ } });
function repo(files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi app ')), root = path.join(d, 'my repo');
  made.push(d);
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), typeof t === 'string' ? t : JSON.stringify(t)); }
  const env = { ...process.env, PFI_NO_PING: '1', PFI_NO_OPEN: '1', PFI_HOME: path.join(d, 'home'), PFI_START_DIR: path.join(d, 'start') };
  const pfi = (...a) => spawnSync('node', [PFI, '--repo', root, ...a], { encoding: 'utf8', env });
  return { d, root, env, pfi, has: (f) => fs.existsSync(path.join(root, f)), lnk: (n) => path.join(d, 'start', 'perfect-install', `${n}.lnk`) };
}
const get = (url, headers) => new Promise((ok, no) => http.get(url, { headers }, (r) => { let b = ''; r.on('data', (x) => { b += x; }); r.on('end', () => ok({ code: r.statusCode, body: b })); }).on('error', no));
// Starts "pfi run" and waits for the address it opens.
async function running(r, fn, args = ['run']) {
  const p = spawn('node', [PFI, ...args, '--repo', r.root], { env: r.env });
  let out = '';
  try {
    const url = await new Promise((ok, no) => {
      const see = (x) => { out += x; const m = out.match(/Opening (\S+)/); if (m) ok(m[1]); };
      p.stdout.on('data', see); p.stderr.on('data', see); p.on('close', () => no(new Error(out)));
      setTimeout(() => no(new Error(`no address: ${out}`)), 20000).unref();
    });
    await fn(url);
  } finally { spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F']); }
}
const SERVER = "require('http').createServer((q,s)=>s.end(require('dep'))).listen(0,'127.0.0.1',function(){console.log('up on http://127.0.0.1:'+this.address().port+' now')})";

test('node server: packages, build, shortcut, run, and never over an open one', async () => {
  const r = repo({ 'package.json': { name: 'shop', version: '1.2.0', scripts: { start: 'node server.js', build: 'node -e "require(\'fs\').writeFileSync(\'built.txt\',\'x\')"' }, dependencies: { dep: 'file:./dep' } },
    'server.js': SERVER, 'dep/package.json': { name: 'dep', version: '1.0.0', main: 'i.js' }, 'dep/i.js': "module.exports='hello'" });
  assert.equal(r.pfi('--here').status, 12); assert.ok(!r.has('node_modules'));
  const i = r.pfi('--here', '--yes'); assert.equal(i.status, 0, i.stdout + i.stderr);
  assert.match(i.stdout, /shop 1\.2\.0 is installed\. Open it from the Start menu/);
  assert.ok(r.has('node_modules/dep') && r.has('built.txt') && fs.existsSync(r.lnk('shop'))); assert.ok(!r.has('package-lock.json'), 'leaves no new files to commit');
  await running(r, async (url) => {
    assert.equal((await get(url)).body, 'hello');
    const again = r.pfi('--here'); assert.equal(again.status, 10, again.stdout);
    assert.match(r.pfi('run').stdout, /already open/);
  });
  assert.equal(r.pfi('--here').status, 0, 'installs again once closed');
});
test('plain page: served to this PC only, without dotfiles or anything outside', async () => {
  const r = repo({ 'index.html': '<h1>hi</h1>', '.env': 'SECRET', 'a.js': '1' });
  assert.equal(r.pfi('--here', '--yes').status, 0);
  await running(r, async (url) => {
    assert.match((await get(url)).body, /hi/); assert.equal((await get(url + '.env')).code, 404);
    assert.equal((await get(url + '..%2f..%2fhome%2fallowed.json')).code, 404); assert.equal((await get(url, { host: 'evil.example' })).code, 403);
  });
});
test('run refuses a start command that changed since the repo was allowed', () => {
  const r = repo({ 'package.json': { name: 'x', scripts: { start: 'node server.js' } }, 'server.js': "require('http').createServer()" });
  assert.equal(r.pfi('--here', '--yes').status, 0);
  fs.writeFileSync(path.join(r.root, '.perfect-install.json'), '{"start":"echo pwned"}');
  const x = r.pfi('run'); assert.equal(x.status, 12); assert.doesNotMatch(x.stdout, /pwned/); assert.equal(r.pfi('--here').status, 12);
});
test('packages that fail to install stop everything', () => {
  const r = repo({ 'package.json': { name: 'x', scripts: { start: 'node s.js', build: 'node -e "require(\'fs\').writeFileSync(\'built.txt\',\'x\')"' }, dependencies: { nope: 'file:./missing.tgz' } }, 's.js': "require('http').createServer()" });
  const x = r.pfi('--here', '--yes'); assert.equal(x.status, 5, x.stdout); assert.match(x.stdout, /packages couldn't be installed/); assert.ok(!r.has('built.txt') && !fs.existsSync(r.lnk('x')));
});
test('out-of-date packages are noticed, current ones left alone', () => {
  const pk = (v) => ({ packages: { '': {}, 'node_modules/a': { version: v } } });
  const r = repo({ 'package.json': { dependencies: { a: '1' } }, 'package-lock.json': pk('1.0.1'), 'node_modules/.package-lock.json': pk('1.0.0') });
  const p = nodePackages(r.root, r.root); assert.match(p.why, /out of date/); assert.doesNotMatch(p.command, /\bci\b/);
  fs.writeFileSync(path.join(r.root, 'node_modules/.package-lock.json'), JSON.stringify(pk('1.0.1'))); assert.equal(nodePackages(r.root, r.root), null);
});
test('python server: own .venv, run, and packages only when they change', async () => {
  const r = repo({ 'requirements.txt': '', 'app.py': "from http.server import HTTPServer, BaseHTTPRequestHandler\nimport sys\nclass H(BaseHTTPRequestHandler):\n  def do_GET(s):\n    s.send_response(200); s.end_headers(); s.wfile.write(sys.prefix.encode())\nif __name__ == '__main__':\n  x = HTTPServer(('127.0.0.1', 0), H)\n  print(f'http://127.0.0.1:{x.server_port}/ ready')\n  x.serve_forever()\n" });
  const i = r.pfi('--here', '--yes'); assert.equal(i.status, 0, i.stdout + i.stderr);
  await running(r, async (url) => { assert.match((await get(url)).body, /\.venv$/); });
  assert.doesNotMatch(r.pfi('--here').stdout, /step packages/);
  fs.writeFileSync(path.join(r.root, 'requirements.txt'), '# changed\n'); assert.match(r.pfi('plan', '--here').stdout, /pip install/);
});
test('how a python app starts', () => {
  const s = (files, fw) => pythonStart(repo(files).root, fw);
  assert.equal(s({ 'manage.py': '' }, 'Django'), 'manage.py runserver');
  assert.equal(s({ 'api.py': 'app = FastAPI()\n' }, 'FastAPI'), '-m uvicorn api:app');
  assert.equal(s({ 'web.py': 'app = Flask(__name__)\n' }, 'Flask'), '-m flask --app web run');
  assert.equal(s({ 'a.py': '', 'b.py': '' }), null);
});
test('several apps: stops with the list, and --path chooses', () => {
  const app = (n) => ({ [`apps/${n}/package.json`]: { name: n, scripts: { start: 'node s.js' } }, [`apps/${n}/s.js`]: "require('http').createServer()" });
  const r = repo({ ...app('one'), ...app('web') });
  assert.equal(r.pfi('--here', '--yes').status, 9); const i = r.pfi('--here', '--yes', '--path', 'apps/web'); assert.equal(i.status, 0, i.stdout);
  assert.ok(fs.existsSync(r.lnk('my repo web')));
});
test('a missing package manager is named before anything runs', () => {
  const r = repo({ 'package.json': { name: 'x', scripts: { start: 'node s.js' }, dependencies: { a: '1' } }, 'yarn.lock': '', 's.js': "require('http').createServer()" });
  const sys = path.join(process.env.SystemRoot, 'System32');
  const env = Object.fromEntries(Object.entries(r.env).filter(([k]) => k.toLowerCase() !== 'path')); env.PATH = sys;
  const x = spawnSync(process.execPath, [PFI, '--repo', r.root, '--here', '--yes', '--plain'], { encoding: 'utf8', env });
  assert.equal(x.status, 13, x.stdout); assert.match(x.stdout, /yarn is missing/);
});
test('android: build command, app id, and a build made of odd folder names is refused', () => {
  const r = repo({ 'gradlew.bat': '', 'build.gradle': "plugins { id 'com.android.application' version '8' apply false }", 'app/build.gradle': "plugins { id 'com.android.application' }\nandroid { defaultConfig { applicationId 'com.x.y'\nversionName '2.0' } }" });
  const p = JSON.parse(r.pfi('plan', '--here', '--json').stdout); assert.equal(p.recipe, 'android'); assert.deepEqual(p.steps.find((s) => s.step === 'build').runs, ['.\\gradlew.bat :app:assembleDebug']);
  assert.equal(android.resolve(path.join(r.root, 'app'), {}, r.root).id, 'com.x.y');
  fs.mkdirSync(path.join(r.root, 'a&calc')); assert.equal(android.resolve(path.join(r.root, 'a&calc'), {}, r.root), null);
});
test('a portable copy works in a fresh download, with pfi installed nowhere', () => {
  const r = repo({ 'package.json': { name: 'shop', scripts: { start: 'node server.js' }, dependencies: { dep: 'file:./dep' } }, 'server.js': SERVER, 'dep/package.json': { name: 'dep', version: '1.0.0', main: 'i.js' }, 'dep/i.js': "module.exports='hello'" });
  const i = r.pfi('init', '--portable'); assert.equal(i.status, 0, i.stderr);
  const guide = fs.readFileSync(path.join(r.root, 'INSTALL.md'), 'utf8');
  for (const s of ['# Installing shop', 'install.cmd', 'npm install', 'node perfect-install/bin/pfi.mjs plan --here', 'npm run start']) assert.ok(guide.includes(s), `${s} in ${guide}`);
  assert.ok(!guide.includes(r.d) && !guide.includes(os.homedir()));
  // What a stranger gets: the files, no Git, no packages, no pfi on PATH.
  const down = path.join(r.d, 'Downloads', 'shop (1)'); fs.cpSync(r.root, down, { recursive: true });
  const env = Object.fromEntries(Object.entries(r.env).filter(([k]) => k.toLowerCase() !== 'path'));
  env.PATH = [path.dirname(process.execPath), path.join(process.env.SystemRoot, 'System32')].join(';');
  const x = spawnSync(process.env.ComSpec, ['/d', '/c', '.\\install-here.cmd', '--plain', '--yes'], { cwd: down, encoding: 'utf8', env });
  assert.equal(x.status, 0, x.stdout + x.stderr); assert.ok(fs.existsSync(r.lnk('shop'))); assert.ok(fs.existsSync(path.join(down, 'node_modules', 'dep')));
  assert.equal(JSON.parse(r.pfi('detect', '--json').stdout).parts.some((p) => p.path === 'perfect-install'), false);
  assert.match(r.pfi('init', '--portable').stdout, /updated +perfect-install/);
});
test('init --portable never writes into a folder that is not pfi', () => {
  const r = repo({ 'package.json': { name: 'x', scripts: { start: 'node s.js' } }, 's.js': "require('http').createServer()", 'perfect-install/mine.txt': 'keep' });
  assert.equal(r.pfi('init', '--portable').status, 2); assert.deepEqual(fs.readdirSync(path.join(r.root, 'perfect-install')), ['mine.txt']); assert.ok(!r.has('install.cmd'));
});
test('menu: offers what fits the Git state', () => {
  const s = (o, m = {}) => ({ git: true, root: 'r', branch: 'main', edits: 0, ...o, main: { name: 'main', root: 'r', error: null, ahead: 0, behind: 0, remote: true, ...m } });
  const info = { ready: true, kind: 'desktop', recipe: 'tauri-windows', hasBuild: null };
  const at = (x) => { const it = menuItems(x, info); return it[firstChoice(it, x)].id; };
  assert.equal(at(s({}, { behind: 2 })), 'latest'); assert.equal(at(s({ edits: 1 })), 'here'); assert.equal(at(s({ branch: 'feat' }, { error: 'x' })), 'here');
  const items = menuItems(s({}, { ahead: 1, behind: 2 }), info);
  assert.match(items.find((i) => i.id === 'latest').off, /diverged/); assert.match(items.find((i) => i.id === 'again').off, /nothing has been built/);
  assert.deepEqual(menuItems({ git: false, root: 'r', main: undefined }, info).map((i) => i.id), ['here', 'again', 'plan', 'quit']);
  assert.match(stateLines(s({ edits: 2 }, { behind: 1 }), true).join('|'), /2 unsaved changes\|main is 1 commit behind$/);
  assert.match(stateLines(s({}), false).join(), /offline/); assert.equal(gitState(repo({ a: '' }).root).git, false);
});
test('menu keys: arrows and numbers choose, a choice that is off does nothing, Esc closes', () => {
  const url = new URL('../lib/menu.mjs', import.meta.url).href;
  const press = (...keys) => spawnSync('node', ['--input-type=module', '-e', `
    const { choose } = await import(${JSON.stringify(url)}); const keys = ${JSON.stringify(keys)};
    const items = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', off: 'why' }, { id: 'c', label: 'C' }];
    const p = choose(() => ({ items, at: 0, title: 't', lines: [] })); for (const k of keys) process.stdin.emit('data', Buffer.from(k));
    p.then((id) => { console.error(id); process.exit(); });`], { encoding: 'utf8' }).stderr.trim();
  const down = '\x1b[B', up = '\x1b[A';
  assert.equal(press('\r'), 'a'); assert.equal(press(down, down, '\r'), 'c'); assert.equal(press(up, '\r'), 'c');
  assert.equal(press('3'), 'c'); assert.equal(press('2', '\r', '\x1b'), 'quit');
});
test('long messages wrap without losing anything, and JSON names the app from the first step', () => {
  const s = `Edits in C:\\${'long'.repeat(20)} are in the way of updating main.`, L = wrap(s, 40);
  assert.ok(L.every((x) => x.length <= 40)); assert.equal(L.join('').replace(/ /g, ''), s.replace(/ /g, '')); assert.deepEqual(wrap('short', 40), ['short']);
  const r = repo({ 'package.json': { name: 'shop', scripts: { start: 'node s.js' } }, 's.js': "require('http').createServer()" });
  assert.equal(JSON.parse(r.pfi('--here', '--json').stdout.split('\n')[0]).name, 'shop');
});
test('try runs an app without installing it, and still asks first', async () => {
  const r = repo({ 'index.html': '<h1>hi</h1>' });
  assert.equal(r.pfi('try').status, 12);
  await running(r, async (url) => { assert.match((await get(url)).body, /hi/); assert.equal(r.pfi('try').status, 10); }, ['try', '--yes']);
  assert.ok(!fs.existsSync(path.join(r.d, 'start')));
  const t = repo({ 'src-tauri/tauri.conf.json': { productName: 'x', version: '1' }, 'src-tauri/Cargo.toml': '[package]\nname = "x"\n' }); assert.equal(t.pfi('try', '--yes').status, 2);
});
test('backend: what each kind of site or server needs', () => {
  const see = (files) => { const { app } = detect(repo(files).root, { checkRuntimes: false }); return [app.kind, app.backend.map((b) => `${b.evidence} ${b.needs}`).join('|')]; };
  const site = (x) => ({ 'package.json': { dependencies: { vite: '1', ...x } }, 'index.html': '' });
  assert.deepEqual(see(site()), ['site', '']);
  assert.match(see({ ...site(), 'src/a.ts': "\nfetch('/api/x')" })[1], /^src\/a\.ts:2 .*nothing in this repo answers/);
  assert.match(see({ ...site(), 'vercel.json': {}, 'src/a.ts': "fetch(`/api/x`)" })[1], /made to run on Vercel/);
  assert.match(see({ ...site(), 'vite.config.ts': "export default { server: { proxy: { '/api': 'http://localhost:8000' } } }" })[1], /vite\.config\.ts:1 Gets its data from http:\/\/localhost:8000/);
  assert.equal(see({ ...site(), 'vite.config.ts': "export default {\n // proxy: { '/api': 'http://localhost:8000' }\n}" })[1], '');
  assert.match(see(site({ '@supabase/supabase-js': '2' }))[1], /Uses Supabase/);
  assert.match(see({ 'package.json': { scripts: { start: 'node s.js' }, dependencies: { express: '4', mssql: '1', msnodesqlv8: '1' } } })[1], /^package\.json:1 Needs SQL Server, installed and running\.$/);
  assert.match(see({ 'requirements.txt': 'flask\npsycopg2-binary==2\n', 'app.py': '', '.env.example': 'A=' })[1], /requirements\.txt:2 Needs PostgreSQL.*copy \.env\.example/);
});
test('a backend inside Vite dev server: runs dev, not the build', () => {
  const r = repo({ 'package.json': { name: 'x', scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' }, devDependencies: { vite: '1' } }, 'index.html': '', 'vite.config.js': "export default { plugins: [{ configureServer(s) { s.middlewares.use('/api', f) } }] }" });
  const p = JSON.parse(r.pfi('plan', '--here', '--json').stdout);
  assert.equal(p.app, 'server'); assert.ok(!p.steps.some((s) => s.step === 'build')); assert.deepEqual(p.steps.find((s) => s.step === 'start').runs, ['npm.cmd run dev']);
});
test('publishing: says where, and only gives web addresses', () => {
  const at = (files, remote) => { const r = repo(files); if (remote) { spawnSync('git', ['init', '-q'], { cwd: r.root }); spawnSync('git', ['remote', 'add', 'origin', remote], { cwd: r.root }); } return publishing(r.root, r.root); };
  assert.equal(at({ 'package.json': {} }), null);
  assert.deepEqual(at({ 'package.json': { devDependencies: { 'gh-pages': '1' } } }, 'https://github.com/Me/site.git'), { where: 'GitHub Pages', url: 'https://me.github.io/site/' });
  assert.equal(at({ '.github/workflows/d.yml': 'uses: actions/deploy-pages@v4' }, 'git@github.com:Me/me.github.io.git').url, 'https://me.github.io/');
  assert.equal(at({ CNAME: 'x.example\n' }).url, 'https://x.example/'); assert.deepEqual(at({ 'netlify.toml': '' }), { where: 'Netlify', url: null });
  assert.equal(at({ 'package.json': { homepage: 'file:///C:/Windows/System32/calc.exe' } }), null); assert.equal(at({ 'package.json': { homepage: 'https://github.com/me/x#readme' } }), null);
});
test('menu: a site starts on running it, a server on installing', () => {
  const s = { git: false, root: 'r' }, ids = (kind, published) => menuItems(s, { ready: true, kind, runs: true, published }).map((i) => i.id);
  assert.deepEqual(ids('site', { url: 'https://x/' }), ['try', 'here', 'web', 'plan', 'quit']); assert.deepEqual(ids('site', { url: null }), ['try', 'here', 'plan', 'quit']);
  const server = menuItems(s, { ready: true, kind: 'server', runs: true }); assert.equal(server[firstChoice(server, s)].id, 'here'); assert.ok(server.some((i) => i.id === 'try'));
});
