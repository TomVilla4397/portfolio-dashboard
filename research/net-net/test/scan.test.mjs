// Synthetic tests: no network, no real company data. Run: node --test research/net-net/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runScan, quoteFrom } from '../scan.mjs';
import { classify, entryCeiling, recheck, quoteStatus, failsWithoutPrice, RULES } from '../lib/rules.js';
import { classifySecurity, secExclusion, VENUES } from '../lib/universe.js';
import { priceInputs } from '../lib/issuer.js';
import { writeOutputs } from '../lib/output.js';
import { ISSUERS, ETF_LINE, facts } from './fixtures/synthetic.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(fs.readFileSync(path.join(here, '..', 'schema', 'scan-output.schema.json'), 'utf8'));
const ASOF = '2026-12-07';
const OPEN = Date.UTC(2026, 11, 7, 14, 30) / 1000, CLOSE = Date.UTC(2026, 11, 7, 21) / 1000;

// Fake source: the same interface as sources.mjs, backed by the synthetic fixtures.
function fakeSources({ discoverPrices = false, splits = {}, calls = [] } = {}) {
  const nasdaq = ['Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares'];
  const other = ['ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol'];
  for (const [t, [, code, name]] of Object.entries(ISSUERS)) {
    if (code === 'Q') nasdaq.push(`${t}|${name}|S|N|N|100|N|N`);
    else other.push(`${t}|${name}|${code}|${t}|N|100|N|${t}`);
  }
  nasdaq.push(ETF_LINE, 'File Creation Time: 1207202607:00|||||||');
  other.push('File Creation Time: 1207202607:00|||||||');
  const tickers = { fields: ['cik', 'name', 'ticker', 'exchange'], data: Object.entries(ISSUERS).filter(([, r]) => r[0]).map(([t, r]) => [r[0], r[2], t, 'x']) };
  const byCik = Object.fromEntries(Object.entries(ISSUERS).filter(([, r]) => r[0]).map(([t, r]) => [r[0], { t, r }]));
  return {
    async directories() { return { nasdaq: { text: nasdaq.join('\n'), url: 'synthetic:nasdaqlisted' }, other: { text: other.join('\n'), url: 'synthetic:otherlisted' } }; },
    async tickerMap() { return { json: tickers, source: 'synthetic' }; },
    async fx(date) { return { date, source: 'synthetic', usdPer: c => (c === 'USD' ? 1 : null) }; },
    async bulk(ex) {
      const code = { nasdaq: 'Q', nyse: 'N', amex: 'A' }[ex];
      return Object.fromEntries(Object.entries(ISSUERS).filter(([, r]) => r[1] === code).map(([t, r]) => [t, { price: r[3], capUSD: r[4], volume: 1e5 }]));
    },
    async submissions(cik) { const { r } = byCik[cik]; return r[8] || { sic: '7370', name: r[2].toUpperCase(), entityType: 'operating' }; },
    async companyfacts(cik, { full = false } = {}) { calls.push(`${full ? 'full' : 'cf'}:${byCik[cik].t}`); return byCik[cik].r[7]; },
    async chart(sym) {
      calls.push(`chart:${sym}`);
      const r = ISSUERS[sym];
      const px = discoverPrices ? r[6] : r[5];
      return { symbol: sym, url: `synthetic:chart/${sym}`, t: [OPEN], c: [r[5]], v: [1e5], splits: splits[sym] || [],
        meta: { currency: 'USD', exchangeName: 'NMS', regularMarketPrice: px, regularMarketTime: CLOSE - 60, currentTradingPeriod: { regular: { start: OPEN, end: CLOSE } } } };
    }
  };
}

const snapshot = (o = {}) => runScan({ src: fakeSources(o), mode: 'snapshot', asOf: ASOF, ...o.run });
const byTicker = (rows, t) => rows.find(r => r.ticker === t);

test('rules are the agreed screen, strict at every boundary', () => {
  assert.deepEqual({ ...RULES }, { capMaxUSD: 200e6, peMax: 10 });
  const v = (cap, fcf, e) => classify({ cap: { lo: cap, hi: cap, verified: true }, fcf: { lo: fcf, hi: fcf, verified: true, periodOk: true }, earnings: { value: e, verified: true } }).status;
  assert.equal(v(150e6, 160e6, 20e6), 'match');
  assert.equal(v(200e6, 300e6, 40e6), 'fail', 'cap = $200M fails (strictly below)');
  assert.equal(v(199.99e6, 300e6, 40e6), 'match');
  assert.equal(v(100e6, 100e6, 20e6), 'fail', 'FCF = cap fails (strictly above)');
  assert.equal(v(100e6, 100.01e6, 20e6), 'match');
  assert.equal(v(100e6, 200e6, 10e6), 'fail', 'P/E = 10 fails (strictly below)');
  assert.equal(v(100e6, 200e6, 0), 'fail', 'zero earnings fail (P/E must be positive)');
  assert.equal(v(100e6, 200e6, -5e6), 'fail', 'negative earnings fail');
});

