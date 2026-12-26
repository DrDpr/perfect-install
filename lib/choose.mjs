import path from 'node:path';
import { readConfig } from './config.mjs';
import { detect, describe } from './detect.mjs';
import { backendNeeds } from './backend.mjs';
import { byId } from './recipes/index.mjs';
import { EXIT } from './codes.mjs';

// Which app to install, and how: the --recipe flag, then .perfect-install.json, then the sniffer.
// "path" in the config names the app's folder when a repo has several.
export function chooseApp(root, { recipe: flag, path: at }) {
  const cfg = { ...readConfig(root) };
  const had = cfg.path;
  if (at && path.isAbsolute(at)) {
    const inside = path.relative(root, at);
    if (inside.startsWith('..') || path.isAbsolute(inside)) return { code: EXIT.usage, error: `${at} isn't inside ${root}. To work on another repo, use --repo.` };
    at = inside || '.';
  }
  if (at) cfg.path = at.replace(/\\/g, '/').replace(/^\.\/|\/$/g, '') || '.';
  // The saved settings describe the app they were saved for, not another one.
  if (had && cfg.path !== had) for (const k of ['recipe', 'build', 'start']) delete cfg[k];
  const wanted = flag || cfg.recipe;
  if (wanted && !byId(wanted)) return { code: EXIT.usage, error: `There is no recipe called ${wanted}.` };
  const found = detect(root, { only: cfg.path, checkRuntimes: false });

  let app = found.app;
  if (wanted && app?.recipe !== wanted) {
    const fits = found.parts.filter((p) => p.recipe === wanted && (!cfg.path || p.path === cfg.path));
    if (!fits.length) return { code: EXIT.noProject, error: `The ${wanted} recipe found nothing to install in ${path.join(root, cfg.path || '')}.` };
    if (fits.length > 1) found.choices = fits;
    app = fits.length === 1 ? fits[0] : null;
  }
  if (!app && found.choices.length) {
    return { code: EXIT.whichApp, error: `This repo has more than one app: ${found.choices.map((c) => c.path).join(', ')}. Choose one with --path.`, choices: found.choices };
  }
  if (!app) return { code: EXIT.noProject, error: `pfi can't tell what ${path.join(root, cfg.path || '')} is.` };
  const recipe = byId(app.recipe);
  if (!recipe?.ready) return { code: EXIT.notSupported, app, error: `This looks like: ${describe(app)}. ${app.kind === 'library' ? 'It is code for other projects to use, so there is nothing to install.' : "pfi can't install that yet."}` };
  app.backend ??= backendNeeds(root, app, found.parts);
  const ctx = recipe.resolve(path.join(root, app.path), app, root, cfg);
  if (!ctx) {
    if (app.kind === 'cli') return { code: EXIT.notSupported, app, error: `This looks like: ${describe(app)}. Its package.json needs a name, and a "bin" that names the command.` };
    return { code: EXIT.noProject, app, error: recipe.start ? `This looks like: ${describe(app)}. pfi can't tell how to start it. Set "start" in .perfect-install.json to the command that does.`
      : `The ${recipe.id} recipe found nothing to install in ${path.join(root, app.path)}.` };
  }
  return { recipe, ctx, cfg, app };
}
