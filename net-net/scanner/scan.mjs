#!/usr/bin/env node
// Full-universe Nasdaq Net-Net scan. Usage:
//   node net-net/scanner/scan.mjs --out <data-dir> [--cache .cache/netnet] [--mode full|quotes] [--skip-if-no-session] [--fixtures <dir>]
// Writes a versioned snapshot via store.publish(). On any failure the previous snapshot stays in place and the failure is recorded.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseNasdaqListed, buildUniverse, secTickerMap } from '../lib/universe.js';
import { extractFundamentals } from '../lib/xbrl.js';
import { evaluateIssuer } from '../lib/evaluate.js';
import { CAP_LIMIT, AGG_CAP_FAIL_MARGIN, STATUS, S, CONDITIONS, isNum } from '../lib/rules.js';
import { nyDate, isTradingDay, previousTradingDay, addDays, zonedParts } from '../lib/calendar.js';
import { publish, recordFailure, recordSkip, toCSV } from './store.mjs';
import { failures as httpFailures, settleMap } from './http.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCANNER_VERSION = '1.0.0';

export async function loadLocalConfig() {
  const ads = JSON.parse(await fs.readFile(path.join(ROOT, 'config', 'ads-ratios.json'), 'utf8')).ratios || {};
  const reviews = {};
  const dir = path.join(ROOT, 'reviews');
  for (const f of await fs.readdir(dir).catch(() => [])) {
    if (!f.endsWith('.json')) continue;
    const r = JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'));
    reviews[r.cik ? `CIK${r.cik}` : `SYM:${r.symbol}`] = r;
  }
  return { adsRatios: ads, reviews };
}

