import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { home } from './running.mjs';
import { tool } from './tools.mjs';

// The picture for a Start menu entry. Every part may fail: the entry then keeps the icon Windows gives it.
const KIND = /\.(svg|png|ico)$/i;
const PAGES = ['index.html', 'public/index.html', 'src/index.html', 'static/index.html', 'templates/index.html', 'src/app.html'];
// Where a link like "/icon.svg" can point in the source.
const SERVED = ['public', 'static', '.', 'src', 'app', 'src/app', 'assets', 'www'];
const NAMES = ['icon.svg', 'favicon.svg', 'apple-touch-icon.png', 'icon.png', 'apple-icon.png', 'icon.ico', 'app.ico', 'favicon.png', 'favicon.ico'];

// The file, if it's an ordinary one of a sensible size inside root. A link to somewhere else doesn't count.
function inside(root, file) {
  try {
    const real = fs.realpathSync.native(file), r = path.relative(fs.realpathSync.native(root), real), s = fs.statSync(real);
    return !r.startsWith('..') && !path.isAbsolute(r) && s.isFile() && s.size > 0 && s.size < 5e6 && KIND.test(real) ? real : null;
  } catch { return null; }
}

// The icon a web page names, the sharpest kind first.
function linked(root, dir, page) {
  let html = '';
  try { html = fs.readFileSync(path.join(dir, page), 'utf8').slice(0, 200000); } catch { return null; }
  const links = [...html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<link\b[^>]*>/gi)].flatMap(([tag]) => {
    const get = (a) => { const m = tag.match(new RegExp(`\\s${a}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? m[1] ?? m[2] ?? m[3] : ''; };
    if (!/(^|\s)(icon|apple-touch-icon)(\s|$)/i.test(get('rel'))) return [];
    let href = get('href').replace(/^%[\w.]+%\/?/, '/').replace(/[?#].*$/, '');
    try { href = decodeURIComponent(href); } catch { /* as it is */ }
    if (!KIND.test(href) || /^([a-z]+:|\/\/)/i.test(href)) return [];
    const px = parseInt(get('sizes'), 10) || 48;
    return [{ href, score: /svg$/i.test(href) ? 9999 : /png$/i.test(href) ? px : 40 }];
  }).sort((a, b) => b.score - a.score);
  for (const { href } of links) {
    const near = href.startsWith('/') ? [] : [path.join(dir, path.dirname(page), href)];
    const hit = [...near, ...SERVED.map((d) => path.join(dir, d, href))].map((f) => inside(root, f)).find(Boolean);
    if (hit) return hit;
  }
  return null;
}

export function findIcon(appDir, root) {
  for (const dir of new Set([path.resolve(appDir), path.resolve(root)])) {
    for (const p of PAGES) { const hit = linked(root, dir, p); if (hit) return hit; }
    for (const n of NAMES) for (const d of SERVED) { const hit = inside(root, path.join(dir, d, n)); if (hit) return hit; }
  }
  return null;
}

const run = (file, args, env) => new Promise((res, rej) => execFile(file, args, { windowsHide: true, timeout: 20000, env: { ...process.env, ...env } }, (e) => (e ? rej(e) : res())));
const SIZES = [256, 64, 48, 32, 24, 16];

// Edge comes with Windows. As a background, a picture can't run scripts or load anything, and a broken one leaves nothing.
async function drawSvg(svg, tmp) {
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].map((p) => path.join(p || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find((p) => fs.existsSync(p));
  if (!edge) throw new Error('Edge is missing');
  fs.copyFileSync(svg, path.join(tmp, 'i.svg'));
  const page = path.join(tmp, 'p.html'), out = path.join(tmp, 'i.png');
  fs.writeFileSync(page, '<!doctype html><style>*{margin:0}html,body{background:transparent;overflow:hidden}div{width:256px;height:256px;background:url(i.svg) center/contain no-repeat}</style><div></div>');
  // Edge won't make a window as small as an icon, so the corner is cut out later.
  await run(edge, ['--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--default-background-color=00000000', `--user-data-dir=${path.join(tmp, 'edge')}`, '--window-size=600,600', `--screenshot=${out}`, pathToFileURL(page).href]);
  return out;
}

// Makes every size an entry needs, centered, and leaves them in tmp. Fails if there is nothing to see.
const RESIZE = `$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.Drawing
$src = New-Object Drawing.Bitmap $env:PFI_IMG
if ($env:PFI_CORNER) { $w = 256; $h = 256 } else { $w = $src.Width; $h = $src.Height }
foreach ($n in $env:PFI_SIZES.Split(',')) { $n = [int]$n
  $b = New-Object Drawing.Bitmap $n, $n, ([Drawing.Imaging.PixelFormat]::Format32bppArgb); $g = [Drawing.Graphics]::FromImage($b)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
  $k = $n / [Math]::Max($w, $h); $dw = $w * $k; $dh = $h * $k
  $to = New-Object Drawing.RectangleF ([single](($n - $dw) / 2)), ([single](($n - $dh) / 2)), ([single]$dw), ([single]$dh)
  $g.DrawImage($src, $to, (New-Object Drawing.RectangleF 0, 0, $w, $h), 'Pixel'); $g.Dispose()
  if ($n -eq 32) { $seen = $false; for ($x = 0; $x -lt 32; $x++) { for ($y = 0; $y -lt 32; $y++) { if ($b.GetPixel($x, $y).A -gt 20) { $seen = $true } } }; if (-not $seen) { throw 'empty' } }
  if ($n -eq 256) { $b.Save((Join-Path $env:PFI_TMP $n), [Drawing.Imaging.ImageFormat]::Png) } else { $b.Save((Join-Path $env:PFI_TMP $n), [Drawing.Imaging.ImageFormat]::Bmp) }; $b.Dispose() }
$src.Dispose()`;

// Inside an .ico, a bitmap has no file header, says it's twice as tall, and ends with a mask. The mask is empty: the picture has its own transparency.
function small(bmp, n) {
  if (bmp.toString('latin1', 0, 2) !== 'BM' || bmp.readUInt32LE(14) !== 40 || bmp.readUInt16LE(28) !== 32 || bmp.readUInt32LE(30) !== 0) throw new Error('an unexpected bitmap');
  const head = Buffer.from(bmp.subarray(14, 54)), at = bmp.readUInt32LE(10); head.writeInt32LE(n * 2, 8);
  return Buffer.concat([head, bmp.subarray(at, at + n * n * 4), Buffer.alloc(Math.ceil(n / 32) * 4 * n)]);
}

// An .ico file is a small table, then the pictures. Only the big one can be a PNG: older programs can't read small PNGs.
function pack(pictures) { // [[size, bytes]]
  const head = Buffer.alloc(6 + 16 * pictures.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(pictures.length, 4);
  let at = head.length;
  pictures.forEach(([n, b], i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = n % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(at, o + 12); at += b.length; });
  return Buffer.concat([head, ...pictures.map(([, b]) => b)]);
}

const folder = () => path.join(home(), 'icons');
const TAIL = /\.[0-9a-f]{8}\.ico$/;
export function removeIcons(name, keep) {
  try { for (const f of fs.readdirSync(folder())) if (TAIL.test(f) && f.replace(TAIL, '') === name && f !== keep) fs.rmSync(path.join(folder(), f), { force: true }); } catch { /* none made */ }
  try { fs.rmdirSync(folder()); } catch { /* other apps' icons are in it */ }
}

// Makes an .ico from the repo's own icon and returns its path, or null. The copy keeps working if the repo changes.
export async function makeIcon(name, appDir, root) {
  let tmp = null;
  try {
    const src = findIcon(appDir, root);
    if (!src) return null;
    let bytes = fs.readFileSync(src);
    if (/\.ico$/i.test(src)) { if (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x10000) return null; }
    else {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pfi-icon-'));
      const svg = /\.svg$/i.test(src), img = svg ? await drawSvg(src, tmp) : src;
      await run(tool('powershell'), ['-NoProfile', '-Command', RESIZE], { PFI_IMG: img, PFI_CORNER: svg ? '1' : '', PFI_SIZES: SIZES.join(','), PFI_TMP: tmp });
      bytes = pack(SIZES.map((n) => [n, n === 256 ? fs.readFileSync(path.join(tmp, '256')) : small(fs.readFileSync(path.join(tmp, String(n))), n)]));
    }
    // Windows remembers icons by path, so a changed icon needs a new one.
    const file = `${name}.${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}.ico`;
    fs.mkdirSync(folder(), { recursive: true }); fs.writeFileSync(path.join(folder(), file), bytes);
    return path.join(folder(), file);
  } catch { return null; }
  finally { if (tmp) try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* Edge may still be closing */ } }
}
