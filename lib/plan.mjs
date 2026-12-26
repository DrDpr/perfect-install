import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.mjs';
import { isAllowed } from './trust.mjs';
import { runtimeCheck } from './detect.mjs';
import { which } from './tools.mjs';
import { temporary, keepPath } from './keep.mjs';
import { wantsWindow } from './window.mjs';
import { installedElsewhere } from './history.mjs';

// Text from a repo can hold control characters that hide or rewrite what's on screen. Show them as \xNN.
export const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`);

// The repo's build command, if it has one, and where it comes from.
export function buildCommand({ recipe, ctx, cfg }) {
  return typeof cfg.build === 'string' && cfg.build.trim() ? { command: cfg.build, from: CONFIG } : { command: recipe.buildCommand(ctx), from: `the ${recipe.id} recipe` };
}
// What the user allows: how the app is built and how it is started.
export const allowKey = (target) => [buildCommand(target).command, target.recipe.start?.(target.ctx)].filter(Boolean).join(' && ');

// The repo's own commands that a command sets off, following "npm run x" through package.json.
export function followScripts(appDir, command, extra = []) {
  const found = [], seen = new Set(), known = {};
  const scriptsIn = (dir) => { try { return known[dir] ??= JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, '')).scripts || {}; } catch { return known[dir] = {}; } };
  const visit = (cmd, dir = appDir) => {
    for (const m of String(cmd).matchAll(/\b(?:node(?:\.exe)?\s+--run|(?:npm|pnpm|yarn|bun)(?:\.cmd)?)\s+((?:(?:--dir|--prefix|--cwd|-C)[= ]\S+\s+|-[\w-]+\s+)*)(?:run\s+)?([\w:.-]+)/g)) {
      // "pnpm --dir web build" runs web's script. Only folders inside this one are read.
      const other = m[1].match(/(?:--dir|--prefix|--cwd|-C)[= ](\S+)/)?.[1];
      const at = other ? path.resolve(dir, other) : dir;
      if (at !== dir && !at.startsWith(appDir + path.sep)) continue;
      const file = [path.relative(appDir, at).replace(/\\/g, '/'), 'package.json'].filter(Boolean).join('/');
      for (const name of [`pre${m[2]}`, m[2], `post${m[2]}`]) {
        if (seen.has(`${at} ${name}`) || !Object.hasOwn(scriptsIn(at), name)) continue;
        seen.add(`${at} ${name}`);
        found.push({ command: String(scriptsIn(at)[name]), from: `${file} "${name}"` });
        visit(scriptsIn(at)[name], at);
      }
    }
  };
  visit(command);
  for (const e of extra) { found.push(e); visit(e.command); }
  return found;
}

export function makePlan({ root, branch }, target, o) {
  const { recipe, ctx, app } = target;
  const b = buildCommand(target);
  const steps = [];
  if (o.build && !o.here && branch) steps.push({ step: 'pull', runs: [`git fetch origin ${branch}`, `git merge --ff-only origin/${branch}`] });
  const packs = o.build && recipe.packages(ctx);
  if (packs) steps.push({ step: 'packages', in: packs.cwd, runs: [packs.command], from: `the ${recipe.id} recipe, because ${packs.why}`, sets_off: followScripts(packs.cwd, '', installScripts(packs.cwd)) });
  if (o.build && b.command) steps.push({ step: 'build', in: ctx.appDir, runs: [b.command], from: b.from, sets_off: followScripts(ctx.appDir, b.command, recipe.alsoRuns?.(ctx)) });
  steps.push({ step: 'wait', note: 'until the app is closed' });
  ctx.window = wantsWindow(o, target);
  const { starts, ...how } = recipe.installs(ctx);
  steps.push({ step: 'install', ...how });
  if (starts) steps.push({ step: 'start', note: 'later, when you open it', in: ctx.appDir, runs: [starts], from: typeof target.cfg.start === 'string' ? CONFIG : `the ${recipe.id} recipe`, sets_off: followScripts(ctx.appDir, starts) });
  const notes = missingTools(target).concat(recipe.blocked?.() || [], (app.backend || []).map((b) => `${b.needs} (${b.evidence})`));
  const temp = recipe.fromRepo && temporary(root);
  if (temp) notes.push(`This repo is in ${temp}, and the app runs from it. Install with --keep to copy it to ${keepPath(root)} first.`);
  const other = installedElsewhere(target, root);
  if (other) notes.push(`${recipe.meta(ctx).name} is already installed from ${other}, and this would replace it. Without a terminal, that needs --replace.`);
  return { root, app: app.kind, path: app.path, recipe: recipe.id, steps, notes, allowed: isAllowed(root, allowKey(target)) };
}

// A repo's own package.json scripts that installing its packages sets off.
export function installScripts(dir) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, '')).scripts || {};
    return ['preinstall', 'install', 'postinstall', 'prepare'].filter((k) => s[k]).map((k) => ({ command: String(s[k]), from: `package.json "${k}"` }));
  } catch { return []; }
}

const GET = {
  pnpm: 'Get it with: npm install -g pnpm', yarn: 'Get it with: npm install -g yarn', bun: 'Get it at https://bun.sh',
  uv: 'Get it at https://docs.astral.sh/uv', poetry: 'Get it at https://python-poetry.org',
};
export function missingTools({ recipe, ctx }) {
  // Corepack or npm can add these; pfi doesn't install programs on its own.
  const pm = /^(pnpm|yarn|bun|uv|poetry)$/.test(ctx.manager || '') && !which(ctx.manager) ? [`${ctx.manager} is missing. This repo uses it to install its packages. ${GET[ctx.manager]}`] : [];
  return pm.concat(recipe.needs(ctx).map((k) => runtimeCheck(k)).filter((r) => !r.have).map((r) => `${r.runtime} is missing. Get it at ${r.get}`));
}

export function planText(p) {
  const L = [clean(p.root), ''];
  for (const s of p.steps) {
    const label = { pull: 'Pull', packages: 'Packages', start: 'Start', build: 'Build', wait: 'Wait', install: 'Install' }[s.step].padEnd(9);
    if (s.note) L.push(`${label}${clean(s.note)}`);
    (s.runs || []).forEach((r, i) => L.push(`${i || s.note ? ' '.repeat(9) : label}${clean(r)}`));
    if (s.in) L.push(`         in ${clean(s.in)}, from ${s.from}`);
    if (s.sets_off?.length) { L.push('         which runs these from the repo:'); for (const x of s.sets_off) L.push(`           ${clean(x.command)}   (${clean(x.from)})`); }
  }
  for (const n of p.notes) L.push('', `Note: ${clean(n)}`);
  L.push('', { yes: 'You have allowed this repo.', new: "You haven't allowed this repo yet. pfi will ask first.", changed: 'The commands changed since you allowed this repo. pfi will ask again.' }[p.allowed]);
  L.push('Nothing was run.');
  return L;
}
