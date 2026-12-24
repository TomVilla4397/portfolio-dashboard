#!/usr/bin/env node
// Net-Net research scanner (portable). Screens U.S. primary listings against the four agreed rules and writes:
//   matches.json / matches.csv   names passing every rule on verified inputs (+ NNWC second pass, one-off drivers, arithmetic, filing links)
//   held.csv                     names not decided: missing issuer (no SEC filer / no XBRL / no price) or missing/unverified inputs
//   coverage.csv                 every venue in the registry (screened or not, with the reason) and per-venue counts
//   entries.csv                  discovery universe: names with verified fundamentals and their entry-price ceiling
//   run.json                     run metadata (sources, dates, counts); schema: schema/scan-output.schema.json
// Modes:
//   --mode snapshot --asof YYYY-MM-DD   prices = completed regular-session close on that date
//   --mode discover                     prices = latest regular-session price now (market-wide; names can enter or re-enter after a move)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VENUES, venueByCode, parseDirectory, classifySecurity, tickerMap, normTicker, secExclusion } from './lib/universe.js';
import { classify, failsWithoutPrice, entryCeiling, RULES } from './lib/rules.js';
import { fundamentals, priceInputs, nnwc, oneOffs } from './lib/issuer.js';
import { nnwcBounds } from './lib/xbrl.js';
import { ruleStatus, lenderFlag, lenderFcf, normalized, dilution, liquidity, classic, listFor, interesting, usdPerQuoteUnit, ASSUMPTIONS } from './lib/research.js';
import { isNum, nyDate, m, days, MAX_PRICE_AGE_DAYS } from './lib/util.js';
import { createSources } from './sources.mjs';
import { writeOutputs } from './lib/output.js';

const PROVIDER_FAIL_MARGIN = 1.25;   // a provider-only cap must exceed $250M before rule 2 fails without SEC data

