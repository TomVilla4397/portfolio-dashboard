// Per-issuer evaluation: combines quotes, SEC fundamentals, FX, ADS ratios, splits and review records into condition states.
import { S, STATUS, CONDITIONS, isNum, known, marketCapCondition, earningsCondition, nnwcPositiveCondition, discountCondition,
         fcfCondition, classify } from './rules.js';
import { nnwcBounds, fcfBounds, days } from './xbrl.js';

export const CAP_CONFLICT_TOLERANCE = 0.15;     // SEC-derived vs aggregator cap disagreement that blocks confirmation
export const SHARES_MAX_AGE_DAYS = 150;
export const STALE_FILING_DAYS = { domestic: 200, foreign_private_issuer: 430 };

const mul = (r, k) => (r ? { lo: isNum(r.lo) ? r.lo * k : null, hi: isNum(r.hi) ? r.hi * k : null } : null);
const accnUrl = (cik, accn) => (cik && accn ? `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accn.replace(/-/g, '')}/` : null);

// Split factor for shares counted at `asOf`: product of (numerator/denominator) for splits strictly after asOf.
export function splitFactor(splits, asOf) {
  if (!splits) return null;
  return splits.filter(s => s.date > asOf).reduce((f, s) => f * (s.numerator / s.denominator), 1);
}

export function marketCap({ securities, quotes, fundamentals, adsRatios, splits, scanDate }) {
  const flags = [], blockers = [];
  const priced = securities.map(s => ({ ...s, q: quotes[s.symbol] })).filter(s => isNum(s.q?.price) && s.q.price > 0);
  // Aggregator caps from every source and class (Yahoo, Nasdaq.com). Failure on aggregator basis needs ALL of them above the margin.
  const aggCaps = securities.flatMap(s => [quotes[s.symbol]?.marketCap, quotes[s.symbol]?.marketCapAlt]).filter(v => isNum(v) && v > 0);
  const agg = aggCaps.length ? { lo: Math.min(...aggCaps), hi: Math.max(...aggCaps) } : null;
  const sh = fundamentals?.ok ? fundamentals.shares : null;
  let sec = null, secDetail = null;
  if (sh && isNum(sh.value) && sh.value > 0 && priced.length) {
    const unitCaps = [];
    let missingRatio = false;
    for (const s of priced) {
      let units = sh.value;
      const f = splitFactor(splits?.[s.symbol], sh.asOf);
      if (f == null) flags.push(`SPLIT_HISTORY_UNAVAILABLE_${s.symbol}`);
      else if (f !== 1) { units *= f; flags.push(`SPLIT_ADJUSTED_${s.symbol}_x${+f.toFixed(6)}`); }
      if (s.type === 'ads') {
        const r = adsRatios?.[s.symbol];
        if (!r || !isNum(r.ordinaryPerAds) || r.ordinaryPerAds <= 0) { missingRatio = true; continue; }
        units /= r.ordinaryPerAds;
      }
      unitCaps.push({ symbol: s.symbol, cap: units * s.q.price, price: s.q.price, units });
    }
    if (missingRatio) flags.push('ADS_RATIO_UNVERIFIED');
    else if (unitCaps.length) {
      const caps = unitCaps.map(u => u.cap);
      sec = { lo: Math.min(...caps), hi: Math.max(...caps) };
      if (securities.length > 1) flags.push('MULTI_CLASS_CAP_BOUNDED_BY_CLASS_PRICES');
      if (priced.length < securities.length) { flags.push('SOME_LISTED_CLASSES_UNPRICED'); }
      secDetail = { shares: sh.value, sharesAsOf: sh.asOf, sharesConcept: sh.concept, sharesAccn: sh.accn, perClass: unitCaps };
      const age = days(sh.asOf, scanDate);
      if (age > SHARES_MAX_AGE_DAYS) blockers.push('SHARE_COUNT_OLDER_THAN_150_DAYS');
      if (fundamentals.bsDate && sh.asOf < fundamentals.bsDate) blockers.push('SHARE_COUNT_PREDATES_BALANCE_SHEET');
      if (sh.concept !== 'dei:EntityCommonStockSharesOutstanding') blockers.push('SHARE_COUNT_NOT_FROM_COVER_PAGE');
    }
  }
  if (sec) {
    if (agg) {
      const ratio = sec.hi / agg.hi;
      if (Math.abs(Math.log(ratio)) > Math.log(1 + CAP_CONFLICT_TOLERANCE)) {
        // Neither source is trusted on its own: a stale cover-page count misses offerings and reverse splits, and an
        // aggregator can lag a corporate action. The cap becomes the span of both, so a condition passes only if it
        // passes on every source, even when the split history is known.
        blockers.push('MARKET_CAP_CONFLICT_SEC_VS_AGGREGATOR');
        return { cap: { lo: Math.min(sec.lo, agg.lo), hi: Math.max(sec.hi, agg.hi) }, basis: 'conflict_range', flags, blockers, sec, agg, secDetail };
      }
    }
    return { cap: sec, basis: 'primary', flags, blockers, sec, agg, secDetail };
  }
  if (agg) return { cap: agg, basis: 'aggregator', flags: [...flags, 'MARKET_CAP_AGGREGATOR_ONLY'], blockers, sec: null, agg, secDetail };
  return { cap: null, basis: null, flags: [...flags, 'MARKET_CAP_UNAVAILABLE'], blockers, sec: null, agg: null, secDetail };
}

