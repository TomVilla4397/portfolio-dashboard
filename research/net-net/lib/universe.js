// Listing universe: official U.S. symbol directories, a venue registry (U.S. + major European venues) and security classification.
// Every directory line ends up in exactly one bucket with a reason; nothing is dropped silently.

// Venue registry. `adapter` names the code path that screens the venue; null = not screened (with the reason shown in coverage).
// Growth segments are listed as their own rows so they are never double counted with the main market.
export const VENUES = [
  { id: 'XNAS', name: 'Nasdaq', region: 'US', adapter: 'nasdaqtrader', code: 'Q' },
  { id: 'XNYS', name: 'NYSE', region: 'US', adapter: 'nasdaqtrader', code: 'N' },
  { id: 'XASE', name: 'NYSE American', region: 'US', adapter: 'nasdaqtrader', code: 'A' },
  { id: 'ARCX', name: 'NYSE Arca', region: 'US', adapter: 'nasdaqtrader', code: 'P' },
  { id: 'BATS', name: 'Cboe BZX', region: 'US', adapter: 'nasdaqtrader', code: 'Z' },
  { id: 'IEXG', name: 'IEX', region: 'US', adapter: 'nasdaqtrader', code: 'V' },
  { id: 'XNYS-TX', name: 'NYSE Texas (directory code F, not defined on the Nasdaq Trader definitions page)', region: 'US', adapter: 'nasdaqtrader', code: 'F' },
  { id: 'CODE-M', name: 'Directory code M (not defined on the Nasdaq Trader definitions page)', region: 'US', adapter: 'nasdaqtrader', code: 'M' },
  { id: 'OTC', name: 'U.S. OTC markets', region: 'US', adapter: null, reason: 'out of scope: not an exchange listing' }
];
const EU_REASON = 'not screened: no adapter yet; the official listing directory and ESEF filings were not reachable from the build environment';
for (const [id, name] of [
  ['XLON', 'London Stock Exchange Main Market'], ['XLON-AIM', 'LSE AIM (growth segment)'],
  ['XETR', 'Deutsche Börse Xetra / Frankfurt (Prime and General Standard)'], ['XETR-SCALE', 'Deutsche Börse Scale (growth segment)'],
  ['XPAR', 'Euronext Paris'], ['XAMS', 'Euronext Amsterdam'], ['XBRU', 'Euronext Brussels'], ['XDUB', 'Euronext Dublin'],
  ['XLIS', 'Euronext Lisbon'], ['XMIL', 'Euronext Milan'], ['XOSL', 'Euronext Oslo'],
  ['ALXP', 'Euronext Growth (all markets; growth segment)'], ['XMLI', 'Euronext Access (growth segment)'],
  ['EXGM', 'Euronext Growth Milan (growth segment)'], ['MERK', 'Euronext Expand Oslo (growth segment)'],
  ['XSWX', 'SIX Swiss Exchange'], ['XMAD', 'BME Spanish Exchanges'], ['BMEX-GROWTH', 'BME Growth (growth segment)'],
  ['XSTO', 'Nasdaq Stockholm'], ['XHEL', 'Nasdaq Helsinki'], ['XCSE', 'Nasdaq Copenhagen'], ['XICE', 'Nasdaq Iceland'],
  ['FNSE', 'Nasdaq First North (growth segment)'], ['XWBO', 'Wiener Börse'], ['XWAR', 'GPW Warsaw'], ['XATH', 'Athens Exchange']
]) VENUES.push({ id, name, region: 'Europe', adapter: null, reason: EU_REASON });

// Israel (new scope). TASE prices are quoted in agorot (ILA = ILS/100); filings are IFRS on MAYA, mostly in ILS, some in USD.
// Dual-listed Israeli issuers with a U.S. primary listing are screened through the U.S. adapter and must not be counted twice.
for (const [id, name] of [['XTAE', 'Tel Aviv Stock Exchange (main list, incl. TA-SME)'], ['XTAE-PREFERRED', 'TASE Preferred-Investors / TASE UP (not public trading)']])
  VENUES.push({ id, name, region: 'Israel', adapter: null,
    reason: id === 'XTAE' ? 'not screened: no adapter yet; the TASE securities list and MAYA filings were not reachable from the build environment'
                          : 'out of scope: not a public regular-session market' });