test('missing or unverified inputs are held, never zero-filled', () => {
  const r = classify({ cap: { lo: 50e6, hi: 50e6, verified: true }, fcf: { lo: null, hi: 60e6, verified: false, periodOk: true }, earnings: { value: 10e6, verified: true }, missing: ['cash capex for the 12-month period (not tagged)'] });
  assert.equal(r.status, 'held');
  assert.ok(r.open.some(o => /capex/.test(o)));
  assert.equal(classify({ cap: { lo: 0, hi: Infinity, verified: false }, fcf: { lo: 60e6, hi: 60e6, verified: true, periodOk: true }, earnings: { value: 10e6, verified: true } }).status, 'held', 'no price → held');
  assert.equal(failsWithoutPrice({ fcf: { lo: 1, hi: 1, verified: true, periodOk: true }, earnings: { value: -1, verified: true } }), true);
});

test('security classification excludes funds, ETFs and non-ordinary lines', () => {
  assert.equal(classifySecurity({ symbol: 'X', name: 'Example Index ETF', etf: 'Y' }).reason, 'ETF');
  assert.equal(classifySecurity({ symbol: 'X', name: 'Example Closed-End Fund Inc. Common Stock' }).reason, 'FUND_OR_TRUST_NAME');
  assert.equal(classifySecurity({ symbol: 'XW', name: 'Example Corp. - Warrants' }).reason, 'WARRANT');
  assert.equal(classifySecurity({ symbol: 'X', name: 'Example Corp. - Common Stock' }).type, 'common');
  assert.equal(classifySecurity({ symbol: 'X', name: 'Example plc - American Depositary Shares' }).type, 'ads');
  assert.match(secExclusion({ sic: '6726', name: 'X' }), /investment fund/);
  assert.match(secExclusion({ sic: '6770', name: 'X' }), /blank-check/);
  assert.equal(secExclusion({ sic: '7370', name: 'X' }), null);
});

test('snapshot scan: matches, fails, held, missing issuers and exclusions land in the right place', async () => {
  const calls = [];
  const res = await snapshot({ calls });
  assert.deepEqual(res.matches.map(x => x.ticker).sort(), ['LENDR', 'PASS', 'SETTL'], 'the four rules are unchanged: LENDR passes on reported figures and is flagged as a lender');
  const H = t => byTicker(res.held, t);
  assert.equal(H('NOCIK').category, 'missing issuer');
  assert.equal(H('NOXBR').category, 'missing issuer');
  assert.match(H('NOXBR').open.join(), /no XBRL/);
  assert.match(H('NOCPX').open.join(), /capex/);
  assert.match(H('STALE').open.join(), /current filings/);
  assert.match(H('ADSX').open.join(), /ADS ratio/);
  assert.match(H('CONFL').open.join(), /share count conflict/);
  for (const t of ['PEHI', 'FCFLO', 'LOSS', 'REENT', 'BIGCO', 'FUNDX']) {
    assert.ok(!byTicker(res.matches, t) && !byTicker(res.held, t), `${t} is neither a match nor held`);
  }
  assert.ok(calls.includes('chart:LOSS'), 'a four-rule fail is still priced when a test of the interesting tier could pass (positive FCF)');
  assert.ok(!calls.includes('cf:BIGCO'), 'provider cap far above $200M fails before any SEC request');
  const full = calls.filter(c => c.startsWith('full:')).map(c => c.slice(5));
  for (const t of ['LENDR', 'PASS', 'SETTL']) assert.ok(full.includes(t), `one-off pass runs for match ${t}`);
  for (const r of res.results.filter(x => x.interesting && x.interesting.status !== 'No')) assert.ok(full.includes(r.ticker), `one-off pass runs for interesting candidate ${r.ticker}`);
  assert.ok(!full.includes('LOSS') && !full.includes('NCAVX'), 'no one-off pass where the interesting tier is already out');

  const nas = res.coverage.find(c => c.mic === 'XNAS');
  assert.equal(nas.screened, true);
  assert.equal(nas.nonOrdinary, 1, 'the ETF line is counted, not dropped');
  assert.equal(nas.capAbove, 1);
  assert.equal(nas.missingIssuer, 1);
  const nyse = res.coverage.find(c => c.mic === 'XNYS');
  assert.equal(nyse.excluded, 1);
  assert.equal(nyse.missingIssuer, 1);
  assert.equal(nyse.fail, 1);
  const eu = res.coverage.filter(c => c.region === 'Europe');
  assert.ok(eu.length >= 20 && eu.every(c => !c.screened && /not screened/.test(c.reason)), 'every European venue is listed as not screened, with a reason');
  assert.ok(res.coverage.find(c => c.mic === 'XLON-AIM') && res.coverage.find(c => c.mic === 'FNSE'), 'growth segments are separate rows');
  assert.equal(res.coverage.length, VENUES.length);
});

