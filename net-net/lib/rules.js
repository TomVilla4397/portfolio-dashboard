// Entry and exit rules of the custom Nasdaq Net-Net screen. Pure functions, shared by the scanner and the browser.
// See net-net/docs/METHODOLOGY.md. Monetary inputs are USD numbers; ranges are { lo, hi } where either side may be null (unknown).
import { calendarDeadline } from './calendar.js';

export const CAP_LIMIT = 200_000_000;          // inclusive ceiling, USD
export const PE_LIMIT = 10;                    // exclusive
export const AGG_CAP_FAIL_MARGIN = 1.25;       // aggregator-only cap failure needs cap > 250m (labelled "aggregator")
export const S = Object.freeze({ PASS: 'PASS', FAIL: 'FAIL', UNKNOWN: 'UNKNOWN', NE: 'NOT_EVALUATED' });
export const STATUS = Object.freeze({
  CONFIRMED: 'CONFIRMED', PROVISIONAL: 'PROVISIONAL', UNRESOLVED: 'UNRESOLVED', FAIL: 'FAIL', EXCLUDED: 'EXCLUDED'
});
export const CONDITIONS = ['marketCap', 'earnings', 'nnwcPositive', 'discount', 'fcf'];

export const isNum = v => typeof v === 'number' && Number.isFinite(v);
export const known = r => !!r && (isNum(r.lo) || isNum(r.hi));
export const exact = r => !!r && isNum(r.lo) && isNum(r.hi) && r.lo === r.hi;
export const point = v => (isNum(v) ? { lo: v, hi: v } : { lo: null, hi: null });
const res = (state, detail = {}) => ({ state, ...detail });

// ---- single-value predicates (exact semantics used in tests and in the UI) ----
export const capPasses = c => isNum(c) && c > 0 && c <= CAP_LIMIT;
export const pePasses = pe => isNum(pe) && pe > 0 && pe < PE_LIMIT;
export const discountPasses = (cap, nnwc) => isNum(cap) && isNum(nnwc) && nnwc > 0 && 3 * cap <= 2 * nnwc; // exact 2/3
export const fcfPasses = (fcf, cap) => isNum(fcf) && isNum(cap) && fcf > cap;                                // equality fails

// ---- bound-aware conditions ----
export function marketCapCondition(cap, { basis = 'primary' } = {}) {
  if (!known(cap)) return res(S.UNKNOWN, { why: 'MARKET_CAP_MISSING' });
  if (isNum(cap.hi) && cap.hi <= 0) return res(S.FAIL, { why: 'MARKET_CAP_NOT_POSITIVE', basis });
  if (basis === 'aggregator') {
    // Aggregator data can reject only with a safety margin and can never approve.
    if (isNum(cap.lo) && cap.lo > CAP_LIMIT * AGG_CAP_FAIL_MARGIN) return res(S.FAIL, { why: 'MARKET_CAP_ABOVE_LIMIT', basis });
    return res(S.UNKNOWN, { why: 'MARKET_CAP_AGGREGATOR_ONLY', basis });
  }
  if (isNum(cap.lo) && cap.lo > CAP_LIMIT) return res(S.FAIL, { why: 'MARKET_CAP_ABOVE_LIMIT', basis });
  if (isNum(cap.lo) && cap.lo > 0 && isNum(cap.hi) && cap.hi <= CAP_LIMIT) return res(S.PASS, { basis });
  return res(S.UNKNOWN, { why: 'MARKET_CAP_STRADDLES_LIMIT', basis });
}

// Earnings: 0 < P/E < 10  <=>  E > 0 and C < 10 E. A positive quote P/E can never rescue negative primary earnings.
export function earningsCondition(cap, earnings, { basis = 'primary' } = {}) {
  if (!isNum(earnings)) return res(S.UNKNOWN, { why: 'EARNINGS_MISSING' });
  if (earnings <= 0) return res(S.FAIL, { why: 'EARNINGS_NOT_POSITIVE', basis });
  if (!known(cap)) return res(S.UNKNOWN, { why: 'MARKET_CAP_MISSING' });
  if (isNum(cap.lo) && cap.lo >= PE_LIMIT * earnings) return res(S.FAIL, { why: 'PE_AT_OR_ABOVE_10', basis });
  if (isNum(cap.lo) && cap.lo > 0 && isNum(cap.hi) && cap.hi < PE_LIMIT * earnings) return res(S.PASS, { basis });
  return res(S.UNKNOWN, { why: 'PE_STRADDLES_LIMIT' });
}

