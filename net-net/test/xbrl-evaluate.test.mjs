import test from 'node:test';
import assert from 'node:assert/strict';
import { ttmFromFacts, extractFundamentals, nnwcBounds, fcfBounds } from '../lib/xbrl.js';
import { evaluateIssuer, marketCap } from '../lib/evaluate.js';
import { S, STATUS } from '../lib/rules.js';
import { domestic, facts } from './helpers.mjs';

const SCAN = '2026-12-04';
const common = sym => [{ symbol: sym, type: 'common' }];
const run = (cf, { quotes = { XYZ: { price: 10, marketCap: 100e6, trailingPE: 2.5 } }, securities = common('XYZ'), review = null, adsRatios = {}, splits = { XYZ: [] }, fx } = {}) =>
  evaluateIssuer({ issuer: { key: 'CIK1', cik: 1, symbols: securities.map(s => s.symbol) }, securities, quotes,
                   fundamentals: extractFundamentals(cf), fx: fx || (() => null), adsRatios, splits, review, scanDate: SCAN });

test('TTM = annual + YTD − prior YTD', () => {
  const t = ttmFromFacts([
    { start: '2025-01-01', end: '2025-12-31', val: 100 },
    { start: '2026-01-01', end: '2026-09-30', val: 90 },
    { start: '2025-01-01', end: '2025-09-30', val: 70 }
  ]);
  assert.equal(t.value, 120);
  assert.equal(t.end, '2026-09-30');
  assert.equal(t.method, 'annual+ytd-prior_ytd');
});

test('overlapping YTD cash flows are never summed into TTM; without the prior YTD the annual stands, labelled with its own end date', () => {
  const t = ttmFromFacts([
    { start: '2025-01-01', end: '2025-12-31', val: 100 },
    { start: '2026-01-01', end: '2026-06-30', val: 40 },
    { start: '2026-01-01', end: '2026-09-30', val: 90 }
  ]);
  assert.equal(t.value, 100);                    // not 100 + 40 + 90, not 40 + 90, not 90 × 4/3
  assert.equal(t.end, '2025-12-31');
  assert.equal(t.method, 'annual');
  assert.ok(t.notes.includes('PRIOR_YTD_MISSING_FOR_2026-09-30'));
  assert.equal(ttmFromFacts([{ start: '2026-01-01', end: '2026-03-31', val: 30 }]).value, null); // one quarter is never annualised
});

test('four contiguous quarters form a TTM; a gap does not', () => {
  const q = (s, e, v) => ({ start: s, end: e, val: v });
  const four = [q('2025-10-01', '2025-12-31', 1), q('2026-01-01', '2026-03-31', 2), q('2026-04-01', '2026-06-30', 3), q('2026-07-01', '2026-09-30', 4)];
  assert.equal(ttmFromFacts(four).value, 10);
  assert.equal(ttmFromFacts([four[0], four[1], four[3], q('2026-10-01', '2026-12-31', 5)]).value, null);
});

test('restated values: the latest filing for a period wins', () => {
  const cf = domestic({ extra: { 'us-gaap:NetIncomeLoss': [
    { start: '2025-01-01', end: '2025-12-31', val: 40e6, filed: '2026-03-01', form: '10-K' },
    { start: '2025-01-01', end: '2025-12-31', val: 35e6, filed: '2026-08-01', form: '10-K/A' }] } });
  const f = extractFundamentals(cf);
  assert.equal(f.niParent.value, 35e6);
});

test('clean domestic fixture passes every numeric condition but stays PROVISIONAL without a review', () => {
  const r = run(domestic());
  for (const k of ['marketCap', 'earnings', 'nnwcPositive', 'discount', 'fcf']) assert.equal(r.conditions[k].state, S.PASS, k);
  assert.equal(r.nnwc.lo, 180e6);
  assert.equal(r.nnwc.hi, 185e6);
  assert.equal(r.fcf.hi, 305e6);
  assert.equal(r.status, STATUS.PROVISIONAL);
  assert.ok(r.outstanding.includes('PRIMARY_REVIEW_MISSING'));
  const ok = run(domestic(), { review: { outcome: 'verified', accessions: ['0000000001-26-000001', '0000000001-26-000000'] } });
  assert.equal(ok.status, STATUS.CONFIRMED);
});

