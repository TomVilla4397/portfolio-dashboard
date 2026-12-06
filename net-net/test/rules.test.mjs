import test from 'node:test';
import assert from 'node:assert/strict';
import { S, STATUS, CAP_LIMIT, capPasses, pePasses, discountPasses, fcfPasses, marketCapCondition, earningsCondition,
         nnwcPositiveCondition, discountCondition, fcfCondition, classify, point, evaluateLot } from '../lib/rules.js';

const allPass = { marketCap: { state: S.PASS }, earnings: { state: S.PASS }, nnwcPositive: { state: S.PASS }, discount: { state: S.PASS }, fcf: { state: S.PASS } };

test('market cap: exactly USD 200m passes, one dollar above fails, zero/negative fail', () => {
  assert.equal(capPasses(200_000_000), true);
  assert.equal(capPasses(200_000_001), false);
  assert.equal(capPasses(0), false);
  assert.equal(marketCapCondition(point(CAP_LIMIT)).state, S.PASS);
  assert.equal(marketCapCondition(point(CAP_LIMIT + 1)).state, S.FAIL);
  assert.equal(marketCapCondition(point(0)).state, S.FAIL);
  assert.equal(marketCapCondition(point(null)).state, S.UNKNOWN);
});

test('market cap: a range straddling the limit is UNKNOWN; aggregator data can reject only with margin and never approve', () => {
  assert.equal(marketCapCondition({ lo: 150e6, hi: 210e6 }).state, S.UNKNOWN);
  assert.equal(marketCapCondition({ lo: 201e6, hi: 260e6 }).state, S.FAIL);
  assert.equal(marketCapCondition(point(50e6), { basis: 'aggregator' }).state, S.UNKNOWN);
  assert.equal(marketCapCondition(point(240e6), { basis: 'aggregator' }).state, S.UNKNOWN);
  assert.equal(marketCapCondition(point(260e6), { basis: 'aggregator' }).state, S.FAIL);
});

test('P/E: zero and ten fail, just below ten passes, negative fails', () => {
  assert.equal(pePasses(0), false);
  assert.equal(pePasses(10), false);
  assert.equal(pePasses(9.999), true);
  assert.equal(pePasses(-3), false);
  assert.equal(earningsCondition(point(100e6), 10e6).state, S.FAIL);         // P/E exactly 10
  assert.equal(earningsCondition(point(100e6), 10.0001e6).state, S.PASS);    // P/E just under 10
  assert.equal(earningsCondition(point(100e6), 0).state, S.FAIL);
  assert.equal(earningsCondition(point(100e6), -5e6).state, S.FAIL);
  assert.equal(earningsCondition(point(100e6), null).state, S.UNKNOWN);
});

test('discount: exactly two-thirds of NNWC passes (no 0.67 rounding)', () => {
  assert.equal(discountPasses(200, 300), true);
  assert.equal(discountPasses(200_000_000, 300_000_000), true);
  assert.equal(discountPasses(200_000_001, 300_000_000), false);
  // 0.67 rounding would wrongly pass this: 0.67 × 300m = 201m.
  assert.equal(discountPasses(200_500_000, 300_000_000), false);
  assert.equal(discountCondition(point(200e6), point(300e6)).state, S.PASS);
  assert.equal(discountCondition(point(200e6 + 1), point(300e6)).state, S.FAIL);
});

test('FCF exactly equal to market cap fails; strictly above passes', () => {
  assert.equal(fcfPasses(100e6, 100e6), false);
  assert.equal(fcfPasses(100e6 + 1, 100e6), true);
  assert.equal(fcfCondition(point(100e6), point(100e6)).state, S.FAIL);
  assert.equal(fcfCondition(point(100e6), point(100e6 + 1)).state, S.PASS);
});

test('missing differs from zero', () => {
  assert.equal(nnwcPositiveCondition(point(null)).state, S.UNKNOWN);
  assert.equal(nnwcPositiveCondition(point(0)).state, S.FAIL);
  assert.equal(fcfCondition(point(50e6), point(null)).state, S.UNKNOWN);
  assert.equal(fcfCondition(point(50e6), point(0)).state, S.FAIL);
  assert.equal(earningsCondition(point(50e6), undefined).state, S.UNKNOWN);
});

test('an upper bound can prove failure but never approve', () => {
  const upperOnly = { lo: null, hi: 900e6 };
  assert.equal(discountCondition(point(100e6), upperOnly).state, S.UNKNOWN);
  assert.equal(nnwcPositiveCondition(upperOnly).state, S.UNKNOWN);
  assert.equal(discountCondition(point(100e6), { lo: null, hi: 120e6 }).state, S.FAIL);   // 3·100 > 2·120
  const c = classify({ conditions: { ...allPass, discount: discountCondition(point(100e6), upperOnly) } });
  assert.equal(c.status, STATUS.UNRESOLVED);
});

