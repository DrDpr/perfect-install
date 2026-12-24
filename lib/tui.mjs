import { EventEmitter } from 'node:events';

const color = !process.env.NO_COLOR;
const c = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const rgb = (r, g, b, s) => c(`38;2;${r};${g};${b}`, s);
const dim = (s) => c('90', s), white = (s) => c('97', s);
const blue = (s) => rgb(59, 130, 246, s), green = (s) => rgb(16, 185, 129, s), amber = (s) => c('33', s), red = (s) => c('31', s);

// Header rule: blue to violet to green, as wide as the window with the same margin on both sides.
export function hud(columns) {
  const n = Math.max(2, (columns || 80) - 4);
  const stops = [[59, 130, 246], [167, 139, 250], [16, 185, 129]];
  let out = '';
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * 2, k = Math.min(1, Math.floor(t)), f = t - k;
    const [a, b] = [stops[k], stops[k + 1]];
    out += rgb(...a.map((v, j) => Math.round(v + (b[j] - v) * f)), '\u2500');
  }
  return out;
}

const STEPS = [['locate', 'Find main'], ['pull', 'Pull'], ['allow', 'Allow'], ['packages', 'Packages'], ['build', 'Build'], ['wait', 'App closed'], ['install', 'Install']];

// Break at spaces, and inside a word only when it is wider than the line (long paths).
export function wrap(s, n) {
  const L = [];
  while (s.length > n) {
    const at = s.lastIndexOf(' ', n);
    L.push(s.slice(0, at > 0 ? at : n));
    s = s.slice(at > 0 ? at + 1 : n);
  }
  return [...L, s];
}

// How many rows these lines take now. The terminal wraps lines again when the window gets narrower.
export const rows = (lines, columns) => lines.reduce((n, l) => n + Math.max(1, Math.ceil(l.replace(/\x1b\[[0-9;]*m/g, '').length / (columns || 80))), 0);

const BUSY = new Set(['packages', 'build']);

export function tuiReporter() {
  const keys = new EventEmitter();
  const st = Object.fromEntries(STEPS.map(([id, label]) => [id, { label, status: 'pending', detail: '', lines: [] }]));
  const app = {}; const tail = []; let result = null, prev = [], tick = 0, buildStart = 0;
  const out = process.stdout;
  const width = () => Math.max(40, (out.columns || 80) - 4);
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '\u2026' : s);

  function glyph(s) {
    if (s.status === 'ok') return green('\u2713');
    if (s.status === 'fail') return red('\u2715');
    if (s.status === 'skip') return dim('\u2013');
    if (s.status === 'wait') return amber(tick % 4 < 2 ? '\u25CF' : '\u25CB');
    if (s.status === 'start') return blue(tick % 4 < 2 ? '\u25CF' : '\u25CB');
    return dim('\u00B7');
  }
  function lines() {
    const L = [''];
    L.push(`  ${amber('\u25C6')} ${white(app.name || 'Install')}${app.version ? dim('  ' + app.version) : ''}`);
    L.push('  ' + hud(out.columns));
    const row = (k, v) => v && L.push(`  ${dim(k.toUpperCase().padEnd(9))}${v}`);
    row('Built', app.builtAt && `${app.builtAt}  ${dim('(' + app.builtAgo + ')')}`);
    row('Commit', app.commit && cut(app.commit, 60));
    row('Replaces', app.replaces);
    if (app.builtAt || app.commit) L.push('');
    for (const [id] of STEPS) {
      const s = st[id];
      if ((id === 'allow' || id === 'packages') && s.status === 'pending') continue; // only shown when it matters
      // A failure is written out in full under the list, so it isn't repeated cut short here.
      let d = s.status === 'fail' && result?.message === s.detail ? '' : s.detail || '';
      if (BUSY.has(id) && s.status === 'start') d = `${Math.floor((Date.now() - buildStart) / 1000)}s`;
      const txt = s.status === 'wait' ? amber(cut(d, width() - 16)) : dim(cut(d, width() - 16));
      L.push(`  ${glyph(s)}  ${(s.status === 'pending' ? dim : white)(s.label.padEnd(11))}${txt}`);
      if (BUSY.has(id) && s.status === 'start') for (const t of tail.slice(-4)) L.push('       ' + dim(cut(t, width() - 6)));
      if (s.status === 'wait') {
        // Wrapped, never cut: a hidden end of a command is the part you'd want to see.
        for (const x of s.lines) for (let i = 0; i < x.length; i += width() - 6) L.push('       ' + x.slice(i, i + width() - 6));
        L.push('       ' + dim(s.hint || (s.confirm ? 'Enter installs \u00B7 Esc stops' : 'Enter checks again \u00B7 Esc stops')));
      }
    }
    if (result) {
      L.push('');
      if (result.ok) L.push(`  ${green('\u2713')}  ${white(result.message)}`);
      else {
        for (const t of (result.tail || []).slice(-10)) L.push('     ' + dim(cut(t, width() - 5)));
        wrap(result.message, width() - 4).forEach((x, i) => L.push(`  ${i ? ' ' : red('\u2715')}  ${white(x)}`));
      }
      L.push('');
    }
    return L;
  }
  function paint() {
    const L = lines();
    if (prev.length) out.write(`\x1b[${rows(prev, out.columns)}F`);
    out.write(L.map((l) => '\x1b[2K' + l).join('\n') + '\n\x1b[J');
    prev = L;
  }

  out.write('\x1b[?25l');
  if (process.stdin.setRawMode) process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on('data', (d) => {
    const s = d.toString();
    if (s === '\r' || s === '\n') keys.emit('enter');
    else if (s === '\x1b' || s === '\x03') keys.emit('esc');
  });
  const timer = setInterval(() => { tick++; paint(); }, 250);
  paint();

  const emit = (e) => {
    if (e.event === 'app') Object.assign(app, e);
    else if (e.event === 'log') tail.push(e.line);
    else if (e.event === 'step') {
      const s = st[e.step]; if (!s) return;
      if (e.name) app.name ||= e.name;
      if (BUSY.has(e.step) && e.status === 'start') { buildStart = Date.now(); tail.length = 0; }
      Object.assign(s, { status: e.status, detail: e.detail || '', confirm: !!e.confirm, hint: e.hint, lines: e.lines || [] });
    } else if (e.event === 'result') result = e;
    paint();
  };
  async function close() {
    clearInterval(timer); paint();
    out.write('\x1b[?25h');
    if (result && !result.ok) { // hold a failure on screen when started by double-click
      out.write(dim('  Press any key to close.') + '\n');
      await new Promise((r) => process.stdin.once('data', r));
    }
    if (process.stdin.setRawMode) process.stdin.setRawMode(false);
    process.stdin.pause();
  }
  return { emit, keys, close };
}