test('JFU pattern: cash-flow period older than the latest balance sheet stays PROVISIONAL even with a review', () => {
  // Balance sheet at 2026-09-30, but cash flow only annual 2025 (no YTD in the newer report).
  const cf = domestic();
  cf.facts['us-gaap'].NetCashProvidedByUsedInOperatingActivities.units.USD = [{ start: '2025-01-01', end: '2025-12-31', val: 300e6, form: '10-K', filed: '2026-03-01', accn: '0000000001-26-000000' }];
  cf.facts['us-gaap'].PaymentsToAcquirePropertyPlantAndEquipment.units.USD = [{ start: '2025-01-01', end: '2025-12-31', val: 5e6, form: '10-K', filed: '2026-03-01', accn: '0000000001-26-000000' }];
  const r = run(cf, { review: { outcome: 'verified', accessions: ['0000000001-26-000001', '0000000001-26-000000'] } });
  assert.equal(r.conditions.fcf.state, S.PASS);
  assert.equal(r.fcf.period.end, '2025-12-31');
  assert.equal(r.status, STATUS.PROVISIONAL);
  assert.ok(r.outstanding.includes('CASH_FLOW_PERIOD_OLDER_THAN_LATEST_REPORT'));
});

test('JFU pattern: a foreign private issuer (20-F, 6-K interims not machine-read) is never auto-confirmed', () => {
  const cf = domestic({ form: '20-F' });
  for (const tax of Object.values(cf.facts)) for (const c of Object.values(tax)) for (const arr of Object.values(c.units)) arr.forEach(f => (f.form = '20-F'));
  const r = run(cf, { review: { outcome: 'verified', accessions: ['0000000001-26-000001', '0000000001-26-000000'] } });
  assert.equal(r.filerType, 'foreign_private_issuer');
  assert.notEqual(r.status, STATUS.CONFIRMED);
  assert.ok(r.outstanding.includes('FOREIGN_ISSUER_6K_INTERIMS_NOT_MACHINE_READ'));
});

test('GDHG pattern: positive quote P/E cannot rescue negative reported earnings', () => {
  const r = run(domestic({ niFY: -4e6, ni9: -3e6, ni9p: -2e6 }), { quotes: { XYZ: { price: 10, marketCap: 100e6, trailingPE: 6.1 } } });
  assert.equal(r.conditions.earnings.state, S.FAIL);
  assert.equal(r.status, STATUS.FAIL);
  assert.equal(r.reason, 'FAIL_PE_PRIMARY');
  assert.ok(r.flags.includes('CONFLICT_QUOTE_PE_POSITIVE_PRIMARY_EARNINGS_NONPOSITIVE'));
  assert.equal(r.evidence.quotePE, 6.1); // contradictory quote kept as audit evidence
});

test('currency: CNY statements are converted at the stated FX rate; missing FX is UNKNOWN, not zero', () => {
  const cf = domestic({ cash: 1050e6, ar: 280e6, inv: 140e6, other: 35e6, liab: 70e6, ocfFY: 2100e6, ocf9: 1680e6, ocf9p: 1610e6,
                        capFY: 35e6, cap9: 21e6, cap9p: 21e6, niFY: 280e6, ni9: 210e6, ni9p: 210e6 });
  for (const tax of Object.values(cf.facts)) for (const c of Object.values(tax)) if (c.units.USD) { c.units.CNY = c.units.USD; delete c.units.USD; }
  const r = run(cf, { fx: c => (c === 'CNY' ? { rate: 1 / 7, date: '2026-12-04', source: 'test' } : null) });
  assert.equal(r.currency, 'CNY');
  assert.ok(Math.abs(r.nnwc.lo - 180e6) < 1);
  assert.equal(r.conditions.discount.state, S.PASS);
  const u = run(cf);
  assert.equal(u.conditions.discount.state, S.UNKNOWN);
  assert.ok(u.flags.includes('FX_RATE_UNAVAILABLE'));
});

test('scale: XBRL values are in units; a thousands-scaled figure is not silently multiplied', () => {
  const r = run(domestic({ cash: 150e3, ar: 40e3, inv: 20e3, other: 5e3, liab: 10e3 }));
  assert.equal(r.nnwc.lo, 180e3);
  assert.equal(r.conditions.discount.state, S.FAIL); // 100m cap vs 180k NNWC
});