export function evaluateIssuer({ issuer, securities, quotes, fundamentals, fx, adsRatios, splits, review, scanDate, evaluate = true }) {
  const out = { issuerKey: issuer.key, cik: issuer.cik, symbols: securities.map(s => s.symbol), flags: [], blockers: [], evidence: {} };
  const mc = marketCap({ securities, quotes, fundamentals, adsRatios, splits, scanDate });
  out.marketCap = { lo: mc.cap?.lo ?? null, hi: mc.cap?.hi ?? null, basis: mc.basis, sec: mc.sec, aggregator: mc.agg, detail: mc.secDetail };
  out.flags.push(...mc.flags); out.blockers.push(...mc.blockers);
  const cond = { marketCap: marketCapCondition(mc.cap, { basis: mc.basis === 'aggregator' ? 'aggregator' : 'primary' }) };

  const notEval = why => ({ state: S.NE, why });
  if (!evaluate) { // stage-1 failure on market cap: downstream inputs not fetched
    for (const k of CONDITIONS) if (k !== 'marketCap') cond[k] = notEval('STOPPED_AFTER_MARKET_CAP_FAILURE');
    return finish(out, cond, null);
  }

  const f = fundamentals;
  if (!f || !f.ok) {
    const why = f?.error ? 'FUNDAMENTALS_FETCH_FAILED' : issuer.cik ? 'FUNDAMENTALS_UNAVAILABLE' : 'NO_SEC_CIK_MAPPING';
    out.flags.push(why, ...(f?.flags || []));
    if (f?.error) out.evidence.fetchError = f.error;
    // Aggregator earnings may only reject, and only when quote P/E and EPS agree.
    const qs = securities.map(s => quotes[s.symbol]).filter(Boolean);
    const aggLoss = qs.length && qs.every(q => isNum(q.eps) && q.eps <= 0 && !(isNum(q.trailingPE) && q.trailingPE > 0));
    cond.earnings = aggLoss ? { state: S.FAIL, why: 'EARNINGS_NOT_POSITIVE', basis: 'aggregator' } : { state: S.UNKNOWN, why };
    cond.nnwcPositive = { state: S.UNKNOWN, why }; cond.discount = { state: S.UNKNOWN, why }; cond.fcf = { state: S.UNKNOWN, why };
    return finish(out, cond, review);
  }

  const rate = f.currency === 'USD' ? { rate: 1, date: null, source: 'identity' } : fx?.(f.currency);
  out.currency = f.currency; out.fx = rate || null;
  out.filerType = f.filerType; out.bsDate = f.bsDate; out.latestPeriodEnd = f.latestPeriodEnd; out.latestFiled = f.latestFiled;
  out.flags.push(...f.flags);
  if (!rate || !isNum(rate.rate)) {
    out.flags.push('FX_RATE_UNAVAILABLE');
    for (const k of ['earnings', 'nnwcPositive', 'discount', 'fcf']) cond[k] = { state: S.UNKNOWN, why: 'FX_RATE_UNAVAILABLE' };
    return finish(out, cond, review);
  }
  const k = rate.rate;

  // Earnings attributable to ordinary shareholders (primary). Quote P/E is kept only as conflict evidence.
  const E = f.earnings && isNum(f.earnings.value) ? f.earnings.value * k : null;
  out.earnings = f.earnings ? { value: E, start: f.earnings.start, end: f.earnings.end, method: f.earnings.method, concept: f.earnings.concept,
                                basis: f.earningsBasis, parts: f.earnings.parts } : null;
  cond.earnings = earningsCondition(mc.cap, E, { basis: 'primary' });
  const quotePE = securities.map(s => quotes[s.symbol]?.trailingPE).find(isNum);
  out.evidence.quotePE = quotePE ?? null;
  if (isNum(quotePE) && isNum(E) && (quotePE > 0) !== (E > 0)) {
    out.flags.push(quotePE > 0 ? 'CONFLICT_QUOTE_PE_POSITIVE_PRIMARY_EARNINGS_NONPOSITIVE' : 'CONFLICT_QUOTE_PE_NONPOSITIVE_PRIMARY_EARNINGS_POSITIVE');
    if (E > 0) out.blockers.push('EARNINGS_SOURCE_CONFLICT');
  }

  const nb = nnwcBounds(f);
  const nnwc = mul(nb, k);
  out.nnwc = { lo: nnwc.lo, hi: nnwc.hi, components: nb.components, fxRate: k };
  out.flags.push(...nb.flags);
  cond.nnwcPositive = nnwcPositiveCondition(nnwc);
  cond.discount = discountCondition(mc.cap, nnwc);

  const fb = fcfBounds(f);
  const fcf = mul(fb, k);
  out.fcf = { lo: fcf.lo, hi: fcf.hi, ocf: f.ocf ? f.ocf.value * k : null, capex: isNum(fb.capex) ? fb.capex * k : null,
              ambiguousCapex: fb.ambiguousCapex * k, period: fb.period ?? null, ocfConcept: f.ocf?.concept ?? null,
              capexConcept: f.capex?.concept ?? null, parts: f.ocf?.parts ?? [] };
  out.flags.push(...fb.flags);
  cond.fcf = fcfCondition(mc.cap, fcf);

  // Period alignment and staleness: these never relax a failure, they only block confirmation.
  const latest = f.latestPeriodEnd;
  if (fb.period?.end && latest && fb.period.end < latest) out.blockers.push('CASH_FLOW_PERIOD_OLDER_THAN_LATEST_REPORT');
  if (f.earnings?.end && latest && f.earnings.end < latest) out.blockers.push('EARNINGS_PERIOD_OLDER_THAN_LATEST_REPORT');
  if (f.bsDate && latest && f.bsDate < latest) out.blockers.push('BALANCE_SHEET_OLDER_THAN_LATEST_REPORT');
  if (f.filerType === 'foreign_private_issuer') out.blockers.push('FOREIGN_ISSUER_6K_INTERIMS_NOT_MACHINE_READ');
  if (latest && days(latest, scanDate) > STALE_FILING_DAYS[f.filerType]) out.blockers.push('LATEST_REPORT_STALE');
  if (nnwc.lo !== nnwc.hi) out.flags.push('NNWC_IS_A_BOUND_NOT_EXACT');
  for (const fl of out.flags) if (/_REVIEW$|^CONFLICT_|INCONSISTENT|UNAVAILABLE/.test(fl)) out.blockers.push(fl);

  // Per-unit NNWC for exit tracking (USD per listed share / per ADS).
  if (mc.secDetail) {
    out.nnwcPerUnit = Object.fromEntries(mc.secDetail.perClass.map(u => [u.symbol, { lo: isNum(nnwc.lo) ? nnwc.lo / u.units : null,
                                                                                    hi: isNum(nnwc.hi) ? nnwc.hi / u.units : null }]));
  }
  out.sources = {
    companyfacts: issuer.cik ? `https://data.sec.gov/api/xbrl/companyfacts/CIK${String(issuer.cik).padStart(10, '0')}.json` : null,
    edgar: issuer.cik ? `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${issuer.cik}&type=&dateb=&owner=include&count=40` : null,
    balanceSheetFiling: accnUrl(issuer.cik, f.items.assets?.accn || f.items.lse?.accn),
    cashFlowFilings: [...new Set((f.ocf?.parts || []).map(p => accnUrl(issuer.cik, p.accn)).filter(Boolean))],
    sharesFiling: accnUrl(issuer.cik, f.shares?.accn)
  };
  out.accessions = [...new Set([f.items.assets?.accn, f.items.lse?.accn, ...(f.ocf?.parts || []).map(p => p.accn),
                                ...(f.earnings?.parts || []).map(p => p.accn), f.shares?.accn].filter(Boolean))];
  return finish(out, cond, matchReview(review, out.accessions));
}

