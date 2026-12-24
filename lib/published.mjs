import fs from 'node:fs';
import path from 'node:path';
import { git } from './app.mjs';

const read = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''); } catch { return ''; } };
export function webUrl(s) { try { const u = new URL(s); return /^https?:$/.test(u.protocol) && !u.username ? u.href : null; } catch { return null; } }

// Whether a repo is set up to publish its site: { where, url } or null. The files can't say if it is online.
export function publishing(root, dir) {
  let pkg = {}; try { pkg = JSON.parse(read(path.join(dir, 'package.json'))) || {}; } catch { /* none */ }
  let flows = ''; try { for (const f of fs.readdirSync(path.join(root, '.github', 'workflows'))) flows += read(path.join(root, '.github', 'workflows', f)); } catch { /* none */ }
  const cname = ['CNAME', 'public/CNAME', 'docs/CNAME'].flatMap((f) => [read(path.join(dir, f)), read(path.join(root, f))]).map((t) => t.trim()).find((t) => /^[\w.-]+\.\w+$/.test(t));
  const pages = cname || pkg.dependencies?.['gh-pages'] || pkg.devDependencies?.['gh-pages'] || /\bactions\/deploy-pages@|actions-gh-pages@/.test(flows);
  const where = pages ? 'GitHub Pages' : ['netlify.toml', 'vercel.json', 'wrangler.toml', 'firebase.json'].filter((f) => fs.existsSync(path.join(dir, f)) || fs.existsSync(path.join(root, f))).map((f) => ({ 'netlify.toml': 'Netlify', 'vercel.json': 'Vercel', 'wrangler.toml': 'Cloudflare', 'firebase.json': 'Firebase' })[f])[0];
  const homepage = typeof pkg.homepage === 'string' && !/^https?:\/\/(www\.)?(github|gitlab)\.com\//.test(pkg.homepage) ? webUrl(pkg.homepage) : null;
  if (!where) return homepage ? { where: null, url: homepage } : null;
  let url = cname ? `https://${cname}/` : homepage;
  if (!url && pages) {
    const r = git(root, ['remote', 'get-url', 'origin']);
    const m = r.ok && r.out[0].match(/github\.com[/:]([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
    if (m) url = m[2].toLowerCase() === `${m[1]}.github.io`.toLowerCase() ? `https://${m[1].toLowerCase()}.github.io/` : `https://${m[1].toLowerCase()}.github.io/${m[2]}/`;
  }
  return { where, url };
}
export const publishedLine = (p) => (p.where ? `Set up to publish to ${p.where}, so it may already be online.` : 'Lists a website of its own, so it may already be online.');
