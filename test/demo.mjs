// Shows the terminal display against a fake app (slow fake build, fake installer, no real install, no ping).
// Run in a terminal: node test/demo.mjs [--confirm] [--open] [--fail] [--ask] [--ping]
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi-demo-'));
const repo = path.join(d, 'repo'), inst = path.join(d, 'appdata');
fs.mkdirSync(path.join(repo, 'src-tauri'), { recursive: true }); fs.mkdirSync(path.join(inst, 'Demo App'), { recursive: true });
fs.writeFileSync(path.join(repo, 'src-tauri', 'tauri.conf.json'), '{"productName":"Demo App","version":"0.9.0"}');
fs.writeFileSync(path.join(repo, 'src-tauri', 'Cargo.toml'), '[package]\nname = "pfi-demo-app"\n');
const nsis = path.join(repo, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
const fail = process.argv.includes('--fail');
fs.writeFileSync(path.join(d, 'build.mjs'), `import fs from 'node:fs';
for (let i=1;i<=8;i++){ console.log('   Compiling crate-'+i+' v0.'+i+'.0'); await new Promise(r=>setTimeout(r,700)); }
${fail ? "console.error('error[E0425]: cannot find value `x` in this scope'); process.exit(1);" : `fs.mkdirSync(${JSON.stringify(nsis)},{recursive:true}); fs.writeFileSync(${JSON.stringify(path.join(nsis, 'Demo_0.9.0_x64-setup.exe'))},'x');`}`);
fs.writeFileSync(path.join(d, 'install.mjs'), `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(path.join(inst, 'Demo App', 'pfi-demo-app.exe'))},'app');`);
const g = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: repo });
g('init', '-q', '-b', 'main'); g('add', '.'); g('commit', '-qm', 'Add the demo thing');
let app;
if (process.argv.includes('--open')) {
  const exe = path.join(d, 'pfi-demo-app.exe'); fs.copyFileSync(process.execPath, exe);
  app = spawn(exe, ['-e', 'setTimeout(()=>{},9000)'], { stdio: 'ignore', windowsHide: true });
}
const r = spawnSync('node', [path.join(here, '..', 'bin', 'pfi.mjs'), '--repo', repo, '--tui', ...process.argv.filter((a) => a === '--confirm'), ...(process.argv.includes('--ask') ? ['install'] : ['--yes'])], {
  stdio: 'inherit', env: { ...process.env, ...(process.argv.includes('--ping') ? {} : { PFI_NO_PING: '1' }), PFI_HOME: path.join(d, 'home'), PFI_INSTALL_DIR: inst, PFI_BUILD_CMD: `node "${path.join(d, 'build.mjs')}"`, PFI_INSTALL_CMD: `node "${path.join(d, 'install.mjs')}"` } });
app?.kill(); fs.rmSync(d, { recursive: true, force: true });
process.exit(r.status ?? 1);
