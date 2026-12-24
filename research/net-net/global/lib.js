// Non-U.S. Net-Net research (Canada, Israel, Europe): pure functions, no network.
// Fundamentals come from Yahoo Finance's fundamentals-timeseries data, a SECONDARY source derived from company filings.
// Nothing here is read from the filing itself, and every row says so. Missing values stay null, never zero.
import { isNum, days, MAX_PRICE_AGE_DAYS } from '../lib/util.js';
import { ruleStatus, classic, interesting, listFor, liquidity, usdPerQuoteUnit, ASSUMPTIONS } from '../lib/research.js';
import { RULES } from '../lib/rules.js';

export const GLOBAL_ASSUMPTIONS = Object.freeze({
  periodMaxAgeDays: 200,     // TTM or balance-sheet period end vs the price date (semi-annual reporters publish H1 by ~September)
  sharesMaxAgeDays: 200,     // share count date vs the price date
  dilutionLookbackDays: ASSUMPTIONS.dilutionLookbackDays
});

// ---- Venues and Yahoo symbol suffixes ----
export const VENUES = {
  TSX: { region: 'canada', name: 'Toronto Stock Exchange', mic: 'XTSE', suffix: '.TO' },
  TSXV: { region: 'canada', name: 'TSX Venture Exchange', mic: 'XTSX', suffix: '.V' },
  CSE: { region: 'canada', name: 'Canadian Securities Exchange', mic: 'XCNQ', suffix: '.CN' },
  TASE: { region: 'israel', name: 'Tel Aviv Stock Exchange', mic: 'XTAE', suffix: '.TA' },
  'Euronext Paris': { region: 'europe', mic: 'XPAR', suffix: '.PA' }, 'Euronext Amsterdam': { region: 'europe', mic: 'XAMS', suffix: '.AS' },
  'Euronext Brussels': { region: 'europe', mic: 'XBRU', suffix: '.BR' }, 'Euronext Lisbon': { region: 'europe', mic: 'XLIS', suffix: '.LS' },
  'Euronext Dublin': { region: 'europe', mic: 'XDUB', suffix: '.IR' }, 'Euronext Milan': { region: 'europe', mic: 'XMIL', suffix: '.MI' },
  'Oslo Børs': { region: 'europe', mic: 'XOSL', suffix: '.OL' },
  'Nasdaq Stockholm': { region: 'europe', mic: 'XSTO', suffix: '.ST' }, 'Nasdaq Helsinki': { region: 'europe', mic: 'XHEL', suffix: '.HE' },
  'Nasdaq Copenhagen': { region: 'europe', mic: 'XCSE', suffix: '.CO' }, 'Nasdaq Iceland': { region: 'europe', mic: 'XICE', suffix: '.IC' },
  'First North Stockholm': { region: 'europe', mic: 'SSME', suffix: '.ST' }, 'First North Helsinki': { region: 'europe', mic: 'FNFI', suffix: '.HE' },
  'First North Copenhagen': { region: 'europe', mic: 'DSME', suffix: '.CO' }, 'First North Iceland': { region: 'europe', mic: 'FNIS', suffix: '.IC' },
  // Venues whose universe comes from the Yahoo screener (world/universe.mjs).
  London: { region: 'europe', mic: 'XLON', suffix: '.L' }, Xetra: { region: 'europe', mic: 'XETR', suffix: '.DE' },
  Zurich: { region: 'europe', mic: 'XSWX', suffix: '.SW' }, Madrid: { region: 'europe', mic: 'XMAD', suffix: '.MC' },
  Vienna: { region: 'europe', mic: 'XWBO', suffix: '.VI' }, Warsaw: { region: 'europe', mic: 'XWAR', suffix: '.WA' }, Athens: { region: 'europe', mic: 'XATH', suffix: '.AT' }
};

