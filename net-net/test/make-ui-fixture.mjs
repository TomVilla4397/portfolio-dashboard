#!/usr/bin/env node
// Generates a SYNTHETIC fixture directory for UI development and browser tests. Every company is fictional.
//   node net-net/test/make-ui-fixture.mjs <dir>
// Then: node net-net/scanner/scan.mjs --fixtures <dir> --out <data> && node net-net/scanner/build-site.mjs --net-net-only --data <data> --out <site>
import fs from 'node:fs/promises';
import path from 'node:path';
import { domestic } from './helpers.mjs';

const dir = path.resolve(process.argv[2] || 'tmp-ui-fixture');
await fs.mkdir(path.join(dir, 'companyfacts'), { recursive: true });
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const L = 'ABCDEFGHIJKLMNOPQRSTUVWXY';
const tick = i => 'Z' + L[Math.floor(i / 625) % 25] + L[Math.floor(i / 25) % 25] + L[i % 25];
const lines = ['Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares'];
const tickers = [], quotes = {}, splits = {};
const N = 180;
for (let i = 0; i < N; i++) {
  const s = tick(i), cik = 900000 + i;
  const kind = i % 9;
  const descr = kind === 7 ? 'American Depositary Shares' : 'Common Stock';
  lines.push(`${s}|Synthetic Fixture Co ${String(i).padStart(3, '0')} - ${descr}|S|N|N|100|N|N`);
  tickers.push([cik, `Synthetic Fixture Co ${i}`, s, 'Nasdaq']);
  const px = +(0.5 + rnd() * 40).toFixed(2);
  const shares = Math.round((0.5 + rnd() * 6) * 1e6);
  const big = i % 3 === 0;
  quotes[s] = { price: px, time: '2026-12-04T21:00:00Z', marketCap: big ? px * shares * 40 : px * shares, trailingPE: +(rnd() * 30 - 5).toFixed(2), eps: +(rnd() * 2 - 0.5).toFixed(2), source: 'fixture' };
  splits[s] = [];
  if (big) continue;
  const cap = px * shares;
  const good = i % 20 === 1;
  const cf = domestic({
    shares, cash: cap * (good ? 1.4 : 0.2 + rnd()), ar: cap * rnd() * 0.5, inv: cap * rnd() * 0.4, other: cap * 0.05, liab: cap * rnd() * 0.8,
    ocfFY: cap * (good ? 1.6 : rnd() * 0.6 - 0.2), ocf9: cap * (good ? 1.3 : rnd() * 0.4), ocf9p: cap * (good ? 1.2 : rnd() * 0.4),
    niFY: cap * (good ? 0.3 : rnd() * 0.3 - 0.15), ni9: cap * (good ? 0.22 : rnd() * 0.2 - 0.1), ni9p: cap * (good ? 0.2 : rnd() * 0.2 - 0.1)
  });
  cf.cik = cik;
  if (i % 11 === 4) delete cf.facts['us-gaap'].PaymentsToAcquirePropertyPlantAndEquipment; // capex untagged -> unresolved FCF
  if (i % 13 === 5) cf.facts['us-gaap'].PreferredStockValue = { units: { USD: [{ end: '2026-09-30', val: 1000, form: '10-Q', filed: '2026-11-10', accn: 'x' }] } };
  await fs.writeFile(path.join(dir, 'companyfacts', `${cik}.json`), JSON.stringify(cf));
}
lines.push('ZZZZW|Synthetic Fixture Co - Warrant|S|N|N|100|N|N', 'ZZZZP|Synthetic Fixture Co - 8% Series A Preferred Stock|S|N|N|100|N|N', 'ZZZE|Synthetic Fixture ETF|S|N|N|100|Y|N');
lines.push('File Creation Time: 1204202621:30|||||||');
await fs.writeFile(path.join(dir, 'nasdaqlisted.txt'), lines.join('\n'));
await fs.writeFile(path.join(dir, 'company_tickers_exchange.json'), JSON.stringify({ fields: ['cik', 'name', 'ticker', 'exchange'], data: tickers }));
await fs.writeFile(path.join(dir, 'quotes.json'), JSON.stringify(quotes));
await fs.writeFile(path.join(dir, 'splits.json'), JSON.stringify(splits));
await fs.writeFile(path.join(dir, 'ecb.json'), JSON.stringify({ date: '2026-12-04', usdPer: { USD: 1, EUR: 1.05, CNY: 0.14 } }));
console.log(`synthetic fixture written to ${dir}`);
