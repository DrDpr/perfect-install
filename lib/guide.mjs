import fs from 'node:fs';
import path from 'node:path';
import { makePlan, clean } from './plan.mjs';
import { describe } from './detect.mjs';
import { publishing, publishedLine } from './published.mjs';
import { RUNTIMES } from './rules.mjs';

// INSTALL.md: how to install this repo's app, for someone who has never seen it.
export function guideText(target, carried) {
  const { recipe, ctx, app } = target;
  const name = clean(recipe.meta(ctx).name);
  const plan = makePlan({ root: ctx.root }, target, { build: true, here: true });
  const code = (s) => clean(s).replace(/\b(npm|npx|pnpm|yarn)\.cmd\b/g, '$1').replace(/`/g, "'");
  const rel = (d) => path.relative(ctx.root, d).replace(/\\/g, '/');
  const needs = [...new Set(['node', ...recipe.needs(ctx)])].map((k) => `- [${RUNTIMES[k].name}](${RUNTIMES[k].get})`);
  if (recipe.id === 'tauri-windows') needs.push('- Microsoft C++ Build Tools ([setup steps](https://tauri.app/start/prerequisites/))');
  if (recipe.id === 'android') needs.push('- The Android SDK, and a phone with USB debugging on');
  for (const b of app.backend || []) needs.push(`- ${clean(b.needs)}`);
  const web = app.kind === 'site' ? publishing(ctx.root, ctx.appDir) : null;
  const packs = recipe.packages(ctx)?.command || (ctx.manager && recipe.id !== 'python' && fs.existsSync(path.join(ctx.appDir, 'package.json')) ? `${ctx.manager} install` : null);
  const hand = [];
  const cd = rel(ctx.appDir); if (cd) hand.push(`cd ${code(cd)}`);
  if (packs) hand.push(...code(packs).split(' && '));
  for (const s of plan.steps) if (s.step === 'build' || s.step === 'start') hand.push(...s.runs.filter((x) => !x.startsWith('pfi:')).map(code));
  const pages = recipe.serves && ctx.start.startsWith('pfi:');
  const last = pages ? 'Then open the `index.html` it leaves in a browser, through any local web server.' : recipe.id === 'tauri-windows' ? `Then open the installer in \`${rel(path.join(ctx.tauri, 'target', 'release', 'bundle', 'nsis'))}\`.` : recipe.id === 'android' ? 'Then copy the `.apk` it made to your phone and open it.' : '';
  return `# Installing ${name}

${describe(app)}, for Windows.
${web ? `\n${publishedLine(web)}${web.url ? ` Look here first: ${clean(web.url)}` : ''}\n` : ''}
## You need

${needs.join('\n')}

## The easy way

Double-click \`install.cmd\` and choose what to install. It shows the commands and asks before it runs anything.

\`install-here.cmd\` skips the menu and installs this folder as it is. Use it after you change something.
${carried ? '' : '\nBoth need `pfi` (perfect-install) on your PATH.\n'}
${recipe.start ? `To run it without installing it, use \`${carried ? 'node perfect-install/bin/pfi.mjs' : 'pfi'} try\`.\n\n` : ''}## With an agent

Ask it to read this file${carried ? ' and `perfect-install/documentation/scripts-and-agents.md`' : ''}, run \`${carried ? 'node perfect-install/bin/pfi.mjs' : 'pfi'} plan --here\`, and show you the result before installing.

## By hand
${hand.length ? `
\`\`\`
${[...new Set(hand)].join('\n')}
\`\`\`
` : ''}${last ? `\n${last}\n` : ''}`;
}
