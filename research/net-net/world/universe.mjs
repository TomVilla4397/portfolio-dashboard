// Universe from Yahoo's screener: every ordinary share of a region below a local-currency cap. One source for Europe and Tel Aviv.
// Prefilter: NCAV can never exceed book equity, so a share priced above 1.5 × book cannot pass any NCAV test (the margin covers a
// stale provider book value). A missing book value is kept, never dropped.
// Secondary source: the scan reports the provider's own total next to the number of rows received.
import { classifyInstrument, companyKey } from '../global/lib.js';
import { usdPerQuoteUnit } from '../lib/research.js';

export const PB_MAX = 1.5;

// region → [unit in which the provider states the market cap, { Yahoo exchange code: venue in global/lib.js }, Yahoo suffix]. Other exchange codes are cross-listings and are dropped.
export const REGIONS = Object.freeze({
  fr: ['EUR', { PAR: 'Euronext Paris' }, '.PA'], nl: ['EUR', { AMS: 'Euronext Amsterdam' }, '.AS'], be: ['EUR', { BRU: 'Euronext Brussels' }, '.BR'], pt: ['EUR', { LIS: 'Euronext Lisbon' }, '.LS'],
  ie: ['EUR', { ISE: 'Euronext Dublin' }, '.IR'], it: ['EUR', { MIL: 'Euronext Milan' }, '.MI'], no: ['NOK', { OSL: 'Oslo Børs' }, '.OL'],
  gb: ['GBp', { LSE: 'London' }, '.L'], de: ['EUR', { GER: 'Xetra' }, '.DE'], ch: ['CHF', { EBS: 'Zurich' }, '.SW'],
  es: ['EUR', { MCE: 'Madrid' }, '.MC'], at: ['EUR', { VIE: 'Vienna' }, '.VI'], pl: ['PLN', { WSE: 'Warsaw' }, '.WA'], gr: ['EUR', { ATH: 'Athens' }, '.AT'],
  se: ['SEK', { STO: 'Nasdaq Stockholm' }, '.ST'], fi: ['EUR', { HEL: 'Nasdaq Helsinki' }, '.HE'], dk: ['DKK', { CPH: 'Nasdaq Copenhagen' }, '.CO'], is: ['ISK', { ICE: 'Nasdaq Iceland' }, '.IC'],
  il: ['ILA', { TLV: 'TASE' }, '.TA']
});
export const WORLD_GROUPS = Object.freeze({ euronext: ['fr', 'nl', 'be', 'pt', 'ie', 'it', 'no'], uk: ['gb'], west: ['ch', 'es', 'de', 'at'], east: ['pl', 'gr', 'se', 'fi', 'dk', 'is'], israel: ['il'] });
const UA = { 'User-Agent': 'Mozilla/5.0' }, sleep = ms => new Promise(r => setTimeout(r, ms));

// Pure: provider quotes → companies (share classes of one issuer on one venue collapse into one row).
export function priceToBook(q, fx) {
  const p = q.regularMarketPrice, b = q.bookValue, u = usdPerQuoteUnit(fx, q.currency), v = q.financialCurrency ? fx.usdPer(q.financialCurrency) : null;
  return p > 0 && Number.isFinite(b) && u > 0 && v > 0 ? (b <= 0 ? Infinity : (p * u) / (b * v)) : null;
}
export function toCompanies(quotes, region, fx) {
  const [, exch] = REGIONS[region], by = new Map(), dropped = {};
  for (const q of quotes) {
    const venue = exch[q.exchange];
    if (!venue || q.quoteType !== 'EQUITY') { dropped[q.exchange] = (dropped[q.exchange] || 0) + 1; continue; }
    if (venue === 'London' && /^0/.test(q.symbol)) { dropped['LSE foreign line'] = (dropped['LSE foreign line'] || 0) + 1; continue; }
    if (priceToBook(q, fx) > PB_MAX) { dropped['price > 1.5 × book'] = (dropped['price > 1.5 × book'] || 0) + 1; continue; }
    const name = q.longName || q.shortName || q.symbol, k = classifyInstrument({ symbol: q.symbol.replace(/\.[A-Z]+$/, ''), name, venue });
    const key = `${venue}|${companyKey(name) || q.symbol}`, c = by.get(key) || { company: name, venue, symbols: [], excluded: [] };
    (k.include ? c.symbols : c.excluded).push({ symbol: q.symbol, yahoo: q.symbol, name, type: k.type });
    by.set(key, c);
  }
  return { companies: [...by.values()], dropped };
}

export async function session(fetchImpl = fetch) {
  const r = await fetchImpl('https://fc.yahoo.com', { headers: UA }).catch(() => null);
  const cookie = (r?.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
  for (let i = 0; i < 6; i++) {
    for (const host of ['query1', 'query2']) {
      const c = await fetchImpl(`https://${host}.finance.yahoo.com/v1/test/getcrumb`, { headers: { ...UA, cookie } }).catch(() => null), t = c?.ok ? (await c.text()).trim() : '';
      if (t && t.length < 30 && !/\s/.test(t)) return { host, cookie, crumb: t };
    }
    await sleep(5000 * (i + 1));
  }
  throw new Error('Yahoo did not issue a session (rate limit): try again later');
}

export async function worldUniverse({ region, capMaxUSD, fx, fetchImpl = fetch, ses, pause = 400, log = () => {} }) {
  const [cur] = REGIONS[region], rate = usdPerQuoteUnit(fx, cur);
  if (!(rate > 0)) throw new Error(`no ECB rate for ${cur}`);
  const s = ses || await session(fetchImpl), limit = Math.round(capMaxUSD / rate), quotes = [];
  let total = null;
  for (let offset = 0; total == null || offset < total; offset += 250) {
    const body = { size: 250, offset, sortField: 'ticker', sortType: 'ASC', quoteType: 'EQUITY', userId: '', userIdType: 'guid',
      query: { operator: 'AND', operands: [{ operator: 'EQ', operands: ['region', region] }, { operator: 'LT', operands: ['intradaymarketcap', limit] }] } };
    let r; for (let i = 0; i < 4; i++) { r = await fetchImpl(`https://${s.host}.finance.yahoo.com/v1/finance/screener?crumb=${encodeURIComponent(s.crumb)}`, { method: 'POST', headers: { ...UA, cookie: s.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (r.ok) break; await sleep(4000 * (i + 1)); }
    if (!r.ok) throw new Error(`screener ${region}: HTTP ${r.status}`);
    const x = (await r.json())?.finance?.result?.[0]; total = x?.total ?? 0;
    if (!x?.quotes?.length) break;
    quotes.push(...x.quotes); await sleep(pause);
  }
  const { companies, dropped } = toCompanies(quotes, region, fx);
  const note = `${region}: provider total ${total}, received ${quotes.length}, issuers ${companies.length}, dropped ${JSON.stringify(dropped)}`;
  log(note);
  return { companies, source: 'Yahoo Finance screener', notes: [note], complete: quotes.length >= total };
}