test('splits: a 1-for-10 reverse split after the cover date is applied to the share count', () => {
  const cf = domestic({ shares: 100e6, sharesAsOf: '2026-08-01' });
  const r = run(cf, { quotes: { XYZ: { price: 10, marketCap: 100e6 } }, splits: { XYZ: [{ date: '2026-10-01', numerator: 1, denominator: 10 }] } });
  assert.equal(r.marketCap.lo, 100e6);
  assert.ok(r.flags.some(f => f.startsWith('SPLIT_ADJUSTED_XYZ')));
});

test('splits: unknown split history with a large SEC/aggregator disagreement gives a cap range, not a guess', () => {
  const cf = domestic({ shares: 100e6, sharesAsOf: '2026-08-01' });
  const m = marketCap({ securities: common('XYZ'), quotes: { XYZ: { price: 10, marketCap: 100e6 } }, fundamentals: extractFundamentals(cf), splits: {}, scanDate: SCAN });
  assert.equal(m.basis, 'conflict_range');
  assert.deepEqual([m.cap.lo, m.cap.hi], [100e6, 1000e6]);
});

test('splits known but SEC cap far below the aggregator (stale count after offerings): range, never a pass on the low value', () => {
  // The MLGO/CISS pattern from the first real scan: a cover-page count from before large issuances gives a near-zero cap.
  const cf = domestic({ shares: 20e3, sharesAsOf: '2026-03-01' });
  const r = run(cf, { quotes: { XYZ: { price: 10, marketCap: 150e6 } }, splits: { XYZ: [] } });
  assert.equal(r.marketCap.basis, 'conflict_range');
  assert.deepEqual([r.marketCap.lo, r.marketCap.hi], [200e3, 150e6]);
  assert.ok(r.blockers.includes('MARKET_CAP_CONFLICT_SEC_VS_AGGREGATOR'));
  // Discount and FCF are judged on the high end of the range: 3 × 150m > 2 × 180m, so the discount cannot pass.
  assert.notEqual(r.conditions.discount.state, S.PASS);
  assert.notEqual(r.status, 'CONFIRMED');
});

test('ADS: company cap uses the verified ordinary-per-ADS ratio; without it the cap is not primary', () => {
  const cf = domestic({ shares: 100e6 }); // ordinary shares
  const ads = [{ symbol: 'XYZ', type: 'ads' }];
  const q = { XYZ: { price: 10, marketCap: 100e6 } };
  const ok = run(cf, { securities: ads, quotes: q, adsRatios: { XYZ: { ordinaryPerAds: 10 } } });
  assert.equal(ok.marketCap.lo, 100e6); // 100m ordinary / 10 = 10m ADS × $10
  assert.equal(ok.nnwcPerUnit.XYZ.lo, 18); // NNWC per ADS
  const no = run(cf, { securities: ads, quotes: q });
  assert.equal(no.marketCap.basis, 'aggregator');
  assert.notEqual(no.conditions.marketCap.state, S.PASS);
  assert.ok(no.flags.includes('ADS_RATIO_UNVERIFIED'));
});

test('multiple listed classes: company cap is bounded by class prices', () => {
  const cf = domestic({ shares: 10e6 });
  const secs = [{ symbol: 'XYZA', type: 'common' }, { symbol: 'XYZB', type: 'common' }];
  const r = run(cf, { securities: secs, quotes: { XYZA: { price: 10, marketCap: 105e6 }, XYZB: { price: 11, marketCap: 105e6 } }, splits: { XYZA: [], XYZB: [] } });
  assert.deepEqual([r.marketCap.lo, r.marketCap.hi], [100e6, 110e6]);
});

test('preferred: liquidation preference and arrears are deducted, not par value', () => {
  const cf = domestic({ extra: {
    'us-gaap:PreferredStockValue': [{ end: '2026-09-30', val: 1000 }],
    'us-gaap:PreferredStockLiquidationPreferenceValue': [{ end: '2026-09-30', val: 50e6 }],
    'us-gaap:PreferredStockAmountOfPreferredDividendsInArrears': [{ end: '2026-09-30', val: 5e6 }] } });
  const n = nnwcBounds(extractFundamentals(cf));
  assert.equal(n.lo, 180e6 - 55e6);
  assert.equal(n.hi, 185e6 - 50e6);
});

