import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, reject, review } from '../../refresh.mjs';
const ok = { ticker: 'NEW', cap_usd_m: '10', ncav_usd_m: '20..20', fcf_reported_usd_m: '-1', fcf_normalized_usd_m: '', dilution_12m: '2%', bsDate: '2026-09-30', lender: '', nnwc_usd_m: '5..6', median_daily_value_usd: '900' }, D = '2026-12-18';
test('סינון: עובר רק מה שראוי לבדיקה', () => {
  assert.equal(reject(ok, D), null);
  for (const [k, v] of [['cap_usd_m', ''], ['cap_usd_m', '25'], ['fcf_reported_usd_m', '-8'], ['dilution_12m', '60%'], ['dilution_12m', '-90%'], ['bsDate', '2026-01-31'], ['bsDate', ''], ['lender', 'SEC SIC 6199'], ['cap_usd_m', '16'], ['nnwc_usd_m', '-1..3'], ['median_daily_value_usd', '0']]) assert.ok(reject({ ...ok, [k]: v }, D), `${k}=${v}`);
});
test('CSV עם פסיק ומירכאות', () => assert.deepEqual(parseCsv('\uFEFFa,b\n"x, ""y""",2\n'), [{ a: 'x, "y"', b: '2' }]));
test('שם מוכר לא חוזר כחדש, ומאזן ישן קודם למחיר', () => {
  const s = { companies: [{ ticker: 'OLD', bs: {}, bsDate: '2026-01-01' }, { ticker: 'IN', bs: {}, bsDate: '2026-09-30' }] }, l = t => ({ ticker: t, price: 1, levels: { maxEntry: 2 } });
  const r = review({ rows: [ok, { ...ok, ticker: 'OLD' }], shortlist: s, levels: [l('OLD'), l('IN')], asOf: D });
  assert.deepEqual(r.fresh.map(x => x.ticker), ['NEW']); assert.match(r.active[0].note, /ישן/); assert.equal(r.active[1].note, 'בטווח הכניסה');
});
