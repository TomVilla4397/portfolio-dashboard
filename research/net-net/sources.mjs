// Network sources with an on-disk cache. Raw provider data is written ONLY under the cache directory (the CLI default is
// research/net-net/.cache, which research/net-net/.gitignore excludes); it is never part of the scan outputs or the repository.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { CONCEPTS } from './lib/xbrl.js';
import { ONE_OFF_CONCEPTS } from './lib/issuer.js';

// SEC asks automated tools to declare a contact. data.sec.gov answers the generic agent; www.sec.gov (ticker file) needs a real contact.
export const SEC_UA = process.env.SEC_USER_AGENT || 'NetNetResearchScanner/1.0 (research use; set SEC_USER_AGENT to "name email")';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KEEP = new Set([...Object.values(CONCEPTS).flat().map(q => q.split(':')[1]), ...ONE_OFF_CONCEPTS.map(c => c[1]),
  'OperatingIncomeLoss', 'ProfitLossFromOperatingActivities', 'IncomeTaxExpenseBenefit']);

export function createSources({ cacheDir = '.cache/net-net-research', fetchImpl = fetch, log = () => {}, secMaxAgeDays = 3 } = {}) {
  // SEC files are cached per company, not per date, so they expire. The age is read from inside the file: a restored cache can carry a new mtime.
  const freshSec = c => (c?.retrievedAt && Date.now() - Date.parse(c.retrievedAt) < secMaxAgeDays * 864e5 ? c : null);
  const P = (...a) => path.join(cacheDir, ...a);
  const readJ = p => (fs.existsSync(p) ? JSON.parse(p.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(p)) : fs.readFileSync(p, 'utf8')) : null);
  const writeJ = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); const s = JSON.stringify(v); fs.writeFileSync(p, p.endsWith('.gz') ? zlib.gzipSync(s) : s); return v; };
  async function get(url, { headers = {}, as = 'json', tries = 3, pause = 0 } = {}) {
    let err;
    for (let i = 0; i < tries; i++) {
      try {
        const r = await fetchImpl(url, { headers });
        if (r.status === 404) return null;
        if (r.status === 429 || r.status >= 500) { err = new Error(`HTTP ${r.status} ${url}`); await sleep(1500 * (i + 1)); continue; }
        if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
        const v = as === 'json' ? await r.json() : await r.text();
        if (pause) await sleep(pause);
        return v;
      } catch (e) { err = e; await sleep(800 * (i + 1)); }
    }
    throw err;
  }

  return {
    async directories(date) {
      const out = {};
      for (const [k, file] of [['nasdaq', 'nasdaqlisted.txt'], ['other', 'otherlisted.txt']]) {
        const p = P('dirs', `${date}-${file}`);
        const url = `https://www.nasdaqtrader.com/dynamic/SymDir/${file}`;
        if (!fs.existsSync(p)) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, await get(url, { as: 'text' })); }
        out[k] = { text: fs.readFileSync(p, 'utf8'), url };
      }
      return out;
    },
    async tickerMap(file) {
      if (file) return { json: JSON.parse(fs.readFileSync(file, 'utf8')), source: `file ${path.basename(file)}` };
      if (!process.env.SEC_USER_AGENT) throw new Error('SEC ticker file needs SEC_USER_AGENT="Your Name your@email" (SEC policy), or pass --cik-map FILE');
      const url = 'https://www.sec.gov/files/company_tickers_exchange.json';
      return { json: await get(url, { headers: { 'User-Agent': SEC_UA } }), source: url };
    },
    // Bulk last sale + provider market cap for every symbol on an exchange (prefilter and discovery only; never a verified price).
    async bulk(exchange, date, file) {
      const p = file || P('bulk', `${date}-${exchange}.json`);
      let j = readJ(p);
      if (!j) j = writeJ(p, await get(`https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=10000&exchange=${exchange}&download=true`, { headers: { 'User-Agent': 'NetNetResearchScanner/1.0', Accept: 'application/json' } }));
      const rows = j?.data?.rows || j?.data?.table?.rows || [];
      const num = s => { const v = Number(String(s ?? '').replace(/[$,]/g, '')); return Number.isFinite(v) && v > 0 ? v : null; };
      return Object.fromEntries(rows.map(r => [r.symbol.trim().replace(/\//g, '.'), { price: num(r.lastsale), capUSD: num(r.marketCap), volume: num(r.volume) }]));
    },
    async companyfacts(cik, { full = false } = {}) {
      const p = P('sec', full ? 'cf-full' : 'cf', `${cik}.json.gz`);
      const c = freshSec(readJ(p)); if (c) return c;
      const j = await get(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`, { headers: { 'User-Agent': SEC_UA }, pause: 120 });
      const t = { cik, entityName: j?.entityName ?? null, facts: {}, retrievedAt: new Date().toISOString() };
      for (const [tax, byName] of Object.entries(j?.facts || {})) for (const [n, v] of Object.entries(byName)) if (full || tax === 'dei' || KEEP.has(n)) (t.facts[tax] ||= {})[n] = { units: v.units };
      return writeJ(p, t);
    },
    async submissions(cik) {
      const p = P('sec', 'subs', `${cik}.json`);
      const c = freshSec(readJ(p)); if (c) return c;
      const j = await get(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`, { headers: { 'User-Agent': SEC_UA }, pause: 120 });
      return writeJ(p, j && { ...Object.fromEntries(['cik', 'name', 'entityType', 'sic', 'sicDescription', 'tickers', 'exchanges', 'stateOfIncorporation', 'addresses', 'category'].map(k => [k, j[k]])), retrievedAt: new Date().toISOString() });
    },
    async warm(cik) {
      await this.submissions(cik); await this.companyfacts(cik);
    },
    // Daily bars + regular-session meta + splits from Yahoo's chart endpoint (cached per symbol per scan date).
    async chart(sym, date, { fresh = false } = {}) {
      const p = P('charts', date, `${sym}.json`);
      if (!fresh) { const c = readJ(p); if (c) return c; }
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym.replace(/\./g, '-'))}?range=1mo&interval=1d&events=split`;
      const j = await get(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, pause: 250 });
      const r = j?.chart?.result?.[0];
      if (!r) return writeJ(p, { symbol: sym, error: j?.chart?.error?.description || 'no data', url });
      const q = r.indicators?.quote?.[0] || {};
      return writeJ(p, { symbol: sym, url, meta: r.meta, t: r.timestamp || [], c: q.close || [], v: q.volume || [],
        splits: Object.values(r.events?.splits || {}), fetchedAt: new Date().toISOString() });
    },
    // ECB euro reference rates (90-day history). Returns USD per unit of `cur` on `date` (or the latest earlier ECB date).
    async fx(date) {
      const p = P('fx', `${date}.json`);
      let rates = readJ(p);
      if (!rates) {
        const xml = await get('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml', { as: 'text' });
        rates = {};
        for (const [, d, body] of xml.matchAll(/<Cube time="(\d{4}-\d\d-\d\d)">([\s\S]*?)<\/Cube>/g)) {
          rates[d] = { EUR: 1 };
          for (const [, c, r] of body.matchAll(/currency="([A-Z]{3})" rate="([\d.]+)"/g)) rates[d][c] = Number(r);
        }
        writeJ(p, rates);
      }
      const d = Object.keys(rates).filter(x => x <= date).sort().at(-1);
      if (!d) return { date: null, usdPer: () => null };
      const R = rates[d];
      return { date: d, source: 'ECB euro foreign exchange reference rates', usdPer: cur => (cur === 'USD' ? 1 : R[cur] && R.USD ? R.USD / R[cur] : null) };
    }
  };
}
