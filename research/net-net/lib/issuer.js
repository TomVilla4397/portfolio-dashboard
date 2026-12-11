// One issuer: SEC companyfacts → rule inputs, with the arithmetic and filing links that support every number.
import { extractFundamentals, fcfBounds, nnwcBounds, series, ttm } from './xbrl.js';
import { isNum, days, accnUrl, m } from './util.js';

export const SHARES_MAX_AGE = { domestic: 150, foreign_private_issuer: 456 };   // days between the cover-page share count and the price date
export const STALE_FILING_DAYS = { domestic: 200, foreign_private_issuer: 430 }; // latest reported period end vs the price date
export const CONFLICT_TOLERANCE = 0.15;                                            // SEC-derived cap vs bulk provider cap

function periodOk({ end, parts = [] }, latestPeriodEnd, cutoff) {
  if (!end) return { ok: false, why: 'no 12-month period' };
  if (parts.some(p => p.filed && p.end && p.end > p.filed)) return { ok: false, why: 'period ends after filing' };
  if (cutoff && parts.some(p => p.filed && p.filed > cutoff)) return { ok: false, why: 'filed after the price date' };
  if (latestPeriodEnd && end < latestPeriodEnd) return { ok: false, why: `period ends ${end}, older than the latest report (${latestPeriodEnd})` };
  return { ok: true, why: null };
}

// Cover-page shares in the latest filing, summed across share classes (companyfacts has no class dimension: distinct values in one filing).
export function coverShares(cf) {
  const u = cf?.facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares;
  if (!u?.length) return null;
  const latest = u.filter(f => isNum(f.val) && !f.start).sort((a, b) => (a.filed || '').localeCompare(b.filed || '') || a.end.localeCompare(b.end)).at(-1);
  const same = u.filter(f => f.accn === latest.accn && f.end === latest.end && isNum(f.val));
  const vals = [...new Set(same.map(f => f.val))];
  // companyfacts drops the class dimension, so two classes with the SAME count look like one value. raw > distinct flags that case.
  return { value: vals.reduce((s, v) => s + v, 0), classes: vals.length, rawFacts: same.length, asOf: latest.end, accn: latest.accn, filed: latest.filed, form: latest.form };
}

const partLine = (cik, p, k = 1) => `${p.start}..${p.end} ${m(p.val * k)} (${p.form} ${p.accn}, filed ${p.filed}) ${accnUrl(cik, p.accn)}`;
function ttmArithmetic(cik, t, k, label) {
  if (!t) return `${label}: not available`;
  const P = t.parts || [];
  if (t.method === 'annual+ytd-prior_ytd') return `${label} = FY ${m(P[0].val * k)} + YTD ${m(P[1].val * k)} − prior-year YTD ${m(P[2].val * k)} = ${m(t.value * k)}`;
  if (t.method === 'four_quarters') return `${label} = ${P.map(p => m(p.val * k)).join(' + ')} = ${m(t.value * k)}`;
  return `${label} = fiscal year ${m(t.value * k)}`;
}

/**
 * cf: companyfacts (trimmed or full), cik, asOf (price date, YYYY-MM-DD), usdPerUnit for the statement currency (null if unknown).
 * Returns the rule inputs (USD) and the evidence; price is applied later by priceInputs().
 */