// Euronext market label → venue. Growth / Access / Expand segments trade on the same Yahoo suffix as the main market.
export function euronextVenue(market) {
  const first = String(market || '').split(',')[0].trim();
  if (/^(EuroTLX|Trading After Hours|Euronext Global Equity Market|Euronext Expert Market)/.test(first)) return null;  // not a primary equity listing
  if (/Oslo/.test(first)) return 'Oslo Børs';
  for (const c of ['Paris', 'Amsterdam', 'Brussels', 'Lisbon', 'Dublin', 'Milan']) if (first.includes(c)) return `Euronext ${c}`;
  return null;
}

// ---- Ordinary-share test on names and symbols (rule 1). Returns { include, type } ----
const NOT_ORD_NAME = /\b(CDR|CDV|Certificats?|Depositary|Depository|ETF|ETN|Fund|Funds|Portfolio|Index|Bond|Notes?|Debentures?|Warrants?|Rights?|Preferred|Pref|Preference|Split|Units?|Trust Units|Subscription Receipts?|Certificates?|Tracker|Turbo|Mini Future|Unlimited)\b/i;
export function classifyInstrument({ symbol, name, venue }) {
  const s = String(symbol || '').toUpperCase();
  if (/\.(UN|U|PR\.?[A-Z0-9]*|WT\.?[A-Z]?|DB\.?[A-Z]?|NT\.?[A-Z]?|RT|IR|SR|NO)$/.test(s) || /\.PR\./.test(s)) return { include: false, type: 'units, preferred, warrants, debt or a USD line' };
  if (NOT_ORD_NAME.test(name || '')) return { include: false, type: 'fund, trust unit, preferred, warrant or debt (by name)' };
  return { include: true, type: 'ordinary' };
}

// TSX "RCI.B" → "RCI-B.TO"; Nordic "VOLV B" → "VOLV-B.ST".
export function yahooSymbol(symbol, venue) {
  const v = VENUES[venue];
  return `${String(symbol).trim().replace(/[.\s]+/g, '-')}${v?.suffix ?? ''}`;
}

