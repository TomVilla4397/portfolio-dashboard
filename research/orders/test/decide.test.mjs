import test from 'node:test';
import assert from 'node:assert/strict';
import { POLICY } from '../../policy.mjs';
import { strict, graham, ticket, tick, fee, roundDown } from '../decide.mjs';
const asOf = '2026-12-22', usdPer = c => ({ USD: 1, EUR: 1.07, ILS: 0.3 })[c];
const good = { ticker: 'AAA.PA', company: 'Good', capUSD: 20e6, ncavLoUSD: 40e6, nnwcLoUSD: 25e6, bsDate: '2026-06-30', dilution: 0, fcfReportedUSD: 4e6, fcfNormalizedUSD: 4e6, earningsReportedUSD: 4e6, earningsNormalizedUSD: 4e6, liquidity: { medianDailyUSD: 5000 } };
test('a cheap profitable net-net passes Graham and fails the strict screen on FCF alone', () => {
  assert.equal(graham(good, { asOf }).pass, true);
  const s = strict(good); assert.equal(s.pass, false); assert.deepEqual(s.rules, { cap: true, fcf: false, pe: true, ncav: true });
});
test('traps are rejected with a reason', () => {
  for (const [k, re] of [[{ capUSD: 28e6 }, /⅔/], [{ capUSD: 6e6 }, /זולה מדי/], [{ nnwcLoUSD: -1 }, /NNWC/], [{ dilution: 2 }, /דילול/], [{ fcfNormalizedUSD: -20e6 }, /שורפת/], [{ bsDate: '2025-12-31' }, /ישן/], [{ nnwcLoUSD: 2000 }, /לא מזוהים/], [{ hq: 'F4' }, /סין/], [{ lender: 'x' }, /אשראי/], [{ capUSD: null }, /לא מאומת/], [{ liquidity: null }, /נסחרת/]]) {
    const r = graham({ ...good, ...k }, { asOf }); assert.equal(r.pass, false); assert.match(r.why, re);
  }
});
test('missing data never passes the strict screen', () => assert.equal(strict({ ...good, fcfReportedUSD: null, fcfNormalizedUSD: null }).pass, false));
test('price steps', () => { assert.equal(tick(6.5, 'europe'), 0.1); assert.equal(roundDown(6.565, 'europe'), 6.5); assert.equal(roundDown(4.9086, 'europe'), 4.9); assert.equal(roundDown(2.828, 'us'), 2.82); assert.equal(roundDown(127.25, 'europe'), 127); });
test('European orders pay the €15 minimum each way', () => assert.equal(fee('europe', 100, 6.5, usdPer, 'EUR'), 15 * 1.07));
// אישור מלא במדיניות פתוחה: רק כך אפשר לבדוק את חישוב הפקודה עצמו
const OPEN = { ...POLICY, newNetNet: true }, auth = { today: asOf, quoteDate: asOf, gaps: [], strictPass: true, approvals: [{ ticker: 'AAA.PA', side: 'buy', maxQty: 1e6, maxLimit: 1e3, approvedOn: asOf, expires: '2026-12-24' }] };
test('ticket: limit never exceeds the ceiling, quantity respects budget and volume', () => {
  const l = { ticker: 'AAA.PA', name: 'Good', date: asOf, price: 6.5, ncavPs: 10.3, levels: { maxEntry: 7.25, stop: 4.68, target: 9.75 }, avgValue: 14000, cur: 'EUR' };
  const t = ticket(l, { budgetUSD: 1000, usdPer, verified: true, auth, policy: OPEN });
  assert.equal(t.status, 'ready'); assert.equal(t.limit, 6.5); assert.ok(t.valueUSD <= 1000); assert.ok(t.feePct > 0.03);
  const w = ticket({ ...l, price: 7.2 }, { budgetUSD: 1000, usdPer, verified: true, auth, policy: OPEN }); assert.equal(w.status, 'wait'); assert.equal(w.buy, null); assert.ok(w.ceiling <= 10.3 * 2 / 3 + 1e-4);
  assert.equal(ticket(l, { budgetUSD: 1000, usdPer, verified: false }).status, 'verify');
  assert.ok(ticket({ ...l, avgValue: 300 }, { budgetUSD: 1000, usdPer, verified: true, auth, policy: OPEN }).cutByVolume);
});