export function fundamentals(cf, { cik, asOf, usdPerUnit }) {
  const f = extractFundamentals(cf);
  if (!f.ok) return { ok: false, missing: ['machine-readable SEC financial statements (no XBRL balance sheet)'] };
  const missing = [], notes = [...f.flags];
  const k = f.currency === 'USD' ? 1 : usdPerUnit;
  if (!isNum(k)) missing.push(`dated FX rate for ${f.currency}`);
  const kk = isNum(k) ? k : NaN;
  const stale = f.latestPeriodEnd && days(f.latestPeriodEnd, asOf) > STALE_FILING_DAYS[f.filerType];
  if (stale) missing.push(`current filings (latest reported period ends ${f.latestPeriodEnd})`);
  const fb = fcfBounds(f);
  const fPer = f.ocf ? periodOk({ end: f.ocf.end, parts: [...f.ocf.parts, ...(f.capex?.parts || [])] }, f.latestPeriodEnd, asOf) : { ok: false, why: 'no operating cash flow' };
  if (f.ocf && !f.capex) missing.push('cash capex for the 12-month period (not tagged)');
  if (fb.ambiguousCapex > 0) notes.push(`ambiguous capex ${m(fb.ambiguousCapex * kk)} (software/intangibles) lowers the FCF lower bound`);
  const ePer = f.earnings ? periodOk({ end: f.earnings.end, parts: f.earnings.parts }, f.latestPeriodEnd, asOf) : { ok: false, why: 'no earnings' };
  if (f.earnings && !ePer.ok) missing.push(`trailing earnings period (${ePer.why})`);
  if (f.ocf && !fPer.ok) missing.push(`trailing cash-flow period (${fPer.why})`);
  const sh = coverShares(cf) || (f.shares ? { value: f.shares.value, classes: 1, asOf: f.shares.asOf, accn: f.shares.accn, filed: f.shares.filed } : null);
  if (!sh) missing.push('cover-page share count');
  else if (days(sh.asOf, asOf) > SHARES_MAX_AGE[f.filerType]) missing.push(`current share count (latest ${sh.asOf})`);
  if (sh?.classes > 1) notes.push(`share count sums ${sh.classes} classes reported in ${sh.accn}; market cap prices every class at the listed class's price`);
  if (sh?.rawFacts > sh?.classes) missing.push(`share count: ${sh.rawFacts} cover-page facts but ${sh.classes} distinct values in ${sh.accn} (classes with equal counts would be merged; check the XBRL instance)`);
  const fcf = { lo: isNum(fb.lo) ? fb.lo * kk : null, hi: isNum(fb.hi) ? fb.hi * kk : null, periodOk: fPer.ok && !stale };
  fcf.verified = isNum(fcf.lo) && fcf.lo === fcf.hi && fcf.periodOk;
  const earnings = { value: f.earnings ? f.earnings.value * kk : null, verified: !!f.earnings && ePer.ok && !stale && isNum(kk) };
  return {
    ok: true, f, fb, k: kk, filerType: f.filerType, currency: f.currency, missing, notes, fcf, earnings, shares: sh,
    sharesFresh: !!sh && days(sh.asOf, asOf) <= SHARES_MAX_AGE[f.filerType],
    evidence: {
      bsDate: f.bsDate, latestPeriodEnd: f.latestPeriodEnd,
      ocf: f.ocf ? { valueUSD: f.ocf.value * kk, concept: f.ocf.concept, method: f.ocf.method, start: f.ocf.start, end: f.ocf.end, parts: f.ocf.parts.map(p => ({ ...p, valUSD: p.val * kk, url: accnUrl(cik, p.accn) })) } : null,
      capex: f.capex ? { valueUSD: Math.abs(f.capex.value) * kk, concept: f.capex.concept, parts: f.capex.parts.map(p => ({ ...p, valUSD: p.val * kk, url: accnUrl(cik, p.accn) })) } : null,
      earnings: f.earnings ? { valueUSD: f.earnings.value * kk, concept: f.earnings.concept, basis: f.earningsBasis, method: f.earnings.method, start: f.earnings.start, end: f.earnings.end, parts: f.earnings.parts.map(p => ({ ...p, valUSD: p.val * kk, url: accnUrl(cik, p.accn) })) } : null,
      shares: sh ? { ...sh, url: accnUrl(cik, sh.accn) } : null,
      arithmetic: {
        ocf: ttmArithmetic(cik, f.ocf, kk, 'Operating cash flow (TTM)'),
        capex: ttmArithmetic(cik, f.capex && { ...f.capex, value: Math.abs(f.capex.value), parts: f.capex.parts.map(p => ({ ...p, val: Math.abs(p.val) })) }, kk, 'Cash capex (TTM)'),
        fcf: isNum(fcf.hi) ? `FCF = OCF ${m(fb.hi * kk + (fb.capex || 0) * kk)} − capex ${m((fb.capex || 0) * kk)} = ${m(fcf.hi)}` : 'FCF: not available',
        earnings: ttmArithmetic(cik, f.earnings, kk, `Earnings to ordinary shareholders (TTM, ${f.earningsBasis})`)
      }
    }
  };
}

