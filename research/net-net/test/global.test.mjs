// Non-U.S. layer: synthetic provider payloads only, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fundamentalsFromTs, researchRowGlobal, closeOn, classifyInstrument, yahooSymbol, euronextVenue, companyKey } from '../global/lib.js';
import { usdPerQuoteUnit } from '../lib/research.js';

const fx = { date: '2026-12-10', usdPer: c => ({ USD: 1, EUR: 1.10, CAD: 0.72, GBP: 1.30, ILS: 0.30, NOK: 0.095 })[c] ?? null };
const S = (type, rows) => ({ meta: { type: [type] }, [type]: rows.map(([date, v, cur = 'CAD', period = '12M']) => ({ asOfDate: date, periodType: period, currencyCode: cur, reportedValue: { raw: v } })) });
const ts = extra => ({ timeseries: { result: [
  S('trailingOperatingCashFlow', [['2026-09-30', 60e6]]), S('trailingCapitalExpenditure', [['2026-09-30', -10e6]]),
  S('trailingNetIncomeCommonStockholders', [['2026-09-30', 12e6]]), S('trailingTotalUnusualItems', [['2026-09-30', 2e6]]),
  S('trailingChangeInWorkingCapital', [['2026-09-30', 5e6]]),
  S('quarterlyCurrentAssets', [['2026-09-30', 150e6]]), S('quarterlyTotalLiabilitiesNetMinorityInterest', [['2026-09-30', 40e6]]),
  S('quarterlyCashAndCashEquivalents', [['2026-09-30', 80e6]]), S('quarterlyAccountsReceivable', [['2026-09-30', 20e6]]), S('quarterlyInventory', [['2026-09-30', 30e6]]),
  S('quarterlyOrdinarySharesNumber', [['2025-09-30', 9e6], ['2026-09-30', 10e6]]), ...(extra || [])
] } });

test('fundamentals: TTM FCF = OCF − capex, normalized next to reported, all in USD at the statement currency', () => {
  const F = fundamentalsFromTs(ts(), { priceDate: '2026-12-10', fx });
  assert.equal(F.fcf.hi, (60e6 - 10e6) * 0.72);
  assert.equal(F.fcf.verified, true);
  assert.equal(F.earnings.value, 12e6 * 0.72);
  assert.equal(F.earningsNormalizedUSD, (12e6 - 2e6) * 0.72, 'unusual items out of earnings');
  assert.equal(F.fcfNormalizedUSD, (50e6 - 5e6) * 0.72, 'working-capital release out of FCF');
  assert.equal(F.ncav, (150e6 - 40e6) * 0.72);
  assert.ok(Math.abs(F.nnwc - (80e6 + 15e6 + 15e6 - 40e6) * 0.72) < 1);
  assert.ok(Math.abs(F.dilution - 1 / 9) < 1e-9);
  assert.deepEqual(F.missing, []);
});

test('missing data stays missing: no zero-fill, stale periods unverified', () => {
  const t = { timeseries: { result: [S('trailingOperatingCashFlow', [['2025-12-31', 60e6]]), S('trailingCapitalExpenditure', [['2025-12-31', -1e6]])] } };
  const F = fundamentalsFromTs(t, { priceDate: '2026-12-10', fx });
  assert.equal(F.fcf.verified, false);
  assert.equal(F.earnings.value, null);
  assert.equal(F.ncav, null);
  assert.equal(F.unclassified, true);
  assert.ok(F.missing.some(x => /older than/.test(x)));
  assert.ok(F.missing.some(x => /share count not available/.test(x)));
});

test('unknown statement currency is not converted', () => {
  const t = { timeseries: { result: [S('trailingOperatingCashFlow', [['2026-09-30', 60e6, 'XYZ']]), S('trailingCapitalExpenditure', [['2026-09-30', -1e6, 'XYZ']])] } };
  assert.equal(fundamentalsFromTs(t, { priceDate: '2026-12-10', fx }).fcf.hi, undefined);
});

test('row: market cap from shares × close × FX; four rules, classic and interesting', () => {
  const F = fundamentalsFromTs(ts(), { priceDate: '2026-12-10', fx });
  const q = { price: 4, date: '2026-12-10', currency: 'CAD', usdPerUnit: 0.72, liq: { medianDailyUSD: 80e3 } };
  const r = researchRowGlobal({ company: 'Test Co', venue: 'TSXV', symbols: ['TST.V'], quotes: [q], F, fx, priceDate: '2026-12-10' });
  assert.equal(r.capUSD, 10e6 * 4 * 0.72);
  assert.deepEqual([r.rules.r1, r.rules.r2, r.rules.r3, r.rules.r4], ['Confirmed', 'Confirmed', 'Confirmed', 'Confirmed']);
  assert.equal(r.list, 'confirmed');
  assert.equal(r.classic.status, 'Confirmed', '28.8M ≤ ⅔ × 79.2M');
  assert.equal(r.dataSource.includes('secondary'), true);
});

