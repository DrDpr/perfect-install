import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG, readConfig, writeConfig } from './config.mjs';
import { describe } from './detect.mjs';
import { which } from './tools.mjs';
import { chooseApp } from './choose.mjs';
import { guideText } from './guide.mjs';
import { byId } from './recipes/index.mjs';
import { EXIT } from './codes.mjs';

const HOME = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FOLDER = 'perfect-install';

// Copies pfi itself into the repo. Only ever writes over a folder that is already a copy of pfi.
function copyTool(root, lines) {
  const to = path.join(root, FOLDER);
  if (path.resolve(to) === path.resolve(HOME)) { lines.push(`kept     ${FOLDER}\\ (running from it)`); return true; }
  let name = null;
  try { name = JSON.parse(fs.readFileSync(path.join(to, 'package.json'), 'utf8')).name; } catch { /* not ours, or not there */ }
  const exists = fs.existsSync(to);
  if (exists && name !== 'perfect-install') { lines.push(`There is already a folder called ${FOLDER} that isn't a copy of pfi. Nothing was written.`); return false; }
  for (const d of ['bin', 'lib', 'shims', 'documentation', 'assets']) fs.cpSync(path.join(HOME, d), path.join(to, d), { recursive: true });
  for (const f of ['package.json', 'LICENSE', 'README.md']) fs.copyFileSync(path.join(HOME, f), path.join(to, f));
  lines.push(`${exists ? 'updated ' : 'created '} ${FOLDER}\\`);
  return true;
}

// Sets a repo up: the config, plus the double-click files when the recipe can install.
// Existing files are kept unless force is set. Returns { code, lines }.
export function init(root, found, { recipe: wanted, force, portable, path: at }) {
  const lines = [];
  const has = fs.existsSync(path.join(root, CONFIG));
  const saved = has ? readConfig(root).recipe : null;
  if (wanted && !byId(wanted)) return { code: EXIT.usage, lines: [`There is no recipe called ${wanted}.`] };
  if (wanted && has && saved !== wanted && !force) {
    return { code: EXIT.usage, lines: [`${CONFIG} already uses ${saved || 'no recipe'}. Use --force to replace it.`] };
  }
  const id = wanted || (!force && saved) || found.app?.recipe;
  const recipe = byId(id);
  if (!recipe) {
    const why = found.app ? `This looks like: ${describe(found.app)}. pfi can't install that yet.`
      : found.choices.length ? `This repo has more than one app: ${found.choices.map((c) => c.path).join(', ')}. Choose one with --path.`
      : "pfi can't tell what this repo is.";
    return { code: found.app ? EXIT.notSupported : found.choices.length ? EXIT.whichApp : EXIT.noProject, lines: [`${why} Nothing was written.`] };
  }

  const target = chooseApp(root, { recipe: id, path: at });
  if (target.error) return { code: target.code, lines: [`${target.error} Nothing was written.`] };

  const put = (name, write) => {
    const exists = fs.existsSync(path.join(root, name));
    if (exists && !force) { lines.push(`kept     ${name} (already there)`); return; }
    write(); lines.push(`${exists ? 'replaced' : 'created '} ${name}`);
  };
  if (portable && !copyTool(root, lines)) return { code: EXIT.usage, lines };
  put(CONFIG, () => writeConfig(root, { recipe: id, ...(at ? { path: at } : {}), notes: found.parts.find((p) => p.recipe === id)?.evidence ?? [] }));
  const carried = portable || fs.existsSync(path.join(root, FOLDER, 'bin', 'pfi.mjs'));
  for (const name of ['install.cmd', 'install-here.cmd']) {
    // cmd.exe wants CRLF, whatever the clone's line endings are.
    put(name, () => fs.writeFileSync(path.join(root, name), fs.readFileSync(path.join(HOME, 'shims', carried ? 'portable' : '.', name), 'utf8').replace(/\r?\n/g, '\r\n')));
  }
  put('INSTALL.md', () => fs.writeFileSync(path.join(root, 'INSTALL.md'), guideText(target, carried)));
  if (!carried && !which('pfi')) lines.push('pfi is not on your PATH yet, so these files will not run. Run npm link in the perfect-install folder, or use --portable.');
  return { code: EXIT.installed, lines };
}
