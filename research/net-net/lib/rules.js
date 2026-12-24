// The agreed screen. Four rules, all strict, applied to intervals so missing or unverified inputs are explicit.
//   1. Operating-company shares primarily listed on a U.S. or major European exchange (funds, ETFs, duplicate listings excluded upstream).
//   2. USD market cap < 200M, from a verified share count × a verified regular-session price (× a dated FX rate when needed).
//   3. Trailing 12-month free cash flow (operating cash flow − cash capex) > market cap.
//   4. Trailing P/E strictly between 0 and 10, from positive trailing earnings.
// NNWC is not a rule: it is computed and reported only for matches. Nothing here scores, ranks or recommends.
import { isNum } from './util.js';

export const RULES = Object.freeze({ capMaxUSD: 200e6, peMax: 10 });

/**
 * in = { cap: {lo, hi, verified}, fcf: {lo, hi, verified, periodOk}, earnings: {value, verified}, missing: [string] }
 * out = { status: 'match' | 'fail' | 'held', fails: [string], open: [string] }
 * A rule fails only on bounds that are verified enough to be sure; anything unsure leaves the rule open (held), never zero-filled.
 */
export function classify(input) {
  const fails = [], open = [];
  const { cap = {}, fcf = {}, earnings = {} } = input;
  const capLo = isNum(cap.lo) ? cap.lo : 0, capHi = isNum(cap.hi) ? cap.hi : Infinity;

  if (capLo >= RULES.capMaxUSD) fails.push(`market cap ≥ $200M (${(capLo / 1e6).toFixed(1)}M)`);
  else if (!(cap.verified && capHi < RULES.capMaxUSD)) open.push('market cap (verified share count × verified price)');

  const E = earnings.value;
  if (earnings.verified && isNum(E)) {
    if (E <= 0) fails.push('trailing earnings ≤ 0');
    else if (capLo / E >= RULES.peMax) fails.push(`P/E ≥ 10 (${(capLo / E).toFixed(1)})`);
    else if (!(cap.verified && capHi / E < RULES.peMax)) open.push('P/E (market cap not verified)');
  } else open.push('trailing 12-month earnings');

  if (isNum(fcf.hi) && fcf.periodOk !== false) {
    if (fcf.hi <= 0 || fcf.hi <= capLo) fails.push(`trailing FCF ≤ market cap (${(fcf.hi / 1e6).toFixed(1)}M vs ≥ ${(capLo / 1e6).toFixed(1)}M)`);
    else if (!(fcf.verified && isNum(fcf.lo) && cap.verified && fcf.lo > capHi)) open.push(fcf.verified ? 'FCF vs market cap (market cap not verified)' : 'trailing 12-month FCF (cash capex or period)');
  } else open.push('trailing 12-month FCF');

  if (fails.length) return { status: 'fail', fails, open };
  const all = [...new Set([...open, ...(input.missing || [])])];
  if (all.length) return { status: 'held', fails, open: all };
  return { status: 'match', fails, open };
}

/** True when the fundamentals alone already fail (no price can make the name pass). Used to skip price lookups. */
export function failsWithoutPrice(input) {
  return classify({ ...input, cap: { lo: 0, hi: Infinity, verified: false } }).status === 'fail';
}

/**
 * Highest price (in the quote currency) at which a name with verified fundamentals passes rules 2–4; the screen needs price < ceiling.
 * Lets a market-wide discovery run find names that enter or re-enter after a price move without refetching filings.
 * f = { shares, fcfUSD, earningsUSD }, usdPerUnit = FX (1 for USD quotes).
 */
export function entryCeiling(f, usdPerUnit = 1) {
  if (!(f.shares > 0) || !(f.earningsUSD > 0) || !(f.fcfUSD > 0) || !(usdPerUnit > 0)) return null;
  const capLimit = Math.min(RULES.capMaxUSD, f.fcfUSD, RULES.peMax * f.earningsUSD);
  const binding = capLimit === RULES.capMaxUSD ? 'market cap < $200M' : capLimit === f.fcfUSD ? 'FCF > market cap' : 'P/E < 10';
  return { price: capLimit / f.shares / usdPerUnit, capUSD: capLimit, binding };
}

/** Re-check a match at a new verified price. c = { shares, earningsUSD, fcfUSD, fx: { [currency]: usdPerUnit } }, q = { price, currency } */
export function recheck(c, q) {
  if (!q || !isNum(q.price) || q.price <= 0) return { ok: false, reason: 'no verified price' };
  const rate = q.currency === 'USD' ? 1 : c.fx?.[q.currency];
  if (!isNum(rate)) return { ok: false, reason: `no dated FX rate for ${q.currency}` };
  const cap = c.shares * q.price * rate, pe = c.earningsUSD > 0 ? cap / c.earningsUSD : null;
  const outside = [];
  if (!(cap < RULES.capMaxUSD)) outside.push('market cap ≥ $200M');
  if (!(c.fcfUSD > cap)) outside.push('trailing FCF ≤ market cap');
  if (!(pe != null && pe > 0 && pe < RULES.peMax)) outside.push(pe == null ? 'earnings ≤ 0' : 'P/E ≥ 10');
  return { ok: true, cap, pe, fcfToCap: c.fcfUSD / cap, inScreen: outside.length === 0, outside };
}

/** Quote label from the source's own timestamp and the listing exchange's regular session (epoch seconds). */
export const DELAY_SEC = 15 * 60, STALE_SEC = 60 * 60;
export function quoteStatus(q, nowSec = Date.now() / 1000) {
  if (!q || !isNum(q.price)) return { code: 'unavailable', label: 'Unavailable' };
  if (q.carriedFrom) return { code: 'carried', label: 'Carried: last verified price (refresh failed)' };
  const s = q.session, open = s && nowSec >= s.start && nowSec < s.end;
  if (open) {
    if (!isNum(q.time) || q.time < s.start) return { code: 'stale', label: 'Stale: no trade in today’s session yet' };
    const age = nowSec - q.time;
    if (age > STALE_SEC) return { code: 'stale', label: `Stale: last trade ${Math.round(age / 60)} min ago` };
    if (age > DELAY_SEC) return { code: 'delayed', label: `Delayed or thinly traded: last trade ${Math.round(age / 60)} min ago` };
    return { code: 'live', label: 'Regular session' };
  }
  if (isNum(q.time) && nowSec - q.time > 4 * 86400) return { code: 'stale', label: 'Stale: last regular-session price is over 4 days old' };
  return { code: 'closed', label: 'Market closed: last regular-session price' };
}
