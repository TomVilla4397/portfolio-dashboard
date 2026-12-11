// Copied from net-net/lib/xbrl.js (PR #3, commit 44cac5a) so this package has no dependency on unmerged code.
// Extraction from SEC XBRL "companyfacts" JSON (https://data.sec.gov/api/xbrl/companyfacts/CIK##########.json).
// XBRL values are stated in units (no thousands/millions ambiguity). Every value keeps concept, period, accession, form and filed date.
import { addDays, isNum } from './util.js';

export const PERIODIC_FORMS = new Set(['10-K', '10-K/A', '10-Q', '10-Q/A', '10-KT', '10-QT', '20-F', '20-F/A', '40-F', '40-F/A', '6-K', '8-K']);

// Concept priority lists. Within a list, values are NEVER summed: the first concept that has the needed period wins.
export const CONCEPTS = {
  cash: ['us-gaap:CashAndCashEquivalentsAtCarryingValue', 'us-gaap:Cash', 'us-gaap:CashAndDueFromBanks', 'ifrs-full:CashAndCashEquivalents'],
  cashInclRestricted: ['us-gaap:CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'],
  restrictedCash: ['us-gaap:RestrictedCashCurrent', 'us-gaap:RestrictedCashAndCashEquivalentsAtCarryingValue', 'us-gaap:RestrictedCash'],
  cashAndSti: ['us-gaap:CashCashEquivalentsAndShortTermInvestments'],
  sti: ['us-gaap:ShortTermInvestments', 'us-gaap:MarketableSecuritiesCurrent', 'us-gaap:AvailableForSaleSecuritiesDebtSecuritiesCurrent',
        'us-gaap:TradingSecuritiesCurrent', 'ifrs-full:CurrentFinancialAssetsAtFairValueThroughProfitOrLoss', 'ifrs-full:ShorttermDepositsNotClassifiedAsCashEquivalents'],
  stiHtm: ['us-gaap:HeldToMaturitySecuritiesCurrent'],
  // Tags without a "Current" suffix. Used in the NNWC lower bound only when they fit inside tagged current assets (see nnwcBounds).
  stiUnsuffixed: ['us-gaap:AvailableForSaleSecuritiesDebtSecurities', 'us-gaap:MarketableSecurities'],
  ar: ['us-gaap:AccountsReceivableNetCurrent', 'ifrs-full:CurrentTradeReceivables', 'us-gaap:ReceivablesNetCurrent',
       'us-gaap:AccountsNotesAndLoansReceivableNetCurrent', 'ifrs-full:TradeAndOtherCurrentReceivables'],
  arRelated: ['us-gaap:AccountsReceivableRelatedPartiesCurrent', 'us-gaap:DueFromRelatedPartiesCurrent', 'ifrs-full:CurrentReceivablesDueFromRelatedParties'],
  loans: ['us-gaap:LoansAndLeasesReceivableNetReportedAmount', 'us-gaap:FinancingReceivableExcludingAccruedInterestAfterAllowanceForCreditLoss',
          'us-gaap:NotesReceivableNet', 'ifrs-full:LoansAndAdvancesToCustomers'],
  inventory: ['us-gaap:InventoryNet', 'us-gaap:InventoryGross', 'ifrs-full:Inventories', 'ifrs-full:CurrentInventoriesHeldForSale'],
  assetsCurrent: ['us-gaap:AssetsCurrent', 'ifrs-full:CurrentAssets'],
  assets: ['us-gaap:Assets', 'ifrs-full:Assets'],
  liabilities: ['us-gaap:Liabilities', 'ifrs-full:Liabilities'],
  // Display only (research report); never used by the rules, NCAV or NNWC. Within each list the first tagged concept wins.
  liabilitiesCurrent: ['us-gaap:LiabilitiesCurrent', 'ifrs-full:CurrentLiabilities'],
  debtCurrent: ['us-gaap:LongTermDebtCurrent', 'us-gaap:DebtCurrent', 'us-gaap:ShortTermBorrowings', 'ifrs-full:CurrentBorrowings'],
  debtNoncurrent: ['us-gaap:LongTermDebtNoncurrent', 'us-gaap:LongTermDebt', 'us-gaap:LongTermNotesPayable', 'ifrs-full:NoncurrentBorrowings'],
  leaseLiabilities: ['us-gaap:OperatingLeaseLiability', 'ifrs-full:LeaseLiabilities'],
  deposits: ['us-gaap:Deposits'],
  lse: ['us-gaap:LiabilitiesAndStockholdersEquity', 'ifrs-full:EquityAndLiabilities'],
  seParent: ['us-gaap:StockholdersEquity', 'ifrs-full:EquityAttributableToOwnersOfParent'],
  seTotal: ['us-gaap:StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', 'ifrs-full:Equity'],
  nci: ['us-gaap:MinorityInterest', 'ifrs-full:NoncontrollingInterests'],
  redeemableNci: ['us-gaap:RedeemableNoncontrollingInterestEquityCarryingAmount'],
  tempEquity: ['us-gaap:TemporaryEquityCarryingAmountIncludingPortionAttributableToNoncontrollingInterests', 'us-gaap:TemporaryEquityCarryingAmountAttributableToParent'],
  tempEquityLiq: ['us-gaap:TemporaryEquityLiquidationPreference'],
  prefValue: ['us-gaap:PreferredStockValue', 'us-gaap:PreferredStockValueOutstanding'],
  prefLiq: ['us-gaap:PreferredStockLiquidationPreferenceValue'],
  prefShares: ['us-gaap:PreferredStockSharesOutstanding'],
  prefArrears: ['us-gaap:PreferredStockAmountOfPreferredDividendsInArrears'],
  // flows
  ocf: ['us-gaap:NetCashProvidedByUsedInOperatingActivities', 'ifrs-full:CashFlowsFromUsedInOperatingActivities',
        'us-gaap:NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'],
  capex: ['us-gaap:PaymentsToAcquirePropertyPlantAndEquipment', 'us-gaap:PaymentsToAcquireProductiveAssets',
          'ifrs-full:PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities', 'ifrs-full:PurchaseOfPropertyPlantAndEquipment'],
  capexAmbiguous: ['us-gaap:PaymentsToDevelopSoftware', 'us-gaap:PaymentsToAcquireIntangibleAssets',
                   'ifrs-full:PurchaseOfIntangibleAssetsClassifiedAsInvestingActivities'],
  niCommon: ['us-gaap:NetIncomeLossAvailableToCommonStockholdersBasic'],
  niParent: ['us-gaap:NetIncomeLoss', 'ifrs-full:ProfitLossAttributableToOwnersOfParent'],
  prefDividends: ['us-gaap:PreferredStockDividendsIncomeStatementImpact', 'us-gaap:DividendsPreferredStock'],
  // Lender cash flows: finance-receivable originations/purchases sit in investing activities, outside OCF − capex.
  finRecPurchases: ['us-gaap:PaymentsToAcquireFinanceReceivables', 'us-gaap:PaymentsToAcquireLoansReceivable', 'us-gaap:PaymentsToAcquireLoansAndLeasesHeldForInvestment'],
  finRecCollections: ['us-gaap:ProceedsFromCollectionOfFinanceReceivables', 'us-gaap:ProceedsFromCollectionOfLoansReceivable', 'us-gaap:ProceedsFromSaleAndCollectionOfLoansReceivable'],
  finRecNet: ['us-gaap:PaymentsForProceedsFromLoansAndLeases', 'us-gaap:PaymentsForProceedsFromLoansReceivable'],
  sbc: ['us-gaap:ShareBasedCompensation', 'us-gaap:AllocatedShareBasedCompensationExpense'],
  shares: ['dei:EntityCommonStockSharesOutstanding'],
  sharesBs: ['us-gaap:CommonStockSharesOutstanding']
};