export async function runScan({ src, cacheDir, mode = 'full', now = new Date(), adsRatios = {}, reviews = {}, log = console.log }) {
  const t0 = Date.now();
  const scanDate = nyDate(now);
  httpFailures.length = 0;

  // 1. Universe (authoritative listing directory) and SEC issuer mapping.
  const listed = await src.nasdaqListed();
  const parsed = parseNasdaqListed(listed.text);
  const sec = await src.secTickers();
  const uni = buildUniverse(parsed, secTickerMap(sec.json));
  log(`directory rows ${uni.log.length}, included ${uni.included.length}, issuers ${uni.issuers.length}, duplicates ${uni.duplicates.length}`);

  // 2. Quotes (aggregators): Yahoo batch, chart fallback, Nasdaq.com screener as second market-cap source.
  const syms = uni.included.map(x => x.symbol);
  const yq = await src.yahooQuotes(syms);
  const quotes = { ...yq.quotes };
  const missing = syms.filter(s => !isNum(quotes[s]?.price));
  const fb = await settleMap(missing.slice(0, 600), s => src.yahooChartPrice(s), 3);
  missing.slice(0, 600).forEach((s, i) => { if (fb[i].ok && fb[i].value) quotes[s] = fb[i].value; });
  let screener = null;
  try { screener = await src.nasdaqScreener(); } catch (e) { log(`nasdaq screener unavailable: ${e.message}`); }
  for (const s of syms) {
    const alt = screener?.rows?.[s];
    if (!alt) continue;
    if (!quotes[s]) quotes[s] = { price: alt.price, time: null, marketCap: null, trailingPE: null, eps: null, source: 'nasdaq_screener' };
    quotes[s].marketCapAlt = alt.marketCap;
    if (!isNum(quotes[s].price) && isNum(alt.price)) { quotes[s].price = alt.price; quotes[s].source = 'nasdaq_screener'; }
  }
  const quoteTimes = Object.values(quotes).map(q => q.time).filter(Boolean).sort();
  const quoteSession = quoteTimes.length ? zonedParts(new Date(quoteTimes.at(-1)), 'America/New_York').date : null;

  // 3. Stage-1 triage on aggregator market cap (failure only, with margin; every source must agree).
  const secById = new Map(uni.included.map(x => [x.symbol, x]));
  const plan = uni.issuers.map(iss => {
    const caps = iss.symbols.flatMap(s => [quotes[s]?.marketCap, quotes[s]?.marketCapAlt]).filter(v => isNum(v) && v > 0);
    const aggFail = caps.length > 0 && Math.min(...caps) > CAP_LIMIT * AGG_CAP_FAIL_MARGIN;
    return { iss, evaluate: !aggFail };
  });
  const evalSet = plan.filter(p => p.evaluate && p.iss.cik);
  log(`evaluation set: ${plan.filter(p => p.evaluate).length} issuers (${evalSet.length} with CIK)`);

  // 4. SEC fundamentals, cached; refetch when a new filing appears in the EDGAR daily index, or when the cache is old.
  let recent = null;
  if (mode === 'full' && src.dailyFilers) {
    const days = []; for (let d = scanDate, i = 0; i < 8; i++, d = addDays(d, -1)) days.push(d);
    try { recent = await src.dailyFilers(days); } catch (e) { log(`daily index unavailable: ${e.message}`); }
  }
  const maxAgeHours = mode === 'quotes' ? 24 * 30 : recent ? 24 * 7 : 20;
  const factsRes = await settleMap(evalSet, p => src.companyFacts(p.iss.cik, cacheDir, { maxAgeHours, mustRefresh: !!recent?.ciks.has(Number(p.iss.cik)) }), 6);
  const fundamentals = new Map();
  let secFailures = 0;
  evalSet.forEach((p, i) => {
    const r = factsRes[i];
    if (!r.ok) { secFailures++; fundamentals.set(p.iss.key, { ok: false, error: r.error, flags: [] }); return; }
    if (r.value.notFound || !r.value.facts) { fundamentals.set(p.iss.key, { ok: false, flags: ['NO_XBRL_COMPANY_FACTS'] }); return; }
    try { fundamentals.set(p.iss.key, { ...extractFundamentals(r.value), retrievedAt: r.value.retrievedAt, cached: !!r.value._cached }); }
    catch (e) { fundamentals.set(p.iss.key, { ok: false, error: `extract: ${e.message}`, flags: ['EXTRACTION_ERROR'] }); }
  });

  // 5. FX (ECB reference rates; Yahoo only for currencies the ECB does not publish).
  const currencies = [...new Set([...fundamentals.values()].filter(f => f.ok && f.currency && f.currency !== 'USD').map(f => f.currency))];
  let ecb = null; try { ecb = await src.ecb(); } catch (e) { log(`ECB unavailable: ${e.message}`); }
  const missingFx = currencies.filter(c => !ecb?.usdPer[c]);
  let yfx = {}; if (missingFx.length) { try { yfx = await src.yahooFx(missingFx); } catch {} }
  const fx = c => ecb?.usdPer[c] ? { rate: ecb.usdPer[c], date: ecb.date, source: 'ECB euro reference rates (cross via EUR)', url: ecb.url }
    : yfx[c] ? { rate: yfx[c], date: scanDate, source: `Yahoo ${c}USD=X (aggregator)` } : null;

  // 6. Evaluate; fetch split history only where it matters (not failed, or market-cap conflict), then re-evaluate.
  const securitiesOf = iss => iss.symbols.map(s => secById.get(s));
  const evalOne = (p, splits) => evaluateIssuer({ issuer: p.iss, securities: securitiesOf(p.iss), quotes, fundamentals: fundamentals.get(p.iss.key),
    fx, adsRatios, splits, review: reviews[p.iss.key] || null, scanDate, evaluate: p.evaluate });
  let results = plan.map(p => evalOne(p, {}));
  const needSplits = plan.filter((p, i) => p.evaluate && fundamentals.get(p.iss.key)?.ok &&
    (results[i].status !== STATUS.FAIL || results[i].blockers.includes('MARKET_CAP_CONFLICT_SEC_VS_AGGREGATOR') || results[i].flags.some(f => f.startsWith('SPLIT_'))));
  const splitSyms = [...new Set(needSplits.flatMap(p => p.iss.symbols))];
  const sr = await settleMap(splitSyms, s => src.yahooSplits(s), 3);
  const splits = {}; splitSyms.forEach((s, i) => { if (sr[i].ok) splits[s] = sr[i].value; });
  const needSet = new Set(needSplits);
  results = plan.map((p, i) => (needSet.has(p) ? evalOne(p, splits) : results[i]));
  log(`split checks: ${splitSyms.length} symbols, ${Object.keys(splits).length} ok`);

  // 7. Rows (per security), details (per issuer), counts.
  const byIssuer = new Map(results.map(r => [r.issuerKey, r]));
  const rows = [], details = {};
  const planBySymbol = new Map(plan.flatMap(p => p.iss.symbols.map(s => [s, p])));
  for (const x of uni.log) {
    if (!x.include) continue;
    const iss = planBySymbol.get(x.symbol).iss;
    const r = byIssuer.get(iss.key);
    const q = quotes[x.symbol] || {};
    const cap = r.marketCap;
    const E = r.earnings?.value;
    rows.push({
      symbol: x.symbol, name: x.name, type: x.type, issuerKey: r.issuerKey, cik: r.cik, classes: r.symbols.length, financialStatus: x.financialStatus,
      price: q.price ?? null, priceTime: q.time ?? null, quoteSource: q.source ?? null,
      capLo: cap.lo, capHi: cap.hi, capBasis: cap.basis, capAggregator: q.marketCap ?? null, capAggregatorAlt: q.marketCapAlt ?? null,
      earnings: E ?? null, pe: isNum(E) && E > 0 && isNum(cap.lo) && cap.lo === cap.hi ? cap.lo / E : null, peQuote: q.trailingPE ?? null,
      fcfLo: r.fcf?.lo ?? null, fcfHi: r.fcf?.hi ?? null, nnwcLo: r.nnwc?.lo ?? null, nnwcHi: r.nnwc?.hi ?? null,
      cond: Object.fromEntries(CONDITIONS.map(k => [k, r.conditions[k]?.state ?? S.NE])),
      status: r.status, reason: r.reason, next: r.nextStep, outstanding: r.outstanding, flagsCount: r.flags.length,
      bsDate: r.bsDate ?? null, fcfStart: r.fcf?.period?.start ?? null, fcfEnd: r.fcf?.period?.end ?? null, earnEnd: r.earnings?.end ?? null,
      latestPeriodEnd: r.latestPeriodEnd ?? null, latestFiled: r.latestFiled ?? null, currency: r.currency ?? null, filerType: r.filerType ?? null
    });
    details[r.issuerKey] ??= { ...r, securities: securitiesOf(iss).map(s => ({ ...s, quote: quotes[s.symbol] || null })),
                               fundamentalsRetrievedAt: fundamentals.get(iss.key)?.retrievedAt ?? null };
  }
  const count = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
  const capPassIssuers = results.filter(r => r.conditions.marketCap?.state === S.PASS);
  const counts = {
    directoryRows: uni.log.length, duplicates: uni.duplicates.length, excludedByReason: count(uni.log.filter(x => !x.include), x => x.reason),
    includedSecurities: uni.included.length, includedIssuers: uni.issuers.length, securitiesByType: count(uni.included, x => x.type),
    issuersWithoutCik: uni.issuers.filter(i => !i.cik).length,
    securitiesWithPrice: rows.filter(r => isNum(r.price)).length, quoteCoverage: rows.filter(r => isNum(r.price)).length / Math.max(1, rows.length),
    issuersMarketCap: count(results, r => r.conditions.marketCap?.state), securitiesMarketCap: count(rows, r => r.cond.marketCap),
    issuersStatus: count(results, r => r.status), securitiesStatus: count(rows, r => r.status),
    smallCapIssuersStatus: count(capPassIssuers, r => r.status),
    evaluatedIssuers: plan.filter(p => p.evaluate).length, secRequested: evalSet.length,
    secOk: [...fundamentals.values()].filter(f => f.ok).length, secFetchFailures: secFailures,
    secFetchFailureRate: evalSet.length ? secFailures / evalSet.length : 0
  };
  const snapshotId = `${scanDate}T${zonedParts(now, 'America/New_York').time.replace(':', '')}ET-${mode}`;
  const meta = {
    schema: 'netnet-snapshot/1', scannerVersion: SCANNER_VERSION, snapshotId, mode, generatedAt: now.toISOString(), scanDate, quoteSession,
    durationSec: Math.round((Date.now() - t0) / 1000), counts,
    sources: {
      listing: { url: listed.url, retrievedAt: listed.retrievedAt, fileCreated: parsed.fileCreated },
      secTickers: { url: sec.url, retrievedAt: sec.retrievedAt },
      quotes: { primary: 'Yahoo Finance v7 quote (aggregator)', retrievedAt: yq.retrievedAt, batchErrors: yq.errors, chartFallbacks: fb.filter(x => x.ok && x.value).length,
                secondary: screener ? { url: screener.url, retrievedAt: screener.retrievedAt, rows: Object.keys(screener.rows).length } : null },
      fundamentals: { source: 'SEC EDGAR XBRL companyfacts', dailyIndex: recent ? { ok: recent.ok, missing: recent.missing } : null },
      fx: ecb ? { source: 'ECB', date: ecb.date, url: ecb.url } : null
    },
    fetchFailures: httpFailures.slice(0, 500),
    limitations: [
      'Aggregator market caps reject only with a 25% margin and never approve.',
      'Foreign private issuers: 6-K interim reports are not machine-read; at most PROVISIONAL.',
      'CONFIRMED requires a primary-source review record matching the current filings.'
    ]
  };
  const csvCols = [
    ['symbol', r => r.symbol], ['name', r => r.name], ['type', r => r.type], ['issuer', r => r.issuerKey], ['status', r => r.status], ['reason', r => r.reason],
    ['price', r => r.price], ['price_time', r => r.priceTime], ['cap_low_usd', r => r.capLo], ['cap_high_usd', r => r.capHi], ['cap_basis', r => r.capBasis],
    ['cap_yahoo', r => r.capAggregator], ['cap_nasdaq', r => r.capAggregatorAlt], ['ttm_earnings_usd', r => r.earnings], ['pe_primary', r => r.pe],
    ['pe_quote', r => r.peQuote], ['fcf_low_usd', r => r.fcfLo], ['fcf_high_usd', r => r.fcfHi], ['nnwc_low_usd', r => r.nnwcLo], ['nnwc_high_usd', r => r.nnwcHi],
    ...CONDITIONS.map(k => [`cond_${k}`, r => r.cond[k]]), ['next_step', r => r.next?.text], ['outstanding', r => r.outstanding?.join(' ')],
    ['bs_date', r => r.bsDate], ['fcf_period_start', r => r.fcfStart], ['fcf_period_end', r => r.fcfEnd], ['earnings_period_end', r => r.earnEnd],
    ['latest_period_end', r => r.latestPeriodEnd], ['currency', r => r.currency], ['cik', r => r.cik]
  ].map(([h, v]) => ({ h, v }));
  const uniCols = ['symbol', 'name', 'include', 'type', 'reason', 'flags', 'cik', 'marketCategory', 'financialStatus']
    .map(h => ({ h, v: r => (Array.isArray(r[h]) ? r[h].join(' ') : r[h]) }));
  return { meta, rows, details, csv: toCSV(csvCols, rows), universeCsv: toCSV(uniCols, uni.log) };
}

