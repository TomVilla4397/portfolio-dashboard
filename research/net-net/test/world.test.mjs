import test from 'node:test';
import assert from 'node:assert/strict';
import { toCompanies, priceToBook, worldUniverse } from '../world/universe.mjs';
const fx = { usdPer: c => ({ GBP: 1.3, EUR: 1.07, ILS: 0.3, USD: 1 })[c] };
const q = (symbol, exchange, o = {}) => ({ symbol, exchange, quoteType: 'EQUITY', longName: symbol, currency: 'GBp', financialCurrency: 'GBP', regularMarketPrice: 50, bookValue: 1, ...o });
test('price to book uses minor units and the statement currency', () => {
  assert.equal(priceToBook(q('A.L', 'LSE'), fx), 0.5);
  assert.ok(Math.abs(priceToBook(q('B.TA', 'TLV', { currency: 'ILA', financialCurrency: 'USD', regularMarketPrice: 1536, bookValue: 11 }), fx) - 0.4189) < 1e-3);
  assert.equal(priceToBook(q('C.L', 'LSE', { bookValue: undefined }), fx), null);
});
test('expensive, foreign and cross-listed lines are dropped and counted; a missing book value is kept', () => {
  const r = toCompanies([q('A.L', 'LSE'), q('P.L', 'LSE', { regularMarketPrice: 900 }), q('0XYZ.L', 'LSE'), q('F.L', 'IOB'), q('C.L', 'LSE', { bookValue: undefined })], 'gb', fx);
  assert.deepEqual(r.companies.map(c => c.symbols[0].yahoo), ['A.L', 'C.L']); assert.equal(Object.values(r.dropped).reduce((a, b) => a + b, 0), 3);
});
test('the cap limit is sent in the provider unit: pence for London', async () => {
  let body; await worldUniverse({ region: 'gb', capMaxUSD: 250e6, fx, ses: { host: 'query1', cookie: '', crumb: 'x' }, pause: 0, fetchImpl: async (u, o) => { body = JSON.parse(o.body); return { ok: true, json: async () => ({ finance: { result: [{ total: 0, quotes: [] }] } }) }; } });
  assert.equal(body.query.operands[1].operands[1], Math.round(250e6 / 0.013));
});
