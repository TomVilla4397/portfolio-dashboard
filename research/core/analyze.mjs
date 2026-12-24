#!/usr/bin/env node
// ניתוח מניות לתיק הליבה: SEC XBRL (דוחות) + מחירים יומיים. מפיק מדדים, תנודתיות, הערכת שווי מול ההיסטוריה של החברה, סטופ ויעד.
// שימוש: node research/core/analyze.mjs --tickers MSFT,KO | --file holdings.local.json | --screen   --asof YYYY-MM-DD --out DIR --cik-map FILE
// השיטה מתועדת ב-research/core/METHOD.md. הפלט הוא מחקר, לא פקודה. אין כאן ברוקר ואין ביצוע.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSources } from '../net-net/sources.mjs';
import { series, ttmFromFacts, CONCEPTS } from '../net-net/lib/xbrl.js';
import { levels, atrWilder, annualVol, pct, median, quantile } from './levels.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const a = process.argv.slice(2), arg = (k, d = null) => { const i = a.indexOf(`--${k}`); return i >= 0 ? (a[i + 1]?.startsWith('--') || a[i + 1] === undefined ? true : a[i + 1]) : d; };
const asOf = arg('asof'), out = arg('out', path.join(here, 'out')), cache = path.join(here, '.cache');
if (!/^\d{4}-\d\d-\d\d$/.test(asOf || '')) { console.error('--asof YYYY-MM-DD'); process.exit(2); }
const src = createSources({ cacheDir: cache, secMaxAgeDays: 0.5 });
const tick = arg('tickers') ? arg('tickers').split(',') : arg('file') ? JSON.parse(fs.readFileSync(arg('file'))).stocks.map(s => s.sym) : JSON.parse(fs.readFileSync(path.join(here, 'universe.json'))).screen;
const map = arg('cik-map') ? JSON.parse(fs.readFileSync(arg('cik-map'))) : { data: JSON.parse(fs.readFileSync(path.join(here, 'watch.json'))).companies.map(c => [c.cik, c.name, c.sym]) };   // בלי קובץ: רק מניות המעקב
const cikOf = Object.fromEntries(map.data.map(r => [r[2], r[0]]));
const adjust = JSON.parse(fs.readFileSync(path.join(here, 'universe.json'))).adjust || {};
const isNum = Number.isFinite, sleep = ms => new Promise(r => setTimeout(r, ms));