const DAY = 86400000;
export const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const near = (a, b, tol) => !!a && !!b && Math.abs(days(a, b)) <= tol;
const minusYear = s => `${Number(s.slice(0, 4)) - 1}${s.slice(4)}`;

// Facts for one concept in one unit, de-duplicated per period, latest filing (restatement) first.
export function series(cf, qname, { unitKind = 'money' } = {}) {
  const [tax, name] = qname.split(':');
  const units = cf?.facts?.[tax]?.[name]?.units;
  if (!units) return null;
  const keys = Object.keys(units).filter(u => unitKind === 'shares' ? u === 'shares' : unitKind === 'money' ? /^[A-Z]{3}$/.test(u) : true);
  if (!keys.length) return null;
  // A concept reported in more than one currency: take the currency of the most recent fact.
  const latestEnd = u => units[u].reduce((m, f) => (f.end > m ? f.end : m), '');
  const unit = keys.sort((a, b) => latestEnd(b).localeCompare(latestEnd(a)))[0];
  const byPeriod = new Map();
  for (const f of units[unit]) {
    if (f.form && !PERIODIC_FORMS.has(f.form)) continue;
    if (!isNum(f.val)) continue;
    const k = `${f.start || ''}|${f.end}`;
    const prev = byPeriod.get(k);
    if (!prev || (f.filed || '') > (prev.filed || '')) byPeriod.set(k, f);
  }
  const facts = [...byPeriod.values()].map(f => ({ start: f.start || null, end: f.end, val: f.val, accn: f.accn, form: f.form, filed: f.filed, fy: f.fy, fp: f.fp }));
  return { concept: qname, unit, facts };
}