export function matchReview(review, accessions) {
  if (!review) return null;
  const reviewed = new Set(review.accessions || []);
  return { ...review, matchesCurrentFilings: accessions.length > 0 && accessions.every(a => reviewed.has(a)) };
}

function finish(out, cond, review) {
  out.blockers = [...new Set(out.blockers)];
  out.flags = [...new Set(out.flags)];
  const c = classify({ conditions: cond, blockers: out.blockers, review });
  out.conditions = c.conditions; out.status = c.status; out.reason = c.reason; out.failed = c.failed; out.open = c.open;
  out.outstanding = c.blockers || [];
  if (review) out.review = { reviewedAt: review.reviewedAt, outcome: review.outcome, matchesCurrentFilings: review.matchesCurrentFilings ?? null, notes: review.notes ?? null };
  out.nextStep = nextStep(out);
  return out;
}

const NEXT = {
  MARKET_CAP_MISSING: 'Obtain a current price and the total ordinary share count (all classes) from the latest cover page.',
  MARKET_CAP_AGGREGATOR_ONLY: 'Verify total ordinary shares from the latest SEC cover page; aggregator market cap cannot approve.',
  MARKET_CAP_STRADDLES_LIMIT: 'Resolve the per-class share counts so the company cap is no longer a range around USD 200m.',
  ADS_RATIO_UNVERIFIED: 'Verify the ordinary-shares-per-ADS ratio (20-F cover / depositary) and add it to net-net/config/ads-ratios.json.',
  FUNDAMENTALS_FETCH_FAILED: 'Re-run the scan; the SEC company-facts request failed (see fetch failures).',
  FUNDAMENTALS_UNAVAILABLE: 'No usable XBRL balance sheet: verify from the latest 10-K/10-Q/20-F manually.',
  NO_SEC_CIK_MAPPING: 'Map the symbol to an SEC CIK (non-SEC filer or new listing) and verify fundamentals manually.',
  EARNINGS_MISSING: 'Find trailing twelve-month earnings attributable to ordinary shareholders in the latest filings.',
  NNWC_LOWER_BOUND_UNAVAILABLE: 'Verify preferred liquidation preference / arrears and liabilities so a valid NNWC lower bound exists.',
  NNWC_BOUNDS_STRADDLE_THRESHOLD: 'Classify current assets line by line (cash, receivables, inventory, other) from the balance sheet.',
  NNWC_LOWER_BOUND_INSUFFICIENT: 'Classify current assets line by line; the conservative lower bound is not positive.',
  FCF_LOWER_BOUND_UNAVAILABLE: 'Verify cash capital expenditures for the same twelve-month period as operating cash flow.',
  FCF_BOUNDS_STRADDLE_MARKET_CAP: 'Decide whether software / intangible purchases are capital expenditure for this company.',
  FCF_MISSING: 'Assemble TTM operating cash flow from annual + YTD − prior YTD (or four quarters).',
  FX_RATE_UNAVAILABLE: 'Obtain an FX reference rate for the reporting currency.',
  CASH_FLOW_PERIOD_OLDER_THAN_LATEST_REPORT: 'Obtain cash-flow data for the latest reported period; the TTM cash flow is older than the latest report.',
  FOREIGN_ISSUER_6K_INTERIMS_NOT_MACHINE_READ: 'Check 6-K interim reports filed after the 20-F; rebuild TTM cash flow and the balance sheet from them.',
  PRIMARY_REVIEW_MISSING: 'Complete a primary-source review record (net-net/reviews/) against the current filings.',
  MARKET_CAP_CONFLICT_SEC_VS_AGGREGATOR: 'Reconcile share count: check splits, offerings and all share classes since the cover date.',
  SHARE_COUNT_OLDER_THAN_150_DAYS: 'Verify shares outstanding from a recent filing; check offerings after the cover date.',
  LATEST_REPORT_STALE: 'Check for late or missing periodic reports (possible delinquency).'
};
function nextStep(o) {
  if (o.status === STATUS.FAIL || o.status === STATUS.CONFIRMED) return null;
  const codes = [...o.open.map(k => o.conditions[k]?.why), ...o.flags.filter(f => NEXT[f]), ...o.outstanding].filter(Boolean);
  const c = codes.find(x => NEXT[x]) || codes[0];
  return c ? { code: c, text: NEXT[c] || c.replace(/_/g, ' ').toLowerCase() } : null;
}