// Company key for collapsing share classes of one issuer listed on one venue.
export function companyKey(name) {
  return String(name || '').toLowerCase().replace(/[.,'’]/g, '').replace(/\b(class|cl|ser|series|serie)\s*[a-z]\b/g, '').replace(/\s+[a-z]$/, '')
    .replace(/\b(inc|corp|corporation|ltd|limited|plc|sa|nv|ag|asa|ab|oyj|spa|se|as|a\/s)\b/g, '').replace(/\s+/g, ' ').trim();
}

// ---- Prices: completed regular-session close on the price date, in the venue's own time zone ----
export function closeOn(chart, date) {
  const off = chart?.meta?.gmtoffset;
  if (!chart?.t?.length || !isNum(off)) return null;
  for (let i = chart.t.length - 1; i >= 0; i--) {
    const d = new Date((chart.t[i] + off) * 1000).toISOString().slice(0, 10);
    if (d <= date && isNum(chart.c[i])) return days(d, date) > MAX_PRICE_AGE_DAYS ? null : { price: chart.c[i], date: d, volume: chart.v?.[i] ?? null };
  }
  return null;
}

// ---- Fundamentals from the timeseries payload ----
// Every value converted to USD at the price-date ECB rate of its own currency (statements can be in another currency than the quote).
function series(ts, type) {
  const r = (ts?.timeseries?.result || []).find(x => x?.meta?.type?.[0] === type);
  return (r?.[type] || []).filter(x => x && isNum(x.reportedValue?.raw)).map(x => ({ date: x.asOfDate, period: x.periodType, cur: x.currencyCode || null, v: x.reportedValue.raw }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
const latest = (ts, type) => series(ts, type).at(-1) || null;

export const TS_TYPES = (() => {
  const flow = ['FreeCashFlow', 'OperatingCashFlow', 'CapitalExpenditure', 'NetIncomeCommonStockholders', 'TotalUnusualItems', 'NetIncomeDiscontinuousOperations', 'ChangeInWorkingCapital'];
  const bs = ['CurrentAssets', 'CashAndCashEquivalents', 'OtherShortTermInvestments', 'CashCashEquivalentsAndShortTermInvestments', 'AccountsReceivable', 'Receivables', 'Inventory',
    'CurrentLiabilities', 'TotalLiabilitiesNetMinorityInterest', 'PreferredStockEquity', 'MinorityInterest', 'TotalAssets', 'StockholdersEquity', 'CurrentDebt', 'LongTermDebt',
    'CurrentDebtAndCapitalLeaseObligation', 'LongTermDebtAndCapitalLeaseObligation', 'CapitalLeaseObligations', 'OrdinarySharesNumber', 'NetLoan', 'TotalDeposits'];
  return [...flow.map(t => `trailing${t}`), ...flow.map(t => `annual${t}`), ...bs.map(t => `quarterly${t}`), ...bs.map(t => `annual${t}`)];
})();

export function fundamentalsFromTs(ts, { priceDate, fx }) {
  const A = GLOBAL_ASSUMPTIONS, missing = [], notes = [];
  const usd = x => { if (!x) return null; if (!x.cur) return null; const r = fx.usdPer(x.cur); return isNum(r) ? x.v * r : null; };
  const fresh = d => d && days(d, priceDate) >= 0 && days(d, priceDate) <= A.periodMaxAgeDays;
  // Flows: Yahoo's trailing-twelve-month value, else the latest fiscal year; fresh only if the period ends within the age limit.
  const flow = t => { const tr = latest(ts, `trailing${t}`); const an = latest(ts, `annual${t}`); const x = tr && (!an || tr.date >= an.date) ? { ...tr, basis: 'TTM' } : an ? { ...an, basis: 'fiscal year' } : null; return x; };
  const ocf = flow('OperatingCashFlow'), capex = flow('CapitalExpenditure'), fcfY = flow('FreeCashFlow');
  const sameP = ocf && capex && ocf.date === capex.date;
  let fcf = null, fcfEnd = null, fcfBasis = null;
  if (sameP) { const o = usd(ocf), c = usd(capex); if (isNum(o) && isNum(c)) { fcf = o - Math.abs(c); fcfEnd = ocf.date; fcfBasis = ocf.basis; } }
  if (!isNum(fcf) && fcfY) { fcf = usd(fcfY); fcfEnd = fcfY.date; fcfBasis = fcfY.basis; if (isNum(fcf)) notes.push('capex not reported with OCF: FCF taken from the provider total'); }
  const ni = flow('NetIncomeCommonStockholders');
  const earnings = usd(ni), earnEnd = ni?.date ?? null;
  const fcfOk = isNum(fcf) && fresh(fcfEnd), earnOk = isNum(earnings) && fresh(earnEnd);
  if (!isNum(fcf)) missing.push('FCF not available'); else if (!fresh(fcfEnd)) missing.push(`cash-flow period ends ${fcfEnd}, older than ${A.periodMaxAgeDays} days`);
  if (!isNum(earnings)) missing.push('earnings to common not available'); else if (!fresh(earnEnd)) missing.push(`earnings period ends ${earnEnd}, older than ${A.periodMaxAgeDays} days`);
  // Normalization (shown next to reported, never used by the four rules): unusual items and discontinued operations out of
  // earnings (pre-tax, no tax effect), working-capital release out of FCF. Same convention as the U.S. layer.
  const unusual = ni ? series(ts, `${ni.basis === 'TTM' ? 'trailing' : 'annual'}TotalUnusualItems`).find(x => x.date === earnEnd) : null;
  const disc = ni ? series(ts, `${ni.basis === 'TTM' ? 'trailing' : 'annual'}NetIncomeDiscontinuousOperations`).find(x => x.date === earnEnd) : null;
  const wcS = fcfEnd ? series(ts, `${fcfBasis === 'TTM' ? 'trailing' : 'annual'}ChangeInWorkingCapital`).find(x => x.date === fcfEnd) : null;
  const unusualUSD = usd(unusual), discUSD = usd(disc), wcUSD = usd(wcS);
  const earningsNorm = isNum(earnings) ? earnings - (unusualUSD || 0) - (discUSD || 0) : null;
  const fcfNorm = isNum(fcf) ? fcf - Math.max(0, wcUSD ?? 0) : null;
  // Balance sheet: the latest quarter or year end that reports current assets or total liabilities.
  const bsTypes = ['CurrentAssets', 'TotalLiabilitiesNetMinorityInterest', 'TotalAssets'];
  const bsDates = bsTypes.flatMap(t => [...series(ts, `quarterly${t}`), ...series(ts, `annual${t}`)].map(x => x.date)).sort();
  const bsDate = bsDates.at(-1) || null;
  const at = t => { const x = [...series(ts, `quarterly${t}`), ...series(ts, `annual${t}`)].filter(y => y.date === bsDate)[0]; return x ? usd(x) : null; };
  const bs = { cash: at('CashAndCashEquivalents'), sti: at('OtherShortTermInvestments'), cashAndSti: at('CashCashEquivalentsAndShortTermInvestments'),
    ar: at('AccountsReceivable') ?? at('Receivables'), inventory: at('Inventory'), assetsCurrent: at('CurrentAssets'), assets: at('TotalAssets'),
    liabilitiesCurrent: at('CurrentLiabilities'), liabilities: at('TotalLiabilitiesNetMinorityInterest'), prefValue: at('PreferredStockEquity'), nci: at('MinorityInterest'),
    seParent: at('StockholdersEquity'), debtCurrent: at('CurrentDebt') ?? at('CurrentDebtAndCapitalLeaseObligation'), debtNoncurrent: at('LongTermDebt') ?? at('LongTermDebtAndCapitalLeaseObligation'),
    leaseLiabilities: at('CapitalLeaseObligations'), loans: at('NetLoan'), deposits: at('TotalDeposits') };
  if (!bsDate) missing.push('balance sheet not available'); else if (!fresh(bsDate)) missing.push(`balance sheet dated ${bsDate}, older than ${A.periodMaxAgeDays} days`);
  const claims = (bs.prefValue || 0) + (bs.nci || 0);
  const unclassified = !isNum(bs.assetsCurrent);
  const ncav = !unclassified && isNum(bs.liabilities) ? bs.assetsCurrent - bs.liabilities - claims : null;
  const liquid = isNum(bs.cashAndSti) ? bs.cashAndSti : isNum(bs.cash) ? bs.cash + (bs.sti || 0) : null;
  const nnwc = isNum(liquid) && isNum(bs.liabilities) ? liquid + 0.75 * (bs.ar || 0) + 0.5 * (bs.inventory || 0) - bs.liabilities - claims : null;
  // Shares: the latest ordinary share count; dilution against the count roughly a year earlier.
  const sh = [...series(ts, 'quarterlyOrdinarySharesNumber'), ...series(ts, 'annualOrdinarySharesNumber')].sort((a, b) => a.date.localeCompare(b.date));
  const shares = sh.at(-1) || null;
  const [lo, hi] = A.dilutionLookbackDays;
  const prior = shares ? sh.filter(x => days(x.date, shares.date) >= lo && days(x.date, shares.date) <= hi).at(-1) : null;
  const dilution = shares && prior && prior.v > 0 ? shares.v / prior.v - 1 : null;
  if (!shares) missing.push('share count not available');
  const lender = unclassified && (isNum(bs.loans) || isNum(bs.deposits)) || isNum(bs.loans) && isNum(bs.assets) && bs.assets > 0 && bs.loans / bs.assets > ASSUMPTIONS.lenderLoanShareOfAssets;
  return { fcf: isNum(fcf) ? { lo: fcf, hi: fcf, verified: fcfOk, periodOk: fcfOk, end: fcfEnd, basis: fcfBasis } : { verified: false },
    ocfUSD: usd(ocf), capexUSD: isNum(usd(capex)) ? Math.abs(usd(capex)) : null,
    earnings: { value: earnings, verified: earnOk, end: earnEnd, basis: ni?.basis ?? null },
    fcfNormalizedUSD: fcfNorm, workingCapitalReleaseUSD: wcUSD, earningsNormalizedUSD: earningsNorm, unusualUSD, discontinuedUSD: discUSD,
    bs, bsDate, ncav, nnwc, unclassified, lender, shares: shares?.v ?? null, sharesAsOf: shares?.date ?? null, dilution,
    currencies: [...new Set([ocf, capex, ni].filter(Boolean).map(x => x.cur))], missing, notes };
}

// ---- One research row per issuer (the same fields as the U.S. results, so one writer and one report serve both) ----
export function researchRowGlobal({ company, venue, symbols, quotes, F, fx, priceDate, ts }) {
  const A = GLOBAL_ASSUMPTIONS, open = [...F.missing];
  const priced = quotes.filter(q => q && isNum(q.price) && isNum(q.usdPerUnit));
  if (!priced.length) open.push('no completed close on the price date');
  const splitAfter = quotes.some(q => (q?.splits || []).some(s => F.sharesAsOf && new Date(s.date * 1000).toISOString().slice(0, 10) > F.sharesAsOf));
  if (splitAfter) open.push('share split after the share-count date');
  const sharesFresh = F.sharesAsOf && days(F.sharesAsOf, priceDate) <= A.sharesMaxAgeDays;
  if (F.sharesAsOf && !sharesFresh) open.push(`share count dated ${F.sharesAsOf}, older than ${A.sharesMaxAgeDays} days`);
  // Classes of one issuer: every share valued at the lowest and at the highest class price, so total equity value is never understated.
  const usdPx = priced.map(q => q.price * q.usdPerUnit);
  const cap = isNum(F.shares) && usdPx.length ? { lo: F.shares * Math.min(...usdPx), hi: F.shares * Math.max(...usdPx), verified: !!sharesFresh && !splitAfter && priced.length === quotes.length } : { lo: null, hi: null, verified: false };
  if (priced.length && priced.length < quotes.length) open.push('not every share class has a close on the price date');
  // Provider figures far above the market cap usually mean a share-count, unit or currency mismatch (a depositary line priced
  // against the parent's share count, say). The cap is then not treated as verified.
  const big = isNum(cap.hi) && cap.hi > 0 && ((F.fcf.hi > 5 * cap.hi) || (F.earnings.value > 5 * cap.hi) || (F.ncav > 10 * cap.hi));
  if (big) { cap.verified = false; open.push('provider figures exceed 5× the market cap: possible share-count, unit or currency mismatch'); }
  if (isNum(F.dilution) && F.dilution < -0.5) open.push('share count fell by more than half in a year: check for a share consolidation after the share-count date');
  const rules = ruleStatus({ r1: 'Confirmed', cap, fcf: F.fcf, earnings: F.earnings });
  const screen = [rules.r1, rules.r2, rules.r3, rules.r4].every(x => x === 'Confirmed') ? 'match' : 'fail';
  const cl = classic({ cap, ncav: { lo: F.ncav, hi: F.ncav }, lender: F.lender, unclassified: F.unclassified,
    stale: F.missing.find(m => /^balance sheet dated/.test(m)) || null });
  const q0 = priced.sort((a, b) => (b.liq?.medianDailyUSD || 0) - (a.liq?.medianDailyUSD || 0))[0] || quotes[0] || {};
  const liq = q0?.liq || null;
  const interest = interesting({ r1: rules.r1, cap, fcfVerified: !!F.fcf.verified, earningsVerified: !!F.earnings.verified, open: [...open].filter(x => !/not every share class/.test(x)),
    fcfReportedUSD: F.fcf.hi ?? null, fcfNormalizedUSD: F.fcfNormalizedUSD, earningsNormalizedUSD: F.earningsNormalizedUSD, ncavLoUSD: F.ncav,
    lender: F.lender, lenderFcfUSD: null, dilution: F.dilution, liquidity: liq, earningsReportedUSD: F.earnings.value, otherNonOperatingUSD: null });
  if (F.lender) interest.flags.unshift('financial company: loans or deposits on the balance sheet');
  if (isNum(cap.hi) && F.earnings.value > 0 && cap.hi / F.earnings.value < 2) interest.flags.push('reported P/E below 2: check the filing for a one-off gain');
  if (isNum(cap.hi) && F.fcf.hi > 0 && F.fcf.hi / cap.hi > 1) interest.flags.push('reported FCF above the market cap: check the filing for a one-off inflow');
  const capPoint = cap.verified ? cap.lo : null;
  const list = listFor({ screen, rules, cap, fcfUSD: F.fcf.hi, earningsUSD: F.earnings.value, interest });
  const oneOffItems = [
    isNum(F.unusualUSD) && F.unusualUSD !== 0 ? { kind: 'earnings', concept: 'yahoo:TotalUnusualItems', label: 'unusual items', valueUSD: F.unusualUSD } : null,
    isNum(F.discontinuedUSD) && F.discontinuedUSD !== 0 ? { kind: 'earnings', concept: 'yahoo:NetIncomeDiscontinuousOperations', label: 'discontinued operations', valueUSD: F.discontinuedUSD } : null,
    isNum(F.workingCapitalReleaseUSD) && F.workingCapitalReleaseUSD !== 0 ? { kind: 'cash', concept: 'yahoo:ChangeInWorkingCapital', label: 'change in working capital (positive = cash released)', valueUSD: F.workingCapitalReleaseUSD } : null
  ].filter(Boolean);
  const v = VENUES[venue] || {};
  return {
    ticker: symbols[0], allClasses: symbols.join(' '), company, venue, mic: v.mic ?? null, region: v.region ?? null, country: null,
    currency: q0?.currency ?? null, price: q0?.price ?? null, priceDate: q0?.date ?? null,
    capUSD: capPoint, capLoUSD: cap.lo, capHiUSD: cap.hi, fxRate: q0?.usdPerUnit ?? null, fxDate: fx.date,
    fcfReportedUSD: F.fcf.hi ?? null, fcfNormalizedUSD: F.fcfNormalizedUSD, workingCapitalReleaseUSD: F.workingCapitalReleaseUSD,
    earningsReportedUSD: F.earnings.value, earningsNormalizedUSD: F.earningsNormalizedUSD,
    pe: isNum(capPoint) && F.earnings.value > 0 ? capPoint / F.earnings.value : null,
    peNormalized: isNum(capPoint) && F.earningsNormalizedUSD > 0 ? capPoint / F.earningsNormalizedUSD : null,
    ncavLoUSD: F.ncav, ncavHiUSD: F.ncav, nnwcLoUSD: F.nnwc, nnwcHiUSD: F.nnwc,
    lender: F.lender ? 'loans or deposits on the balance sheet (provider data)' : '', lenderFcfUSD: null,
    dilution: F.dilution, liquidity: liq, oneOffItems, interesting: interest, shares: F.shares, sharesAsOf: F.sharesAsOf,
    ocfUSD: F.ocfUSD, capexUSD: F.capexUSD, ttm: F.fcf.end ? `${F.fcf.basis} to ${F.fcf.end}` : null, earningsPeriod: F.earnings.end ? `${F.earnings.basis} to ${F.earnings.end}` : null,
    bs: F.bs, periodEnd: F.fcf.end ?? F.earnings.end ?? null, bsDate: F.bsDate,
    sources: [`https://finance.yahoo.com/quote/${encodeURIComponent(symbols[0])}/financials/`],
    dataSource: 'Yahoo Finance fundamentals (secondary, not read from the filing)',
    statementCurrency: (F.currencies || []).join(' '), notes: F.notes || [],
    screen, rules, open, classic: cl, list
  };
}
export { RULES, liquidity, usdPerQuoteUnit };