test('a lower bound can prove the asset condition', () => {
  const r = discountCondition(point(100e6), { lo: 160e6, hi: 400e6 });
  assert.equal(r.state, S.PASS);
  assert.equal(r.basis, 'lower_bound');
});

test('AND screen: one verified failure rejects even when another input is unknown', () => {
  const c = classify({ conditions: { ...allPass, earnings: { state: S.UNKNOWN }, fcf: { state: S.FAIL, why: 'FCF_NOT_ABOVE_MARKET_CAP' } } });
  assert.equal(c.status, STATUS.FAIL);
  assert.equal(c.reason, 'FAIL_FCF');
});

test('all numeric passes without a matching primary review stay PROVISIONAL; review mismatch also blocks', () => {
  assert.equal(classify({ conditions: allPass }).status, STATUS.PROVISIONAL);
  assert.equal(classify({ conditions: allPass, review: { outcome: 'verified', matchesCurrentFilings: false } }).status, STATUS.PROVISIONAL);
  assert.equal(classify({ conditions: allPass, blockers: ['CASH_FLOW_PERIOD_OLDER_THAN_LATEST_REPORT'],
                          review: { outcome: 'verified', matchesCurrentFilings: true } }).status, STATUS.PROVISIONAL);
  assert.equal(classify({ conditions: allPass, review: { outcome: 'verified', matchesCurrentFilings: true } }).status, STATUS.CONFIRMED);
});

test('reviewed FAIL overrides a contradictory value; reviewed PASS cannot overturn an automated FAIL', () => {
  const c = classify({ conditions: { ...allPass, earnings: { state: S.UNKNOWN } },
                       review: { outcome: 'fail', conditionOverrides: { earnings: { state: S.FAIL, why: 'reported TTM loss' } } } });
  assert.equal(c.status, STATUS.FAIL);
  assert.equal(c.reason, 'FAIL_PE_PRIMARY_REVIEW');
  const d = classify({ conditions: { ...allPass, fcf: { state: S.FAIL } },
                       review: { outcome: 'verified', matchesCurrentFilings: true, conditionOverrides: { fcf: { state: S.PASS } } } });
  assert.equal(d.status, STATUS.FAIL);
});

test('exit rules: +50% target, NNWC target with bounds, no stop loss', () => {
  const lot = { id: 'a', date: '2026-03-15', price: 4, qty: 100 };
  const co = { nnwcPerUnit: { lo: 5, hi: 7 }, reports: [] };
  const r1 = evaluateLot(lot, { price: 5.99, date: '2026-12-04' }, co, '2026-12-04');
  assert.equal(r1.stopLoss, null);
  assert.equal(r1.targets.gain, 6);
  assert.equal(r1.exit, false);
  assert.ok(r1.alerts.some(a => a.code === 'NNWC_TARGET_BOUNDS_REVIEW')); // between bounds -> review, not a trade
  const r2 = evaluateLot(lot, { price: 6, date: '2026-12-04' }, co, '2026-12-04');
  assert.ok(r2.signals.some(s => s.rule === 'GAIN_50'));
  const r3 = evaluateLot(lot, { price: 2, date: '2026-12-04' }, co, '2026-12-04');
  assert.equal(r3.exit, false); // a 50% loss alone never triggers anything: there is no stop
  const r4 = evaluateLot(lot, { price: 7, date: '2026-12-04' }, co, '2026-12-04');
  assert.ok(r4.signals.some(s => s.rule === 'NNWC_REACHED'));
});

test('exit rules: fundamental deterioration needs a verified report filed after purchase; missing data is an alert', () => {
  const lot = { id: 'a', date: '2026-03-15', price: 4, qty: 100 };
  const before = { reports: [{ filed: '2026-03-01', ttmEarnings: -1, ttmFcf: 5, verified: true }] };
  assert.equal(evaluateLot(lot, { price: 4 }, before, '2026-12-04').signals.length, 0);
  const after = { reports: [{ filed: '2026-11-10', periodEnd: '2026-09-30', ttmEarnings: 3, ttmFcf: -0.5, verified: true }] };
  assert.ok(evaluateLot(lot, { price: 4 }, after, '2026-12-04').signals.some(s => s.rule === 'FUNDAMENTAL_DETERIORATION'));
  const unverified = { reports: [{ filed: '2026-11-10', ttmEarnings: null, ttmFcf: null, verified: false }] };
  const r = evaluateLot(lot, { price: 4 }, unverified, '2026-12-04');
  assert.equal(r.exit, false);
  assert.ok(r.alerts.some(a => a.code === 'NEW_REPORT_NEEDS_VERIFICATION'));
});
