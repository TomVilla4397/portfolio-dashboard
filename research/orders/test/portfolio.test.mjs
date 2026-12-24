import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dataGaps } from '../../transition.mjs';
import { validate, initialLevels, ownDates } from '../../portfolio-check.mjs';
const ex = () => JSON.parse(fs.readFileSync(new URL('../../portfolio.example.json', import.meta.url)));
test('the example portfolio is valid', () => assert.deepEqual(validate(ex()), []));
test('mistakes a new user makes are named', () => {
  const p = ex(); p.stocks[0].sym = 'AKW.PA'; p.etfs[0].qty = '20'; delete p.funds[0].priceILA; p.stocks[0].tech = undefined;
  const e = validate(p).join('\n'); for (const re of [/AKW\.PA.*funds/, /SPY: qty/, /priceILA/, /tech/]) assert.match(e, re);
});
test('initial stop and targets follow section 3', () => {
  const bars = Array.from({ length: 30 }, () => ({ h: 101, l: 99, c: 100 })), L = initialLevels(bars);   // ATR 2
  assert.equal(L.stop, 96); assert.equal(L.t1, 108); assert.equal(L.t2, 112); assert.equal(L.reentry, 104);
});
test('a new portfolio gets its own dates, and explicit ones win', () => { const s = ownDates({ fee: 7 }, '2026-12-23'); assert.equal(s.baselineDate, '2026-12-23'); assert.equal(s.fee, 7); assert.equal(ownDates({ baselineDate: '2026-01-01' }, '2026-12-23').baselineDate, '2026-01-01'); });
test('the example has a complete account: only its age can make it unusable', () => {
  assert.deepEqual(dataGaps(ex(), { today: '2026-12-24' }), []); assert.match(dataGaps(ex(), { today: '2027-01-05' }).join('\n'), /לפני יותר מ-7[\s\S]*של 2026, ולא של 2027/);
});