// ---- CLI ----
// Markdown table of every non-FAIL row (CONFIRMED, PROVISIONAL, UNRESOLVED), printed to the job log and the run summary
// so a scan can be reviewed without downloading the artifact. Market and SEC data only.
export function candidateSummary({ meta, rows, details = {} }) {
  return candidateTable({ meta, rows }) + '\n\n' + auditTail({ meta, rows, details });
}

// Fail-reason breakdown, earnings-source conflicts (quote P/E vs primary earnings) and fetch failures.
function auditTail({ meta, rows, details }) {
  const reasons = Object.entries(rows.reduce((m, r) => (m[r.reason] = (m[r.reason] || 0) + 1, m), {})).sort((a, z) => z[1] - a[1]);
  // The GDHG pattern: a quote P/E that would pass (0 < P/E < 10) while primary earnings to ordinary are not positive.
  const conflicts = rows.filter(r => (details[r.issuerKey]?.flags || []).includes('CONFLICT_QUOTE_PE_POSITIVE_PRIMARY_EARNINGS_NONPOSITIVE')
      && isNum(r.peQuote) && r.peQuote < 10 && isNum(r.capLo) && r.capLo <= 250e6)
    .map(r => `${r.symbol} ${r.status}/${r.reason} quotePE ${r.peQuote ?? '?'} E ${r.earnings == null ? '?' : (r.earnings / 1e6).toFixed(1) + 'm'}`);
  return [`Reasons (securities): ${reasons.map(([k, v]) => `${k} ${v}`).join(' · ')}`,
    `Quote P/E in 0–10 but primary earnings ≤ 0 (cap ≤ 250m, ${conflicts.length}): ${conflicts.join(' | ') || 'none'}`,
    `Fetch failures: ${(meta.fetchFailures || []).map(f => `${f.label}: ${f.error}`).join(' | ') || 'none'}`].join('\n\n');
}