const firstSeries = (cf, list, opt) => { for (const q of list) { const s = series(cf, q, opt); if (s?.facts.length) return s; } return null; };

export function instantAt(cf, list, date, opt) {
  for (const q of list) {
    const s = series(cf, q, opt);
    const f = s?.facts.find(x => !x.start && x.end === date);
    if (f) return { value: f.val, concept: q, unit: s.unit, end: f.end, accn: f.accn, form: f.form, filed: f.filed };
  }
  return null;
}

// ---- TTM ----
// Methods, in order of preference for the same end date: annual+YTD−prior YTD, four contiguous quarters, latest annual.
// Overlapping YTD periods are never summed and a single quarter is never annualised.
export function ttmFromFacts(facts) {
  const d = (facts || []).filter(f => f.start);
  const dur = f => days(f.start, f.end) + 1;
  const annual = d.filter(f => dur(f) >= 350 && dur(f) <= 380).sort((a, b) => a.end.localeCompare(b.end));
  const notes = [];
  const cands = [];
  const A = annual.at(-1);
  if (A) {
    cands.push({ value: A.val, start: A.start, end: A.end, method: 'annual', parts: [A], rank: 1 });
    const ytd = d.filter(f => near(f.start, addDays(A.end, 1), 5) && f.end > A.end && dur(f) < 350).sort((a, b) => a.end.localeCompare(b.end));
    const Y = ytd.at(-1);
    if (Y) {
      const Yp = d.find(f => near(f.end, minusYear(Y.end), 7) && near(f.start, A.start, 7) && Math.abs(dur(f) - dur(Y)) <= 7);
      if (Yp) cands.push({ value: A.val + Y.val - Yp.val, start: addDays(Yp.end, 1), end: Y.end, method: 'annual+ytd-prior_ytd', parts: [A, Y, Yp], rank: 3 });
      else notes.push(`PRIOR_YTD_MISSING_FOR_${Y.end}`);
    }
  }
  const q = d.filter(f => dur(f) >= 80 && dur(f) <= 100).sort((a, b) => a.end.localeCompare(b.end));
  const qe = [...new Map(q.map(f => [f.end, f])).values()];
  for (let i = qe.length - 1; i >= 3; i--) {
    const w = qe.slice(i - 3, i + 1);
    if (w.every((f, j) => j === 0 || near(f.start, addDays(w[j - 1].end, 1), 5))) {
      cands.push({ value: w.reduce((s, f) => s + f.val, 0), start: w[0].start, end: w[3].end, method: 'four_quarters', parts: w, rank: 2 });
      break;
    }
  }
  if (!cands.length) return { value: null, notes: [...notes, 'NO_TWELVE_MONTH_PERIOD'] };
  cands.sort((a, b) => b.end.localeCompare(a.end) || b.rank - a.rank);
  const best = cands[0];
  return { value: best.value, start: best.start, end: best.end, method: best.method, notes,
           parts: best.parts.map(p => ({ start: p.start, end: p.end, val: p.val, accn: p.accn, form: p.form, filed: p.filed })) };
}

export function ttm(cf, list, { end = null } = {}) {
  let fallback = null;
  for (const q of list) {
    const s = series(cf, q);
    if (!s) continue;
    const t = ttmFromFacts(s.facts);
    if (t.value == null) continue;
    const r = { ...t, concept: q, unit: s.unit };
    if (!end || t.end === end) return r;
    fallback ??= r;
  }
  return fallback;
}