test('match carries the arithmetic, filing links and an NNWC second pass', async () => {
  const { matches } = await snapshot();
  const p = byTicker(matches, 'PASS');
  assert.equal(p.capUSD, 50e6);
  assert.equal(p.fcfUSD, 60e6);
  assert.equal(p.earningsUSD, 10e6);
  assert.equal(p.pe, 5);
  assert.match(p.arithmetic.ocf, /FY 61\.000M \+ YTD 45\.750M − prior-year YTD 45\.750M = 61\.000M/);
  assert.match(p.arithmetic.cap, /10,000,000 shares .* × 5 USD = 50\.000M/);
  assert.match(p.arithmetic.rule3, /FCF 60\.000M > market cap 50\.000M/);
  assert.match(p.arithmetic.rule4, /P\/E = 50\.000M \/ 10\.000M = 5\.00/);
  assert.ok(p.evidence.ocf.parts.every(x => /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/9001\/\d{18}\/[\d-]+-index\.htm$/.test(x.url)));
  assert.equal(p.nnwcSecondPass.bsDate, '2026-09-30');
  assert.ok(Number.isFinite(p.nnwcSecondPass.loUSD));
});

test('one-off cash-flow drivers are shown without changing the filter', async () => {
  const { matches } = await snapshot();
  const s = byTicker(matches, 'SETTL');
  assert.ok(s, 'still a match: one-offs never change the screen');
  assert.equal(s.fcfUSD, 40e6);
  const proceeds = s.oneOffs.items.find(o => o.concept === 'us-gaap:ProceedsFromLegalSettlements');
  const lit = s.oneOffs.items.find(o => o.concept === 'us-gaap:LitigationSettlementInterest');
  assert.equal(proceeds.valueUSD, 39.2e6);
  assert.equal(lit.valueUSD, 39.238e6);
  assert.equal(lit.period, '2026-01-01..2026-09-30', 'longest period inside the TTM window');
  assert.equal(lit.partial, true);
  assert.match(lit.filing.url, /0000000001-26-000003-index\.htm$/);
  assert.deepEqual(lit.alsoReportedIn.map(r => [r.accn, r.period]), [['0000000001-26-000002', '2026-04-01..2026-06-30']], 'the quarter it was first reported');
  assert.ok(Math.abs(s.oneOffs.fcfLessOneOffsUSD - 0.8e6) < 1);
  assert.match(s.oneOffs.note, /screen uses reported FCF unchanged/);
  assert.equal(byTicker(matches, 'PASS').oneOffs.items.length, 0);
});

test('entry ceilings let a name enter or re-enter after a price move', async () => {
  const snap = await snapshot();
  const e = byTicker(snap.entries, 'REENT');
  assert.equal(e.status, 'fail');
  assert.equal(e.binding, 'FCF > market cap');
  assert.equal(e.ceilingPrice, 6, 'FCF 60M / 10M shares');
  assert.equal(entryCeiling({ shares: 10e6, fcfUSD: 500e6, earningsUSD: 50e6 }).binding, 'market cap < $200M');
  assert.equal(entryCeiling({ shares: 10e6, fcfUSD: 500e6, earningsUSD: 5e6 }).binding, 'P/E < 10');
  assert.equal(entryCeiling({ shares: 10e6, fcfUSD: 60e6, earningsUSD: -1 }), null);

  const disc = await runScan({ src: fakeSources({ discoverPrices: true }), mode: 'discover', now: new Date((CLOSE + 600) * 1000) });
  assert.equal(disc.meta.mode, 'discover');
  assert.equal(disc.meta.priceDate, ASOF);
  const r = byTicker(disc.matches, 'REENT');
  assert.ok(r, 'REENT re-enters at 5 < ceiling 6');
  assert.equal(r.price, 5);
  assert.match(r.priceBasis, /regularMarketTime/);
  assert.equal(byTicker(disc.matches, 'PASS').price, 5.1);
});

