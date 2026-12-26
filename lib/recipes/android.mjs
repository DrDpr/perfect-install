import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { which } from '../tools.mjs';
import { safeName } from '../shortcut.mjs';

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
function adb(args, timeout = 20000) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
  const inSdk = path.join(sdk, 'platform-tools', 'adb.exe');
  const bin = which('adb') || (path.isAbsolute(inSdk) && fs.existsSync(inSdk) ? inSdk : null);
  if (!bin) return { found: false, ok: false, out: '' };
  const r = spawnSync(bin, args, { encoding: 'utf8', timeout, windowsHide: true });
  return { found: true, ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}` };
}
const phones = () => adb(['devices']).out.split(/\r?\n/).filter((l) => /\tdevice$/.test(l)).map((l) => l.split('\t')[0]);

// Android apps: a debug build with the repo's own Gradle, sent to one connected phone.
export default {
  id: 'android',
  label: 'Android app',
  ready: true,
  leavesFile: true,

  resolve(dir, part, root) {
    let top = dir;
    while (!fs.existsSync(path.join(top, 'gradlew.bat'))) { if (path.resolve(top) === path.resolve(root)) return null; top = path.dirname(top); }
    const module = path.relative(top, dir).split(path.sep).filter(Boolean);
    if (module.some((m) => !/^[\w.-]+$/.test(m))) return null; // these names go into a command
    const g = read(path.join(dir, 'build.gradle')) || read(path.join(dir, 'build.gradle.kts'));
    return { root, appDir: top, module: dir, task: `${module.map((m) => `:${m}`).join('')}${module.length ? ':' : ''}assembleDebug`,
      id: g.match(/applicationId\s*=?\s*["']([\w.]+)["']/)?.[1] || null, version: g.match(/versionName\s*=?\s*["']([^"']+)["']/)?.[1] || null, name: safeName(path.basename(path.resolve(top))) };
  },
  needs: () => ['java'],
  // Checked before the long build, so a missing phone doesn't waste it.
  blocked() {
    if (!adb(['version']).found) return 'This needs the Android SDK platform tools (adb). Get them at https://developer.android.com/tools/releases/platform-tools';
    const n = phones().length;
    return n === 1 ? null : n ? 'More than one phone is connected. Leave only the one to install on.' : 'No phone is connected. Plug one in with USB debugging on, and accept the prompt on it.';
  },
  packages: () => null,
  buildCommand: (ctx) => `.\\gradlew.bat ${ctx.task}`,
  installs: () => ({ runs: ['adb install -r <the built .apk>'] }),
  meta: (ctx) => ({ name: ctx.name, version: ctx.version, bin: null, exe: '', id: ctx.id }),
  artifact(ctx, notBefore = 0) {
    const d = path.join(ctx.module, 'build', 'outputs', 'apk', 'debug');
    let files = []; try { files = fs.readdirSync(d).filter((f) => f.endsWith('.apk')); } catch { return null; }
    // Gradle leaves the file alone when nothing changed, so an older one is still this build's result.
    void notBefore;
    return files.map((f) => ({ file: path.join(d, f), mtime: fs.statSync(path.join(d, f)).mtimeMs })).sort((a, b) => b.mtime - a.mtime)[0] || null;
  },
  isRunning: (meta) => !!meta.id && /^\d+/.test(adb(['shell', 'pidof', meta.id]).out.trim()),
  async place(ctx, art) { ctx.sent = adb(['-s', phones()[0] || '', 'install', '-r', art.file], 300000); },
  verify: (_meta, _art, ctx) => !!ctx.sent?.ok && /Success/.test(ctx.sent.out),
  done: 'Open it on your phone.',
};