export async function runScan({ src, mode = 'snapshot', asOf, cikMapFile = null, bulkFiles = {}, adsRatios = {}, now = new Date(), log = () => {} }) {
  const priceDate = mode === 'snapshot' ? asOf : nyDate(now.getTime() / 1000);
  const dirs = await src.directories(priceDate);
  const lines = [...parseDirectory(dirs.nasdaq.text, 'nasdaq'), ...parseDirectory(dirs.other.text, 'other')];
  const tmap = tickerMap((await src.tickerMap(cikMapFile)).json);
  const fx = await src.fx(priceDate);
  const bulk = {};
  for (const ex of ['nasdaq', 'nyse', 'amex']) { try { Object.assign(bulk, await src.bulk(ex, priceDate, bulkFiles[ex])); } catch (e) { log(`bulk ${ex} failed: ${e.message}`); } }

  // ---- 1. Directory lines → securities → issuers (duplicate listings of one issuer collapse to one row) ----
  const venueCount = {}, issuers = new Map(), missingIssuers = [];
  const vc = id => (venueCount[id] ||= { lines: 0, nonOrdinary: 0, ordinary: 0, capAbove: 0, excluded: 0, missingIssuer: 0, fail: 0, held: 0, match: 0 });
  for (const l of lines) {
    const v = venueByCode(l.code);
    if (!v) continue;
    const c = vc(v.id); c.lines++;
    const k = classifySecurity(l);
    if (!k.include) { c.nonOrdinary++; continue; }
    c.ordinary++;
    const map = tmap.get(normTicker(l.symbol));
    const key = map ? `CIK${map.cik}` : `SYM:${l.symbol}`;
    if (!issuers.has(key)) issuers.set(key, { key, cik: map?.cik ?? null, venue: v, symbols: [], types: {} });
    const I = issuers.get(key);
    I.symbols.push(l.symbol); I.types[l.symbol] = k.type; I.names ||= l.name;
  }

  // ---- 2. Prefilter on bulk provider cap; SEC record; fundamentals ----
  // Warm the on-disk cache first: 4 workers with the sources' own pause stay below SEC's 10 requests per second.
  const tooBig = I => Math.max(0, ...I.symbols.map(x => bulk[x]?.capUSD || 0)) > RULES.capMaxUSD * PROVIDER_FAIL_MARGIN;
  if (src.warm) {
    const queue = [...issuers.values()].filter(I => I.cik && !tooBig(I)); let n = 0; const all = queue.length;
    await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) { await src.warm(queue.shift().cik).catch(() => null); if (++n % 250 === 0) log(`SEC records ${n}/${all}`); } }));
  }
  const rows = [];
  let i = 0;
  for (const I of issuers.values()) {
    if (++i % 250 === 0) log(`issuers ${i}/${issuers.size}`);
    const c = vc(I.venue.id);
    const b = I.symbols.map(s => ({ s, ...(bulk[s] || {}) }));
    const best = b.filter(x => isNum(x.price)).sort((x, y) => (y.volume || 0) * (y.price || 0) - (x.volume || 0) * (x.price || 0))[0] || { s: I.symbols[0] };
    const sym = best.s, providerCap = Math.max(0, ...b.map(x => x.capUSD || 0)) || null;
    // Provider share count implied by its own cap and price (compared with the SEC count at the verified price, so a price move is not a conflict).
    const providerShares = isNum(best.capUSD) && isNum(best.price) ? best.capUSD / best.price : null;
    const base = { ticker: sym, allClasses: I.symbols.join('/'), venue: I.venue.name, mic: I.venue.id, cik: I.cik, company: I.names };
    if (providerCap && providerCap > RULES.capMaxUSD * PROVIDER_FAIL_MARGIN) { c.capAbove++; continue; }
    if (!I.cik) { c.missingIssuer++; missingIssuers.push({ ...base, category: 'missing issuer', open: ['SEC filer mapping for the ticker'] }); continue; }
    const subs = await src.submissions(I.cik).catch(() => null);
    const ex = secExclusion(subs, I.names);
    if (ex) { c.excluded++; continue; }
    base.company = subs?.name || base.company;
    const cf = await src.companyfacts(I.cik).catch(e => ({ error: e.message }));
    if (!cf?.facts || !Object.keys(cf.facts['us-gaap'] || cf.facts['ifrs-full'] || {}).length) {
      c.missingIssuer++; missingIssuers.push({ ...base, category: 'missing issuer', open: ['machine-readable SEC financial statements (no XBRL)'] }); continue;
    }
    const F0 = fundamentals(cf, { cik: I.cik, asOf: priceDate, usdPerUnit: null });
    const F = F0.ok && F0.currency !== 'USD' ? fundamentals(cf, { cik: I.cik, asOf: priceDate, usdPerUnit: fx.usdPer(F0.currency) }) : F0;
    if (!F.ok) { c.missingIssuer++; missingIssuers.push({ ...base, category: 'missing issuer', open: F.missing }); continue; }
    const ads = I.types[sym] === 'ads' && !adsRatios[sym];
    const ruleBase = { fcf: F.fcf, earnings: F.earnings, missing: F.missing };
    const nb = nnwcBounds(F.f), lend = lenderFlag(subs, F.f);
    const ncavHiUSD = isNum(nb.ncav?.hi) ? nb.ncav.hi * F.k : null;
    // The classic screen needs a price too, whenever NCAV is positive and the provider cap does not already rule it out.
    const classicNeedsPrice = !lend.lender && ncavHiUSD > 0 && !(providerCap > PROVIDER_FAIL_MARGIN * ASSUMPTIONS.classicCapToNcavMax * ncavHiUSD);
    // The "interesting" tier needs a price whenever any of its three tests could pass.
    const interestingNeedsPrice = F.fcf.hi > 0 || F.earnings.value > 0 || ncavHiUSD > 0;
    rows.push({ base, I, F, cf, subs, nb, lend, sym, providerCap, providerShares, ads, ruleBase, needsPrice: !failsWithoutPrice(ruleBase) || classicNeedsPrice || interestingNeedsPrice });
  }

  // ---- 3. Verified prices only where price can decide the outcome ----
  if (src.warm && mode === 'snapshot') {   // fill the price cache with 3 workers; the loop below then reads from disk
    const queue = rows.filter(r => r.needsPrice); let n = 0; const all = queue.length;
    await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) { await src.chart(queue.shift().sym, priceDate).catch(() => null); if (++n % 250 === 0) log(`prices ${n}/${all}`); } }));
  }
  for (const r of rows) {
    if (!r.needsPrice) continue;
    const ch = await src.chart(r.sym, priceDate, { fresh: mode === 'discover' }).catch(e => ({ error: e.message }));
    r.quote = quoteFrom(ch, mode, priceDate);
    r.chart = ch;
    if (r.quote && r.F.shares) {
      const after = (ch.splits || []).filter(s => { const d = nyDate(s.date); return d > r.F.shares.asOf && d <= r.quote.date; });
      if (after.length) r.quote.splitsAfterShares = after.map(s => `${s.splitRatio || s.numerator + ':' + s.denominator} on ${nyDate(s.date)}`).join(', ');
    }
  }

  // ---- 4. Classify ----
  const matches = [], held = [...missingIssuers], entries = [], results = [];
  for (const r of rows) {
    const c = vc(r.I.venue.id);
    const usdPerQuote = r.quote ? usdPerQuoteUnit(fx, r.quote.currency) : 1;
    const providerCapAtQuote = r.quote && isNum(r.providerShares) && r.quote.currency === 'USD' ? r.providerShares * r.quote.price : null;
    const P = r.needsPrice ? priceInputs(r.F, r.quote, { usdPerQuoteUnit: usdPerQuote, providerCapUSD: providerCapAtQuote, ads: r.ads }) : { cap: { lo: 0, hi: Infinity, verified: false }, missing: [] };
    const res = classify({ ...r.ruleBase, cap: P.cap, missing: [...r.F.missing, ...P.missing] });
    if (r.F.fcf.verified && r.F.earnings.verified && r.F.sharesFresh && !r.ads) {
      const ce = entryCeiling({ shares: r.F.shares.value, fcfUSD: r.F.fcf.lo, earningsUSD: r.F.earnings.value }, usdPerQuote);
      if (ce) entries.push({ ...r.base, shares: r.F.shares.value, sharesAsOf: r.F.shares.asOf, fcfUSD: r.F.fcf.lo, earningsUSD: r.F.earnings.value,
        ceilingPrice: ce.price, ceilingCapUSD: ce.capUSD, binding: ce.binding, price: r.quote?.price ?? null, priceTime: r.quote?.timeIso ?? null, status: res.status });
    }
    let row = researchRow(r, res, P, usdPerQuote, fx, null), full = null;
    // Matches and every candidate for the interesting tier get one-off items from the full companyfacts, so their
    // normalized figures are not reported figures in disguise.
    if (res.status === 'match' || row.interesting.status !== 'No') {
      full = await src.companyfacts(r.I.cik, { full: true }).catch(() => null);
      if (full) row = researchRow(r, res, P, usdPerQuote, fx, oneOffs(full, r.F, { cik: r.I.cik, capUSD: row.capUSD }));
    }
    results.push(row);
    if (res.status === 'fail') { c.fail++; continue; }
    if (res.status === 'held') { c.held++; held.push({ ...r.base, category: res.open.some(o => /price/.test(o)) && !r.quote ? 'missing price' : 'missing or unverified input', open: res.open }); continue; }
    c.match++;
    const cap = P.cap.lo;
    matches.push({
      ...r.base, currency: r.quote.currency, exchangeName: r.quote.exchange,
      price: r.quote.price, priceTime: r.quote.timeIso, priceBasis: r.quote.basis, priceSource: r.quote.url,
      shares: r.F.shares.value, sharesAsOf: r.F.shares.asOf, capUSD: cap, fcfUSD: r.F.fcf.lo, earningsUSD: r.F.earnings.value, pe: cap / r.F.earnings.value,
      fx: { USD: 1, ...(r.quote.currency !== 'USD' ? { [r.quote.currency]: usdPerQuote } : {}) }, fxDate: r.quote.currency === 'USD' ? null : fx.date,
      evidence: r.F.evidence,
      arithmetic: { ...r.F.evidence.arithmetic,
        cap: `Market cap = ${r.F.shares.value.toLocaleString('en-US')} shares (cover page ${r.F.shares.asOf}) × ${r.quote.price} ${r.quote.currency} = ${m(cap)}`,
        rule3: `FCF ${m(r.F.fcf.lo)} > market cap ${m(cap)} (ratio ${(r.F.fcf.lo / cap).toFixed(2)})`,
        rule4: `P/E = ${m(cap)} / ${m(r.F.earnings.value)} = ${(cap / r.F.earnings.value).toFixed(2)} (0 < P/E < 10)` },
      nnwcSecondPass: nnwc(r.F),
      research: results.at(-1),
      oneOffs: full ? oneOffs(full, r.F, { cik: r.I.cik, capUSD: cap }) : { items: [], note: 'full companyfacts unavailable' },
      notes: r.F.notes
    });
  }

  // ---- 5. Coverage: every registry venue, screened or not ----
  const coverage = VENUES.map(v => ({ venue: v.name, mic: v.id, region: v.region, screened: !!v.adapter, reason: v.adapter ? null : v.reason, ...(venueCount[v.id] || {}) }));
  const meta = { schema: 'net-net-research/1', mode, priceDate, priceBasis: mode === 'snapshot' ? `completed regular-session close ${priceDate}` : `latest regular-session price at ${now.toISOString()}`,
    generatedAt: new Date().toISOString(), rules: RULES, fx: { date: fx.date, source: fx.source },
    sources: { directories: [dirs.nasdaq.url, dirs.other.url], directoryFileCreated: lines[0]?.fileCreated, fundamentals: 'SEC XBRL companyfacts and submissions (data.sec.gov)', prices: 'Yahoo Finance chart endpoint (regular session)', prefilter: `Nasdaq screener API provider caps (fail only above $${RULES.capMaxUSD * PROVIDER_FAIL_MARGIN / 1e6}M)` },
    assumptions: ASSUMPTIONS,
    counts: { issuers: issuers.size, matches: matches.length, held: held.length, entries: entries.length, results: results.length } };
  for (const h of missingIssuers) results.push({ ...h, country: 'US', screen: 'held', list: 'unresolved', rules: { r1: 'Unresolved', r2: 'Unresolved', r3: 'Unresolved', r4: 'Unresolved' },
    classic: { status: 'Unresolved', why: h.open.join('; ') } });
  return { meta, matches, held, coverage, entries, results };
}

