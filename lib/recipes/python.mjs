import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { makeShortcut, shortcutPath, appName } from '../shortcut.mjs';
import { isMarkedRunning } from '../running.mjs';
import { which } from '../tools.mjs';

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const VENV = '.venv\\Scripts\\python.exe';
const MANIFESTS = ['requirements.txt', 'pyproject.toml', 'setup.py', 'uv.lock', 'poetry.lock'];
const stampOf = (dir) => createHash('sha256').update(MANIFESTS.map((f) => read(path.join(dir, f))).join('\0')).digest('hex');

// The file and module that start the app, or null when it isn't clear.
export function pythonStart(dir, framework) {
  const names = fs.readdirSync(dir).filter((f) => /^[\w-]+\.py$/.test(f) && f !== 'setup.py' && !/^(tests?\.|test_|conftest)|_test\.py$/.test(f));
  const src = Object.fromEntries(names.map((f) => [f, read(path.join(dir, f))]));
  const mod = (f) => f.slice(0, -3);
  const main = (f) => /if\s+__name__\s*==\s*['"]__main__['"]/.test(src[f]);
  const order = ['main.py', 'app.py', 'run.py', 'server.py', '__main__.py'];
  const sorted = [...order.filter((f) => names.includes(f)), ...names.filter((f) => !order.includes(f))];
  if (framework === 'Django' && names.includes('manage.py')) return 'manage.py runserver';
  if (framework === 'Streamlit') { const f = sorted.find((x) => /import streamlit/.test(src[x])); return f ? `-m streamlit run ${f}` : null; }
  if (framework === 'FastAPI' || framework === 'Starlette') {
    const f = sorted.find((x) => /^\w+\s*=\s*(FastAPI|Starlette)\(/m.test(src[x]));
    if (f) return main(f) ? f : `-m uvicorn ${mod(f)}:${src[f].match(/^(\w+)\s*=\s*(?:FastAPI|Starlette)\(/m)[1]}`;
  }
  // Flask's own settings file names the app.
  const flaskApp = framework === 'Flask' && read(path.join(dir, '.flaskenv')).match(/^(?:export\s+)?FLASK_APP\s*=\s*["']?([\w.:]+)["']?\s*$/m)?.[1];
  if (flaskApp) return `-m flask --app ${flaskApp} run`;
  if (framework === 'Flask') { const f = sorted.find((x) => /\bFlask\(|^\w+\s*=\s*create_app\(/m.test(src[x])); if (f && !names.some(main)) return `-m flask --app ${mod(f)} run`; }
  const known = sorted.find((f) => order.includes(f));
  if (known) return known;
  const mains = names.filter(main);
  return mains.length === 1 ? mains[0] : names.length === 1 ? names[0] : null;
}

// Python apps. They run from the repo in its own .venv, never the system Python.
export default {
  id: 'python',
  label: 'Python app',
  ready: true,
  opensInBrowser: true,
  done: (ctx) => `Open it from the Start menu.${ctx.window ? ' It opens in its own window, which keeps its own data.' : ''}`,
  fromRepo: true,

  resolve(dir, part, root, cfg) {
    const manager = part.manager === 'uv' && which('uv') ? 'uv' : part.manager === 'poetry' && which('poetry') ? 'poetry' : 'pip';
    const file = cfg.start ? null : pythonStart(dir, part.framework);
    const start = cfg.start || (file && `${manager === 'poetry' ? 'poetry run python' : VENV} ${file}`);
    if (!start) return null;
    const toml = read(path.join(dir, 'pyproject.toml'));
    return { root, appDir: dir, appPath: part.path, start, manager,
      name: appName(toml.match(/^name\s*=\s*["']([^"']+)/m)?.[1] || path.basename(path.resolve(dir)), root), version: toml.match(/^version\s*=\s*["']([^"']+)/m)?.[1] || null };
  },
  needs: () => ['python'],
  packages(ctx) {
    const has = (f) => fs.existsSync(path.join(ctx.appDir, f));
    const stamp = path.join(ctx.appDir, '.venv', '.pfi-packages');
    if (ctx.manager === 'poetry') return { command: 'poetry install', cwd: ctx.appDir, why: 'Poetry manages the packages' };
    if (has(VENV) && read(stamp) === stampOf(ctx.appDir)) return null;
    if (ctx.manager === 'uv') return { command: 'uv sync', cwd: ctx.appDir, why: 'packages are missing or out of date' };
    const what = has('requirements.txt') ? '-r requirements.txt' : has('pyproject.toml') || has('setup.py') ? '-e .' : null;
    const cmds = [has(VENV) ? null : `${which('python') ? 'python' : 'py -3'} -m venv .venv`, what && `${VENV} -m pip install --disable-pip-version-check ${what}`].filter(Boolean);
    return cmds.length ? { command: cmds.join(' && '), cwd: ctx.appDir, why: has(VENV) ? 'packages may be out of date' : 'the app needs its own Python folder (.venv)' } : null;
  },
  packagesDone(ctx) {
    const d = path.join(ctx.appDir, '.venv');
    if (!fs.existsSync(d)) return;
    fs.writeFileSync(path.join(d, '.pfi-packages'), stampOf(ctx.appDir));
    if (!fs.existsSync(path.join(d, '.gitignore'))) fs.writeFileSync(path.join(d, '.gitignore'), '*\n');
  },
  // Older pinned packages often have no ready-made download for a new Python, and building them here rarely works.
  advice(ctx, log) {
    const pkg = log.match(/Failed building wheel for ([\w.-]+)|Failed to build '?([\w.-]+)'? when getting requirements/);
    const have = read(path.join(ctx.appDir, '.venv', 'pyvenv.cfg')).match(/^version(?:_info)?\s*=\s*(\d+\.(\d+))/m);
    if (!pkg || !have || have[2] <= 12) return null;
    return `${pkg[1] || pkg[2]} couldn't be built for Python ${have[1]}. This repo probably expects an older Python. Install Python 3.12 from https://python.org, run "py -3.12 -m venv --clear .venv" in ${ctx.appDir}, then try again.`;
  },
  buildCommand: () => null,
  start: (ctx) => ctx.start,
  installs: (ctx) => ({ note: `add "${ctx.name}" to the Start menu${ctx.window ? ", opening in its own window" : ""}`, starts: ctx.start }),
  meta: (ctx) => ({ name: ctx.name, version: ctx.version, bin: null, exe: shortcutPath(ctx.name) }),
  artifact: (ctx) => ({ file: ctx.appDir, mtime: Date.now() }),
  isRunning: (_meta, ctx) => isMarkedRunning(ctx.appDir),
  place: async (ctx) => { await makeShortcut(ctx.name, ctx.root, ctx.appPath, 'python', ctx.window); },
  verify: (meta, art) => fs.existsSync(meta.exe) && fs.statSync(meta.exe).mtimeMs >= art.mtime - 5000,
};
