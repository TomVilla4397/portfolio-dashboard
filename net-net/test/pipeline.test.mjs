import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseNasdaqListed, buildUniverse, classifySecurity, secTickerMap } from '../lib/universe.js';
import { runScan } from '../scanner/scan.mjs';
import { fixtureSources } from '../scanner/fixture-sources.mjs';
import { publish, recordFailure, sanityCheck } from '../scanner/store.mjs';
import { STATUS } from '../lib/rules.js';
import { domestic } from './helpers.mjs';

const HEADER = 'Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares';
const LISTED = [
  HEADER,
  'AAAA|Alpha Corp - Common Stock|S|N|N|100|N|N',
  'BBBB|Beta Ltd - American Depositary Shares|G|N|D|100|N|N',
  'CCCC|Gamma Holdings - Class A Ordinary Shares|Q|N|N|100|N|N',
  'CCCCW|Gamma Holdings - Warrant|Q|N|N|100|N|N',
  'CCCCU|Gamma Holdings - Units|Q|N|N|100|N|N',
  'CCCCR|Gamma Holdings - Rights|Q|N|N|100|N|N',
  'DDDDP|Delta Bancorp - 7.00% Series A Fixed-Rate Non-Cumulative Perpetual Preferred Stock|G|N|N|100|N|N',
  'DDDDO|Delta Bancorp - Depositary Shares, each representing a 1/40th interest in a share of Series B|G|N|N|100|N|N',
  'EEEE|Epsilon Notes - 6.25% Senior Notes due 2031|G|N|N|100|N|N',
  'FFFF|Phi Tech ETF|G|N|N|100|Y|N',
  'ZZZZT|Test Issue Common|S|Y|N|100|N|N',
  'GGGG|Omega Income Fund - Common Shares of Beneficial Interest|G|N|N|100|N|N',
  'HHHH|Eta Partners LP - Common Units Representing Limited Partner Interests|G|N|N|100|N|N',
  'AAAA|Alpha Corp - Common Stock|S|N|N|100|N|N',
  'File Creation Time: 1204202621:30|||||||'
].join('\n');

test('universe: every directory row gets exactly one logged decision; duplicates and exclusions are explained', () => {
  const p = parseNasdaqListed(LISTED);
  const u = buildUniverse(p, new Map());
  assert.equal(u.log.length, p.rows.length);
  assert.deepEqual(u.duplicates, ['AAAA']);
  for (const x of u.log) if (!x.include) assert.ok(x.reason, `${x.symbol} excluded without reason`);
  const by = Object.fromEntries(u.log.slice(0, -1).map(x => [x.symbol, x.reason || x.type]));
  assert.deepEqual(by, { AAAA: 'common', BBBB: 'ads', CCCC: 'common', CCCCW: 'WARRANT', CCCCU: 'UNIT', CCCCR: 'RIGHT', DDDDP: 'PREFERRED',
    DDDDO: 'NON_ADS_DEPOSITARY_SHARES', EEEE: 'DEBT', FFFF: 'ETF', ZZZZT: 'TEST_ISSUE', GGGG: 'FUND_NAME', HHHH: 'lp_common_units' });
  assert.equal(new Set(u.included.map(x => x.symbol)).size, u.included.length); // no duplicate included symbols
});

test('universe: preferred exclusion is pattern based, not a fixed list of known symbols', () => {
  for (const n of ['Any Co - 8.25% Series C Cumulative Redeemable Preferred Stock', 'Any Co - Depositary Shares Each Representing 1/1000th Preferred',
                   'Any Co - American Depositary Shares, each representing one Series A Preference Share', 'Any Co - Fixed-to-Floating Rate Perpetual Pfd'])
    assert.equal(classifySecurity({ symbol: 'NEWP', name: n }).include, false, n);
  assert.equal(classifySecurity({ symbol: 'SPAC', name: 'Blank Check Acquisition Corp - Class A Ordinary Shares' }).include, true); // SPAC common not excluded
});

test('universe: truncated directory download is rejected', () => {
  assert.throws(() => parseNasdaqListed(LISTED.split('\n').slice(0, -1).join('\n')), /File Creation Time/);
});

async function fixtureDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'netnet-fx-'));
  await fs.mkdir(path.join(dir, 'companyfacts'));
  await fs.writeFile(path.join(dir, 'nasdaqlisted.txt'), LISTED);
  await fs.writeFile(path.join(dir, 'company_tickers_exchange.json'), JSON.stringify({ fields: ['cik', 'name', 'ticker', 'exchange'],
    data: [[1, 'Alpha Corp', 'AAAA', 'Nasdaq'], [2, 'Beta Ltd', 'BBBB', 'Nasdaq'], [3, 'Gamma Holdings', 'CCCC', 'Nasdaq']] }));
  await fs.writeFile(path.join(dir, 'quotes.json'), JSON.stringify({
    AAAA: { price: 10, time: '2026-12-04T21:00:00Z', marketCap: 100e6, trailingPE: 2.5, eps: 4, source: 'fixture' },
    BBBB: { price: 50, time: '2026-12-04T21:00:00Z', marketCap: 5e9, trailingPE: 30, eps: 1.6, source: 'fixture' },
    CCCC: { price: 3, time: '2026-12-04T21:00:00Z', marketCap: 30e6, trailingPE: 4, eps: 0.75, source: 'fixture' },
    GGGG: { price: 9, marketCap: 80e6, source: 'fixture' }, HHHH: { price: 20, marketCap: 400e6, source: 'fixture' } }));
  await fs.writeFile(path.join(dir, 'splits.json'), JSON.stringify({ AAAA: [], CCCC: [] }));
  await fs.writeFile(path.join(dir, 'companyfacts', '1.json'), JSON.stringify(domestic()));
  await fs.writeFile(path.join(dir, 'companyfacts', '3.json'), JSON.stringify({ __fail: 'HTTP 503' }));
  return dir;
}

