#!/usr/bin/env node
// Tel Aviv scan, kept apart from the other scans: it only adds a 'tase' group at run time and changes no shared file.
// Universe: third-party directory (universe.mjs). Prices and fundamentals: Yahoo (SYMBOL.TA), a secondary source.
// TASE quotes are in agorot (ILA): research.js converts 100 agorot = 1 shekel before the market cap (MINOR_UNITS).
// Usage: node scan-tase.mjs --asof YYYY-MM-DD --out DIR [--list FILE]   (FILE: one TASE symbol per line, replaces the directory)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeOutputs } from '../lib/output.js';
import { GROUPS, runGlobal } from '../global/scan-global.mjs';
import { createGlobalSources } from '../global/sources.mjs';
import { taseUniverse } from './universe.mjs';

export async function runTase({ src, get, asOf, listFile = null, log = () => {}, debug = null }) {
  const list = listFile && fs.existsSync(listFile) ? src.tase(listFile) : await taseUniverse({ get, log, debug });
  GROUPS.tase = async () => [['TASE', list]];
  const res = await runGlobal({ src, asOf, group: 'tase', log });
  res.meta.scope = 'Israel (TASE)';
  res.meta.universe = { source: list.source, companies: list.companies.length, notes: list.notes || [] };
  for (const c of res.coverage) if (c.venue === 'TASE' && c.screened === 'yes') c.reason = `universe: third-party directory, ${list.companies.length} companies, completeness not verified; prices and fundamentals: Yahoo (secondary)`;
  return res;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), arg = k => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : null; };
  const asOf = arg('asof'), out = arg('out');
  if (!/^\d{4}-\d\d-\d\d$/.test(asOf || '') || !out) { console.error('usage: --asof YYYY-MM-DD --out DIR [--list FILE]'); process.exit(2); }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const src = createGlobalSources({ cacheDir: path.join(here, '..', '.cache', 'tase') });
  const get = async (url, { as } = {}) => { const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return as === 'text' ? r.text() : r.json(); };
  let dbg = null;
  const res = await runTase({ src, get, asOf, listFile: arg('list'), log: s => console.log(s), debug: d => { dbg = d; } });
  writeOutputs(out, res);
  if (dbg && !res.meta.universe.companies) fs.writeFileSync(path.join(out, 'directory-debug.json'), JSON.stringify(dbg, null, 1));
  fs.writeFileSync(path.join(out, 'universe.json'), JSON.stringify(res.meta.universe, null, 1));
  console.log(`tase: ${JSON.stringify(res.meta.counts)}; universe ${res.meta.universe.companies}; calls ${res.meta.calls}; 429s ${res.meta.rateLimited}`);
  for (const n of res.meta.universe.notes) console.log(`  note: ${n}`);
}