// One row per evaluated issuer for the Research tab and results.csv: reported and normalized figures side by side, per-rule
// status, the classic screen and the list it belongs in. Missing values stay null (never zero).
function researchRow(r, res, P, usdPerQuote, fx, oo) {
  const F = r.F, q = r.quote, nn = nnwc(F), norm = normalized(r.cf, F, oo);
  const rules = ruleStatus({ r1: 'Confirmed', cap: P.cap, fcf: F.fcf, earnings: F.earnings });
  const cap = P.cap.verified ? P.cap.lo : null;
  const cl = classic({ cap: P.cap, ncav: { lo: nn.ncavLoUSD, hi: nn.ncavHiUSD }, lender: r.lend.lender, unclassified: !isNum(nn.ncavHiUSD),
    stale: F.missing.find(m => /^current filings/.test(m)) || null });
  const lf = r.lend.lender ? lenderFcf(r.cf, F.f, F.k) : null;
  const dil = dilution(r.cf)?.change ?? null, liq = liquidity(r.chart, usdPerQuote);
  const interest = interesting({ r1: rules.r1, cap: P.cap, fcfVerified: !!F.fcf.verified, earningsVerified: !!F.earnings.verified, open: [...F.missing, ...P.missing], fcfReportedUSD: norm.fcf.reportedUSD, fcfNormalizedUSD: norm.fcf.normalizedUSD,
    earningsNormalizedUSD: norm.earnings.normalizedUSD, ncavLoUSD: nn.ncavLoUSD, lender: r.lend.lender, lenderFcfUSD: lf?.valueUSD ?? null, dilution: dil, liquidity: liq,
    earningsReportedUSD: norm.earnings.reportedUSD, otherNonOperatingUSD: norm.earnings.otherNonOperatingUSD });
  return {
    ...r.base, country: 'US', currency: q?.currency ?? null, price: q?.price ?? null, priceDate: q?.date ?? null,
    capUSD: cap, fxRate: q && q.currency !== 'USD' ? usdPerQuote : null, fxDate: q && q.currency !== 'USD' ? fx.date : null,
    fcfReportedUSD: norm.fcf.reportedUSD, fcfNormalizedUSD: norm.fcf.normalizedUSD, workingCapitalReleaseUSD: norm.fcf.workingCapitalReleaseUSD,
    earningsReportedUSD: norm.earnings.reportedUSD, earningsNormalizedUSD: norm.earnings.normalizedUSD,
    pe: isNum(cap) && F.earnings.value > 0 ? cap / F.earnings.value : null,
    peNormalized: isNum(cap) && norm.earnings.normalizedUSD > 0 ? cap / norm.earnings.normalizedUSD : null,
    ncavLoUSD: nn.ncavLoUSD, ncavHiUSD: nn.ncavHiUSD, nnwcLoUSD: nn.loUSD, nnwcHiUSD: nn.hiUSD,
    lender: r.lend.lender ? r.lend.why : null, lenderFcfUSD: lf?.valueUSD ?? null,
    dilution: dil, liquidity: liq, oneOffItems: oo?.items ?? null, interesting: interest,
    shares: F.shares?.value ?? null, sharesAsOf: F.shares?.asOf ?? null,
    ocfUSD: isNum(F.f.ocf?.value) ? F.f.ocf.value * F.k : null, capexUSD: isNum(F.f.capex?.value) ? Math.abs(F.f.capex.value) * F.k : null,
    ttm: F.f.ocf ? `${F.f.ocf.start}..${F.f.ocf.end}` : null, earningsPeriod: F.evidence.earnings ? `${F.evidence.earnings.start}..${F.evidence.earnings.end}` : null,
    bs: Object.fromEntries(['cash', 'restrictedCash', 'sti', 'stiUnsuffixed', 'ar', 'inventory', 'loans', 'assetsCurrent', 'assets', 'liabilitiesCurrent', 'liabilities',
      'debtCurrent', 'debtNoncurrent', 'leaseLiabilities', 'deposits', 'seParent', 'nci', 'prefValue'].map(k => [k, isNum(F.f.items?.[k]?.value) ? F.f.items[k].value * F.k : null])),
    periodEnd: F.evidence.ocf?.end ?? null, bsDate: F.evidence.bsDate,
    sources: [...new Set([...(F.evidence.ocf?.parts || []), ...(F.evidence.earnings?.parts || [])].map(p => p.url))],
    screen: res.status, rules, open: res.open, fails: res.fails, classic: cl,
    list: listFor({ screen: res.status, rules, cap: P.cap, fcfUSD: F.fcf.lo, earningsUSD: F.earnings.value, interest })
  };
}