async function bars(sym) {
  const p = path.join(cache, 'px5y', `${asOf}-${sym}.json`);
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p));
  const p2 = Math.floor(Date.parse(asOf) / 1000) + 2 * 86400, p1 = p2 - Math.round(5.3 * 365.25 * 86400);
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=${p1}&period2=${p2}&interval=1d&events=div,split`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error(`price HTTP ${r.status}`);
  const x = (await r.json()).chart.result[0], q = x.indicators.quote[0], adj = x.indicators.adjclose?.[0]?.adjclose || q.close, off = x.meta.gmtoffset || 0;
  const day = t => new Date((t + off) * 1000).toISOString().slice(0, 10);
  const o = { currency: x.meta.currency, bars: x.timestamp.map((t, i) => ({ d: day(t), h: q.high[i], l: q.low[i], c: q.close[i], a: adj[i], v: q.volume[i] })).filter(b => isNum(b.c) && b.d <= asOf),
    divs: Object.values(x.events?.dividends || {}).map(d => ({ d: day(d.date), a: d.amount })).sort((m, n) => m.d.localeCompare(n.d)), splits: Object.values(x.events?.splits || {}).map(s => ({ d: day(s.date), r: s.numerator / s.denominator })) };
  fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(o)); await sleep(300);
  return o;
}

const C = {
  revenue: ['us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'us-gaap:Revenues', 'us-gaap:SalesRevenueNet', 'us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax', 'us-gaap:RevenuesNetOfInterestExpense', 'ifrs-full:Revenue'],
  opInc: ['us-gaap:OperatingIncomeLoss', 'ifrs-full:ProfitLossFromOperatingActivities'], ni: ['us-gaap:NetIncomeLoss', 'us-gaap:NetIncomeLossAvailableToCommonStockholdersBasic', 'us-gaap:ProfitLoss', 'ifrs-full:ProfitLossAttributableToOwnersOfParent', 'ifrs-full:ProfitLoss'],
  ocf: CONCEPTS.ocf, capex: CONCEPTS.capex, sbc: CONCEPTS.sbc, buyback: ['us-gaap:PaymentsForRepurchaseOfCommonStock'], divPaid: ['us-gaap:PaymentsOfDividendsCommonStock', 'us-gaap:PaymentsOfDividends'],
  interest: ['us-gaap:InterestExpense', 'us-gaap:InterestExpenseNonoperating']
};
// TTM שמסתיים עד תאריך D, מהמושג שיש לו את התקופה המאוחרת ביותר
function ttmTo(cf, list, D) {
  let best = null;
  for (const q of list) { const s = series(cf, q); if (!s) continue; const t = ttmFromFacts(s.facts.filter(f => f.end <= D)); if (isNum(t.value) && (!best || t.end > best.end)) best = { ...t, concept: q }; }
  return best;
}
const inst = (cf, list, D) => { let b = null; for (const q of list) { const s = series(cf, q); for (const f of s?.facts || []) if (!f.start && f.end <= D && (!b || f.end > b.end)) b = { v: f.val, end: f.end, q }; } return b; };
// מניות מדוללות (ממוצע משוקלל) לתקופה האחרונה עד D, מתוקנות לפיצולים שבוצעו אחרי הגשת הדוח
function dil(cf, D, splits) {
  let b = null;
  for (const q of ['us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding', 'us-gaap:WeightedAverageNumberOfShareOutstandingBasicAndDiluted', 'ifrs-full:AdjustedWeightedAverageShares', 'us-gaap:WeightedAverageNumberOfSharesOutstandingBasic', 'ifrs-full:WeightedAverageShares']) {
    const s = series(cf, q, { unitKind: 'shares' }); if (!s) continue;
    for (const f of s.facts) { if (f.end > D || !f.start) continue; const len = (Date.parse(f.end) - Date.parse(f.start)) / 864e5; if (!b || f.end > b.end || (f.end === b.end && len < b.len)) b = { v: f.val, end: f.end, len, filed: f.filed }; }
    if (b) break;
  }
  if (!b) return null;
  if (b.v < 1e5) b.v *= 1e6; // יש חברות שמתייגות את מספר המניות במיליונים
  return b.v * splits.filter(s => s.d > b.filed).reduce((m, s) => m * s.r, 1);
}

async function one(sym) {
  const P = await bars(sym), B = P.bars, L = B.at(-1), cik = cikOf[sym];
  const r = { sym, cik, date: L.d, price: L.c, currency: P.currency, flags: [] };
  if (L.d !== asOf) r.flags.push(`מחיר אחרון ${L.d}`);
  const cl = B.map(b => b.c), ad = B.map(b => b.a), n = B.length;
  const sma = k => cl.slice(-k).reduce((s, x) => s + x, 0) / Math.min(k, n);
  Object.assign(r, { atr: atrWilder(B), vol1y: annualVol(ad.slice(-253)), vol3y: annualVol(ad.slice(-757)), sma50: sma(50), sma200: sma(200), hi52: Math.max(...B.slice(-252).map(b => b.h)), lo52: Math.min(...B.slice(-252).map(b => b.l)),
    ret1y: ad.at(-1) / ad.at(-253) - 1, mom12_1: ad.at(-22) / ad.at(-253) - 1, ret5y: n > 1250 ? ad.at(-1) / ad.at(-1260) - 1 : null });
  let pk = 0, dd = 0; for (const x of ad) { pk = Math.max(pk, x); dd = Math.min(dd, x / pk - 1); } r.maxDD5y = dd; r.ddNow = r.price / Math.max(...B.slice(-756).map(b => b.h)) - 1;
  const yrAgo = d => `${+d.slice(0, 4) - 1}${d.slice(4)}`;
  const dv = (from, to) => P.divs.filter(d => d.d > from && d.d <= to).reduce((s, d) => s + d.a, 0);
  r.divTTM = dv(yrAgo(asOf), asOf); r.divYield = r.divTTM / r.price;
  const y4 = `${+asOf.slice(0, 4) - 4}${asOf.slice(4)}`, d0 = dv(yrAgo(y4), y4); r.divCagr4 = d0 > 0 && r.divTTM > 0 ? (r.divTTM / d0) ** (1 / 4) - 1 : null;
  if (!cik) { r.flags.push('אין CIK'); return r; }
  const cf = await src.companyfacts(cik, { full: true });
  const T = {}; for (const k of Object.keys(C)) T[k] = ttmTo(cf, C[k], asOf);
  const end = T.ni?.end; r.period = end; r.filed = T.ni?.parts?.map(p => p.filed).sort().at(-1); r.accn = T.ni?.parts?.map(p => [p.filed, p.accn, p.form]).sort().at(-1)?.slice(1);
  for (const k of Object.keys(C)) { if (T[k] && end && Math.abs(Date.parse(T[k].end) - Date.parse(end)) > 5 * 864e5) { r.flags.push(`${k} מתקופה ${T[k].end}`); if (['revenue', 'ocf', 'capex', 'opInc'].includes(k)) T[k] = null; } }
  const g = (k, yrs) => { if (!T[k]) return null; let d = T[k].end; for (let i = 0; i < yrs; i++) d = yrAgo(d); const D2 = new Date(Date.parse(d) + 6 * 864e5).toISOString().slice(0, 10); const p = ttmTo(cf, C[k], D2); return p && Math.abs(Date.parse(p.end) - Date.parse(d)) < 12 * 864e5 && p.value > 0 && T[k].value > 0 ? (T[k].value / p.value) ** (1 / yrs) - 1 : null; };
  const v = k => T[k]?.value ?? null;
  Object.assign(r, { revenue: v('revenue'), opInc: v('opInc'), ni: v('ni'), ocf: v('ocf'), capex: v('capex') == null ? null : Math.abs(v('capex')), sbc: v('sbc'), buyback: v('buyback'), divPaid: v('divPaid'), interest: v('interest'), revG1: g('revenue', 1), revG3: g('revenue', 3), niG3: g('ni', 3), niG1: g('ni', 1) });
  r.niNorm = isNum(r.opInc) && r.opInc > 0 && isNum(r.ni) ? Math.min(r.ni, r.opInc * 0.85) : r.ni; // רווח שמעל 85% מהרווח התפעולי מגיע בדרך כלל מרווחי השקעה או מס חד-פעמיים
  if (adjust[sym]?.period === r.period && isNum(r.ni)) { r.niNorm = Math.min(r.niNorm, r.ni + adjust[sym].ni); r.flags.push(`רווח מנורמל: ${adjust[sym].why}`); }
  r.fcf = isNum(r.ocf) && isNum(r.capex) ? r.ocf - r.capex : null;
  r.shares = dil(cf, asOf, P.splits); r.cap = r.shares ? r.shares * r.price : null; if (!r.shares) r.flags.push('אין מספר מניות מאוחד ב-XBRL (כמה סוגי מניות): אין הערכת שווי');
  const y1 = dil(cf, yrAgo(asOf), P.splits); r.shareChg = y1 ? r.shares / y1 - 1 : null;
  const I = (...l) => inst(cf, l, asOf), okI = x => (x && end && Math.abs(Date.parse(x.end) - Date.parse(end)) < 5 * 864e5 ? x.v : null);
  r.cash = okI(inst(cf, CONCEPTS.cash, asOf)); r.sti = okI(I('us-gaap:ShortTermInvestments')) ?? okI(I('us-gaap:MarketableSecuritiesCurrent')) ?? okI(I('us-gaap:AvailableForSaleSecuritiesDebtSecuritiesCurrent'));
  const ltd = okI(I('us-gaap:LongTermDebtNoncurrent')), cur = okI(I('us-gaap:LongTermDebtCurrent')) ?? okI(I('us-gaap:DebtCurrent')), tot = okI(I('us-gaap:LongTermDebt'));
  r.debt = ltd != null ? ltd + (cur || 0) : tot; r.equity = okI(I('us-gaap:StockholdersEquity')); r.assets = okI(I('us-gaap:Assets'));
  r.opMargin = r.opInc / r.revenue; r.roe = r.equity > 0 ? r.ni / r.equity : null;
  const ic = (r.debt || 0) + (r.equity || 0) - (r.cash || 0) - (r.sti || 0); r.roic = isNum(r.opInc) && ic > 0 ? r.opInc * 0.79 / ic : null;
  r.eps = r.ni / r.shares; r.pe = r.eps > 0 ? r.price / r.eps : null; r.peNorm = r.cap && r.niNorm > 0 ? r.cap / r.niNorm : null; r.pfcf = r.cap && r.fcf > 0 ? r.cap / r.fcf : null; r.ps = r.cap ? r.cap / r.revenue : null; r.fcfYield = r.fcf / r.cap; r.fcfSbcYield = isNum(r.sbc) ? (r.fcf - r.sbc) / r.cap : null;
  r.payout = r.divPaid && r.fcf > 0 ? Math.abs(r.divPaid) / r.fcf : null; r.netDebtToFcf = isNum(r.debt) && r.fcf > 0 ? (r.debt - (r.cash || 0) - (r.sti || 0)) / r.fcf : null;
  // מכפילים היסטוריים: כל חודש, מחיר חלקי TTM שכבר היה מוגש באותו יום (כדי לא להציץ קדימה)
  const H = { pe: [], pfcf: [], ps: [] };
  for (let i = 0; i < n; i += 21) {
    const D = B[i].d, vis = { facts: {} };
    for (const [tx, m] of Object.entries(cf.facts)) for (const q of [...C.ni, ...C.ocf, ...C.capex, ...C.revenue, 'us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding']) { const nme = q.split(':')[1]; if (q.startsWith(tx) && m[nme]) (vis.facts[tx] ||= {})[nme] = { units: Object.fromEntries(Object.entries(m[nme].units).map(([u, f]) => [u, f.filter(x => x.filed <= D)])) }; }
    const s = dil(vis, D, P.splits); if (!s) continue;
    const e = ttmTo(vis, C.ni, D), o = ttmTo(vis, C.ocf, D), c = ttmTo(vis, C.capex, D), rv = ttmTo(vis, C.revenue, D), cap = s * B[i].c;
    if (e?.value > 0) H.pe.push(cap / e.value); if (o && c && o.end === c.end && o.value - Math.abs(c.value) > 0) H.pfcf.push(cap / (o.value - Math.abs(c.value))); if (rv?.value > 0) H.ps.push(cap / rv.value);
  }
  for (const k of Object.keys(H)) r[`${k}Hist`] = H[k].length >= 24 ? { med: median(H[k]), p20: quantile(H[k], .2), p80: quantile(H[k], .8), n: H[k].length, rank: isNum(r[k]) ? H[k].filter(x => x <= r[k]).length / H[k].length : null } : null;
  r.levels = levels(r, B);
  return r;
}
const res = [], err = [];
const q = [...tick]; await Promise.all([0, 1, 2].map(async () => { while (q.length) { const s = q.shift(); try { res.push(await one(s)); } catch (e) { err.push(`${s}: ${e.message}`); } } }));
fs.mkdirSync(out, { recursive: true });
res.sort((x, y) => tick.indexOf(x.sym) - tick.indexOf(y.sym));
fs.writeFileSync(path.join(out, `analysis-${arg('name', 'run')}.json`), JSON.stringify(res, null, 1));
console.log(`${res.length} ok, ${err.length} errors`); err.forEach(e => console.log(' ', e));
const f = (x, d = 1) => (isNum(x) ? x.toFixed(d) : '-'), p = x => (isNum(x) ? pct(x) : '-');
for (const r of res) console.log([r.sym, f(r.price, 2), `per ${r.period}`, `vol ${p(r.vol1y)}/${p(r.vol3y)}`, `ATR ${f(r.atr, 2)}`, `52w ${f(r.lo52, 1)}-${f(r.hi52, 1)}`, `200d ${f(r.sma200, 1)}`, `1y ${p(r.ret1y)}`, `cap ${f(r.cap / 1e9)}B`, `rev ${f(r.revenue / 1e9, 2)}B g1 ${p(r.revG1)} g3 ${p(r.revG3)}`, `opm ${p(r.opMargin)}`, `PE ${f(r.pe)}/n${f(r.peNorm)} med ${f(r.peHist?.med)}`, `P/FCF ${f(r.pfcf)} med ${f(r.pfcfHist?.med)}`, `PS ${f(r.ps, 2)} med ${f(r.psHist?.med, 2)}`, `ROIC ${p(r.roic)}`, `div ${p(r.divYield)} g ${p(r.divCagr4)}`, `sh ${p(r.shareChg)}`, `STOP ${f(r.levels?.stop, 2)} (${p(r.levels?.stopPct)}) TGT ${f(r.levels?.target, 2)} (${p(r.levels?.targetPct)}) RR ${f(r.levels?.rr)} ENTRY<=${f(r.levels?.maxEntry, 2)}`, r.flags.join(';')].join(' | '));
