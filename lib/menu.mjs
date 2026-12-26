import { stateLines } from './gitstate.mjs';
import { describe } from './detect.mjs';
import { clean } from './plan.mjs';
import { publishedLine } from './published.mjs';
import { wrap } from './tui.mjs';

// The choices for a repo. Each: { id, label, detail, off }. "off" says why it can't be picked now.
export function menuItems(s, { ready, kind, hasBuild, recipe, runs, published, installed, past, window }) {
  if (!ready) return [{ id: 'quit', label: 'Close', detail: '' }];
  const items = [];
  const m = s.main;
  if (s.git) {
    const split = m.ahead > 0 && m.behind > 0;
    items.push({ id: 'latest', label: `Get the latest ${m.name} and install it`,
      detail: m.behind ? `${m.behind} new commit${m.behind === 1 ? '' : 's'}` : m.root !== s.root ? `in ${m.root}` : '',
      off: m.error ? `${m.name} isn't checked out` : split ? `${m.name} and the remote have diverged` : null });
  }
  items.push({ id: 'here', label: 'Install this folder as it is',
    detail: s.git ? [s.branch || 'no branch', s.edits && `${s.edits} unsaved change${s.edits === 1 ? '' : 's'}`].filter(Boolean).join(', ') : '' });
  if (runs) {
    const run = { id: 'try', label: 'Run it here, without installing', detail: 'adds nothing to the Start menu' };
    // Most people want to look at a site, not keep it.
    if (kind === 'site') items.unshift(run); else items.push(run);
  }
  if (published?.url) items.push({ id: 'web', label: 'Open its website', detail: published.url });
  if (kind === 'desktop' && recipe === 'tauri-windows') items.push({ id: 'again', label: 'Install the last build again', detail: hasBuild || '', off: hasBuild ? null : 'nothing has been built yet' });
  if (typeof window === 'boolean') items.push({ id: 'window', label: window ? 'Open it in your browser from now on' : 'Open it in its own window from now on', detail: window ? '' : 'like a desktop app' });
  if (past) items.push({ id: 'history', label: 'Show past installs', detail: past });
  if (installed) items.push({ id: 'uninstall', label: 'Uninstall it', detail: "keeps this folder and the app's data" });
  items.push({ id: 'plan', label: 'Show the commands first', detail: 'runs nothing' }, { id: 'quit', label: 'Close', detail: '' });
  return items;
}
// Start on the safest useful choice: the latest version, unless this folder has work of its own.
export const firstChoice = (items, s) => {
  if (items[0].id === 'try') return 0;
  const latest = items.findIndex((i) => i.id === 'latest' && !i.off);
  const own = s.git && (s.edits || s.branch !== s.main.name);
  return latest >= 0 && !own ? latest : Math.max(0, items.findIndex((i) => i.id === 'here'));
};

const color = !process.env.NO_COLOR;
const c = (code, t) => (color ? `\x1b[${code}m${t}\x1b[0m` : t);
export function menuText(items, at, { title, lines }) {
  const L = ['', `  ${c('33', '\u25C6')} ${c('97', title)}`, ...lines.map((l) => `  ${c('90', l)}`), ''];
  items.forEach((it, i) => {
    const on = i === at, tail = it.off || it.detail;
    L.push(`  ${on ? c('38;2;59;130;246', '\u203A') : ' '} ${c(it.off ? '90' : on ? '97' : '37', `${i + 1}  ${it.label}`)}${tail ? c('90', `  ${tail}`) : ''}`);
  });
  L.push('', `  ${c('90', '\u2191\u2193 or a number to choose \u00B7 Enter \u00B7 Esc closes')}`);
  return L;
}

// Shows a list and resolves with the chosen id, or 'quit'. refresh(redraw) may change the state while it's open.
export function choose(view, refresh) {
  const out = process.stdout, input = process.stdin;
  let prev = 0, at = view().at;
  let moved = false;
  const paint = () => {
    const v = view();
    if (!moved) at = v.at;
    if (at >= v.items.length) at = v.items.length - 1;
    const max = Math.max(20, (out.columns || 80) - 1);
    // Measured without color codes; a wrapped line would break the redraw.
    const L = menuText(v.items, at, { ...v, lines: v.lines.flatMap((l) => wrap(l, max - 2)) }).map((l) => (l.replace(/\x1b\[[0-9;]*m/g, '').length > max ? l.replace(/\x1b\[[0-9;]*m/g, '').slice(0, max - 1) + '\u2026' : l));
    out.write((prev ? `\x1b[${prev}F` : '') + L.map((l) => '\x1b[2K' + l).join('\n') + '\n\x1b[J');
    prev = L.length;
  };
  return new Promise((res) => {
    const done = (id) => { input.off('data', key); input.setRawMode?.(false); input.pause(); out.write('\x1b[?25h'); res(id); };
    const step = (d) => { moved = true; const n = view().items.length; at = (at + d + n) % n; paint(); };
    const key = (d) => {
      const k = d.toString(), items = view().items;
      if (k === '\x1b[A' || k === 'k') step(-1);
      else if (k === '\x1b[B' || k === 'j') step(1);
      else if (k === '\x1b' || k === '\x03' || k === 'q') done('quit');
      else if (/^[1-9]$/.test(k) && items[k - 1]) { moved = true; at = k - 1; paint(); if (!items[at].off) done(items[at].id); }
      else if (k === '\r' || k === '\n') { if (!items[at].off) done(items[at].id); }
    };
    out.write('\x1b[?25l'); input.setRawMode?.(true); input.resume(); input.on('data', key);
    paint();
    refresh?.(() => { if (input.listeners('data').includes(key)) paint(); });
  });
}

export const menuView = (s, online, info) => {
  const items = menuItems(s, info);
  const what = info.app ? describe(info.app) : "pfi can't tell what this repo is";
  return { items, at: firstChoice(items, s), title: clean(info.name), lines: [what, ...stateLines(s, online), ...(info.published ? [publishedLine(info.published)] : []), ...(info.app?.backend || []).map((b) => b.needs), ...(info.problem ? [info.problem] : [])].map(clean) };
};