export function nnwcPositiveCondition(nnwc) {
  if (!known(nnwc)) return res(S.UNKNOWN, { why: 'NNWC_MISSING' });
  if (isNum(nnwc.lo) && nnwc.lo > 0) return res(S.PASS, { basis: exact(nnwc) ? 'exact' : 'lower_bound' });
  if (isNum(nnwc.hi) && nnwc.hi <= 0) return res(S.FAIL, { why: 'NNWC_NOT_POSITIVE', basis: exact(nnwc) ? 'exact' : 'upper_bound' });
  return res(S.UNKNOWN, { why: isNum(nnwc.lo) ? 'NNWC_LOWER_BOUND_INSUFFICIENT' : 'NNWC_LOWER_BOUND_UNAVAILABLE' });
}

// Discount: C <= (2/3) N, evaluated as 3C <= 2N. Lower bound of N can prove PASS; upper bound can prove FAIL.
export function discountCondition(cap, nnwc) {
  if (!known(cap)) return res(S.UNKNOWN, { why: 'MARKET_CAP_MISSING' });
  if (!known(nnwc)) return res(S.UNKNOWN, { why: 'NNWC_MISSING' });
  if (isNum(cap.lo) && isNum(nnwc.hi) && (nnwc.hi <= 0 || 3 * cap.lo > 2 * nnwc.hi))
    return res(S.FAIL, { why: 'PRICE_ABOVE_TWO_THIRDS_NNWC', basis: exact(nnwc) ? 'exact' : 'upper_bound' });
  if (isNum(cap.hi) && isNum(nnwc.lo) && nnwc.lo > 0 && 3 * cap.hi <= 2 * nnwc.lo)
    return res(S.PASS, { basis: exact(nnwc) ? 'exact' : 'lower_bound' });
  return res(S.UNKNOWN, { why: isNum(nnwc.lo) ? 'NNWC_BOUNDS_STRADDLE_THRESHOLD' : 'NNWC_LOWER_BOUND_UNAVAILABLE' });
}

// Cash generation: FCF > C (strict).
export function fcfCondition(cap, fcf) {
  if (!known(cap)) return res(S.UNKNOWN, { why: 'MARKET_CAP_MISSING' });
  if (!known(fcf)) return res(S.UNKNOWN, { why: 'FCF_MISSING' });
  if (isNum(fcf.hi) && isNum(cap.lo) && fcf.hi <= cap.lo) return res(S.FAIL, { why: 'FCF_NOT_ABOVE_MARKET_CAP' });
  if (isNum(fcf.lo) && isNum(cap.hi) && fcf.lo > cap.hi) return res(S.PASS, {});
  return res(S.UNKNOWN, { why: isNum(fcf.lo) ? 'FCF_BOUNDS_STRADDLE_MARKET_CAP' : 'FCF_LOWER_BOUND_UNAVAILABLE' });
}

// ---- classification ----
// conditions: { marketCap, earnings, nnwcPositive, discount, fcf } each { state, why }
// blockers: reasons that prevent confirmation even when every numeric condition passes (stale period, conflicts, no review…)
// review: optional primary-source review record (see reviews/README.md) already matched to the current filings.
export function classify({ conditions, blockers = [], review = null }) {
  const c = { ...conditions };
  // A reviewed primary-source finding takes precedence over automated or aggregator values.
  // A reviewed PASS may only resolve an UNKNOWN; it can never overturn an automated FAIL.
  for (const [k, v] of Object.entries(review?.conditionOverrides || {})) {
    if (!CONDITIONS.includes(k)) continue;
    if (v.state === S.FAIL) c[k] = { ...v, basis: 'review' };
    else if (v.state === S.PASS && review.matchesCurrentFilings && c[k]?.state !== S.FAIL) c[k] = { ...v, basis: 'review' };
  }
  const failed = CONDITIONS.filter(k => c[k]?.state === S.FAIL);
  const open = CONDITIONS.filter(k => !c[k] || c[k].state === S.UNKNOWN || c[k].state === S.NE);
  const reviewFail = review?.outcome === 'fail';
  if (failed.length || reviewFail) {
    const first = failed[0];
    return { status: STATUS.FAIL, conditions: c, failed, open,
             reason: first ? reasonCode(first, c[first]) : 'FAIL_PRIMARY_REVIEW' };
  }
  if (open.length) return { status: STATUS.UNRESOLVED, conditions: c, failed, open, reason: 'UNRESOLVED' };
  const outstanding = [...blockers];
  const reviewOk = review?.outcome === 'verified' && review.matchesCurrentFilings === true;
  if (!reviewOk) outstanding.push(review ? 'REVIEW_NOT_MATCHING_CURRENT_FILINGS' : 'PRIMARY_REVIEW_MISSING');
  if (outstanding.length) return { status: STATUS.PROVISIONAL, conditions: c, failed, open, reason: 'PROVISIONAL', blockers: outstanding };
  return { status: STATUS.CONFIRMED, conditions: c, failed, open, reason: 'CONFIRMED_ALL_VERIFIED' };
}

