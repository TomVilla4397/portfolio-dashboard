#!/usr/bin/env node
// Assemble the GitHub Pages site: the existing portfolio dashboard (unchanged files) plus /net-net/.
//   node net-net/scanner/build-site.mjs --out build-site [--data netnet-data] [--portfolio-market-url <url>] [--net-net-only]
// The portfolio's data/market.json is produced by the separate `cloud` workflow. When this workflow deploys, it carries the
// currently published market.json forward (it contains market data only, never holdings) so the portfolio page keeps working.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const NET_NET_FILES = ['index.html', 'app.js', 'app.css', 'i18n.js', 'positions.js'];
export const NET_NET_DIRS = ['lib'];
const PORTFOLIO_FILES = ['dashboard.html', 'dashboard.css', 'dashboard.js', 'core.js', 'config.js', 'boot.js'];

export async function copyNetNet(dest, dataDir = null) {
  const src = path.join(ROOT, 'net-net');
  await fs.mkdir(dest, { recursive: true });
  for (const f of NET_NET_FILES) await fs.copyFile(path.join(src, f), path.join(dest, f));
  for (const d of NET_NET_DIRS) await fs.cp(path.join(src, d), path.join(dest, d), { recursive: true });
  if (dataDir) {
    const out = path.join(dest, 'data');
    await fs.mkdir(out, { recursive: true });
    for (const f of ['status.json', 'history.json']) await fs.copyFile(path.join(dataDir, f), path.join(out, f)).catch(() => {});
    await fs.cp(path.join(dataDir, 'latest'), path.join(out, 'latest'), { recursive: true }).catch(() => {});
  }
}

async function main() {
  const a = Object.fromEntries(process.argv.slice(2).reduce((acc, x, i, all) => (x.startsWith('--') ? [...acc, [x.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] == null ? true : all[i + 1]]] : acc), []));
  const out = path.resolve(a.out || 'build-site');
  await fs.rm(out, { recursive: true, force: true });
  await fs.mkdir(out, { recursive: true });
  await copyNetNet(path.join(out, 'net-net'), a.data ? path.resolve(a.data) : null);
  if (!a['net-net-only']) {
    for (const f of PORTFOLIO_FILES) await fs.copyFile(path.join(ROOT, f), path.join(out, f));
    await fs.cp(path.join(ROOT, 'icons'), path.join(out, 'icons'), { recursive: true });
    await fs.writeFile(path.join(out, 'index.html'), '<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=dashboard.html"><title>תיק</title>');
    await fs.mkdir(path.join(out, 'data'), { recursive: true });
    if (a['portfolio-market-url']) {
      try {
        const r = await fetch(a['portfolio-market-url'], { signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        if (!j.generatedAt || !j.data) throw new Error('unexpected market.json shape');
        await fs.writeFile(path.join(out, 'data', 'market.json'), JSON.stringify(j));
        console.log(`carried forward portfolio market.json generated ${j.generatedAt}`);
      } catch (e) { console.warn(`portfolio market.json not carried forward: ${e.message}`); }
    }
  }
  await fs.writeFile(path.join(out, '.nojekyll'), '');
  console.log(`site assembled in ${out}`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e); process.exit(1); });