test('preferred without a tagged liquidation value: lower bound unavailable -> asset condition cannot pass', () => {
  const cf = domestic({ extra: { 'us-gaap:PreferredStockValue': [{ end: '2026-09-30', val: 1000 }] } });
  const r = run(cf);
  assert.equal(r.nnwc.lo, null);
  assert.equal(r.conditions.discount.state, S.UNKNOWN);
  assert.equal(r.status, STATUS.UNRESOLVED);
});

test('liability-classified preferred inside total liabilities is not deducted twice', () => {
  // Mandatorily redeemable preferred of 20m is already in Liabilities (30m total); no equity preferred tags.
  const n = nnwcBounds(extractFundamentals(domestic({ liab: 30e6 })));
  assert.equal(n.lo, 160e6);
});

test('cash and short-term investments are not double counted when a combined tag exists', () => {
  const cf = domestic({ extra: {
    'us-gaap:ShortTermInvestments': [{ end: '2026-09-30', val: 20e6 }],
    'us-gaap:CashCashEquivalentsAndShortTermInvestments': [{ end: '2026-09-30', val: 170e6 }] } });
  const n = nnwcBounds(extractFundamentals(cf));
  assert.equal(n.components.cashAndShortTermInvestments.value, 170e6);
});

test('non-controlling interests: positive NCI deducted; negative NCI never added back', () => {
  const pos = nnwcBounds(extractFundamentals(domestic({ extra: { 'us-gaap:MinorityInterest': [{ end: '2026-09-30', val: 7e6 }] } })));
  assert.equal(pos.lo, 173e6);
  const neg = nnwcBounds(extractFundamentals(domestic({ extra: { 'us-gaap:MinorityInterest': [{ end: '2026-09-30', val: -7e6 }] } })));
  assert.equal(neg.lo, 180e6);
  assert.ok(neg.flags.includes('NEGATIVE_NCI_NOT_ADDED_BACK'));
});

test('restricted cash and related-party receivables are excluded from the lower bound', () => {
  const cf = domestic({ extra: { 'us-gaap:RestrictedCashCurrent': [{ end: '2026-09-30', val: 9e6 }] } });
  delete cf.facts['us-gaap'].CashAndCashEquivalentsAtCarryingValue;
  cf.facts['us-gaap'].CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents = { units: { USD: [{ end: '2026-09-30', val: 159e6, form: '10-Q', filed: '2026-11-10', accn: 'a' }] } };
  const n = nnwcBounds(extractFundamentals(cf));
  assert.equal(n.components.cashAndShortTermInvestments.value, 150e6);
});

test('FCF bounds: untagged capex means no lower bound (cannot pass) but OCF can still prove failure', () => {
  const cf = domestic({ ocfFY: 50e6, ocf9: 40e6, ocf9p: 40e6 });
  delete cf.facts['us-gaap'].PaymentsToAcquirePropertyPlantAndEquipment;
  const b = fcfBounds(extractFundamentals(cf));
  assert.equal(b.lo, null);
  assert.equal(b.hi, 50e6);
  const r = run(cf);
  assert.equal(r.conditions.fcf.state, S.FAIL); // FCF ≤ OCF = 50m ≤ 100m cap
});

test('missing liabilities: NNWC unknown, not computed as if liabilities were zero', () => {
  const cf = domestic();
  delete cf.facts['us-gaap'].Liabilities; delete cf.facts['us-gaap'].LiabilitiesAndStockholdersEquity;
  const r = run(cf);
  assert.equal(r.nnwc.lo, null);
  assert.equal(r.conditions.nnwcPositive.state, S.UNKNOWN);
});

test('liabilities derived from the balance-sheet identity when the total is not tagged', () => {
  const cf = domestic();
  delete cf.facts['us-gaap'].Liabilities;
  const n = nnwcBounds(extractFundamentals(cf));
  assert.equal(n.components.liabilities.value, 10e6);
  assert.ok(n.flags.includes('LIABILITIES_DERIVED'));
});

test('no SEC fundamentals: aggregator data cannot pass anything', () => {
  const r = evaluateIssuer({ issuer: { key: 'SYM:ABC', cik: null, symbols: ['ABC'] }, securities: common('ABC'),
    quotes: { ABC: { price: 1, marketCap: 10e6, trailingPE: 2, eps: 0.5 } }, fundamentals: null, scanDate: SCAN });
  assert.equal(r.status, STATUS.UNRESOLVED);
  assert.equal(r.conditions.earnings.state, S.UNKNOWN);
});
