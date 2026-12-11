// Research layer on top of the four-rule screen. Nothing here changes rules.js: it adds per-rule statuses, a separate
// classic Graham NCAV screen, normalized FCF/earnings shown NEXT TO the reported figures, lender flags, dilution, liquidity
// and minor-currency handling. Every threshold below is an explicit, editable assumption, not an established fact.
import { RULES } from './rules.js';
import { series, ttm, CONCEPTS } from './xbrl.js';
import { isNum, days } from './util.js';

export const ASSUMPTIONS = Object.freeze({
  classicCapToNcavMax: 2 / 3,        // Graham: price ≤ two-thirds of NCAV
  nearMiss: { capMaxUSD: 250e6, fcfToCapMin: 0.75, peMax: 12.5 }, // fails exactly one of rules 2–4, by no more than this
  lenderLoanShareOfAssets: 0.5,      // loans / finance receivables above half of total assets → lender
  lenderSic: [[6000, 6199]],         // SEC SIC ranges for banks, savings institutions and credit/finance companies
  dilutionLookbackDays: [300, 430]   // cover-page share count roughly a year before the latest one
});

// Quote units: Yahoo and exchanges quote LSE in pence (GBp/GBX), TASE in agorot (ILA), JSE in cents (ZAc).
export const MINOR_UNITS = Object.freeze({ GBp: ['GBP', 0.01], GBX: ['GBP', 0.01], ILA: ['ILS', 0.01], ILX: ['ILS', 0.01], ZAc: ['ZAR', 0.01] });
export function usdPerQuoteUnit(fx, currency) {
  if (currency === 'USD') return 1;
  const [major, k] = MINOR_UNITS[currency] || [currency, 1];
  const r = fx.usdPer(major);
  return isNum(r) ? r * k : null;
}

// ---- Per-rule status: Confirmed / Failed / Unresolved (mirrors classify() exactly, rule by rule) ----
const S = { ok: 'Confirmed', fail: 'Failed', open: 'Unresolved' };
export function ruleStatus({ r1 = S.ok, cap = {}, fcf = {}, earnings = {} }) {
  const capLo = isNum(cap.lo) ? cap.lo : 0, capHi = isNum(cap.hi) ? cap.hi : Infinity;
  const r2 = capLo >= RULES.capMaxUSD ? S.fail : cap.verified && capHi < RULES.capMaxUSD ? S.ok : S.open;
  let r3 = S.open;
  if (isNum(fcf.hi) && fcf.periodOk !== false) {
    if (fcf.hi <= 0 || fcf.hi <= capLo) r3 = S.fail;
    else if (fcf.verified && isNum(fcf.lo) && cap.verified && fcf.lo > capHi) r3 = S.ok;
  }
  let r4 = S.open;
  const E = earnings.value;
  if (earnings.verified && isNum(E)) {
    if (E <= 0 || capLo / E >= RULES.peMax) r4 = S.fail;
    else if (cap.verified && capHi / E < RULES.peMax) r4 = S.ok;
  }
  return { r1, r2, r3, r4 };
}

// ---- Lenders: OCF − capex is not free cash flow when loan purchases sit in investing activities ----
export function lenderFlag(subs, f) {
  const sic = Number(subs?.sic);
  const bySic = isNum(sic) && ASSUMPTIONS.lenderSic.some(([a, b]) => sic >= a && sic <= b);
  const loans = f?.items?.loans?.value, assets = f?.items?.assets?.value;
  const byBs = isNum(loans) && isNum(assets) && assets > 0 && loans / assets > ASSUMPTIONS.lenderLoanShareOfAssets;
  return { lender: bySic || byBs, why: bySic ? `SEC SIC ${sic}` : byBs ? `loans ${(100 * loans / assets).toFixed(0)}% of total assets` : null };
}