// Regular-session price from chart data. snapshot: the daily bar for priceDate (completed close); discover: meta.regularMarketPrice.
export function quoteFrom(ch, mode, priceDate) {
  if (!ch || ch.error || !ch.meta) return null;
  const meta = ch.meta, px = v => Math.round(v * 1e4) / 1e4;   // Yahoo returns float32 noise (7.940000057)
  const base = { currency: meta.currency, exchange: meta.fullExchangeName || meta.exchangeName, url: ch.url };
  if (mode === 'snapshot') {
    // Thin names skip sessions: take the last completed close, at most MAX_PRICE_AGE_DAYS old, and date it truthfully.
    let i = ch.t.length - 1;
    while (i >= 0 && !(nyDate(ch.t[i]) <= priceDate && isNum(ch.c[i]))) i--;
    if (i < 0 || days(nyDate(ch.t[i]), priceDate) > MAX_PRICE_AGE_DAYS) return null;
    const date = nyDate(ch.t[i]);
    const close = meta.currentTradingPeriod?.regular && nyDate(meta.currentTradingPeriod.regular.start) === priceDate ? meta.currentTradingPeriod.regular.end : null;
    if (nyDate(Date.now() / 1000) === date && close && Date.now() / 1000 < close) return null;   // session not completed yet
    return { ...base, price: px(ch.c[i]), date, time: ch.t[i], timeIso: `${date} close`, basis: 'completed regular-session close (daily bar)' };
  }
  if (!isNum(meta.regularMarketPrice)) return null;
  return { ...base, price: px(meta.regularMarketPrice), date: nyDate(meta.regularMarketTime), time: meta.regularMarketTime,
    timeIso: new Date(meta.regularMarketTime * 1000).toISOString(), basis: 'latest regular-session price (source regularMarketTime)', session: meta.currentTradingPeriod?.regular || null };
}

