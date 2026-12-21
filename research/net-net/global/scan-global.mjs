#!/usr/bin/env node
// Non-U.S. Net-Net research scan (Canada, Israel, Europe). Same four rules, same research layer, same output files as the U.S. scan.
// Usage: node scan-global.mjs --asof YYYY-MM-DD --group tsx|venture|euronext|nordic-israel --out DIR [--tase-list FILE]
// Fundamentals: Yahoo Finance (secondary source, derived from filings, not checked against them here). Prices: the completed
// close on --asof in the venue's own time zone. FX: ECB reference rate on --asof (or the latest earlier ECB date).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isNum } from '../lib/util.js';
import { liquidity, usdPerQuoteUnit } from '../lib/research.js';
import { writeOutputs } from '../lib/output.js';
import { VENUES, fundamentalsFromTs, closeOn, researchRowGlobal } from './lib.js';
import { createGlobalSources } from './sources.mjs';

export const GROUPS = {
  tsx: async src => [['TSX', await src.tmx('tsx', D)]],
  venture: async src => [['TSXV', await src.tmx('tsxv', D)], ['CSE', await src.cse(D)]],
  euronext: async src => [['Euronext', await src.euronext(D)]],
  'nordic-israel': async (src, o) => [['Nasdaq Nordic', await src.nordic(D)], ['TASE', src.tase(o.taseList)]]
};
let D = null;