// ---- Fundamentals ----
export function extractFundamentals(cf) {
  const flags = [];
  const anyMoney = firstSeries(cf, CONCEPTS.assets) || firstSeries(cf, CONCEPTS.lse);
  if (!anyMoney) return { ok: false, flags: ['NO_BALANCE_SHEET_FACTS'] };
  const forms = new Set(anyMoney.facts.map(f => f.form));
  const filerType = [...forms].some(f => /^(20-F|40-F)/.test(f)) && ![...forms].some(f => /^10-[KQ]/.test(f)) ? 'foreign_private_issuer' : 'domestic';
  // Balance-sheet date: latest instant of total assets (or liabilities + equity).
  const bsDates = [...(firstSeries(cf, CONCEPTS.assets)?.facts || []), ...(firstSeries(cf, CONCEPTS.lse)?.facts || [])].filter(f => !f.start).map(f => f.end).sort();
  const bsDate = bsDates.at(-1);
  const at = (k, opt) => instantAt(cf, CONCEPTS[k], bsDate, opt);
  const items = {};
  for (const k of ['cash', 'cashInclRestricted', 'restrictedCash', 'cashAndSti', 'sti', 'stiHtm', 'stiUnsuffixed', 'ar', 'arRelated', 'loans', 'inventory',
                   'assetsCurrent', 'assets', 'liabilities', 'lse', 'seParent', 'seTotal', 'nci', 'redeemableNci', 'tempEquity', 'tempEquityLiq',
                   'prefValue', 'prefLiq', 'prefArrears', 'liabilitiesCurrent', 'debtCurrent', 'debtNoncurrent', 'leaseLiabilities', 'deposits']) items[k] = at(k);
  items.prefShares = at('prefShares', { unitKind: 'shares' });
  const currencies = new Set(Object.values(items).filter(v => v && v.unit !== 'shares').map(v => v.unit));
  if (currencies.size > 1) flags.push('MIXED_CURRENCY_BALANCE_SHEET');
  const currency = [...currencies][0] || anyMoney.unit;

  // Flows aligned to the latest period end that the filer reports for operating cash flow or earnings.
  const ocf = ttm(cf, CONCEPTS.ocf);
  const capex = ocf ? ttm(cf, CONCEPTS.capex, { end: ocf.end }) : null;
  const capexAmb = ocf ? CONCEPTS.capexAmbiguous.map(q => ttm(cf, [q], { end: ocf.end })).filter(t => t && t.end === ocf.end) : [];
  let earnings = ttm(cf, CONCEPTS.niCommon);
  const niParent = ttm(cf, CONCEPTS.niParent);
  const hasPreferred = (items.prefValue?.value > 0) || (items.prefShares?.value > 0);
  let earningsBasis = 'available_to_common';
  if (!earnings || (niParent && niParent.end > earnings.end)) {
    if (niParent && !hasPreferred) { earnings = niParent; earningsBasis = 'net_income_to_parent_no_preferred'; }
    else if (niParent && hasPreferred) {
      const pd = ttm(cf, CONCEPTS.prefDividends, { end: niParent.end });
      if (pd && pd.end === niParent.end) { earnings = { ...niParent, value: niParent.value - Math.abs(pd.value), preferredDividends: pd }; earningsBasis = 'net_income_less_preferred_dividends'; }
      else if (niParent.value <= 0) { earnings = niParent; earningsBasis = 'net_income_to_parent_nonpositive'; } // available-to-common ≤ this, so failure is safe
      else { earnings = null; flags.push('PREFERRED_DIVIDENDS_NOT_TAGGED'); }
    }
  }
  const sharesCover = firstSeries(cf, CONCEPTS.shares, { unitKind: 'shares' });
  const coverLatest = sharesCover?.facts.filter(f => !f.start).sort((a, b) => a.end.localeCompare(b.end)).at(-1);
  let shares = coverLatest ? { value: coverLatest.val, asOf: coverLatest.end, concept: sharesCover.concept, accn: coverLatest.accn, filed: coverLatest.filed } : null;
  if (!shares) {
    const b = instantAt(cf, CONCEPTS.sharesBs, bsDate, { unitKind: 'shares' });
    if (b) { shares = { value: b.value, asOf: b.end, concept: b.concept, accn: b.accn, filed: b.filed }; flags.push('SHARES_FROM_BALANCE_SHEET_NOT_COVER'); }
  }
  const incomeEnds = [ocf?.end, earnings?.end, niParent?.end].filter(Boolean).sort();
  const latestPeriodEnd = [bsDate, ...incomeEnds].filter(Boolean).sort().at(-1);
  const filed = [...forms].length ? anyMoney.facts.map(f => f.filed).filter(Boolean).sort().at(-1) : null;
  return { ok: true, flags, filerType, currency, bsDate, items, ocf, capex, capexAmbiguous: capexAmb, earnings, earningsBasis, niParent,
           hasPreferred, shares, latestPeriodEnd, latestFiled: filed };
}

