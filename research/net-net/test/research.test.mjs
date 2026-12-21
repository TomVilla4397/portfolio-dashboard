// Research layer tests: synthetic data only, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../lib/rules.js';
import { ruleStatus, classic, normalized, dilution, lenderFlag, lenderFcf, usdPerQuoteUnit, listFor, liquidity, interesting, ASSUMPTIONS } from '../lib/research.js';
import { extractFundamentals, nnwcBounds } from '../lib/xbrl.js';
import { fundamentals, coverShares } from '../lib/issuer.js';
import { facts } from './fixtures/synthetic.mjs';

const V = x => ({ lo: x, hi: x, verified: true });
const FCF = x => ({ lo: x, hi: x, verified: true, periodOk: true });
const E = x => ({ value: x, verified: true });

test('per-rule status agrees with classify() on every boundary', () => {
  for (const [cap, fcf, e] of [[150e6, 160e6, 20e6], [200e6, 300e6, 40e6], [199.99e6, 300e6, 40e6], [100e6, 100e6, 20e6], [100e6, 200e6, 10e6], [100e6, 200e6, 0], [100e6, 200e6, -5e6]]) {
    const inp = { cap: V(cap), fcf: FCF(fcf), earnings: E(e) };
    const st = ruleStatus(inp), agg = classify(inp).status;
    const all = [st.r2, st.r3, st.r4];
    assert.equal(agg === 'match', all.every(x => x === 'Confirmed'), `${cap}/${fcf}/${e}`);
    assert.equal(agg === 'fail', all.includes('Failed'), `${cap}/${fcf}/${e}`);
  }
  const open = ruleStatus({ cap: { lo: 0, hi: Infinity, verified: false }, fcf: FCF(60e6), earnings: E(10e6) });
  assert.deepEqual([open.r2, open.r3, open.r4], ['Unresolved', 'Unresolved', 'Unresolved'], 'no price: nothing confirmed, nothing failed');
});

test('classic screen: cap ≤ ⅔ NCAV, strict about unknowns', () => {
  assert.equal(ASSUMPTIONS.classicCapToNcavMax, 2 / 3);
  assert.equal(classic({ cap: V(60e6), ncav: { lo: 90e6, hi: 90e6 } }).status, 'Confirmed', '60 = ⅔ × 90 passes (≤)');
  assert.equal(classic({ cap: V(60.01e6), ncav: { lo: 90e6, hi: 90e6 } }).status, 'Failed');
  assert.equal(classic({ cap: V(10e6), ncav: { lo: -5e6, hi: -1e6 } }).status, 'Failed', 'NCAV ≤ 0');
  assert.equal(classic({ cap: V(10e6), ncav: { lo: null, hi: null } }).status, 'Unresolved', 'unclassified balance sheet');
  assert.equal(classic({ cap: V(10e6), ncav: { lo: 90e6, hi: 90e6 }, lender: true }).status, 'Unresolved', 'lender');
  assert.equal(classic({ cap: { lo: 0, hi: Infinity, verified: false }, ncav: { lo: 90e6, hi: 90e6 } }).status, 'Unresolved', 'no price');
  assert.equal(classic({ cap: V(10e6), ncav: { lo: 90e6, hi: 90e6 }, stale: 'balance sheet dated 2025-12-31' }).status, 'Unresolved', 'stale balance sheet never confirms');
});

test('NCAV is computed separately from NNWC, without double counting claims', () => {
  const f = extractFundamentals(facts({ ocf: 5e6, ni: 2e6, shares: 1e6, bs: { ac: 200e6, cash: 150e6, ar: 30e6, inv: 10e6, liab: 20e6 } }));
  const b = nnwcBounds(f);
  assert.equal(b.ncav.lo, 180e6, '200 − 20');
  assert.equal(b.lo, 150e6 + 0.75 * 30e6 + 0.5 * 10e6 - 20e6, 'NNWC lower bound = cash + 75% AR + 50% inventory − liabilities');
});

