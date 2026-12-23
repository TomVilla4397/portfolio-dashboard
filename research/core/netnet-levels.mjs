#!/usr/bin/env node
// Net-Net: מחשב NCAV ו-NNWC למניה מהמאזן שאומת (shortlist.json), ומצרף מחיר, תנודתיות, סטופ ויעד.
// שימוש: node research/core/netnet-levels.mjs --asof YYYY-MM-DD [--file research/net-net/shortlist.json] [--out DIR]
// הפלט נשאר ב-out/ המקומי (מחירי Yahoo, לא לפרסום). השיטה: METHOD.md. מחקר בלבד, אין ביצוע פקודות.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { atrWilder, annualVol, netnetValue, netnetLevels, pct } from './levels.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), a = process.argv.slice(2);
const arg = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
const asOf = arg('asof'), file = arg('file', path.join(here, '../net-net/shortlist.json')), out = arg('out', path.join(here, 'out'));
if (!/^\d{4}-\d\d-\d\d$/.test(asOf || '')) { console.error('--asof YYYY-MM-DD'); process.exit(2); }
async function hourly(sym, off) {   // הסגירה של asOf מתוך נרות שעתיים. אין עסקאות באותו יום: מוחזר ריק, והמחיר נשאר של היום הקודם
  const p1 = Math.floor(Date.parse(asOf) / 1000), r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=${p1}&period2=${p1 + 2 * 86400}&interval=1h`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) return {};
  const x = (await r.json()).chart?.result?.[0], q = x?.indicators?.quote?.[0];
  const b = (x?.timestamp || []).map((t, i) => ({ d: new Date((t + off) * 1000).toISOString().slice(0, 10), c: q.close[i], h: q.high[i], l: q.low[i], v: q.volume[i] || 0 })).filter(z => z.d === asOf && Number.isFinite(z.c));
  return b.length ? { c: b.at(-1).c, a: b.at(-1).c, h: Math.max(...b.map(z => z.h)), l: Math.min(...b.map(z => z.l)), v: b.reduce((s, z) => s + z.v, 0) } : {};
}
async function chart(sym) {
  const p2 = Math.floor(Date.parse(asOf) / 1000) + 2 * 86400, p1 = p2 - Math.round(3.1 * 365.25 * 86400);
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=${p1}&period2=${p2}&interval=1d&events=div,split`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error(`price HTTP ${r.status}`);
  const x = (await r.json()).chart.result[0], q = x.indicators.quote[0], adj = x.indicators.adjclose?.[0]?.adjclose || q.close, off = x.meta.gmtoffset || 0;
  const bars = x.timestamp.map((t, i) => ({ d: new Date((t + off) * 1000).toISOString().slice(0, 10), h: q.high[i], l: q.low[i], c: q.close[i], a: adj[i], v: q.volume[i] })).filter(b => b.d <= asOf);
  const last = bars.at(-1);
  if (last && last.d === asOf && !Number.isFinite(last.c)) Object.assign(last, await hourly(sym, off));   // Yahoo משאיר לפעמים יום אחרון ריק עד הלילה
  return { cur: x.meta.currency, divs: Object.values(x.events?.dividends || {}), bars: bars.filter(b => Number.isFinite(b.c)) };
}
const med = x => { const s = [...x].sort((m, n) => m - n); return s[Math.floor(s.length / 2)]; };
const list = JSON.parse(fs.readFileSync(file)).companies.filter(c => c.bs), res = [];
for (const c of list) {
  try {
    const P = await chart(c.yahoo || c.ticker), B = P.bars, L = B.at(-1), div = c.priceDivisor || 1;
    const px = L.c / div, scale = b => ({ ...b, h: b.h / div, l: b.l / div, c: b.c / div }), bb = B.map(scale);
    const v = netnetValue(c.bs, c.shares), fx = c.fxToPrice || 1; // fxToPrice: יחידות מטבע המחיר ליחידת מטבע הדוח
    const r = { ticker: c.ticker, status: c.status, date: L.d, price: px, cur: P.cur, bsDate: c.bsDate, ncavPs: v.ncavPs * fx, nnwcPs: v.nnwcPs * fx, vol1y: annualVol(B.slice(-253).map(b => b.a)), vol3y: annualVol(B.map(b => b.a)), atr: atrWilder(bb), lo52: Math.min(...bb.slice(-252).map(b => b.l)), hi52: Math.max(...bb.slice(-252).map(b => b.h)),
      medValue: med(B.slice(-63).map(b => (b.c / div) * b.v)), avgValue: B.slice(-63).reduce((s, b) => s + (b.c / div) * (b.v || 0), 0) / Math.min(63, B.length), divTTM: P.divs.filter(d => d.date * 1000 > Date.parse(asOf) - 366 * 864e5).reduce((s, d) => s + d.amount, 0) / div };
    r.pNcav = px / r.ncavPs; r.pNnwc = r.nnwcPs > 0 ? px / r.nnwcPs : null; r.levels = netnetLevels(r); res.push(r);
    console.log([r.ticker, r.status, r.date, `${px.toFixed(3)} ${P.cur}`, `NCAV/sh ${r.ncavPs.toFixed(2)} (${r.pNcav.toFixed(2)})`, `NNWC/sh ${r.nnwcPs.toFixed(2)} (${r.pNnwc?.toFixed(2) ?? 'neg'})`, `vol ${pct(r.vol1y)}`, `52w ${r.lo52.toFixed(2)}-${r.hi52.toFixed(2)}`, `stop ${r.levels.stop.toFixed(2)} (-${pct(r.levels.stopPct)})`, `target ${r.levels.target.toFixed(2)} (+${pct(r.levels.targetPct)})`, `RR ${r.levels.rr.toFixed(1)}`, `ENTRY<=${r.levels.maxEntry.toFixed(2)}`, `div ${pct(r.divTTM / px)}`, `med/day ${Math.round(r.medValue)}`].join(' | '));
  } catch (e) { console.log(c.ticker, 'ERROR', e.message); }
  await new Promise(r => setTimeout(r, 400));
}
fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'netnet-levels.json'), JSON.stringify(res, null, 1));
