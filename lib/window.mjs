import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { home } from './running.mjs';
import { shortcutPath, shortcutWindow } from './shortcut.mjs';

// A web app in a window of its own: Edge or Chrome without tabs or an address bar, and no terminal window for the server.
const at = (...p) => [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean).map((d) => path.join(d, ...p)).find((f) => fs.existsSync(f));
// [program, first arguments], or null. PFI_WINDOW_SCRIPT is a test hook: a Node script that stands in for the browser.
export function appBrowser() {
  if (process.env.PFI_WINDOW_SCRIPT) return [process.execPath, [process.env.PFI_WINDOW_SCRIPT]];
  const f = at('Microsoft', 'Edge', 'Application', 'msedge.exe') || at('Google', 'Chrome', 'Application', 'chrome.exe');
  return f ? [f, []] : null;
}
const spot = (appDir) => path.join(home(), 'windows', createHash('sha256').update(path.resolve(appDir).toLowerCase()).digest('hex').slice(0, 16));

// Each app has its own browser profile. That keeps its data apart, and the program runs exactly as long as the window is open.
export function openWindow(url, appDir) {
  const [program, first] = appBrowser();
  const dir = path.join(spot(appDir), 'browser');
  fs.mkdirSync(dir, { recursive: true });
  return spawn(program, [...first, `--app=${url}`, `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--disable-background-mode', '--disable-sync'], { stdio: 'ignore' });
}

export const logOf = (appDir) => path.join(spot(appDir), 'app.log');
// Runs this same command again with no window. What it prints goes to a log.
export function relaunchHidden(appDir) {
  const log = logOf(appDir);
  fs.mkdirSync(path.dirname(log), { recursive: true });
  let big = false; try { big = fs.statSync(log).size > 1e6; } catch { /* the first time */ }
  const to = fs.openSync(log, big ? 'w' : 'a');
  spawn(process.execPath, process.argv.slice(1), { detached: true, windowsHide: true, stdio: ['ignore', to, to], env: { ...process.env, PFI_HIDDEN: '1' } }).unref();
}

// Only apps that open in a browser can have one. offer: worth asking about, because it surely has a page.
export const canWindow = (target) => !!target?.recipe?.opensInBrowser;
export const offerWindow = (target) => canWindow(target) && ['site', 'server'].includes(target.app.kind) && !!appBrowser();
// What was asked for now, else how it was installed before, else the repo's setting.
export const wantsWindow = (o, target) => canWindow(target) && (o.window ?? shortcutWindow(shortcutPath(target.ctx.name)) ?? target.cfg.window === true);
