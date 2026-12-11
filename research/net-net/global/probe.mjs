#!/usr/bin/env node
// Reachability probe for the non-U.S. sources (Canada, Israel, Europe). Writes a SUMMARY only (status codes, counts,
// field names, a few sample values), never raw provider payloads. Usage: node probe.mjs OUT.json
import fs from 'node:fs';

const UA = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36', Accept: '*/*' };
const out = { at: new Date().toISOString(), checks: [] };
const note = (name, o) => { out.checks.push({ name, ...o }); console.log(name, JSON.stringify(o).slice(0, 300)); };
async function hit(name, url, opt = {}, pick = null) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { ...opt, headers: { ...UA, ...(opt.headers || {}) }, redirect: 'follow' });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch {}
    const o = { url, status: r.status, ms: Date.now() - t0, bytes: text.length, json: !!j, ctype: r.headers.get('content-type') };
    if (pick) Object.assign(o, pick(j, text, r));
    note(name, o);
    return { r, j, text };
  } catch (e) { note(name, { url, error: String(e.message || e) }); return {}; }
}

// ---- Yahoo session (cookie + crumb) ----
let cookie = '', crumb = '';
{
  const r = await fetch('https://fc.yahoo.com/', { headers: UA, redirect: 'manual' }).catch(e => ({ error: e }));
  const sc = r.headers?.getSetCookie?.() || [];
  cookie = sc.map(s => s.split(';')[0]).join('; ');
  note('yahoo cookie', { status: r.status, cookies: sc.length });
  const c = await fetch('https://query2.finance.yahoo.com/v1/test/getcrumb', { headers: { ...UA, Cookie: cookie } });
  crumb = (await c.text()).trim();
  note('yahoo crumb', { status: c.status, crumbLen: crumb.length });
}
const YH = { Cookie: cookie, 'Content-Type': 'application/json' };

// ---- Yahoo screener per exchange ----
const EXCH = ['TOR', 'VAN', 'CNQ', 'NEO', 'TLV', 'LSE', 'AQS', 'PAR', 'AMS', 'BRU', 'LIS', 'GER', 'FRA', 'MIL', 'MCE', 'STO', 'HEL', 'CPH', 'OSL', 'EBS', 'VIE', 'ATH', 'WSE', 'ISE', 'PRA', 'BUD'];
const samples = {};
for (const ex of EXCH) {
  const body = { size: 25, offset: 0, sortField: 'intradaymarketcap', sortType: 'asc', quoteType: 'EQUITY',
    query: { operator: 'and', operands: [{ operator: 'eq', operands: ['exchange', ex] }, { operator: 'gt', operands: ['intradaymarketcap', 1e6] }] }, userId: '', userIdType: 'guid' };
  const { j } = await hit(`screener ${ex}`, `https://query2.finance.yahoo.com/v1/finance/screener?crumb=${encodeURIComponent(crumb)}&lang=en-US&region=US&formatted=false`,
    { method: 'POST', headers: YH, body: JSON.stringify(body) }, j => {
      const res = j?.finance?.result?.[0];
      const q = res?.quotes || [];
      return { total: res?.total ?? null, n: q.length, err: j?.finance?.error?.description || null,
        fields: q[0] ? Object.keys(q[0]).sort().join(' ') : null,
        sample: q.slice(0, 3).map(x => ({ s: x.symbol, ex: x.exchange, cur: x.currency, fcur: x.financialCurrency, cap: x.marketCap, so: x.sharesOutstanding, type: x.quoteType, name: x.longName || x.shortName, region: x.region, mkt: x.market })) };
    });
  const q = j?.finance?.result?.[0]?.quotes || [];
  if (q.length) samples[ex] = q.map(x => x.symbol);
  await new Promise(r => setTimeout(r, 400));
}

// ---- Fundamentals timeseries for samples ----
const TYPES = ['trailingFreeCashFlow', 'trailingOperatingCashFlow', 'trailingCapitalExpenditure', 'trailingNetIncomeCommonStockholders', 'trailingTotalUnusualItems',
  'quarterlyCurrentAssets', 'quarterlyTotalLiabilitiesNetMinorityInterest', 'quarterlyOrdinarySharesNumber', 'quarterlyCashAndCashEquivalents', 'quarterlyPreferredStockEquity', 'quarterlyMinorityInterest',
  'annualFreeCashFlow', 'annualNetIncomeCommonStockholders', 'annualCurrentAssets', 'annualOrdinarySharesNumber', 'annualChangeInWorkingCapital', 'quarterlyChangeInWorkingCapital'];
const p1 = Math.floor(Date.parse('2024-01-01') / 1000), p2 = Math.floor(Date.now() / 1000);
const pickSyms = ['BB.TO', 'ELAL.TA', 'TSCO.L', 'SAP.DE'];
for (const ex of ['TOR', 'VAN', 'CNQ', 'TLV', 'LSE', 'PAR', 'GER', 'STO']) if (samples[ex]?.[5]) pickSyms.push(samples[ex][5]);
for (const s of pickSyms) {
  await hit(`timeseries ${s}`, `https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(s)}?symbol=${encodeURIComponent(s)}&type=${TYPES.join(',')}&period1=${p1}&period2=${p2}&merge=false&padTimeSeries=true&lang=en-US&region=US`,
    { headers: { Cookie: cookie } }, j => {
      const res = j?.timeseries?.result || [];
      const has = {};
      for (const r of res) { const t = r.meta?.type?.[0]; const v = (r[t] || []).filter(Boolean); if (v.length) has[t] = v.slice(-2).map(x => ({ d: x.asOfDate, p: x.periodType, c: x.currencyCode, v: x.reportedValue?.raw })); }
      return { types: Object.keys(has).length, has, err: j?.timeseries?.error?.description || null };
    });
  await hit(`quoteSummary ${s}`, `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(s)}?modules=price,summaryProfile,defaultKeyStatistics&crumb=${encodeURIComponent(crumb)}`,
    { headers: { Cookie: cookie } }, j => {
      const r = j?.quoteSummary?.result?.[0];
      return { err: j?.quoteSummary?.error?.description || null, cur: r?.price?.currency, ex: r?.price?.exchange, qt: r?.price?.quoteType, sector: r?.summaryProfile?.sector, industry: r?.summaryProfile?.industry, country: r?.summaryProfile?.country,
        so: r?.defaultKeyStatistics?.sharesOutstanding?.raw, fcur: r?.price?.financialCurrency ?? null };
    });
  await hit(`chart ${s}`, `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=1mo&interval=1d`, {}, j => {
    const m = j?.chart?.result?.[0]?.meta; return { cur: m?.currency, ex: m?.exchangeName, tz: m?.exchangeTimezoneName, px: m?.regularMarketPrice, inst: m?.instrumentType };
  });
  await new Promise(r => setTimeout(r, 300));
}

// ---- Exchange directories ----
await hit('tsx directory', 'https://www.tsx.com/json/company-directory/search/tsx/%5E*', {}, j => ({ n: j?.results?.length ?? null, sample: j?.results?.slice(0, 2).map(x => ({ s: x.symbol, n: x.name, inst: x.instruments?.length })) }));
await hit('tsxv directory', 'https://www.tsx.com/json/company-directory/search/tsxv/%5E*', {}, j => ({ n: j?.results?.length ?? null }));
await hit('cse listings', 'https://webapi.thecse.com/trading/listed/market/security_maintenance.json', {}, j => ({ n: Array.isArray(j) ? j.length : j ? Object.keys(j).length : null }));
await hit('tase securities', 'https://api.tase.co.il/api/company/securitiesbyfilter?lang=1', {}, (j, t) => ({ head: t.slice(0, 80) }));
await hit('tase market', 'https://market.tase.co.il/he/market_data/securities/data/all', {}, (j, t) => ({ head: t.slice(0, 80) }));
await hit('euronext list', 'https://live.euronext.com/en/pd_es/data/stocks/download?mics=dm_all_stock', {}, (j, t) => ({ lines: t.split('\n').length, head: t.slice(0, 120) }));
await hit('xetra instruments', 'https://www.xetra.com/xetra-en/instruments/instruments', {}, (j, t) => ({ head: t.slice(0, 60) }));
await hit('filings.xbrl.org', 'https://filings.xbrl.org/api/filings?page%5Bsize%5D=2', {}, j => ({ n: j?.data?.length ?? null, meta: j?.meta ? Object.keys(j.meta).join(' ') : null }));
await hit('ecb fx', 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', {}, (j, t) => ({ cur: [...t.matchAll(/currency="([A-Z]{3})"/g)].map(m => m[1]).join(' ') }));

fs.writeFileSync(process.argv[2] || 'probe.json', JSON.stringify(out, null, 1));