test('recheck flags a verified price that takes a match outside the screen', () => {
  const c = { shares: 10e6, earningsUSD: 10e6, fcfUSD: 60e6, fx: {} };
  assert.equal(recheck(c, { price: 5, currency: 'USD' }).inScreen, true);
  const out = recheck(c, { price: 6.5, currency: 'USD' });
  assert.equal(out.inScreen, false);
  assert.deepEqual(out.outside, ['trailing FCF ≤ market cap']);
  assert.equal(recheck(c, { price: 5, currency: 'EUR' }).ok, false, 'no dated FX rate → not rechecked');
});

test('split after the share-count date and provider conflicts are held', async () => {
  const res = await snapshot({ splits: { PASS: [{ date: Date.UTC(2026, 10, 20) / 1000, numerator: 1, denominator: 10, splitRatio: '1:10' }] } });
  assert.ok(!byTicker(res.matches, 'PASS'));
  assert.match(byTicker(res.held, 'PASS').open.join(), /predates a split/);
  const F = { shares: { value: 10e6, asOf: '2026-11-01' }, sharesFresh: true };
  assert.equal(priceInputs(F, { price: 5, currency: 'USD' }, { providerCapUSD: 52e6 }).cap.verified, true, 'within 15%');
  assert.equal(priceInputs(F, { price: 5, currency: 'USD' }, { providerCapUSD: 80e6 }).cap.verified, false);
});

test('quote labels: live, delayed, stale, closed, carried, unavailable', () => {
  const session = { start: OPEN, end: CLOSE };
  const q = (time, extra = {}) => ({ price: 5, time, session, ...extra });
  assert.equal(quoteStatus(q(OPEN + 3600), OPEN + 3700).code, 'live');
  assert.equal(quoteStatus(q(OPEN + 3600), OPEN + 3600 + 1200).code, 'delayed');
  assert.equal(quoteStatus(q(OPEN + 60), OPEN + 60 + 4000).code, 'stale');
  assert.equal(quoteStatus(q(OPEN - 86400), OPEN + 60).code, 'stale');
  assert.equal(quoteStatus(q(CLOSE - 60), CLOSE + 3600).code, 'closed');
  assert.equal(quoteStatus(q(CLOSE - 60, { carriedFrom: 'x' }), CLOSE + 60).code, 'carried');
  assert.equal(quoteStatus(null).code, 'unavailable');
  assert.equal(quoteFrom({ error: 'no data' }, 'snapshot', ASOF), null);
});

test('zero matches is reported as zero, not a fallback list', async () => {
  const src = fakeSources();
  const res = await runScan({ src: { ...src, chart: async sym => ({ ...(await src.chart(sym)), c: [50] }) }, mode: 'snapshot', asOf: ASOF });
  assert.equal(res.matches.length, 0);
  assert.equal(res.meta.counts.matches, 0);
});

// Minimal JSON Schema subset validator (type, const, enum, required, properties, items, $ref, bounds, pattern, minItems).
function validate(s, v, root = s, at = '$') {
  if (s.$ref) return validate(s.$ref.split('/').slice(1).reduce((o, k) => o[k], root), v, root, at);
  const errs = [];
  const typeOf = x => (x === null ? 'null' : Array.isArray(x) ? 'array' : Number.isInteger(x) ? 'integer' : typeof x);
  if (s.type) { const ts = [].concat(s.type), t = typeOf(v); if (!ts.includes(t) && !(t === 'integer' && ts.includes('number'))) return [`${at}: ${t} not ${ts}`]; }
  if ('const' in s && v !== s.const) errs.push(`${at}: ≠ const`);
  if (s.enum && !s.enum.includes(v)) errs.push(`${at}: not in enum`);
  if (typeof v === 'number') {
    if ('exclusiveMinimum' in s && !(v > s.exclusiveMinimum)) errs.push(`${at}: ≤ ${s.exclusiveMinimum}`);
    if ('exclusiveMaximum' in s && !(v < s.exclusiveMaximum)) errs.push(`${at}: ≥ ${s.exclusiveMaximum}`);
  }
  if (typeof v === 'string' && s.pattern && !new RegExp(s.pattern).test(v)) errs.push(`${at}: pattern`);
  if (Array.isArray(v)) { if (s.minItems && v.length < s.minItems) errs.push(`${at}: minItems`); if (s.items) v.forEach((x, i) => errs.push(...validate(s.items, x, root, `${at}[${i}]`))); }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of s.required || []) if (!(k in v)) errs.push(`${at}: missing ${k}`);
    for (const [k, ps] of Object.entries(s.properties || {})) if (k in v) errs.push(...validate(ps, v[k], root, `${at}.${k}`));
    if (s.additionalProperties && typeof s.additionalProperties === 'object') for (const k of Object.keys(v)) if (!(k in (s.properties || {}))) errs.push(...validate(s.additionalProperties, v[k], root, `${at}.${k}`));
  }
  return errs;
}

