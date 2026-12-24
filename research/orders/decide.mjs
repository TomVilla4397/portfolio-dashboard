// Net-net selection and order tickets. Pure functions, no network. Nothing here contacts a broker.
// Research by default: ticket() returns an order only when research/policy.mjs allows it.
// Two methods, side by side:
//   strict = the other agent's four hard rules: cap < $200M, normalized FCF > cap, 0 < P/E < 10, cap < NCAV (the loosest NCAV reading)
//   graham = cap ≤ ⅔ NCAV, then filters that remove the usual traps
import { gate, approvalFor } from '../policy.mjs';
export const LIMITS = Object.freeze({ capMaxUSD: 200e6, capMinUSD: 5e6, capToNcavMax: 2 / 3, tooCheap: 0.2, minBurnYears: 5, dilutionMax: 0.10, minAvgDailyUSD: 1000, minNnwcShare: 0.05, bsMaxAgeDays: 200, bsMaxAgeDaysUS: 430 });
export const FEES = Object.freeze({   // psagot.co.il fee schedule, page updated 2026-08-09; europe = 0.15%, at least €15 PER ORDER
  us: { cur: 'USD', perShare: 0.01, min: 6.5 }, europe: { cur: 'EUR', pct: 0.0015, min: 15 }, israel: { cur: 'ILS', pct: 0.0007, min: 2 } });
const isNum = Number.isFinite, age = (d, asOf) => (d ? (Date.parse(asOf) - Date.parse(d)) / 864e5 : Infinity);
export const marketOf = t => (/\.TA$/.test(t) ? 'israel' : /\.[A-Z]+$/.test(t) ? 'europe' : 'us');

export function strict(x) {
  const c = x.capUSD, f = x.fcfNormalizedUSD ?? x.fcfReportedUSD, pe = isNum(c) && x.earningsReportedUSD > 0 ? c / x.earningsReportedUSD : null;
  const t = v => (v == null ? null : v);
  const rules = { cap: isNum(c) ? c < LIMITS.capMaxUSD : null, fcf: isNum(c) && isNum(f) ? f > c : null, pe: isNum(x.earningsReportedUSD) && isNum(c) ? pe != null && pe < 10 : null, ncav: isNum(c) && isNum(x.ncavLoUSD) ? c < x.ncavLoUSD : null };
  return { rules, pass: Object.values(rules).every(v => t(v) === true) };
}

// → { pass, why }: why = first reason it fails; flags = shown, never a silent exclusion
export function graham(x, { asOf, L = LIMITS } = {}) {
  const c = x.capUSD, n = x.ncavLoUSD, no = why => ({ pass: false, why }), us = marketOf(x.ticker) === 'us';
  if (!(c > 0)) return no('שווי שוק לא מאומת');
  if (!(n > 0)) return no('NCAV שלילי או לא ידוע');
  if (c / n > L.capToNcavMax) return no('יקרה מ-⅔ NCAV');
  if (c >= L.capMaxUSD) return no('גדולה מ-$200M');
  if (c < L.capMinUSD) return no('קטנה מ-$5M');
  if (c / n < L.tooCheap) return no('זולה מדי: כנראה נתון שגוי או מלכודת');
  if (x.lender) return no('חברת אשראי');
  if (!(x.nnwcLoUSD > 0)) return no('שלילית בגרסה השמרנית (NNWC)');
  if (x.nnwcLoUSD / n < L.minNnwcShare) return no('הנכסים השוטפים לא מזוהים (לא מזומן, לקוחות או מלאי)');
  if (age(x.bsDate, asOf) > (us ? L.bsMaxAgeDaysUS : L.bsMaxAgeDays)) return no('מאזן ישן');
  if (isNum(x.dilution) && Math.abs(x.dilution) > L.dilutionMax) return no('דילול או שינוי חריג במספר המניות');
  const f = [x.fcfReportedUSD, x.fcfNormalizedUSD].filter(isNum), worst = f.length ? Math.min(...f) : null;
  if (worst == null) return no('אין נתוני תזרים');
  if (worst < 0 && n / -worst < L.minBurnYears) return no('שורפת מזומן');
  if (!(worst > 0) && !(x.earningsNormalizedUSD > 0)) return no('בלי רווח ובלי תזרים');
  if (/^(F4|K3)$/.test(x.hq || '')) return no('סין או הונג קונג: נדרש אימות ידני');
  if (!(x.liquidity?.medianDailyUSD >= L.minAvgDailyUSD)) return no('כמעט לא נסחרת');
  const flags = [];
  if (x.dilution == null) flags.push('אין נתון על דילול');
  if (/real estate|develop|inwest|propert|immob/i.test(x.company || '')) flags.push('נדל"ן: ה"מלאי" הוא קרקע');
  if (x.earningsNormalizedUSD <= 0) flags.push('מפסידה');
  return { pass: true, why: null, flags };
}