test('securities tagged without "Current" count only when they fit inside current assets (TOON-shaped case)', () => {
  const D = (end, val) => ({ units: { USD: [{ end, val, accn: 'Q', form: '10-Q', filed: '2026-11-05' }] } });
  const base = { ocf: 30e6, ni: 9e6, shares: 1e6, bs: { ac: 54.606e6, cash: 3.498e6, ar: 8.489e6, inv: 0, liab: 35.96e6 } };
  const fits = nnwcBounds(extractFundamentals(facts({ ...base, extra: { AvailableForSaleSecuritiesDebtSecurities: D('2026-09-30', 29.529e6) } })));
  assert.ok(Math.abs(fits.lo - (3.498e6 + 29.529e6 + 0.75 * 8.489e6 - 35.96e6)) < 1, `lower bound ${fits.lo}`);
  assert.ok(fits.flags.includes('STI_UNSUFFIXED_TAG_COUNTED_FITS_CURRENT_ASSETS'));
  const tooBig = nnwcBounds(extractFundamentals(facts({ ...base, extra: { AvailableForSaleSecuritiesDebtSecurities: D('2026-09-30', 80e6) } })));
  assert.ok(Math.abs(tooBig.lo - (3.498e6 + 0.75 * 8.489e6 - 35.96e6)) < 1, 'a holding larger than current assets allow is left out');
  assert.ok(tooBig.flags.includes('STI_UNSUFFIXED_TAG_NOT_COUNTED_REVIEW'));
});

test('normalized FCF and earnings sit next to reported, and remove a settlement', () => {
  const Dd = (s, e, v) => ({ start: s, end: e, val: v, accn: 'Q', form: '10-Q', filed: '2026-11-05' });
  const cf = facts({ ocf: 30.112e6, capex: 0.141e6, ni: 9.625e6, shares: 62e6, extra: {
    ProceedsFromLegalSettlements: { units: { USD: [Dd('2026-01-01', '2026-09-30', 39.2e6)] } },
    LitigationSettlementInterest: { units: { USD: [Dd('2026-01-01', '2026-09-30', 39.2e6)] } } } });
  const F = fundamentals(cf, { cik: 1, asOf: '2026-12-07', usdPerUnit: 1 });
  const items = [{ kind: 'cash', concept: 'us-gaap:ProceedsFromLegalSettlements', valueUSD: 39.2e6 }];
  const n = normalized(cf, F, { items });
  assert.ok(Math.abs(n.fcf.reportedUSD - 29.971e6) < 1);
  assert.ok(Math.abs(n.fcf.normalizedUSD - (29.971e6 - 39.2e6)) < 1, 'FCF less the settlement is negative');
  assert.ok(Math.abs(n.earnings.normalizedUSD - (9.625e6 - 39.2e6)) < 1);
  assert.equal(F.fcf.hi, n.fcf.reportedUSD, 'the screen input is untouched');
});

test('a gain on selling property is removed once even when tagged twice; other income is flagged (EDUC-shaped case)', () => {
  const Dd = (s, e, v) => ({ start: s, end: e, val: v, accn: 'Q', form: '10-Q', filed: '2026-10-10' });
  const cf = facts({ ocf: 0.6e6, capex: 0.4e6, ni: 1.7e6, shares: 8.5e6, extra: {
    GainLossOnSaleOfPropertyPlantEquipment: { units: { USD: [Dd('2026-01-01', '2026-09-30', 12.6e6)] } },
    SaleAndLeasebackTransactionGainLossNet: { units: { USD: [Dd('2026-01-01', '2026-09-30', 12.6e6)] } },
    OtherNonoperatingIncomeExpense: { units: { USD: [Dd('2026-01-01', '2026-09-30', 12.9e6)] } } } });
  const F = fundamentals(cf, { cik: 1, asOf: '2026-12-07', usdPerUnit: 1 });
  const n = normalized(cf, F, { items: [] });
  assert.ok(Math.abs(n.earnings.normalizedUSD - (1.7e6 - 12.6e6)) < 1, `gain removed once: ${n.earnings.normalizedUSD}`);
  assert.equal(n.earnings.items.length, 1);
  assert.ok(Math.abs(n.earnings.otherNonOperatingUSD - 12.9e6) < 1);
  const t = interesting({ cap: { lo: 5.8e6, hi: 5.8e6, verified: true }, fcfReportedUSD: 0.2e6, fcfNormalizedUSD: 0.2e6, earningsNormalizedUSD: n.earnings.normalizedUSD,
    ncavLoUSD: 7.2e6, dilution: 0, liquidity: { medianDailyUSD: 1e6 }, earningsReportedUSD: 1.7e6, otherNonOperatingUSD: 12.9e6 });
  assert.equal(t.status, 'No', 'only the NCAV test passes once the gain is out');
  assert.ok(t.flags.some(f => f.startsWith('other non-operating income is 759%')), t.flags.join('|'));
});