test('end-to-end scan on fixtures: counts reconcile, nothing silently dropped, failures recorded', async () => {
  const dir = await fixtureDir();
  const src = await fixtureSources(dir);
  const r = await runScan({ src, cacheDir: path.join(dir, 'cache'), now: new Date('2026-12-04T22:40:00Z'), log: () => {} });
  const c = r.meta.counts;
  assert.equal(c.directoryRows, 14);
  assert.equal(c.includedSecurities + Object.values(c.excludedByReason).reduce((a, b) => a + b, 0), c.directoryRows);
  assert.equal(r.rows.length, c.includedSecurities);
  assert.equal(new Set(r.rows.map(x => x.symbol)).size, r.rows.length);
  const st = Object.fromEntries(r.rows.map(x => [x.symbol, x]));
  assert.equal(st.AAAA.status, STATUS.PROVISIONAL);                 // passes numerically, no review
  assert.equal(st.BBBB.status, STATUS.FAIL);                        // 5bn aggregator cap
  assert.equal(st.BBBB.reason, 'FAIL_MARKET_CAP_AGGREGATOR');
  assert.equal(st.BBBB.cond.fcf, 'NOT_EVALUATED');                  // stopped after the early failure
  assert.equal(st.CCCC.status, STATUS.UNRESOLVED);                  // SEC fetch failed: unknown, not zero
  assert.equal(r.details[st.CCCC.issuerKey].evidence.fetchError.includes('503'), true);
  assert.equal(st.GGGG, undefined);                                 // excluded fund row is in the universe log instead
  assert.ok(r.universeCsv.includes('GGGG,'));
  assert.equal(c.secFetchFailures, 1);
  assert.ok(r.csv.split('\n')[0].startsWith('symbol,name,type'));
});

test('data outage: a failed refresh keeps the previous snapshot and records the error', async () => {
  const dir = await fixtureDir();
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'netnet-out-'));
  const r = await runScan({ src: await fixtureSources(dir), cacheDir: path.join(dir, 'cache'), now: new Date('2026-12-04T22:40:00Z'), log: () => {} });
  const lenient = { minIncluded: 1, minIncludedVsPrevious: 0.8, minQuoteCoverage: 0.5, maxSecFailureRate: 0.6 };
  const ok = await publish(out, r, { limits: lenient });
  assert.equal(ok.published, true);
  const before = await fs.readFile(path.join(out, 'latest', 'meta.json'), 'utf8');

  // Outage 1: the scanner throws (e.g. listing download failed).
  await recordFailure(out, new Error('nasdaqlisted: HTTP 503'));
  // Outage 2: a partial scan that fails the sanity check (quotes mostly missing).
  const broken = structuredClone(r);
  broken.meta.snapshotId = 'broken'; broken.meta.counts.quoteCoverage = 0.1;
  const p = await publish(out, broken, { limits: lenient });
  assert.equal(p.published, false);

  assert.equal(await fs.readFile(path.join(out, 'latest', 'meta.json'), 'utf8'), before);
  const status = JSON.parse(await fs.readFile(path.join(out, 'status.json'), 'utf8'));
  assert.equal(status.lastAttempt.ok, false);
  assert.match(status.lastAttempt.error, /quote coverage/);
  assert.equal(status.lastSuccess.snapshotId, r.meta.snapshotId);
  const hist = JSON.parse(await fs.readFile(path.join(out, 'history.json'), 'utf8'));
  assert.deepEqual(hist.runs.map(x => x.ok), [true, false, false]);
});

test('sanity check rejects a shrunken universe', () => {
  const prev = { counts: { includedSecurities: 3400 } };
  assert.match(sanityCheck({ counts: { includedSecurities: 2000, quoteCoverage: 0.99, secFetchFailureRate: 0 } }, prev), /shrank/);
  assert.equal(sanityCheck({ counts: { includedSecurities: 3350, quoteCoverage: 0.99, secFetchFailureRate: 0 } }, prev), null);
});

test('status transitions between successful snapshots are recorded', async () => {
  const dir = await fixtureDir();
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'netnet-tr-'));
  const lenient = { minIncluded: 1, minIncludedVsPrevious: 0, minQuoteCoverage: 0, maxSecFailureRate: 1 };
  const r1 = await runScan({ src: await fixtureSources(dir), cacheDir: path.join(dir, 'c1'), now: new Date('2026-12-03T22:40:00Z'), log: () => {} });
  await publish(out, r1, { limits: lenient });
  await fs.writeFile(path.join(dir, 'companyfacts', '1.json'), JSON.stringify(domestic({ niFY: -1e6, ni9: -1e6, ni9p: 0 })));
  const r2 = await runScan({ src: await fixtureSources(dir), cacheDir: path.join(dir, 'c2'), now: new Date('2026-12-04T22:40:00Z'), log: () => {} });
  const p = await publish(out, r2, { limits: lenient });
  assert.deepEqual(p.transitions.find(t => t.symbol === 'AAAA'), { symbol: 'AAAA', from: 'PROVISIONAL', to: 'FAIL' });
});
