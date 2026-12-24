// אימות נתונים, מעבר ומס: כל נתון ישן, חסר או לא תקין נותן "מה לבדוק", ואף סכום.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dataGaps, transition, transitionLines, taxGain, taxChange, taxRange, harvestText } from '../../transition.mjs';
import { normalize, evaluate, recordTrade } from '../../../core.js';
import { full, account, quotes, quote, today } from './fixtures.mjs';
const run = (p, q = quotes()) => evaluate(normalize(structuredClone(p)), q, { today }), T = (p, q) => run(p, q).transition;

test('verified data has no gaps', () => { assert.deepEqual(dataGaps(full(), { today, quotes: quotes() }), []); assert.equal(dataGaps(null, { today }).length, 1); assert.equal(dataGaps(full()).length, 1); });
const BAD = [
  ['never verified', p => { p.account.verifiedOn = null; }, /לא אומתו/], ['no account at all', p => { delete p.account; }, /לא אומתו/], ['8 days old', p => { p.account.verifiedOn = '2026-12-16'; }, /לפני יותר מ-7/], ['verified in the future', p => { p.account.verifiedOn = '2026-12-25'; }, /עתידי/], ['not a real date', p => { p.account.verifiedOn = '2026-02-31'; }, /לא אומתו/],
  ['no cash', p => { p.cashILS = null; }, /cashILS/], ['cash as text', p => { p.cashILS = '12000'; }, /cashILS/], ['no settled cash', p => { p.account.settledCashILS = null; }, /מסולק/], ['settled above total', p => { p.account.settledCashILS = 13000; }, /גדול מהמזומן/], ['no emergency fund', p => { delete p.account.emergencyILS; }, /כרית/], ['no near-term needs', p => { delete p.account.nearTermILS; }, /צרכים/],
  ['last year tax', p => { p.account.tax.year = 2025; }, /של 2025, ולא של 2026/], ['no tax year', p => { delete p.account.tax.year; }, /שנת המס/], ['zero rate', p => { p.account.tax.ratePct = 0; }, /שיעור מס/], ['no gains', p => { delete p.account.tax.realizedGainsILS; }, /רווח ממומש/], ['negative loss', p => { p.account.tax.realizedLossesILS = -5; }, /הפסד ממומש/], ['no carried', p => { p.account.tax.carriedLossesILS = NaN; }, /מועבר/], ['no withheld', p => { delete p.account.tax.withheldILS; }, /נוכה/], ['withheld without a gain', p => { p.account.tax.withheldILS = 10; }, /בלי רווח/],
  ['no lots', p => { delete p.stocks[0].lots; }, /KO: חסרות שכבות/], ['lot quantity', p => { p.stocks[0].lots[0].qty = 5; }, /KO: סכום הכמויות/], ['lot cost', p => { p.stocks[0].costILS = 3300; }, /KO: העלות/], ['no cost', p => { p.stocks[0].costILS = null; }, /KO: חסרה עלות/], ['future lot', p => { p.stocks[0].lots[0].date = '2027-01-01'; }, /שכבת מס 1/], ['lot without fx', p => { delete p.stocks[0].lots[1].fx; }, /שכבת מס 2/],
  ['quantity as text', p => { p.etfs[0].qty = '5'; }, /SPY: כמות/], ['currency', p => { p.stocks[0].currency = 'EUR'; }, /EUR/], ['old fund price', p => p.funds.push({ id: 'f', name: 'F', kind: 'index', units: 10, priceILA: 100, priceDate: '2026-12-01', costILS: 10, lots: [{ date: '2025-01-01', qty: 10, cost: 10, fx: 1 }] }), /F: מחיר היחידה/], ['no holdings', p => { p.stocks = []; p.etfs = []; }, /אין אחזקות/]];