// ---- CLI ----
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const here = path.dirname(fileURLToPath(import.meta.url));   // defaults live next to the script and are git-ignored (research/net-net/.gitignore)
  const mode = arg('--mode', 'snapshot'), out = arg('--out', path.join(here, 'out', mode)), cacheDir = arg('--cache', path.join(here, '.cache'));
  const asOf = arg('--asof');
  if (mode === 'snapshot' && !/^\d{4}-\d\d-\d\d$/.test(asOf || '')) { console.error('snapshot mode needs --asof YYYY-MM-DD (a completed session)'); process.exit(2); }
  const bulkDir = arg('--bulk-dir');
  const bulkFiles = bulkDir ? Object.fromEntries(['nasdaq', 'nyse', 'amex'].map(e => [e, path.join(bulkDir, `${e}.json`)])) : {};
  const adsRatios = arg('--ads-ratios') ? JSON.parse(fs.readFileSync(arg('--ads-ratios'), 'utf8')) : {};
  const res = await runScan({ src: createSources({ cacheDir }), mode, asOf, cikMapFile: arg('--cik-map'), bulkFiles, adsRatios, log: s => console.error(s) });
  writeOutputs(out, res);
  console.log(`${res.meta.priceBasis}: ${res.matches.length} match(es) ${res.matches.map(x => `${x.ticker} (${x.venue})`).join(', ')}; held ${res.held.length}; entries ${res.entries.length}. Outputs in ${out}/`);
}