// Lender FCF = OCF − capex − net investment in finance receivables, for the same TTM window as OCF. Null when not tagged.
export function lenderFcf(cf, f, k = 1) {
  if (!f?.ocf) return null;
  const at = list => { const t = ttm(cf, list, { end: f.ocf.end }); return t && t.end === f.ocf.end && t.start === f.ocf.start ? t : null; };
  const net = at(CONCEPTS.finRecNet), buy = at(CONCEPTS.finRecPurchases), coll = at(CONCEPTS.finRecCollections);
  const capex = f.capex && f.capex.end === f.ocf.end ? Math.abs(f.capex.value) : null;
  if (!isNum(capex)) return null;
  let netInv = null, how = null;
  if (net) { netInv = net.value; how = net.concept; }
  else if (buy && coll) { netInv = Math.abs(buy.value) - Math.abs(coll.value); how = `${buy.concept} − ${coll.concept}`; }
  if (!isNum(netInv)) return null;
  return { valueUSD: (f.ocf.value - capex - netInv) * k, netInvestmentUSD: netInv * k, how };
}

// ---- Normalized figures (shown next to reported; never used by the four rules) ----
const WC = [['IncreaseDecreaseInAccountsReceivable', -1], ['IncreaseDecreaseInInventories', -1], ['IncreaseDecreaseInAccountsPayable', 1], ['IncreaseDecreaseInContractWithCustomerLiability', 1]];
const ONE_OFF_INFLOWS = /ProceedsFromLegalSettlements|ProceedsFromInsuranceSettlementOperatingActivities|ProceedsFromIncomeTaxRefunds/;
// Earnings one-offs and the sign that turns the tagged value into income (+) or expense (−).
const EARN_SIGN = { LitigationSettlementInterest: 1, GainLossRelatedToLitigationSettlement: 1, GainsLossesOnExtinguishmentOfDebt: 1, DebtSecuritiesRealizedGainLoss: 1,
  GainLossOnInvestments: 1, GainLossOnSaleOfBusiness: 1, DisposalGroupNotDiscontinuedOperationGainLossOnDisposal: 1, IncomeLossFromDiscontinuedOperationsNetOfTax: 1,
  AssetImpairmentCharges: -1, GoodwillImpairmentLoss: -1 };

function flowInWindow(cf, concept, start, end) {
  const t = ttm(cf, [`us-gaap:${concept}`], { end });
  if (t && t.start === start && t.end === end) return { value: t.value, partial: false };
  const s = series(cf, `us-gaap:${concept}`);
  const inside = (s?.facts || []).filter(x => x.start && x.start >= start && x.end <= end).sort((a, b) => days(b.start, b.end) - days(a.start, a.end));
  return inside.length ? { value: inside[0].val, partial: true } : null;
}

/** F = fundamentals(), oneOffs = oneOffs() (or null), cf = full companyfacts. Returns reported and normalized side by side. */
export function normalized(cf, F, oneOffs) {
  const k = F.k, o = F.evidence?.ocf, e = F.evidence?.earnings;
  const items = oneOffs?.items || [];
  const inflows = items.filter(x => x.kind === 'cash' && ONE_OFF_INFLOWS.test(x.concept) && x.valueUSD > 0).reduce((s, x) => s + x.valueUSD, 0);
  let wc = null;
  if (o && cf) {
    const parts = WC.map(([c, sign]) => { const v = flowInWindow(cf, c, o.start, o.end); return v ? sign * v.value * k : null; }).filter(isNum);
    wc = parts.length ? parts.reduce((s, x) => s + x, 0) : null;   // + = working capital released cash
  }
  const fcfR = isNum(F.fcf?.hi) ? F.fcf.hi : null;
  const fcfN = isNum(fcfR) ? fcfR - inflows - Math.max(0, wc ?? 0) : null;
  let earnAdj = 0;
  const earnItems = [];
  if (e && cf) for (const [c, sign] of Object.entries(EARN_SIGN)) {
    const v = flowInWindow(cf, c, e.start, e.end);
    if (v && isNum(v.value) && v.value !== 0) { earnAdj += sign * v.value * k; earnItems.push({ concept: `us-gaap:${c}`, incomeUSD: sign * v.value * k, partial: v.partial }); }
  }
  const eR = isNum(F.earnings?.value) ? F.earnings.value : null;
  return {
    fcf: { reportedUSD: fcfR, oneOffInflowsUSD: inflows, workingCapitalReleaseUSD: wc, normalizedUSD: fcfN },
    earnings: { reportedUSD: eR, oneOffIncomeUSD: earnAdj, items: earnItems, normalizedUSD: isNum(eR) ? eR - earnAdj : null,
      note: 'pre-tax one-off amounts removed with no tax effect; XBRL one-off tags can be mis-scaled or mis-placed: confirm in the filing' }
  };
}