// ---- NNWC bounds (reporting currency) ----
// lo: only tagged, eligible components (missing = 0) minus UPPER bounds of every claim. Valid only if liabilities and claims are bounded.
// hi: current assets − 0.25·receivables − 0.5·inventory − liabilities − LOWER bounds of claims (every eligible asset is current, weight ≤ 1).
export function nnwcBounds(f) {
  const it = f.items, v = k => (it[k] && isNum(it[k].value) ? it[k].value : null);
  const flags = [], comp = {};
  // Liabilities: tagged total, else derived from the balance-sheet identity.
  let L = v('liabilities'), Lsrc = 'tagged';
  if (L == null && v('lse') != null && (v('seTotal') != null || v('seParent') != null)) {
    const eq = v('seTotal') ?? (v('seParent') + Math.max(0, v('nci') ?? 0));
    L = v('lse') - eq - (v('tempEquity') ?? 0) - (v('redeemableNci') ?? 0);
    Lsrc = 'derived_lse_minus_equity_minus_temporary_equity';
    flags.push('LIABILITIES_DERIVED');
  }
  comp.liabilities = { value: L, source: Lsrc };
  if (L == null) return { lo: null, hi: null, ncav: { lo: null, hi: null }, components: comp, flags: [...flags, 'LIABILITIES_MISSING'] };

  // Cash (unrestricted only) and short-term investments, never double counted.
  let cashSti = null, cashSrc;
  if (v('cashAndSti') != null) { cashSti = v('cashAndSti'); cashSrc = 'cash_and_short_term_investments_combined'; }
  else {
    let cash = v('cash');
    if (cash == null && v('cashInclRestricted') != null) {
      if (v('restrictedCash') != null) { cash = v('cashInclRestricted') - v('restrictedCash'); flags.push('CASH_NET_OF_TAGGED_RESTRICTED'); }
      else flags.push('CASH_ONLY_RESTRICTED_INCLUSIVE_TOTAL');
    }
    cashSti = (cash ?? 0) + (v('sti') ?? 0);
    cashSrc = 'cash_plus_single_sti_tag';
    // Marketable securities tagged without a "Current" suffix (e.g. AvailableForSaleSecuritiesDebtSecurities): counted only when
    // cash + these + receivables + inventory still fit inside tagged current assets, so a non-current holding cannot slip in.
    const un = v('stiUnsuffixed');
    if (v('sti') == null && un != null && un > 0) {
      const ac = v('assetsCurrent');
      if (ac != null && cashSti + un + (v('ar') ?? 0) + (v('inventory') ?? 0) <= ac + 1) { cashSti += un; cashSrc = 'cash_plus_unsuffixed_securities_within_current_assets'; flags.push('STI_UNSUFFIXED_TAG_COUNTED_FITS_CURRENT_ASSETS'); }
      else flags.push('STI_UNSUFFIXED_TAG_NOT_COUNTED_REVIEW');
    }
    if (cash == null) flags.push('CASH_NOT_TAGGED');
  }
  if (v('stiHtm') != null) flags.push('HELD_TO_MATURITY_SECURITIES_EXCLUDED_REVIEW');
  if (v('restrictedCash') != null) flags.push('RESTRICTED_CASH_PRESENT_EXCLUDED');
  const arTag = it.ar;
  let ar = v('ar') ?? 0;
  if (arTag && !/AccountsReceivableNetCurrent|CurrentTradeReceivables/.test(arTag.concept)) {
    flags.push('RECEIVABLES_AGGREGATE_TAG_REVIEW');
    if (v('arRelated') != null) ar = Math.max(0, ar - v('arRelated'));
  }
  if (v('arRelated') != null) flags.push('RELATED_PARTY_RECEIVABLES_EXCLUDED');
  if (v('loans') != null) flags.push('FINANCIAL_BALANCE_SHEET_LOANS_EXCLUDED_REVIEW');
  const inv = v('inventory') ?? 0;
  comp.cashAndShortTermInvestments = { value: cashSti, source: cashSrc };
  comp.receivablesAt75 = { value: 0.75 * ar, gross: v('ar'), concept: arTag?.concept ?? null };
  comp.inventoryAt50 = { value: 0.5 * inv, gross: v('inventory') };

  // Claims ranked ahead of common equity, excluding anything already inside liabilities.
  const prefPresent = f.hasPreferred || v('prefLiq') > 0;
  let prefUB = 0, prefLB = 0, prefOk = true;
  if (prefPresent) {
    if (v('prefLiq') != null) {
      prefUB = Math.max(v('prefLiq'), v('prefValue') ?? 0) + (v('prefArrears') ?? 0);
      prefLB = v('prefLiq');
      if (v('prefArrears') == null) flags.push('PREFERRED_ARREARS_NOT_TAGGED_REVIEW');
    } else { prefOk = false; prefLB = v('prefValue') ?? 0; flags.push('PREFERRED_LIQUIDATION_VALUE_UNKNOWN'); }
  }
  const temp = Math.max(v('tempEquity') ?? 0, v('tempEquityLiq') ?? 0);
  if (temp > 0) flags.push('TEMPORARY_EQUITY_DEDUCTED_IN_LOWER_BOUND_REVIEW');
  const nciTagged = Math.max(0, v('nci') ?? 0) + Math.max(0, v('redeemableNci') ?? 0);
  if ((v('nci') ?? 0) < 0) flags.push('NEGATIVE_NCI_NOT_ADDED_BACK');
  // Unexplained equity residual (total equity − parent equity − tagged NCI) is treated as a further claim in the lower bound.
  let residual = 0;
  if (v('seTotal') != null && v('seParent') != null) residual = Math.max(0, v('seTotal') - v('seParent') - Math.max(0, v('nci') ?? 0));
  if (residual > 0) flags.push('UNEXPLAINED_EQUITY_RESIDUAL_DEDUCTED');
  const claimsUB = prefUB + temp + nciTagged + residual;
  const claimsLB = prefLB + nciTagged;
  comp.preferred = { upper: prefUB, lower: prefLB, liquidationTagged: v('prefLiq') != null, present: prefPresent };
  comp.temporaryEquity = { upper: temp, lower: 0 };
  comp.nonControlling = { value: nciTagged, residualDeducted: residual };

  const lo = prefOk ? cashSti + 0.75 * ar + 0.5 * inv - L - claimsUB : null;
  let hi = null, hiSrc = null;
  if (v('assetsCurrent') != null) { hi = v('assetsCurrent') - 0.25 * ar - 0.5 * inv - L - claimsLB; hiSrc = 'current_assets'; }
  else if (v('assets') != null) { hi = v('assets') - L - claimsLB; hiSrc = 'total_assets'; flags.push('CURRENT_ASSETS_NOT_TAGGED_UPPER_BOUND_USES_TOTAL_ASSETS'); }
  comp.upperBoundSource = hiSrc;
  // NCAV (Graham): current assets − total liabilities − claims senior to common. Needs tagged current assets (no haircuts).
  const ncav = v('assetsCurrent') != null ? { lo: prefOk ? v('assetsCurrent') - L - claimsUB : null, hi: v('assetsCurrent') - L - claimsLB } : { lo: null, hi: null };
  comp.excludedFromLower = { otherCurrentAssets: v('assetsCurrent') != null ? v('assetsCurrent') - (cashSti + ar + inv) : null };
  // Guard: a lower bound above the upper bound means inconsistent tagging.
  if (lo != null && hi != null && lo > hi + 1) { flags.push('NNWC_BOUNDS_INCONSISTENT'); return { lo: null, hi: null, ncav, components: comp, flags }; }
  return { lo, hi, ncav, components: comp, flags };
}