/** Apply a verified price. q = { price, currency, time, date, source, splitsAfterShares: bool }, provider = bulk provider cap (USD) or null. */
export function priceInputs(F, q, { usdPerQuoteUnit = 1, providerCapUSD = null, ads = false } = {}) {
  const missing = [];
  if (!q || !isNum(q.price)) return { cap: { lo: 0, hi: Infinity, verified: false }, missing: ['verified regular-session price'] };
  if (!isNum(usdPerQuoteUnit)) return { cap: { lo: 0, hi: Infinity, verified: false }, missing: [`dated FX rate for ${q.currency}`] };
  if (ads) return { cap: { lo: 0, hi: Infinity, verified: false }, missing: ['ADS ratio and primary listing venue (depositary shares)'] };
  if (!F.shares || !F.sharesFresh) return { cap: { lo: 0, hi: Infinity, verified: false }, missing: [] };
  if (q.splitsAfterShares) return { cap: { lo: 0, hi: Infinity, verified: false }, missing: [`share count predates a split (${q.splitsAfterShares})`] };
  const sec = F.shares.value * q.price * usdPerQuoteUnit;
  if (isNum(providerCapUSD) && providerCapUSD > 0 && Math.abs(sec - providerCapUSD) / Math.min(sec, providerCapUSD) > CONFLICT_TOLERANCE) {
    missing.push(`share count conflict: SEC-based cap ${m(sec)} vs provider ${m(providerCapUSD)} (>15%)`);
    return { cap: { lo: Math.min(sec, providerCapUSD), hi: Math.max(sec, providerCapUSD), verified: false }, missing, secCap: sec };
  }
  return { cap: { lo: sec, hi: sec, verified: true }, missing, secCap: sec };
}

/** NNWC second pass (only called for matches): cash & ST investments + 75% receivables + 50% inventory − total liabilities − senior claims. */
export function nnwc(F) {
  const b = nnwcBounds(F.f), k = F.k;
  const c = b.components || {};
  return {
    loUSD: isNum(b.lo) ? b.lo * k : null, hiUSD: isNum(b.hi) ? b.hi * k : null, bsDate: F.f.bsDate, flags: b.flags,
    ncavLoUSD: isNum(b.ncav?.lo) ? b.ncav.lo * k : null, ncavHiUSD: isNum(b.ncav?.hi) ? b.ncav.hi * k : null,
    ncavArithmetic: isNum(b.ncav?.hi) ? `NCAV = current assets ${m(F.f.items.assetsCurrent?.value * k)} − liabilities ${m(c.liabilities?.value * k)} − senior claims (${m(((c.preferred?.lower || 0) + (c.nonControlling?.value || 0)) * k)} to ${m(((c.preferred?.upper || 0) + (c.temporaryEquity?.upper || 0) + (c.nonControlling?.value || 0) + (c.nonControlling?.residualDeducted || 0)) * k)}) = ${m(b.ncav.lo * k)} to ${m(b.ncav.hi * k)}` : 'NCAV not available (current assets not tagged)',
    arithmetic: isNum(b.lo) ? `NNWC lower bound = cash & ST investments ${m(c.cashAndShortTermInvestments?.value * k)} + 75% receivables ${m(c.receivablesAt75?.value * k)} + 50% inventory ${m(c.inventoryAt50?.value * k)} − liabilities ${m(c.liabilities?.value * k)} − senior claims ${m((c.preferred?.upper || 0) * k + (c.temporaryEquity?.upper || 0) * k + (c.nonControlling?.value || 0) * k)} = ${m(b.lo * k)}` : 'NNWC lower bound not available',
    note: c.upperBoundSource === 'total_assets' ? 'unclassified balance sheet: the upper bound uses total assets, so the range is not decision-useful' : null
  };
}

// ---- One-off drivers (reported, never used to change the screen) ----
export const ONE_OFF_CONCEPTS = [
  ['cash', 'ProceedsFromLegalSettlements', 'legal settlement proceeds'],
  ['cash', 'ProceedsFromInsuranceSettlementOperatingActivities', 'insurance settlement proceeds (operating)'],
  ['cash', 'ProceedsFromIncomeTaxRefunds', 'income tax refunds'],
  ['cash', 'IncreaseDecreaseInContractWithCustomerLiability', 'change in deferred revenue (working capital)'],
  ['cash', 'IncreaseDecreaseInAccountsReceivable', 'change in receivables (working capital; positive = cash used)'],
  ['cash', 'IncreaseDecreaseInInventories', 'change in inventories (working capital; positive = cash used)'],
  ['cash', 'IncreaseDecreaseInAccountsPayable', 'change in payables (working capital)'],
  ['earnings', 'LitigationSettlementInterest', 'litigation settlement'],
  ['earnings', 'GainLossRelatedToLitigationSettlement', 'litigation settlement gain/loss'],
  ['earnings', 'GainsLossesOnExtinguishmentOfDebt', 'debt extinguishment'],
  ['earnings', 'DebtSecuritiesRealizedGainLoss', 'realized gain on debt securities'],
  ['earnings', 'GainLossOnInvestments', 'gain/loss on investments'],
  ['earnings', 'GainLossOnSaleOfBusiness', 'gain/loss on sale of a business'],
  ['earnings', 'DisposalGroupNotDiscontinuedOperationGainLossOnDisposal', 'gain/loss on disposal'],
  ['earnings', 'IncomeLossFromDiscontinuedOperationsNetOfTax', 'discontinued operations'],
  ['earnings', 'AssetImpairmentCharges', 'impairment'],
  ['earnings', 'GoodwillImpairmentLoss', 'goodwill impairment'],
  ['earnings', 'GainLossOnSaleOfPropertyPlantEquipment', 'gain/loss on sale of property'],
  ['earnings', 'GainLossOnDispositionOfAssets1', 'gain/loss on disposal of assets'],
  ['earnings', 'GainLossOnDispositionOfAssets', 'gain/loss on disposal of assets'],
  ['earnings', 'SaleAndLeasebackTransactionGainLossNet', 'sale-leaseback gain/loss'],
  ['earnings', 'OtherNonoperatingIncomeExpense', 'other non-operating income/expense']
];