function reasonCode(k, v) {
  const map = { marketCap: 'FAIL_MARKET_CAP', earnings: 'FAIL_PE', nnwcPositive: 'FAIL_NNWC', discount: 'FAIL_DISCOUNT', fcf: 'FAIL_FCF' };
  const sfx = v?.basis === 'review' ? '_PRIMARY_REVIEW' : v?.basis === 'aggregator' ? '_AGGREGATOR' : v?.basis === 'primary' && k === 'earnings' ? '_PRIMARY' : '';
  return map[k] + sfx;
}

// ---- exits for recorded lots ----
// lot: { id, symbol, date 'YYYY-MM-DD', price (per share or per ADS, quote currency), qty }
// market: { price, date } ; company: { nnwcPerUnit: {lo,hi,asOf}, reports: [{ filed, periodEnd, ttmEarnings, ttmFcf, verified }] }
export function evaluateLot(lot, market, company, today) {
  const out = { lotId: lot.id, signals: [], alerts: [], stopLoss: null /* intentionally absent in this rule set */ };
  if (!isNum(lot.price) || lot.price <= 0 || !lot.date) { out.alerts.push({ code: 'LOT_INCOMPLETE' }); return out; }
  const price = market?.price;
  const gainTarget = lot.price * 1.5;
  const dl = calendarDeadline(lot.date);
  out.targets = { gain: gainTarget, nnwc: company?.nnwcPerUnit ?? null, deadline: dl };
  if (!isNum(price)) out.alerts.push({ code: 'PRICE_MISSING' });
  else if (price >= gainTarget) out.signals.push({ rule: 'GAIN_50', at: market.date, price, target: gainTarget });

  const n = company?.nnwcPerUnit;
  if (!n || !known(n)) out.alerts.push({ code: 'NNWC_TARGET_UNAVAILABLE' });
  else if (isNum(price)) {
    if (isNum(n.hi) && price >= n.hi) out.signals.push({ rule: 'NNWC_REACHED', at: market.date, price, target: n.hi, basis: exact(n) ? 'exact' : 'upper_bound' });
    else if (!(isNum(n.lo) && price < n.lo)) out.alerts.push({ code: 'NNWC_TARGET_BOUNDS_REVIEW', lo: n.lo, hi: n.hi });
  }

  if (dl && today >= dl.session) out.signals.push({ rule: 'CALENDAR_DEADLINE', at: dl.session, nominal: dl.nominal });

  const newer = (company?.reports || []).filter(r => r.filed > lot.date);
  const verified = newer.filter(r => r.verified);
  const bad = verified.find(r => (isNum(r.ttmEarnings) && r.ttmEarnings <= 0) || (isNum(r.ttmFcf) && r.ttmFcf <= 0));
  if (bad) out.signals.push({ rule: 'FUNDAMENTAL_DETERIORATION', at: bad.filed, periodEnd: bad.periodEnd,
                              ttmEarnings: bad.ttmEarnings, ttmFcf: bad.ttmFcf });
  else if (newer.some(r => !r.verified || !isNum(r.ttmEarnings) || !isNum(r.ttmFcf)))
    out.alerts.push({ code: 'NEW_REPORT_NEEDS_VERIFICATION' });
  out.exit = out.signals.length > 0;
  return out;
}
