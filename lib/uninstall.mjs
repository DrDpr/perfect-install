import fs from 'node:fs';
import path from 'node:path';
import { EXIT } from './codes.mjs';
import { findRoot } from './app.mjs';
import { shortcutPath, shortcutRepo, removeEntry } from './shortcut.mjs';
import { isAllowed } from './trust.mjs';
import { allowKey } from './plan.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// Is this repo's app installed? { installed, elsewhere }. elsewhere: a Start menu entry with this name belongs to another folder.
export function installState(target, root) {
  const { recipe, ctx } = target;
  if (recipe.start) {
    const file = shortcutPath(ctx.name);
    if (!fs.existsSync(file)) return { installed: false };
    const owner = shortcutRepo(file);
    return same(owner, root) || same(owner, findRoot(root, false).root) ? { installed: true } : { installed: false, elsewhere: owner || 'another folder' };
  }
  if (recipe.owner) {
    const owner = recipe.owner(ctx);
    return !owner ? { installed: false } : same(owner, fs.realpathSync.native(ctx.appDir)) ? { installed: true } : { installed: false, elsewhere: owner };
  }
  // The name comes from the repo, so only a repo the user allowed can point pfi at an installed app.
  if (!recipe.remove) return { installed: false, unsupported: true };
  return { installed: isAllowed(root, allowKey(target)) !== 'new' && fs.existsSync(recipe.meta(ctx).exe) };
}

// Undoes an install. Keeps the repo folder and the app's data, and never touches an open app.
export async function uninstall(target, root, done = () => {}) {
  const { recipe, ctx } = target;
  const meta = recipe.meta(ctx), name = meta.name;
  const no = (code, message) => ({ ok: false, code, message });
  const s = installState(target, root);
  if (s.unsupported) return no(EXIT.notSupported, `pfi can't uninstall ${name}. ${recipe.id === 'android' ? 'Uninstall it on your phone.' : ''}`.trim());
  if (s.elsewhere) return no(EXIT.notTaken, `${name} was installed from ${s.elsewhere}, not from here. Uninstall it there.`);
  if (!s.installed) return { ok: true, code: EXIT.installed, message: `${name} isn't installed by pfi, so there is nothing to remove.` };
  const open = () => recipe.isRunning(meta, ctx) && no(EXIT.appRunning, `${name} is open; nothing was removed. Close it, then try again.`);
  if (open()) return open();
  if (recipe.start) {
    removeEntry(ctx.name);
  } else {
    const problem = await recipe.remove(ctx);
    if (problem) return no(EXIT.notTaken, problem);
    // The uninstaller hands over to a copy of itself and returns at once, so watch for the result.
    for (let i = 0; i < 120 && fs.existsSync(meta.exe); i++) await sleep(500);
  }
  if (fs.existsSync(meta.exe)) return no(EXIT.notTaken, `${name} is still there. Remove it in Windows Settings, under Apps.`);
  done(root, target);
  return { ok: true, code: EXIT.installed, message: `${name} is uninstalled. ${recipe.fromRepo ? 'This folder is still here.' : "This folder and the app's data are still here."}` };
}