function candidateTable({ meta, rows }) {
  const m = (v) => (v == null ? '?' : `${(v / 1e6).toFixed(1)}m`);
  const b = (lo, hi) => (lo == null && hi == null ? '?' : lo === hi ? m(lo) : `${m(lo)}…${m(hi)}`);
  const order = { CONFIRMED: 0, PROVISIONAL: 1, UNRESOLVED: 2 };
  const list = rows.filter(r => r.status in order).sort((a, z) => order[a.status] - order[z.status] || a.symbol.localeCompare(z.symbol));
  const c = meta.counts || {};
  const head = [`### Net-net scan ${meta.snapshotId}${meta.fixture ? ' (SYNTHETIC FIXTURE)' : ''}`,
    `Securities ${c.includedSecurities} · issuers ${c.includedIssuers} · status (issuers) ${JSON.stringify(c.issuersStatus)} · SEC ok ${c.secOk}/${c.secRequested} · fetch failures ${(meta.fetchFailures || []).length}`, '',
    '| symbol | status | reason | cap | E (TTM) | NNWC | FCF | conditions | next |', '|---|---|---|---|---|---|---|---|---|'];
  const cond = (r) => Object.entries(r.cond || {}).map(([k, v]) => `${k}:${v}`).join(' ');
  return head.concat(list.map(r => `| ${r.symbol} | ${r.status} | ${r.reason} | ${b(r.capLo, r.capHi)} (${r.capBasis ?? '-'}) | ${m(r.earnings)} | ${b(r.nnwcLo, r.nnwcHi)} | ${b(r.fcfLo, r.fcfHi)} | ${cond(r)} | ${r.next?.code ?? ''}${r.outstanding?.length ? ' · ' + r.outstanding.join(',') : ''} |`)).join('\n');
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] == null ? true : all[i + 1]]] : a), []));
  const out = path.resolve(args.out || 'netnet-data');
  const cacheDir = path.resolve(args.cache || '.cache/netnet');
  const mode = args.mode || 'full';
  await fs.mkdir(out, { recursive: true });
  const today = nyDate();
  if (args['skip-if-no-session'] && !isTradingDay(today)) {
    await recordSkip(out, `no regular Nasdaq session on ${today} (America/New_York); previous trading day ${previousTradingDay(today)}`);
    console.log(`skipped: ${today} is not a trading day`);
    return;
  }
  try {
    const src = args.fixtures ? await (await import('./fixture-sources.mjs')).fixtureSources(path.resolve(args.fixtures)) : await import('./sources.mjs').then(m => ({
      nasdaqListed: m.fetchNasdaqListed, secTickers: m.fetchSecTickers, yahooQuotes: m.fetchYahooQuotes, yahooChartPrice: m.fetchYahooChartPrice,
      nasdaqScreener: m.fetchNasdaqScreener, companyFacts: m.fetchCompanyFacts, dailyFilers: m.fetchDailyFilers, ecb: m.fetchEcb, yahooFx: m.fetchYahooFx,
      yahooSplits: m.fetchYahooSplits }));
    const cfg = await loadLocalConfig();
    const result = await runScan({ src, cacheDir, mode, ...cfg });
    // Fixture runs are labelled as synthetic everywhere they are shown and use relaxed size checks.
    if (args.fixtures) result.meta.fixture = true;
    const limits = args.fixtures ? { minIncluded: 1, minIncludedVsPrevious: 0, minQuoteCoverage: 0, maxSecFailureRate: 1 } : undefined;
    const p = await publish(out, result, { limits });
    console.log(JSON.stringify({ published: p.published, reason: p.reason ?? null, snapshotId: result.meta.snapshotId, counts: result.meta.counts }, null, 1));
    const summary = candidateSummary(result);
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
    if (!p.published) process.exitCode = 2;
  } catch (e) {
    console.error('scan failed:', e.message);
    await recordFailure(out, e, { meta: { mode } });
    process.exitCode = 1;
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
