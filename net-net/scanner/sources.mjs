// Data sources. Primary: Nasdaq Trader directory, SEC EDGAR XBRL, ECB reference rates.
// Aggregators (candidate generation and cross-checks only): Yahoo Finance quotes, Nasdaq.com screener.
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { request, getText, getJSON, setRate } from './http.mjs';
import { CONCEPTS } from '../lib/xbrl.js';

export const URLS = {
  nasdaqListed: 'https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt',
  nasdaqListedFtp: 'https://ftp.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt',
  secTickers: 'https://www.sec.gov/files/company_tickers_exchange.json',
  companyFacts: cik => `https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`,
  dailyIndex: d => { const [y, m, dd] = d.split('-'); return `https://www.sec.gov/Archives/edgar/daily-index/${y}/QTR${Math.ceil(Number(m) / 3)}/form.${y}${m}${dd}.idx`; },
  ecb: 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',
  yahooQuote: (syms, crumb) => `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(syms.join(','))}&crumb=${encodeURIComponent(crumb)}`,
  yahooChart: sym => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=2y&interval=1mo&events=split`,
  nasdaqScreener: 'https://api.nasdaq.com/api/screener/stocks?tableonly=true&download=true&exchange=nasdaq'
};

// SEC asks automated clients to declare who they are. Set SEC_USER_AGENT (repository variable) to "Name contact@domain".
const SEC_UA = process.env.SEC_USER_AGENT || 'NetNetScanner/1.0 (research use; set SEC_USER_AGENT)';
const BROWSER_UA = 'Mozilla/5.0';
setRate('www.sec.gov', 5, 4); setRate('data.sec.gov', 8, 6);
setRate('query1.finance.yahoo.com', 4, 3); setRate('api.nasdaq.com', 1, 1);
setRate('www.nasdaqtrader.com', 1, 1); setRate('ftp.nasdaqtrader.com', 1, 1); setRate('www.ecb.europa.eu', 1, 1);

const now = () => new Date().toISOString();

export async function fetchNasdaqListed() {
  for (const url of [URLS.nasdaqListed, URLS.nasdaqListedFtp]) {
    try { return { text: await getText(url, { headers: { 'User-Agent': BROWSER_UA }, label: 'nasdaqlisted' }), url, retrievedAt: now() }; }
    catch (e) { if (url === URLS.nasdaqListedFtp) throw e; }
  }
}
export async function fetchSecTickers() {
  return { json: await getJSON(URLS.secTickers, { headers: { 'User-Agent': SEC_UA }, label: 'sec-tickers' }), url: URLS.secTickers, retrievedAt: now() };
}

// Keep only the concepts the screen uses; cache trimmed facts per CIK.
const wanted = new Set(Object.values(CONCEPTS).flat());
export function trimFacts(cf) {
  const facts = {};
  for (const [tax, byName] of Object.entries(cf.facts || {})) for (const [name, v] of Object.entries(byName)) {
    if (!wanted.has(`${tax}:${name}`)) continue;
    (facts[tax] ||= {})[name] = { units: v.units };
  }
  return { cik: cf.cik, entityName: cf.entityName, facts };
}
export async function fetchCompanyFacts(cik, cacheDir, { maxAgeHours = 24, mustRefresh = false } = {}) {
  const file = path.join(cacheDir, 'companyfacts', `${cik}.json.gz`);
  if (!mustRefresh) {
    try {
      const st = await fs.stat(file);
      if (Date.now() - st.mtimeMs < maxAgeHours * 3600e3) return { ...JSON.parse(zlib.gunzipSync(await fs.readFile(file))), _cached: true };
    } catch {}
  }
  const r = await request(URLS.companyFacts(cik), { headers: { 'User-Agent': SEC_UA }, label: `companyfacts ${cik}`, allow404: true });
  if (r === null) return { cik, facts: null, notFound: true, retrievedAt: now() };
  const t = { ...trimFacts(await r.json()), retrievedAt: now(), url: URLS.companyFacts(cik) };
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, zlib.gzipSync(JSON.stringify(t)));
  return t;
}

// CIKs with a periodic filing on each day (EDGAR daily form index). 404 = no index that day (weekend/holiday).
export async function fetchDailyFilers(dates) {
  const ciks = new Set(), ok = [], missing = [];
  for (const d of dates) {
    const txt = await getText(URLS.dailyIndex(d), { headers: { 'User-Agent': SEC_UA }, label: `daily-index ${d}`, allow404: true, retries: 2 });
    if (txt == null) { missing.push(d); continue; }
    ok.push(d);
    for (const line of txt.split('\n')) {
      const m = line.match(/^(10-K|10-Q|20-F|40-F|6-K|10-K\/A|10-Q\/A|20-F\/A|8-K)\s+.+?\s+(\d{3,10})\s+\d{4}-?\d{2}-?\d{2}/);
      if (m) ciks.add(Number(m[2]));
    }
  }
  return { ciks, ok, missing };
}

export async function fetchEcb() {
  const xml = await getText(URLS.ecb, { label: 'ecb' });
  const date = xml.match(/time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1];
  const rates = { EUR: 1 };
  for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) rates[m[1]] = Number(m[2]);
  if (!rates.USD || !date) throw new Error('ECB: unexpected format');
  // USD per one unit of currency C = (USD per EUR) / (C per EUR)
  const usdPer = Object.fromEntries(Object.entries(rates).map(([c, r]) => [c, rates.USD / r]));
  return { date, usdPer, url: URLS.ecb, retrievedAt: now() };
}

// ---- Yahoo (aggregator) ----
let crumbP = null, cookie = '';
async function crumb() {
  crumbP ??= (async () => {
    const r = await fetch('https://fc.yahoo.com/', { headers: { 'User-Agent': BROWSER_UA }, redirect: 'manual' }).catch(() => null);
    cookie = (r?.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
    const c = await request('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': BROWSER_UA, Cookie: cookie }, label: 'yahoo-crumb' });
    return (await c.text()).trim();
  })().catch(e => { crumbP = null; throw e; });
  return crumbP;
}
export const yahooSymbol = s => s.replace(/\./g, '-');

export async function fetchYahooQuotes(symbols) {
  const out = {}, errors = [];
  for (let i = 0; i < symbols.length; i += 100) {
    const batch = symbols.slice(i, i + 100);
    try {
      const c = await crumb();
      const j = await getJSON(URLS.yahooQuote(batch.map(yahooSymbol), c), { headers: { 'User-Agent': BROWSER_UA, Cookie: cookie }, label: 'yahoo-quote' });
      const bySym = new Map((j?.quoteResponse?.result || []).map(q => [q.symbol, q]));
      for (const s of batch) {
        const q = bySym.get(yahooSymbol(s));
        if (!q) continue;
        out[s] = { price: q.regularMarketPrice ?? null, time: q.regularMarketTime ? new Date(q.regularMarketTime * 1000).toISOString() : null,
                   marketCap: q.marketCap ?? null, sharesOutstanding: q.sharesOutstanding ?? null, trailingPE: q.trailingPE ?? null,
                   eps: q.epsTrailingTwelveMonths ?? null, currency: q.currency ?? null, financialCurrency: q.financialCurrency ?? null,
                   quoteType: q.quoteType ?? null, source: 'yahoo_v7_quote' };
      }
    } catch (e) { errors.push({ batch: i / 100, error: String(e.message) }); }
  }
  return { quotes: out, errors, retrievedAt: now() };
}
export async function fetchYahooFx(currencies) {
  const syms = currencies.map(c => `${c}USD=X`);
  const r = await fetchYahooQuotes(syms);
  return Object.fromEntries(currencies.map(c => [c, r.quotes[`${c}USD=X`]?.price ?? null]).filter(([, v]) => v));
}
export async function fetchYahooSplits(symbol) {
  const j = await getJSON(URLS.yahooChart(yahooSymbol(symbol)), { headers: { 'User-Agent': BROWSER_UA }, label: `yahoo-splits ${symbol}`, retries: 2 });
  const res = j?.chart?.result?.[0];
  if (!res) throw new Error('no chart result');
  return Object.values(res.events?.splits || {}).map(s => ({ date: new Date(s.date * 1000).toISOString().slice(0, 10), numerator: s.numerator, denominator: s.denominator }));
}
// Price-only fallback for symbols the batch quote missed.
export async function fetchYahooChartPrice(symbol) {
  const j = await getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(symbol))}?range=5d&interval=1d`,
                          { headers: { 'User-Agent': BROWSER_UA }, label: `yahoo-chart ${symbol}`, retries: 1 });
  const m = j?.chart?.result?.[0]?.meta;
  if (!m?.regularMarketPrice) return null;
  return { price: m.regularMarketPrice, time: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null, currency: m.currency,
           marketCap: null, trailingPE: null, eps: null, quoteType: m.instrumentType ?? null, source: 'yahoo_v8_chart' };
}

// ---- Nasdaq.com screener (second aggregator, optional) ----
export async function fetchNasdaqScreener() {
  const j = await getJSON(URLS.nasdaqScreener, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
    Accept: 'application/json, text/plain, */*', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' }, label: 'nasdaq-screener', retries: 2, timeoutMs: 60000 });
  const rows = j?.data?.rows || [];
  const num = s => { const v = Number(String(s ?? '').replace(/[$,]/g, '')); return Number.isFinite(v) && v > 0 ? v : null; };
  return { rows: Object.fromEntries(rows.map(r => [r.symbol?.trim(), { price: num(r.lastsale), marketCap: num(r.marketCap) }])), url: URLS.nasdaqScreener, retrievedAt: now() };
}
