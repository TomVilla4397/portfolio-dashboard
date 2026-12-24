#!/usr/bin/env node
// Europe and Tel Aviv, every venue from one universe source (universe.mjs). Fundamentals and prices: Yahoo (secondary source).
// Usage: node scan-world.mjs --asof YYYY-MM-DD --group euronext|uk|west|east|israel --out DIR
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeOutputs } from '../lib/output.js';
import { RULES } from '../lib/rules.js';
import { GROUPS, runGlobal } from '../global/scan-global.mjs';
import { createGlobalSources } from '../global/sources.mjs';
import { companyKey } from '../global/lib.js';
import { REGIONS, WORLD_GROUPS, session, worldUniverse } from './universe.mjs';

export async function runWorld({ src, asOf, group, log = () => {}, conc = 3, universe = worldUniverse, open = session }) {
  const fx = await src.fx(asOf), ses = await open(), lists = [], seen = new Set();
  for (const region of WORLD_GROUPS[group]) {
    try {
      const L = await universe({ region, capMaxUSD: RULES.capMaxUSD * 1.25, fx, ses, log });
      // Xetra and Vienna carry many foreign lines: the home listing, read first, wins.
      L.companies = L.companies.filter(c => { const k = companyKey(c.company); if (seen.has(k)) return false; seen.add(k); return true; });
      lists.push([region, L]);
    } catch (e) { log(`${region}: ${e.message}`); lists.push([Object.values(REGIONS[region][1])[0], { companies: [], source: null, notes: [e.message] }]); }
  }
  GROUPS[group] = async () => lists;
  const res = await runGlobal({ src, asOf, group, log, conc });
  res.meta.scope = group === 'israel' ? 'Israel (TASE)' : 'Europe';
  return res;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), arg = k => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : null; };
  const asOf = arg('asof'), group = arg('group'), out = arg('out');
  if (!/^\d{4}-\d\d-\d\d$/.test(asOf || '') || !WORLD_GROUPS[group] || !out) { console.error('usage: --asof YYYY-MM-DD --group euronext|uk|west|east|israel --out DIR [--cache DIR]'); process.exit(2); }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const src = createGlobalSources({ cacheDir: arg('cache') || path.join(here, '..', '.cache', 'global') });
  const res = await runWorld({ src, asOf, group, log: s => console.log(s) });
  writeOutputs(out, res);
  console.log(`${group}: ${JSON.stringify(res.meta.counts)}; calls ${res.meta.calls}; 429s ${res.meta.rateLimited}; stopped ${res.meta.stoppedByRateLimit}`);
}
