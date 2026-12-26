import fs from 'node:fs';
import path from 'node:path';

export const CONFIG = '.perfect-install.json';
export function readConfig(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, CONFIG), 'utf8')); } catch { return {}; }
}
export function writeConfig(root, cfg) {
  fs.writeFileSync(path.join(root, CONFIG), JSON.stringify(cfg, null, 2) + '\n');
}