// FCF bounds (reporting currency): hi = OCF − tagged PP&E capex (0 if untagged), lo = hi − ambiguous capex; lo needs tagged capex.
export function fcfBounds(f) {
  if (!f.ocf) return { lo: null, hi: null, flags: ['OCF_MISSING'] };
  const flags = [...(f.ocf.notes || [])];
  if (/ContinuingOperations/.test(f.ocf.concept)) flags.push('OCF_CONTINUING_OPERATIONS_ONLY');
  const capexOk = f.capex && f.capex.end === f.ocf.end && f.capex.start === f.ocf.start;
  const capex = capexOk ? Math.abs(f.capex.value) : 0;
  if (!capexOk) flags.push('CAPEX_NOT_TAGGED_FOR_PERIOD');
  const amb = (f.capexAmbiguous || []).filter(t => t.start === f.ocf.start).reduce((s, t) => s + Math.abs(t.value), 0);
  if (amb > 0) flags.push('AMBIGUOUS_CAPEX_IN_LOWER_BOUND');
  const hi = f.ocf.value - capex;
  return { lo: capexOk ? hi - amb : null, hi, point: capexOk ? hi : null, capex: capexOk ? capex : null, ambiguousCapex: amb, flags,
           period: { start: f.ocf.start, end: f.ocf.end, method: f.ocf.method } };
}
