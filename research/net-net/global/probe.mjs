#!/usr/bin/env node
// Reachability probe for the non-U.S. sources (Canada, Israel, Europe). Writes a SUMMARY only (status codes, counts,
// field names, a few sample values), never raw provider payloads. Usage: node probe.mjs OUT.json
import fs from 'node:fs';

const out = { at: new Date().toISOString(), checks: [] };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const note = (name, o) => { out.checks.push({ name, ...o }); console.log(name, JSON.stringify(o).slice(0, 400)); };
async function hit(name, url, opt = {}, pick = null) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { ...opt, headers: { 'User-Agent': 'Mozilla/5.0', ...(opt.headers || {}) }, redirect: 'follow' });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch {}
    const o = { url, status: r.status, ms: Date.now() - t0, bytes: text.length, json: !!j };
    if (pick) { try { Object.assign(o, pick(j, text, r)); } catch (e) { o.pickError = String(e); } }
    note(name, o);
    return { r, j, text };
  } catch (e) { note(name, { url, error: String(e.message || e) }); return {}; }
}

// ---- Yahoo, plain agent, spaced out ----
for (const host of ['query1', 'query2']) {
  await hit(`yahoo chart ${host} BB.TO`, `https://${host}.finance.yahoo.com/v8/finance/chart/BB.TO?range=1mo&interval=1d`, {}, j => ({ cur: j?.chart?.result?.[0]?.meta?.currency }));
  await sleep(3000);
}
await hit('yahoo chart AAPL', 'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=5d&interval=1d', {}, j => ({ cur: j?.chart?.result?.[0]?.meta?.currency }));
await sleep(3000);
await hit('yahoo timeseries BB.TO', `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/BB.TO?symbol=BB.TO&type=trailingFreeCashFlow,quarterlyCurrentAssets,quarterlyOrdinarySharesNumber&period1=1704067200&period2=${Math.floor(Date.now() / 1000)}`,
  {}, j => ({ n: j?.timeseries?.result?.length }));

// ---- Other free sources ----
await hit('ecb daily', 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', {}, (j, t) => ({ cur: [...t.matchAll(/currency=['"]([A-Z]{3})['"]/g)].map(m => m[1]).join(' ') }));
await hit('euronext header', 'https://live.euronext.com/en/pd_es/data/stocks/download?mics=dm_all_stock', {}, (j, t) => {
  const L = t.split('\n'); return { header: L[0], row5: L[5], markets: [...new Set(L.slice(4).map(l => l.split(';')[3]))].slice(0, 40).join('|') };
});
const { j: fx } = await hit('filings.xbrl.org list', 'https://filings.xbrl.org/api/filings?page%5Bsize%5D=3&sort=-date_added', {}, j => ({ attrs: j?.data?.[0] ? Object.keys(j.data[0].attributes).join(' ') : null, s: j?.data?.map(d => ({ c: d.attributes.country, p: d.attributes.period_end, j: d.attributes.json_url })) }));
const ju = fx?.data?.[0]?.attributes?.json_url;
if (ju) await hit('filings.xbrl.org json', ju.startsWith('http') ? ju : `https://filings.xbrl.org${ju}`, {}, j => ({ facts: j?.facts ? Object.keys(j.facts).length : null, sample: j?.facts ? Object.values(j.facts).slice(0, 2).map(f => f.dimensions?.concept) : null }));
await hit('filings.xbrl.org entity filter', 'https://filings.xbrl.org/api/filings?filter%5Bcountry%5D=FR&page%5Bsize%5D=1', {}, j => ({ count: j?.meta?.count }));
await hit('cse listings', 'https://webapi.thecse.com/trading/listed/market/security_maintenance.json', {}, j => ({ keys: j && !Array.isArray(j) ? Object.keys(j).join(' ') : null, first: j ? JSON.stringify(Object.values(j)[0]).slice(0, 300) : null }));
await hit('tsx directory item', 'https://www.tsx.com/json/company-directory/search/tsx/%5E*', {}, j => ({ item: JSON.stringify(j?.results?.[100]).slice(0, 400) }));

fs.writeFileSync(process.argv[2] || 'probe.json', JSON.stringify(out, null, 1));