test('every stale, missing or invalid field is named and removes every amount', () => {
  for (const [n, f, re] of BAD) { const p = full(); f(p); assert.match(dataGaps(p, { today }).join('\n'), re, n); const t = T(p); assert.equal(t.checkOnly, true, n); assert.match(t.gaps.join('\n'), re, n); assert.doesNotMatch(transitionLines(t).join('\n'), /₪|\d+ מניות/, n); assert.deepEqual(Object.keys(t).sort(), ['checkOnly', 'gaps', 'months'], n); }
});
test('a quote that is missing, old, cached or in another currency blocks amounts too', () => {
  for (const [q, re] of [[{ KO: { error: 'x' } }, /KO: אין מחיר/], [{ KO: quote(100, 'EUR') }, /EUR/], [{ KO: quote(100, 'USD', { staleFrom: 1 }) }, /שמור/], [{ KO: quote(100, 'USD', { time: Date.parse('2026-12-10') / 1000 }) }, /ישן/], [{ 'ILS=X': undefined }, /שער הדולר/], [{ SPY: undefined }, /SPY: אין מחיר/]]) { const t = T(full(), quotes(100, q)); assert.equal(t.checkOnly, true); assert.match(t.gaps.join('\n'), re); }
});
test('S&P 500 share excludes the reserve, and unsettled cash is not new money', () => {
  const p = full(); p.account.settledCashILS = 9000; const t = T(p);   // KO 3,300 + SPY 11,550 + cash 12,000
  assert.equal(Math.round(t.longILS), 24850); assert.equal(Math.round(t.spILS), 11550); assert.equal(Math.round(t.restILS), 3300); assert.equal(t.newMoneyILS, 7000); assert.equal(t.pendingILS, 3000); assert.deepEqual(t.rest.map(h => h.id), ['KO']);
  p.account.emergencyILS = 14000; const s = T(p); assert.equal(s.newMoneyILS, 0); assert.equal(s.reserveShortILS, 2500);
});
test('tax gain is FIFO per lot, in two methods, never cost × rate', () => {
  const L = full().stocks[0].lots.reverse(), g = taxGain(L, 7, 100, 3.3);   // 6 מהקנייה הראשונה ואחת מהשנייה
  assert.ok(Math.abs(g.ils - (700 * 3.3 - 480 * 3.75 - 100 * 3)) < 1e-9); assert.ok(Math.abs(g.usd - (700 - 580) * 3.3) < 1e-9); assert.equal(taxGain(L, 11, 100, 3.3), null);
  const t = T(full()); assert.equal(Math.round(t.taxAll.low), 75); assert.equal(Math.round(t.taxAll.high), 99); assert.match(transitionLines(t).join('\n'), /₪75 עד ₪99/);
});
test('losses offset gains, and never return more than the tax already due', () => {
  const t = (g, l, c) => account({}, { realizedGainsILS: g, realizedLossesILS: l, carriedLossesILS: c }).tax;
  assert.equal(taxChange(t(1000, 0, 0), 400), 100); assert.equal(taxChange(t(0, 300, 0), 400), 25); assert.equal(taxChange(t(0, 0, 500), 400), 0); assert.equal(taxChange(t(1000, 0, 0), -400), -100); assert.equal(taxChange(t(1000, 0, 0), -5000), -250); assert.equal(taxChange(t(0, 0, 0), -5000), 0);
  assert.deepEqual(taxRange(t(0, 0, 0), { ils: 100, usd: -100 }), { low: 0, high: 25 });
});
test('a sale for tax-loss harvesting: saving, no saving, disagreement between methods, missing data', () => {
  const loss = (gains, ko = 60) => { const p = full(); p.account.tax.realizedGainsILS = gains; return T(p, quotes(ko)); };
  const a = loss(10000); assert.deepEqual(a.harvest.names, ['KO']); assert.equal(Math.round(a.harvest.savedILS.high), 255); assert.equal(Math.round(a.harvest.savedILS.low), 231); assert.match(harvestText(a), /חיסכון מס משוער השנה אם יימכרו: ₪231 עד ₪255/);
  const b = loss(0); assert.equal(b.harvest.savedILS.high, 0); assert.match(harvestText(b), /אין השנה רווח חייב/); assert.doesNotMatch(harvestText(b), /₪/);
  const c = loss(100); assert.equal(c.harvest.savedILS.high, 25);   // לא יותר מהמס על הרווח שכבר מומש
  const d = loss(10000, 89); assert.deepEqual(d.harvest.names, []); assert.match(harvestText(d), /אין אחזקה בהפסד/);   // הפסד רק בשיטה אחת
  const p = full(); p.account.verifiedOn = null; assert.doesNotMatch(harvestText(T(p, quotes(60))), /₪|KO/); assert.match(harvestText(a), /יום המסחר האחרון.*לא קונים שוב/);
  for (const x of [a, b, c, d]) assert.ok(!x.rest.some(h => h.id === 'SPY') && !x.harvest.names.includes('SPY'));
});
test('the reserve can be larger than the portfolio, and the deadline can pass', () => {
  const p = full(); p.account.emergencyILS = 1e6; assert.equal(T(p).checkOnly, true);
  const v = { pvILS: 26850, fx: 3.3, rows: [], etfRows: [{ sym: 'SPY', qty: 5, valueILS: 11550, price: 700 }], fundRows: [] }; const q = full(); assert.equal(transition(q, v, '2027-07-01', []).months, 0); assert.equal(transition(q, v, today, undefined).checkOnly, true);
});
test('recording a trade uses the lots and cancels the verification', () => {
  const st = normalize(full()); const e = recordTrade(st, { sym: 'KO', side: 'sell', qty: 7, price: 100, date: today, fx: 3.3, reason: 'x' });
  assert.equal(st.account.verifiedOn, null); assert.equal(st.stocks[0].qty, 3); assert.deepEqual(st.stocks[0].lots, [{ date: '2025-06-10', qty: 3, cost: 300, fx: 3 }]); assert.ok(Math.abs(st.stocks[0].costILS - 900) < 1e-6); assert.ok(e || true); assert.equal(run(st).transition.checkOnly, true);
});