test('share classes: cap bounded by the lowest and highest class price; a class without a close keeps the cap unverified', () => {
  const F = fundamentalsFromTs(ts(), { priceDate: '2026-12-10', fx });
  const a = { price: 4, date: '2026-12-10', currency: 'CAD', usdPerUnit: 0.72 }, b = { price: 5, date: '2026-12-10', currency: 'CAD', usdPerUnit: 0.72 };
  const r = researchRowGlobal({ company: 'Two Class', venue: 'TSX', symbols: ['TC-A.TO', 'TC-B.TO'], quotes: [a, b], F, fx, priceDate: '2026-12-10' });
  assert.equal(r.capLoUSD, 10e6 * 4 * 0.72); assert.equal(r.capHiUSD, 10e6 * 5 * 0.72);
  const r2 = researchRowGlobal({ company: 'Two Class', venue: 'TSX', symbols: ['TC-A.TO', 'TC-B.TO'], quotes: [a, null], F, fx, priceDate: '2026-12-10' });
  assert.equal(r2.rules.r2, 'Unresolved');
});

test('minor units: pence and agorot', () => {
  assert.equal(usdPerQuoteUnit(fx, 'GBp'), 1.30 * 0.01);
  assert.equal(usdPerQuoteUnit(fx, 'ILA'), 0.30 * 0.01);
});

test('close on the price date in the venue time zone', () => {
  const t = Date.parse('2026-12-10T14:30:00Z') / 1000;
  const ch = { meta: { gmtoffset: 3600 }, t: [t - 86400, t], c: [1, 2], v: [10, 20] };
  assert.deepEqual(closeOn(ch, '2026-12-10'), { price: 2, date: '2026-12-10', volume: 20 });
  assert.equal(closeOn(ch, '2026-12-11').date, '2026-12-10', 'a thin stock keeps its last close, dated truthfully');
  assert.equal(closeOn(ch, '2026-12-18'), null, 'a close older than 7 days is not a price');
  assert.equal(closeOn(ch, '2026-12-08'), null, 'never a price from after the date');
});

test('instrument filter and symbols', () => {
  assert.equal(classifyInstrument({ symbol: 'REI.UN', name: 'RioCan REIT' }).include, false);
  assert.equal(classifyInstrument({ symbol: 'BCE.PR.A', name: 'BCE Inc' }).include, false);
  assert.equal(classifyInstrument({ symbol: 'XIU', name: 'iShares S&P/TSX 60 Index ETF' }).include, false);
  assert.equal(classifyInstrument({ symbol: 'ABC.WT', name: 'ABC Corp' }).include, false);
  assert.equal(classifyInstrument({ symbol: 'RCI.B', name: 'Rogers Communications Inc' }).include, true);
  assert.equal(yahooSymbol('RCI.B', 'TSX'), 'RCI-B.TO');
  assert.equal(yahooSymbol('ALCAP', 'Euronext Paris'), 'ALCAP.PA');
  assert.equal(euronextVenue('Euronext Growth Oslo'), 'Oslo Børs');
  assert.equal(euronextVenue('Euronext Brussels, Paris'), 'Euronext Brussels');
  assert.equal(euronextVenue('EuroTLX'), null);
  assert.equal(companyKey('Rogers Communications Inc. Class B'), companyKey('Rogers Communications Inc. Class A'));
});

test('depositary receipts are not ordinary shares; provider figures far above the cap leave the cap unverified', () => {
  assert.equal(classifyInstrument({ symbol: 'BRK', name: 'Berkshire Hathaway CDR (CAD Hedged)' }).include, false);
  const F = fundamentalsFromTs(ts(), { priceDate: '2026-12-10', fx });
  const q = { price: 0.01, date: '2026-12-10', currency: 'CAD', usdPerUnit: 0.72 };
  const r = researchRowGlobal({ company: 'Mismatch', venue: 'TSX', symbols: ['MM.TO'], quotes: [q], F, fx, priceDate: '2026-12-10' });
  assert.equal(r.rules.r2, 'Unresolved');
  assert.equal(r.list, 'unresolved');
  assert.ok(r.open.some(x => /5× the market cap/.test(x)));
});

test('voting-rights certificates are not ordinary shares; a large leveraged balance sheet is not a mismatch', () => {
  assert.equal(classifyInstrument({ symbol: 'CBR', name: 'ROBERTET CDV 87' }).include, false);
  const F = { ...fundamentalsFromTs(ts(), { priceDate: '2026-12-10', fx }) }; F.ncav = -500e6;
  const q = { price: 4, date: '2026-12-10', currency: 'CAD', usdPerUnit: 0.72 };
  const r = researchRowGlobal({ company: 'Levered', venue: 'TSX', symbols: ['LV.TO'], quotes: [q], F, fx, priceDate: '2026-12-10' });
  assert.equal(r.rules.r2, 'Confirmed');
});
