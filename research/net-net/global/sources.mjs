// Network sources for the non-U.S. scan. Free, public endpoints only, plain requests (no spoofed headers, no sign-in, no keys).
// Raw payloads are cached under research/net-net/.cache (git-ignored) and never written to the outputs.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { TS_TYPES, VENUES, euronextVenue, classifyInstrument, yahooSymbol, companyKey } from './lib.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const UA = { 'User-Agent': 'Mozilla/5.0' };

export function createGlobalSources({ cacheDir, fetchImpl = fetch, log = () => {}, pause = 300 } = {}) {
  const P = (...a) => path.join(cacheDir, ...a);
  const readJ = p => (fs.existsSync(p) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(p))) : null);
  const writeJ = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, zlib.gzipSync(JSON.stringify(v))); return v; };
  const state = { calls: 0, rateLimited: 0, consecutive429: 0, blocked: false };
  async function get(url, { as = 'json', tries = 4 } = {}) {
    if (state.blocked) throw new Error('stopped: provider rate limit');
    let err;
    for (let i = 0; i < tries; i++) {
      try {
        state.calls++;
        const r = await fetchImpl(url, { headers: UA });
        if (r.status === 404) { await sleep(pause); state.consecutive429 = 0; return null; }
        if (r.status === 429 || r.status >= 500) {
          if (r.status === 429) { state.rateLimited++; state.consecutive429++; if (state.consecutive429 >= 25) { state.blocked = true; throw new Error('stopped: provider rate limit'); } }
          err = new Error(`HTTP ${r.status}`); await sleep(4000 * (i + 1)); continue;
        }
        if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
        const v = as === 'json' ? await r.json() : await r.text();
        state.consecutive429 = 0;
        await sleep(pause);
        return v;
      } catch (e) { if (state.blocked || e.status) throw e; err = e; await sleep(1000 * (i + 1)); }
    }
    throw err;
  }
  const cached = async (p, fn) => readJ(p) ?? writeJ(p, await fn());

  // ---- Universes. Each returns { companies: [{ company, venue, symbols: [{ symbol, yahoo, name }], excluded: [...] }], source } ----
  async function tmx(kind, date) {   // kind: 'tsx' | 'tsxv'
    const url = `https://www.tsx.com/json/company-directory/search/${kind}/%5E*`;
    const j = await cached(P('dirs', `${date}-${kind}.json.gz`), () => get(url));
    const venue = kind === 'tsx' ? 'TSX' : 'TSXV';
    const companies = [];
    for (const c of j?.results || []) {
      const ins = (c.instruments?.length ? c.instruments : [{ symbol: c.symbol, name: c.name }]);
      const keep = [], drop = [];
      for (const i of ins) {
        const k = classifyInstrument({ symbol: i.symbol, name: `${c.name} ${i.name || ''}`, venue });
        (k.include ? keep : drop).push({ symbol: i.symbol, yahoo: yahooSymbol(i.symbol, venue), name: i.name || c.name, type: k.type });
      }
      companies.push({ company: c.name, venue, symbols: keep, excluded: drop });
    }
    return { companies, source: url };
  }
  async function cse(date) {
    const url = 'https://webapi.thecse.com/trading/listed/market/security_maintenance.json';
    const j = await cached(P('dirs', `${date}-cse.json.gz`), () => get(url));
    const list = Array.isArray(j?.full_list) ? j.full_list : Object.values(j?.full_list || {});
    const key = (o, re) => Object.keys(o || {}).find(k => re.test(k));
    const by = new Map();
    for (const o of list) {
      if (!o || typeof o !== 'object') continue;
      const ks = key(o, /^(symbol|ticker)$/i) || key(o, /symbol|ticker/i), kn = key(o, /^(name|issuer|company|security_?name|issuer_?name)$/i) || key(o, /name/i);
      const kt = key(o, /^(type|security_?type|class|category)$/i);
      if (!ks) continue;
      const symbol = String(o[ks]).trim(), name = String(o[kn] ?? '').trim(), type = kt ? String(o[kt]) : '';
      const k = classifyInstrument({ symbol, name: `${name} ${/warrant|right|debenture|unit|pref|bond|note/i.test(type) ? type : ''}`, venue: 'CSE' });
      const ck = companyKey(name) || symbol;
      const c = by.get(ck) || { company: name || symbol, venue: 'CSE', symbols: [], excluded: [] };
      (k.include ? c.symbols : c.excluded).push({ symbol, yahoo: yahooSymbol(symbol, 'CSE'), name, type: k.type });
      by.set(ck, c);
    }
    return { companies: [...by.values()], source: url, fields: list[0] ? Object.keys(list[0]).join(' ') : null };
  }
  async function euronext(date) {
    const url = 'https://live.euronext.com/en/pd_es/data/stocks/download?mics=dm_all_stock';
    const p = P('dirs', `${date}-euronext.csv`);
    if (!fs.existsSync(p)) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, await get(url, { as: 'text' })); }
    const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
    const head = lines.findIndex(l => /^Name;ISIN;Symbol;Market/.test(l));
    const split = l => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ';' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
    const by = new Map(), offVenue = [];
    for (const l of lines.slice(head + 1)) {
      const f = split(l); if (f.length < 5 || !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(f[1] || '')) continue;
      const [name, isin, symbol, market, currency] = f;
      const venue = euronextVenue(market);
      if (!venue) { offVenue.push({ name, isin, symbol, market }); continue; }
      const k = classifyInstrument({ symbol, name, venue });
      const ck = `${venue}|${companyKey(name) || isin}`;
      const c = by.get(ck) || { company: name, venue, symbols: [], excluded: [], isin };
      (k.include ? c.symbols : c.excluded).push({ symbol, yahoo: yahooSymbol(symbol, venue), name, isin, currency, market, type: k.type });
      by.set(ck, c);
    }
    return { companies: [...by.values()], source: url, offVenue: offVenue.length };
  }
  // Nasdaq Nordic: tried once; reported as not covered if the public list does not answer in a usable form.
  async function nordic(date) {
    const markets = [['STO', 'Stockholm'], ['HEL', 'Helsinki'], ['CPH', 'Copenhagen'], ['ICE', 'Iceland']];
    const companies = [], notes = [], seen = new Set();
    for (const [cat, pre] of [['MAIN_MARKET', 'Nasdaq'], ['FIRST_NORTH', 'First North']]) for (const [mk, city] of markets) {
      const venue = `${pre} ${city}`;
      const url = `https://api.nasdaq.com/api/nordic/screener/shares?category=${cat}&tableonly=false&market=${mk}`;
      let j = null;
      try { j = await cached(P('dirs', `${date}-nordic-${cat}-${mk}.json.gz`), () => get(url)); } catch (e) { notes.push(`${venue}: ${e.message}`); continue; }
      const rows = j?.data?.instrumentListing?.rows || j?.data?.rows || j?.data?.table?.rows || [];
      if (!rows.length) { notes.push(`${venue}: list answered without rows`); continue; }
      const by = new Map();
      for (const r of rows) {
        const symbol = r.symbol || r.ticker, name = r.fullName || r.name || r.companyName;
        if (!symbol || seen.has(symbol)) continue;
        seen.add(symbol);
        const k = classifyInstrument({ symbol, name, venue });
        const ck = companyKey(name) || symbol;
        const c = by.get(ck) || { company: name, venue, symbols: [], excluded: [] };
        (k.include ? c.symbols : c.excluded).push({ symbol, yahoo: yahooSymbol(symbol, venue), name, currency: r.currency, type: k.type });
        by.set(ck, c);
      }
      companies.push(...by.values());
    }
    return { companies, source: 'api.nasdaq.com nordic screener', notes };
  }
  // TASE: the exchange's own site and API refuse automated requests (HTTP 403), and this scan does not work around that.
  // A symbol list supplied by the user in the repo (one TASE symbol per line) is used if present.
  function tase(file) {
    if (!file || !fs.existsSync(file)) return { companies: [], source: null, notes: ['TASE list not available: tase.co.il refuses automated requests (HTTP 403); no free machine-readable list found'] };
    const syms = fs.readFileSync(file, 'utf8').split(/\r?\n/).map(s => s.replace(/#.*/, '').trim()).filter(Boolean);
    return { companies: syms.map(s => ({ company: s, venue: 'TASE', symbols: [{ symbol: s, yahoo: yahooSymbol(s, 'TASE'), name: s, type: 'ordinary' }], excluded: [] })), source: `file ${path.basename(file)}` };
  }

  // ---- Yahoo ----
  async function timeseries(sym, date) {
    const p = P('yts', date, `${sym}.json.gz`);
    const c = readJ(p); if (c) return c;
    const p1 = Math.floor(Date.parse('2023-06-01') / 1000), p2 = Math.floor(Date.parse(date) / 1000) + 86400;
    const url = `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(sym)}?symbol=${encodeURIComponent(sym)}&type=${TS_TYPES.join(',')}&period1=${p1}&period2=${p2}`;
    const j = await get(url);
    const result = (j?.timeseries?.result || []).filter(r => r?.meta?.type?.[0] && r[r.meta.type[0]]?.length);
    return writeJ(p, { timeseries: { result }, url: url.replace(/&type=[^&]+/, '&type=…') });
  }
  async function chart(sym, date) {
    const p = P('ych400', date, `${sym}.json.gz`);   // 400 days, so a split after the share-count date shows up
    const c = readJ(p); if (c) return c;
    const p2 = Math.floor(Date.parse(date) / 1000) + 2 * 86400, p1 = p2 - 400 * 86400;
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=${p1}&period2=${p2}&interval=1d&events=split`;
    const j = await get(url);
    const r = j?.chart?.result?.[0];
    if (!r) return writeJ(p, { symbol: sym, error: j?.chart?.error?.description || 'no data', url });
    const q = r.indicators?.quote?.[0] || {};
    return writeJ(p, { symbol: sym, url, meta: r.meta, t: r.timestamp || [], c: q.close || [], v: q.volume || [], splits: Object.values(r.events?.splits || {}) });
  }
  async function fx(date) {
    const p = P('fx', `global-${date}.json.gz`);
    const rates = await cached(p, async () => {
      const xml = await get('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml', { as: 'text' });
      const R = {};
      for (const [, d, body] of xml.matchAll(/<Cube time="(\d{4}-\d\d-\d\d)">([\s\S]*?)<\/Cube>/g)) {
        R[d] = { EUR: 1 };
        for (const [, cur, r] of body.matchAll(/currency="([A-Z]{3})" rate="([\d.]+)"/g)) R[d][cur] = Number(r);
      }
      return R;
    });
    const d = Object.keys(rates).filter(x => x <= date).sort().at(-1);
    if (!d) return { date: null, usdPer: () => null };
    const R = rates[d];
    return { date: d, source: 'ECB euro foreign exchange reference rates', usdPer: cur => (cur === 'USD' ? 1 : R[cur] && R.USD ? R.USD / R[cur] : null) };
  }
  return { tmx, cse, euronext, nordic, tase, timeseries, chart, fx, state };
}