test('lenders: flagged, and lender FCF subtracts net finance-receivable investment', () => {
  const Dd = (s, e, v, a = 'Q', form = '10-Q', filed = '2026-11-05') => ({ start: s, end: e, val: v, accn: a, form, filed });
  const flow = (fy, ytd) => ({ units: { USD: [Dd('2025-01-01', '2025-12-31', fy, 'K', '10-K', '2026-03-01'), Dd('2026-01-01', '2026-09-30', ytd), Dd('2025-01-01', '2025-09-30', ytd)] } });
  const cf = facts({ ocf: 301e6, capex: 1e6, ni: 8e6, shares: 10e6, extra: { PaymentsToAcquireFinanceReceivables: flow(2000e6, 1500e6), ProceedsFromCollectionOfFinanceReceivables: flow(1100e6, 825e6) } });
  const f = extractFundamentals(cf);
  assert.equal(lenderFlag({ sic: '6153' }, f).lender, true);
  assert.equal(lenderFlag({ sic: '7370' }, f).lender, false);
  assert.equal(lenderFcf(cf, f).valueUSD, 301e6 - 1e6 - (2000e6 - 1100e6), '300M reported FCF becomes −600M');
});

test('share classes with equal counts are not silently merged', () => {
  const cf = facts({ ocf: 61e6, ni: 10e6, shares: 0, sharesClasses: [5e6, 5e6] });
  assert.equal(coverShares(cf).classes, 1);
  assert.equal(coverShares(cf).rawFacts, 2);
  const F = fundamentals(cf, { cik: 1, asOf: '2026-12-07', usdPerUnit: 1 });
  assert.ok(F.missing.some(m => /equal counts/.test(m)), 'held for a check of the XBRL instance');
});

test('dilution over about a year from cover-page counts', () => {
  const S = (end, val, accn) => ({ end, val, accn, form: '10-Q', filed: end });
  const cf = { facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [S('2025-11-10', 54.857e6, 'A'), S('2026-11-16', 62.447886e6, 'B')] } } } } };
  assert.ok(Math.abs(dilution(cf).change - (62.447886 / 54.857 - 1)) < 1e-9);
});

test('minor currency units: pence and agorot', () => {
  const fx = { usdPer: c => ({ GBP: 1.25, ILS: 0.27 })[c] ?? null };
  assert.equal(usdPerQuoteUnit(fx, 'GBp'), 0.0125);
  assert.ok(Math.abs(usdPerQuoteUnit(fx, 'ILA') - 0.0027) < 1e-12);
  assert.equal(usdPerQuoteUnit(fx, 'USD'), 1);
  assert.equal(usdPerQuoteUnit(fx, 'SEK'), null, 'no dated rate → null, never 1');
});

test('lists: confirmed, unresolved, near-miss, failed', () => {
  const r = (r2, r3, r4) => ({ r1: 'Confirmed', r2, r3, r4 });
  assert.equal(listFor({ screen: 'match', rules: r('Confirmed', 'Confirmed', 'Confirmed') }), 'confirmed');
  assert.equal(listFor({ screen: 'held', rules: r('Confirmed', 'Unresolved', 'Confirmed') }), 'unresolved');
  assert.equal(listFor({ screen: 'fail', rules: r('Confirmed', 'Failed', 'Confirmed'), cap: V(100e6), fcfUSD: 80e6, earningsUSD: 20e6 }), 'near-miss', 'FCF/cap 0.8');
  assert.equal(listFor({ screen: 'fail', rules: r('Confirmed', 'Failed', 'Confirmed'), cap: V(100e6), fcfUSD: 50e6, earningsUSD: 20e6 }), 'failed');
  assert.equal(listFor({ screen: 'fail', rules: r('Confirmed', 'Confirmed', 'Failed'), cap: V(100e6), fcfUSD: 150e6, earningsUSD: 9e6 }), 'near-miss', 'P/E 11.1');
});