// ---- Dilution: latest cover-page count vs the count about a year earlier ----
export function dilution(cf) {
  const u = cf?.facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares || [];
  const byEnd = new Map();
  for (const x of u.filter(x => isNum(x.val) && !x.start)) {
    const key = `${x.accn}|${x.end}`;
    const g = byEnd.get(key) || { end: x.end, accn: x.accn, vals: new Set() };
    g.vals.add(x.val); byEnd.set(key, g);
  }
  const pts = [...byEnd.values()].map(g => ({ end: g.end, accn: g.accn, shares: [...g.vals].reduce((s, v) => s + v, 0) })).sort((a, b) => a.end.localeCompare(b.end));
  const last = pts.at(-1);
  if (!last) return null;
  const [lo, hi] = ASSUMPTIONS.dilutionLookbackDays;
  const prior = pts.filter(p => days(p.end, last.end) >= lo && days(p.end, last.end) <= hi).at(-1);
  if (!prior) return { latest: last, prior: null, change: null };
  return { latest: last, prior, change: last.shares / prior.shares - 1 };
}

// ---- Liquidity: median daily traded value over the chart window (quote currency × USD rate) ----
export function liquidity(ch, usdPerUnit) {
  if (!ch?.c?.length || !ch?.v?.length || !isNum(usdPerUnit)) return null;
  const tv = ch.c.map((c, i) => (isNum(c) && isNum(ch.v[i]) ? c * ch.v[i] * usdPerUnit : null)).filter(isNum).sort((a, b) => a - b);
  if (!tv.length) return null;
  const zero = tv.filter(x => x === 0).length;
  return { medianDailyUSD: tv[Math.floor(tv.length / 2)], sessions: tv.length, zeroVolumeSessions: zero };
}

// ---- Classic Graham screen: market cap ≤ ⅔ NCAV, kept separate from the four-rule screen ----
export function classic({ cap = {}, ncav = {}, lender = false, unclassified = false }) {
  const t = ASSUMPTIONS.classicCapToNcavMax;
  if (lender) return { status: 'Unresolved', why: 'lender: NCAV is not meaningful for a finance balance sheet' };
  if (unclassified || !isNum(ncav.hi)) return { status: 'Unresolved', why: 'current assets not tagged (unclassified balance sheet)' };
  if (ncav.hi <= 0) return { status: 'Failed', why: 'NCAV ≤ 0' };
  const capLo = isNum(cap.lo) ? cap.lo : 0, capHi = isNum(cap.hi) ? cap.hi : Infinity;
  if (capLo > t * ncav.hi) return { status: 'Failed', why: `market cap above ⅔ of NCAV (${(capLo / ncav.hi).toFixed(2)}× NCAV)` };
  if (cap.verified && isNum(ncav.lo) && capHi <= t * ncav.lo) return { status: 'Confirmed', why: `market cap ${(capHi / ncav.lo).toFixed(2)}× NCAV` };
  return { status: 'Unresolved', why: !cap.verified ? 'market cap not verified' : 'NCAV lower bound not known (preferred liquidation value)' };
}

// ---- List placement for the Research tab ----
export function listFor({ screen, rules, cap, fcfUSD, earningsUSD }) {
  if (screen === 'match') return 'confirmed';
  const st = [rules.r2, rules.r3, rules.r4];
  const fails = st.filter(x => x === S.fail).length, open = st.filter(x => x === S.open).length;
  if (fails === 0 && open > 0) return 'unresolved';
  if (fails === 1 && open === 0 && cap?.verified && isNum(cap.lo)) {
    const n = ASSUMPTIONS.nearMiss, c = cap.lo;
    const near = rules.r2 === S.fail ? c < n.capMaxUSD
      : rules.r3 === S.fail ? isNum(fcfUSD) && fcfUSD > 0 && fcfUSD / c >= n.fcfToCapMin
      : isNum(earningsUSD) && earningsUSD > 0 && c / earningsUSD < n.peMax;
    if (near) return 'near-miss';
  }
  return 'failed';
}