// A price step that is valid in every liquidity band of the European tick table, in agorot in Tel Aviv, and in cents in the U.S.
export function tick(price, market) {
  if (market === 'us') return price >= 1 ? 0.01 : 0.0001;
  if (market === 'israel') return 0.01;   // 1 agora, prices in shekels
  for (const [lim, t] of [[0.1, 0.0005], [0.2, 0.001], [0.5, 0.002], [1, 0.01], [2, 0.01], [5, 0.02], [10, 0.1], [20, 0.1], [50, 0.2], [100, 1], [200, 1], [500, 2]]) if (price < lim) return t;
  return 5;
}
const fix = v => Number(v.toFixed(4));
export const roundDown = (p, m) => { const t = tick(p, m); return fix(Math.floor(p / t + 1e-9) * t); };
export const roundUp = (p, m) => { const t = tick(p, m); return fix(Math.ceil(p / t - 1e-9) * t); };

export function fee(market, qty, price, usdPer, cur, F = FEES) {   // fee in USD for one order
  const f = F[market], value = qty * price * usdPer(cur);
  return market === 'us' ? Math.max(f.min, f.perShare * qty) : Math.max(f.min * usdPer(f.cur), f.pct * value);
}

/**
 * l = { ticker, name, price, ncavPs, levels:{maxEntry,stop,target}, avgValue, cur } in the quote's MAJOR unit (shekels, not agorot).
 * budgetUSD = money for this one name. verified = the balance sheet was read from the company's own filing.
 * status says how the name looks as research (ready = cheap and verified). action says whether an order was approved. They are independent.
 * hold = a reason that keeps the name in research whatever the approval says.
 * auth = { today, approvals, gaps, strictPass } from policy.mjs. Missing or incomplete auth = no order: buy, sell, limit and qty are null
 * and `blocked` lists every reason. ceiling, target and alert are research levels, always returned.
 */
export function ticket(l, { budgetUSD, usdPer, verified, F = FEES, auth = null, policy, hold = null }) {
  const m = marketOf(l.ticker), cur = l.cur === 'ILA' ? 'ILS' : l.cur, rate = usdPer(cur), ok = auth && approvalFor(l.ticker, auth.approvals, auth.today);
  const ceiling = Math.min(l.levels.maxEntry, LIMITS.capToNcavMax * l.ncavPs), inRange = l.price <= ceiling;
  // Up to 1% above the last price so the order can meet a seller; never above the ceiling or the approved price.
  const limit = roundDown(Math.min(ceiling, l.price * 1.01, ok ? ok.maxLimit : Infinity), m);
  const volumeCapUSD = isNum(l.avgValue) ? l.avgValue * rate : Infinity;   // one average day, i.e. ~20% of the volume over five sessions
  const want = Math.min(Math.floor(budgetUSD / (limit * rate)), ok ? ok.maxQty : Infinity), qty = Math.max(0, Math.min(want, Math.floor(volumeCapUSD / (limit * rate))));
  const status = !verified ? 'verify' : inRange ? 'ready' : 'wait', target = roundUp(l.levels.target, m);
  const g = gate({ side: 'buy', kind: 'netnet', ticker: l.ticker, qty, limit }, auth && { ...auth, quoteDate: l.date }, policy);
  const blocked = [...(hold ? [hold] : []), ...(verified ? [] : ['המאזן לא אומת מול הדוח המקורי']), ...(inRange ? [] : ['מעל מחיר המחקר המרבי']), ...g.reasons], go = g.ok && !blocked.length;
  const one = go ? fee(m, qty, limit, usdPer, cur, F) : null, valueUSD = go ? qty * limit * rate : null;
  return { ticker: l.ticker, name: l.name, market: m, cur, status, action: go ? 'approved' : 'research', blocked, last: l.price, ceiling: fix(ceiling), target, alert: roundDown(l.levels.stop, m), avgDayUSD: volumeCapUSD, date: l.date,
    limit: go ? limit : null, qty: go ? qty : null, valueUSD, feeUSD: one, feePct: go ? (2 * one) / valueUSD : null, cutByVolume: go && qty < want,
    buy: go ? { side: 'קנייה', type: 'LMT', tif: 'DAY', price: limit, qty } : null, sell: go ? { side: 'מכירה', type: 'LMT', tif: 'GTC', price: target, qty } : null };
}