export const venueByCode = code => VENUES.find(v => v.code === code) || null;

// nasdaqlisted.txt: Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares
// otherlisted.txt:  ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol
export function parseDirectory(text, kind) {
  const lines = String(text).replace(/\r/g, '').split('\n').filter(Boolean);
  const header = lines.shift()?.split('|') || [];
  const trailer = lines.findIndex(l => l.startsWith('File Creation Time'));
  if (trailer < 0) throw new Error(`${kind}: missing File Creation Time trailer (truncated download?)`);
  const fileCreated = lines[trailer].split('|')[0].replace('File Creation Time:', '').trim();
  const rows = lines.slice(0, trailer).map(l => Object.fromEntries(header.map((h, i) => [h, (l.split('|')[i] ?? '').trim()])));
  return rows.map(r => kind === 'nasdaq'
    ? { symbol: r['Symbol'], name: r['Security Name'], code: 'Q', etf: r['ETF'], test: r['Test Issue'], financialStatus: r['Financial Status'] }
    : { symbol: r['ACT Symbol'], name: r['Security Name'], code: r['Exchange'], etf: r['ETF'], test: r['Test Issue'], financialStatus: null })
    .map(r => ({ ...r, fileCreated }));
}

const descriptor = name => { const i = name.lastIndexOf(' - '); return i >= 0 ? name.slice(i + 3) : name; };
// Security type from the directory name. Same rules as net-net/lib/universe.js (PR #3), plus fund/trust names.
export function classifySecurity({ symbol, name = '', etf, test }) {
  const d = descriptor(name), all = name;
  const ex = reason => ({ include: false, reason });
  if (!symbol) return ex('EMPTY_SYMBOL');
  if (test === 'Y') return ex('TEST_ISSUE');
  if (etf === 'Y') return ex('ETF');
  if (/[$^]/.test(symbol)) return ex('PREFERRED');
  if (/\bwarrants?\b/i.test(d)) return ex('WARRANT');
  if (/\brights?\b/i.test(d)) return ex('RIGHT');
  if (/\bunits?\b/i.test(d) && !/\bcommon units?\b/i.test(d)) return ex('UNIT');
  if (/preferred|preference|\bpfd\b|perpetual/i.test(d)) return ex('PREFERRED');
  if (/depositary/i.test(d) && !/american depositary/i.test(d)) return ex('NON_ADS_DEPOSITARY');
  if (/\bnotes?\b|debentures?|\bbonds?\b|subordinated|senior|\bETNs?\b|\d+(\.\d+)?\s?%/i.test(d)) return ex('DEBT');
  if (/common units?|limited partnership|\bL\.?P\.?\b.*units/i.test(all)) return ex('LP_UNITS');
  if (/\bfund\b|closed[- ]end|\bincome trust\b|\bterm trust\b|municipal|royalty trust/i.test(all)) return ex('FUND_OR_TRUST_NAME');
  if (/american depositary|\bADSs?\b|\bADRs?\b/i.test(d)) return { include: true, type: 'ads' };
  return { include: true, type: 'common' };
}

// SEC company_tickers_exchange.json layout: { fields: [cik, name, ticker, exchange], data: [[...], ...] }
export const normTicker = s => String(s || '').toUpperCase().replace(/[./]/g, '-');
export function tickerMap(json) {
  const f = json.fields, ci = f.indexOf('cik'), ti = f.indexOf('ticker'), ni = f.indexOf('name');
  const out = new Map();
  for (const r of json.data) out.set(normTicker(r[ti]), { cik: Number(r[ci]), name: r[ni] });
  return out;
}

// SEC-record exclusions: blank checks, investment funds, royalty trusts.
export function secExclusion(subs, name = '') {
  if (!subs) return null;
  const sic = String(subs.sic || '');
  if (sic === '6770') return 'blank-check company (SEC SIC 6770)';
  if (sic === '6726' || sic === '6722') return `investment fund (SEC SIC ${sic})`;
  if (sic === '6792' && /trust/i.test(subs.name || name)) return 'royalty trust (SEC SIC 6792)';
  if ((subs.entityType === 'investment' || !sic) && /fund|trust|income|municipal/i.test(subs.name || name)) return 'closed-end fund / investment trust (SEC record has no operating SIC)';
  return null;
}
