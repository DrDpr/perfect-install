import fs from 'node:fs';
import path from 'node:path';
import { NODE_LOCKS } from './rules.mjs';

const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };

// The folder that owns a Node app's packages: the nearest one up to root with a lockfile, else the app's own.
function nodeHome(appDir, root) {
  for (let d = appDir; ; d = path.dirname(d)) {
    const lock = NODE_LOCKS.find(([f]) => fs.existsSync(path.join(d, f)));
    if (lock) return { dir: d, file: lock[0], manager: lock[1] };
    if (path.resolve(d) === path.resolve(root) || path.dirname(d) === d) return { dir: appDir, file: null, manager: 'npm' };
  }
}
export const nodeManager = (appDir, root) => nodeHome(appDir, root).manager;
// pnpm skips the setup scripts of packages the repo didn't approve, then calls the whole install a failure.
// Keep them skipped, but let the build say whether it needed them.
export const PNPM_ENV = { PNPM_CONFIG_STRICT_DEP_BUILDS: 'false' };
// What to add to a failure when scripts were skipped.
export function skippedScripts(log) {
  const m = log.match(/Ignored build scripts:\s*([^\n]+)/);
  return m ? `pnpm skipped setup scripts from these packages, which may be why: ${m[1].trim().replace(/\.$/, '')}. If you trust them, run "pnpm approve-builds" in the repo and try again.` : null;
}
const exe = (m) => (process.platform === 'win32' && m !== 'bun' ? `${m}.cmd` : m);
export const runScript = (manager, name) => `${exe(manager)} run ${name}`;
// Starts a package's own command, and never downloads one. ("yarn exec" can't find them on Windows.)
export const runBin = (manager, cmd) => (manager === 'npm' ? `npx.cmd --no-install ${cmd}` : manager === 'bun' ? `bun run ${cmd}` : manager === 'yarn' ? `${exe('yarn')} run ${cmd}` : `${exe(manager)} exec ${cmd}`);

// npm notes what it installed in node_modules/.package-lock.json. Compare that with the lockfile.
function npmOutdated(dir) {
  const want = json(path.join(dir, 'package-lock.json'))?.packages, have = json(path.join(dir, 'node_modules', '.package-lock.json'))?.packages;
  if (!want || !have) return false;
  return Object.entries(want).some(([k, p]) => k.includes('node_modules/') && !p.optional && !p.devOptional && !p.peer && !p.link && !p.inBundle && !p.os && !p.cpu && have[k]?.version !== p.version);
}

// { command, cwd, why } when a Node app's packages are missing or out of date, else null.
export function nodePackages(appDir, root) {
  const pkg = json(path.join(appDir, 'package.json'));
  if (!pkg) return null;
  const { dir, file, manager } = nodeHome(appDir, root);
  const owner = json(path.join(dir, 'package.json')) || pkg;
  if (![pkg, owner].some((p) => p.workspaces || Object.keys({ ...p.dependencies, ...p.devDependencies }).length)) return null;
  const there = fs.existsSync(path.join(dir, 'node_modules'));
  // The others check a finished install in a second, and repair one that stopped halfway.
  if (there && manager === 'npm' && !(file && npmOutdated(dir))) return null;
  const why = !there ? 'packages are missing' : manager === 'npm' ? 'packages are out of date' : `${manager} checks that nothing is missing`;
  // Never "npm ci" over an existing folder: it deletes the folder first.
  const command = manager !== 'npm' ? `${exe(manager)} install --frozen-lockfile`
    : !file ? 'npm.cmd install --no-package-lock --no-audit --no-fund'
    : there ? 'npm.cmd install --no-audit --no-fund' : 'npm.cmd ci --no-audit --no-fund';
  return { command, cwd: dir, why };
}