// Value of a flow concept inside the TTM window: the TTM itself if reported, else the longest fact wholly inside the window ("at least").
function inWindow(cf, concept, start, end) {
  const t = ttm(cf, [`us-gaap:${concept}`], { end });
  if (t && t.end === end && t.start === start) return { value: t.value, start: t.start, end: t.end, method: t.method, parts: t.parts, partial: false };
  const s = series(cf, `us-gaap:${concept}`);
  const inside = (s?.facts || []).filter(f => f.start && f.start >= start && f.end <= end).sort((a, b) => days(b.start, b.end) - days(a.start, a.end) || (b.filed || '').localeCompare(a.filed || ''));
  if (!inside.length) return null;
  const x = inside[0];
  return { value: x.val, start: x.start, end: x.end, method: 'single period inside the TTM window', parts: [x], partial: x.start !== start || x.end !== end };
}

// Every filing with a fact for the concept inside the TTM window (e.g. the quarter a settlement was first reported).
function reportedIn(cf, concept, start, end, cik) {
  const s = series(cf, `us-gaap:${concept}`);
  const seen = new Map();
  for (const f of (s?.facts || []).filter(f => f.start && f.start >= start && f.end <= end).sort((a, b) => (a.filed || '').localeCompare(b.filed || ''))) {
    if (!seen.has(f.accn)) seen.set(f.accn, { accn: f.accn, form: f.form, filed: f.filed, period: `${f.start}..${f.end}`, value: f.val, url: accnUrl(cik, f.accn) });
  }
  return [...seen.values()];
}

export function oneOffs(cfFull, F, { cik, capUSD }) {
  const out = [];
  const fcfP = F.evidence.ocf, eP = F.evidence.earnings;
  for (const [kind, concept, label] of ONE_OFF_CONCEPTS) {
    const P = kind === 'cash' ? fcfP : eP;
    if (!P) continue;
    const v = inWindow(cfFull, concept, P.start, P.end);
    if (!v || !isNum(v.value) || v.value === 0) continue;
    const usd = v.value * F.k, base = kind === 'cash' ? Math.abs(F.fcf.hi || 0) : Math.abs(F.earnings.value || 0);
    if (Math.abs(usd) < 0.1 * base && Math.abs(usd) < 0.05 * (capUSD || Infinity)) continue;
    const p = v.parts[0];
    out.push({ kind, concept: `us-gaap:${concept}`, label, valueUSD: usd, period: `${v.start}..${v.end}`, partial: v.partial,
      filing: { accn: p.accn, form: p.form, filed: p.filed, url: accnUrl(cik, p.accn) },
      alsoReportedIn: reportedIn(cfFull, concept, P.start, P.end, cik).filter(r => r.accn !== p.accn),
      share: base ? usd / base : null });
  }
  // Informational: FCF less identified one-off cash inflows whose operating classification is typical (settlements, refunds).
  const inflows = out.filter(o => o.kind === 'cash' && /Settlement|Refunds/.test(o.concept) && o.valueUSD > 0);
  const lessOneOffs = inflows.length && isNum(F.fcf.hi) ? F.fcf.hi - inflows.reduce((s, o) => s + o.valueUSD, 0) : null;
  return { items: out, fcfLessOneOffsUSD: lessOneOffs,
    note: inflows.length ? 'Shown for review only; the screen uses reported FCF unchanged. XBRL does not show which cash-flow section a settlement sits in: confirm it is inside operating activities in the filing.' : null };
}