export async function runGlobal({ src, asOf, group, taseList = null, log = () => {}, conc = 2 }) {
  D = asOf;
  const fx = await src.fx(asOf);
  const lists = await GROUPS[group](src, { taseList });
  const coverage = {}, results = [], held = [];
  const cv = venue => (coverage[venue] ||= { venue, mic: VENUES[venue]?.mic ?? '', region: VENUES[venue]?.region ?? '', screened: 'yes', reason: '', lines: 0, nonOrdinary: 0, ordinary: 0,
    capAbove: 0, excluded: 0, missingIssuer: 0, fail: 0, held: 0, match: 0, interesting: 0, classic: 0, notPricedFailsOnFundamentals: 0, rateLimited: 0 });
  const work = [];
  for (const [label, L] of lists) {
    if (!L.companies.length) { const c = cv(label === 'TASE' ? 'TASE' : label); c.screened = 'no'; c.reason = (L.notes || []).join('; ') || 'list not reachable'; continue; }
    for (const co of L.companies) {
      const c = cv(co.venue); c.lines += co.symbols.length + co.excluded.length; c.nonOrdinary += co.excluded.length;
      if (!co.symbols.length) continue;
      c.ordinary++; work.push(co);
    }
    for (const n of L.notes || []) log(`${label}: ${n}`);
  }
  log(`${group}: ${work.length} issuers with an ordinary-share line; fx ${fx.date}`);
  let done = 0;
  const one = async co => {
    const c = cv(co.venue), syms = co.symbols.map(s => s.yahoo);
    const base = { company: co.company, venue: co.venue, symbols: syms };
    try {
      const ts = await src.timeseries(syms[0], asOf);
      if (!ts?.timeseries?.result?.length) { c.missingIssuer++; held.push({ ticker: syms[0], allClasses: syms.join(' '), company: co.company, venue: co.venue, mic: c.mic, cik: '', category: 'missing issuer', open: ['provider has no fundamentals for this symbol'] }); return; }
      const F = fundamentalsFromTs(ts, { priceDate: asOf, fx });
      // Rules 3 and 4 fail on fundamentals alone, and the classic screen cannot pass: no price needed.
      const hopeless = isNum(F.fcf.hi) && F.fcf.hi <= 0 && F.fcf.periodOk !== false && isNum(F.earnings.value) && F.earnings.value <= 0 && (!isNum(F.ncav) || F.ncav <= 0);
      const quotes = [];
      if (!hopeless) for (const s of syms) {
        const ch = await src.chart(s, asOf);
        if (!ch || ch.error || !ch.meta) { quotes.push(null); continue; }
        if (ch.meta.instrumentType && ch.meta.instrumentType !== 'EQUITY') { quotes.push({ notEquity: ch.meta.instrumentType }); continue; }
        const k = closeOn(ch, asOf), u = usdPerQuoteUnit(fx, ch.meta.currency);
        quotes.push(k ? { ...k, currency: ch.meta.currency, usdPerUnit: u, splits: ch.splits, liq: liquidity({ c: ch.c.slice(-30), v: ch.v.slice(-30) }, u) } : { currency: ch.meta.currency, usdPerUnit: u, price: null });
      } else c.notPricedFailsOnFundamentals++;
      if (quotes.length && quotes.every(q => q?.notEquity)) { c.nonOrdinary++; c.ordinary--; return; }
      const row = researchRowGlobal({ ...base, quotes: quotes.filter(q => !q?.notEquity), F, fx, priceDate: asOf, ts });
      if (hopeless) row.open = row.open.filter(x => !/no completed close/.test(x)).concat('price not fetched: fails rules 3 and 4 on fundamentals alone');
      results.push(row);
      if (row.list === 'confirmed') c.match++; else if (row.list === 'unresolved') c.held++; else c.fail++;
      if (row.interesting?.status === 'Yes') c.interesting++;
      if (row.classic?.status === 'Confirmed') c.classic++;
      if (row.rules.r2 === 'Failed') c.capAbove++;
      if (row.list === 'unresolved') held.push({ ticker: row.ticker, allClasses: row.allClasses, company: row.company, venue: row.venue, mic: row.mic, cik: '', category: 'unresolved', open: row.open });
    } catch (e) {
      if (/rate limit/.test(e.message)) c.rateLimited++;
      held.push({ ticker: syms[0], allClasses: syms.join(' '), company: co.company, venue: co.venue, mic: c.mic, cik: '', category: 'not fetched', open: [e.message] });
    } finally { if (++done % 100 === 0) log(`${group}: ${done}/${work.length} (calls ${src.state.calls}, 429s ${src.state.rateLimited})`); }
  };
  const queue = [...work];
  await Promise.all(Array.from({ length: conc }, async () => { while (queue.length) await one(queue.shift()); }));
  for (const c of Object.values(coverage)) if (c.rateLimited) c.reason = `${c.rateLimited} issuers not fetched: provider rate limit`;
  const meta = { schema: 'net-net-research/1', scope: 'non-US', group, mode: 'snapshot', priceDate: asOf, priceBasis: `completed regular-session close ${asOf} in each venue's time zone`,
    fx: { date: fx.date, source: fx.source }, fundamentals: 'Yahoo Finance fundamentals-timeseries (secondary source, not read from the filings)',
    sources: lists.map(([l, L]) => ({ list: l, source: L.source, notes: L.notes || [], fields: L.fields || null })), calls: src.state.calls, rateLimited: src.state.rateLimited, stoppedByRateLimit: src.state.blocked,
    counts: { issuers: work.length, results: results.length, held: held.length, confirmed: results.filter(r => r.list === 'confirmed').length,
      interesting: results.filter(r => r.list === 'interesting').length, classic: results.filter(r => r.classic?.status === 'Confirmed').length } };
  return { meta, matches: [], held, coverage: Object.values(coverage), entries: [], results };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), arg = k => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : null; };
  const asOf = arg('asof'), group = arg('group'), out = arg('out');
  if (!/^\d{4}-\d\d-\d\d$/.test(asOf || '') || !GROUPS[group] || !out) { console.error('usage: --asof YYYY-MM-DD --group tsx|venture|euronext|nordic-israel --out DIR'); process.exit(2); }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const src = createGlobalSources({ cacheDir: path.join(here, '..', '.cache', 'global') });
  const res = await runGlobal({ src, asOf, group, taseList: arg('tase-list'), log: s => console.log(s) });
  writeOutputs(out, res);
  console.log(`${group}: ${JSON.stringify(res.meta.counts)}; calls ${res.meta.calls}; 429s ${res.meta.rateLimited}; stopped ${res.meta.stoppedByRateLimit}`);
  for (const c of res.coverage) console.log(`  ${c.venue}: ${c.screened} ${c.reason} ordinary ${c.ordinary} match ${c.match} held ${c.held} interesting ${c.interesting} classic ${c.classic}`);
}