test('liquidity: median daily traded value, zero-volume sessions counted', () => {
  const l = liquidity({ c: [1, 1, 1, 1], v: [0, 100, 200, 300] }, 1);
  assert.equal(l.medianDailyUSD, 200);
  assert.equal(l.zeroVolumeSessions, 1);
});

test('interesting tier: cheap on 2 of 3 normalized tests, flags shown but never exclude', () => {
  const cap = { lo: 50e6, hi: 50e6, verified: true }, liq = { medianDailyUSD: 200e3 };
  // FCF yield 0.30 and P/E 5 pass; NCAV below cap fails → Yes
  let r = interesting({ cap, fcfReportedUSD: 15e6, fcfNormalizedUSD: 15e6, earningsNormalizedUSD: 10e6, ncavLoUSD: 20e6, liquidity: liq });
  assert.equal(r.status, 'Yes'); assert.deepEqual(r.flags, []);
  // normalized figures decide: a one-off that makes reported FCF look big does not count
  r = interesting({ cap, fcfReportedUSD: 60e6, fcfNormalizedUSD: 5e6, earningsNormalizedUSD: -1e6, ncavLoUSD: 20e6, liquidity: liq });
  assert.equal(r.status, 'No'); assert.match(r.flags.join(), /92% of reported FCF/);
  // unknown NCAV with one pass → Unresolved, not Yes and not No
  r = interesting({ cap, fcfNormalizedUSD: 15e6, earningsNormalizedUSD: -1e6, ncavLoUSD: null, liquidity: liq });
  assert.equal(r.status, 'Unresolved');
  // unverified FCF is unknown, never a pass; open inputs downgrade a Yes
  r = interesting({ cap, fcfVerified: false, fcfNormalizedUSD: 99e6, earningsNormalizedUSD: 10e6, ncavLoUSD: 10e6, liquidity: liq });
  assert.equal(r.status, 'Unresolved');
  r = interesting({ cap, fcfNormalizedUSD: 15e6, earningsNormalizedUSD: 10e6, ncavLoUSD: 10e6, liquidity: liq, open: ['capex'] });
  assert.equal(r.status, 'Unresolved');
  // flags: dilution, thin trading, lender
  r = interesting({ cap, fcfNormalizedUSD: 15e6, earningsNormalizedUSD: 10e6, ncavLoUSD: 10e6, dilution: 0.14, liquidity: { medianDailyUSD: 20e3 } });
  assert.equal(r.status, 'Yes'); assert.match(r.flags.join('|'), /dilution 14.0%.*\|median daily value \$20k/);
  // above the cap limit, or unverified cap
  assert.equal(interesting({ cap: { lo: 260e6, hi: 260e6, verified: true } }).status, 'No');
  assert.equal(interesting({ cap: { lo: 0, hi: Infinity, verified: false } }).status, 'Unresolved');
  // nothing can pass, even without a price → No, not Unresolved
  assert.equal(interesting({ cap: { lo: 0, hi: Infinity, verified: false }, fcfReportedUSD: -1e6, earningsNormalizedUSD: -2e6, ncavLoUSD: -5e6 }).status, 'No');
  // lender: a shrinking loan book is not FCF (normalized to OCF − capex when that is lower)
  r = interesting({ cap, lender: true, fcfReportedUSD: 5e6, lenderFcfUSD: 40e6, earningsNormalizedUSD: 6e6, liquidity: liq });
  assert.equal(r.tests[0].value, 0.1); assert.equal(r.tests[0].pass, false); assert.equal(r.status, 'Unresolved');
  // list placement: a four-rule fail that passes the tier moves to "interesting"; confirmed stays confirmed
  const rules = { r1: 'Confirmed', r2: 'Confirmed', r3: 'Failed', r4: 'Confirmed' };
  assert.equal(listFor({ screen: 'fail', rules, cap, fcfUSD: 10e6, earningsUSD: 10e6, interest: { status: 'Yes' } }), 'interesting');
  assert.equal(listFor({ screen: 'fail', rules, cap, fcfUSD: 40e6, earningsUSD: 10e6, interest: { status: 'Yes' } }), 'near-miss');
  assert.equal(listFor({ screen: 'match', rules, cap, interest: { status: 'No' } }), 'confirmed');
});