test('outputs conform to the schema and contain derived results only', async () => {
  const res = await snapshot();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nn-out-'));
  writeOutputs(dir, res);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['classic.csv', 'coverage.csv', 'entries.csv', 'held.csv', 'interesting.csv', 'matches.csv', 'matches.json', 'results.csv', 'run.json', 'scan.json']);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'matches.json'), 'utf8'));
  assert.deepEqual(validate(schema, doc), []);
  for (const h of res.held) assert.deepEqual(validate(schema.$defs.heldRow, h, schema), [], h.ticker);
  for (const c of res.coverage) assert.deepEqual(validate(schema.$defs.coverageRow, c, schema), [], c.mic);
  for (const e of res.entries) assert.deepEqual(validate(schema.$defs.entryRow, e, schema), [], e.ticker);
  const held = fs.readFileSync(path.join(dir, 'held.csv'), 'utf8');
  assert.match(held.split('\n')[0], /category/);
  const all = fs.readdirSync(dir).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  assert.ok(!/regularMarketPrice|"units"|"facts"/.test(all), 'no raw provider payloads in outputs');
  assert.ok(validate(schema, { ...doc, matches: [{ ...doc.matches[0], pe: 10 }] }).length > 0, 'schema rejects P/E = 10');
  fs.rmSync(dir, { recursive: true });
});

test('fixtures self-check: TTM split adds up', () => {
  const f = facts({ ocf: 12, ni: 4, shares: 1 });
  const [fy, ytd, pytd] = f.facts['us-gaap'].NetCashProvidedByUsedInOperatingActivities.units.USD.map(x => x.val);
  assert.equal(fy + ytd - pytd, 12);
});

test('research rows: classic Net-Net the FCF screen misses, lender flag, Israel coverage', async () => {
  const res = await snapshot();
  const n = byTicker(res.results, 'NCAVX');
  assert.equal(n.screen, 'fail');
  assert.equal(n.classic.status, 'Confirmed', 'cap 50M ≤ ⅔ × NCAV 180M');
  assert.equal(n.ncavLoUSD, 180e6);
  assert.equal(n.bs.cash, 150e6); assert.equal(n.bs.liabilities, 20e6); assert.ok(n.shares > 0 && n.sharesAsOf, 'balance-sheet items and share count travel with the row');
  assert.equal(n.rules.r3, 'Failed');
  const l = byTicker(res.results, 'LENDR');
  assert.equal(l.screen, 'match');
  assert.match(l.lender, /SIC 6153/);
  assert.equal(l.lenderFcfUSD, -600e6);
  assert.equal(l.classic.status, 'Unresolved');
  assert.equal(byTicker(res.results, 'PASS').list, 'confirmed');
  assert.equal(byTicker(res.results, 'NOCIK').list, 'unresolved', 'missing issuers are listed, not dropped');
  const il = res.coverage.filter(c => c.region === 'Israel');
  assert.ok(il.length >= 1 && il.every(c => !c.screened && c.reason), 'TASE is listed as not screened, with a reason');
  assert.ok(byTicker(res.matches, 'LENDR').research.lender, 'the match carries its research row');
  const pe = byTicker(res.results, 'PEHI');
  assert.equal(pe.rules.r4, 'Failed'); assert.equal(pe.interesting.status, 'Yes'); assert.equal(pe.list, 'interesting', 'P/E 12.5 fails rule 4 but FCF and NCAV pass the tier');
  for (const t of ['NOCPX', 'STALE']) assert.equal(byTicker(res.results, t).interesting.status, 'Unresolved', `${t}: unverified inputs never make a Yes`);
  assert.equal(byTicker(res.results, 'LOSS').interesting.status, 'No');
});
