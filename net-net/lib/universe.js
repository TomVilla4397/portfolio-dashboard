// Universe construction from the Nasdaq Trader symbol directory (nasdaqlisted.txt).
// Every symbol gets a logged decision: included type, or exclusion reason. Nothing is silently dropped.

export const FINANCIAL_STATUS = { N: 'normal', D: 'deficient', E: 'delinquent', Q: 'bankrupt', G: 'deficient_bankrupt',
  H: 'deficient_delinquent', J: 'delinquent_bankrupt', K: 'deficient_delinquent_bankrupt' };

export function parseNasdaqListed(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').filter(Boolean);
  const header = lines.shift()?.split('|') || [];
  const need = ['Symbol', 'Security Name', 'Market Category', 'Test Issue', 'Financial Status', 'ETF'];
  for (const n of need) if (!header.includes(n)) throw new Error(`nasdaqlisted.txt: missing column ${n}`);
  let fileCreated = null;
  const rows = [];
  for (const l of lines) {
    if (l.startsWith('File Creation Time')) { fileCreated = l.split('|')[0].replace('File Creation Time:', '').trim(); continue; }
    const p = l.split('|');
    const r = Object.fromEntries(header.map((h, i) => [h, (p[i] ?? '').trim()]));
    rows.push(r);
  }
  if (!fileCreated) throw new Error('nasdaqlisted.txt: missing File Creation Time trailer (truncated download?)');
  return { rows, fileCreated };
}

// The security descriptor is the part after the last " - " in Nasdaq's Security Name ("Acme Inc. - Class A Common Stock").
export const descriptor = name => { const i = name.lastIndexOf(' - '); return i >= 0 ? name.slice(i + 3) : name; };

export function classifySecurity({ symbol, name, testIssue, etf, nextShares }) {
  const d = descriptor(name || ''), all = name || '';
  const ex = (type, reason) => ({ include: false, type, reason });
  const inc = (type, flags = []) => ({ include: true, type, reason: null, flags });
  if (!symbol) return ex('invalid', 'EMPTY_SYMBOL');
  if (testIssue === 'Y') return ex('test_issue', 'TEST_ISSUE');
  if (etf === 'Y') return ex('etf', 'ETF');
  if (nextShares === 'Y') return ex('nextshares', 'EXCHANGE_TRADED_MANAGED_FUND');
  if (/\bwarrants?\b/i.test(d)) return ex('warrant', 'WARRANT');
  if (/\brights?\b/i.test(d)) return ex('right', 'RIGHT');
  if (/\bunits?\b/i.test(d) && !/\bcommon units?\b/i.test(d)) return ex('unit', 'UNIT');
  if (/preferred|preference|\bpfd\b|perpetual/i.test(d)) return ex('preferred', /depositary/i.test(d) ? 'PREFERRED_DEPOSITARY' : 'PREFERRED');
  if (/depositary/i.test(d) && !/american depositary/i.test(d)) return ex('preferred', 'NON_ADS_DEPOSITARY_SHARES');
  if (/\bnotes?\b|debentures?|\bbonds?\b|subordinated|senior|exchange[- ]traded notes?|\bETNs?\b|\d+(\.\d+)?\s?%/i.test(d)) return ex('debt', 'DEBT');
  if (/\bfund\b|closed[- ]end/i.test(all) && !/ordinary shares|common stock/i.test(d)) return ex('fund', 'FUND_NAME');
  const fundFlag = /\bfund\b/i.test(all) ? ['FUND_NAME_REVIEW'] : [];
  if (/american depositary|\bADSs?\b|\bADRs?\b/i.test(d)) return inc('ads', fundFlag);
  if (/common stock|common shares|ordinary shares|class [a-z] (common|ordinary)|subordinate voting|\bvoting shares\b/i.test(d)) return inc('common', fundFlag);
  if (/common units?/i.test(d)) return inc('lp_common_units', ['LP_UNITS_REVIEW']);
  if (/shares of beneficial interest|beneficial interest/i.test(d)) return inc('beneficial_interest', ['BENEFICIAL_INTEREST_REVIEW']);
  if (/\bshares?\b|\bstock\b/i.test(d)) return inc('common', ['GENERIC_SHARES_DESCRIPTOR']);
  return inc('other_equity_review', ['SECURITY_TYPE_UNCLASSIFIED_REVIEW']);
}

export const normTicker = s => String(s || '').toUpperCase().replace(/[./]/g, '-');

// SEC company_tickers_exchange.json: { fields: [cik, name, ticker, exchange], data: [...] }
export function secTickerMap(json) {
  const f = json.fields; const ci = f.indexOf('cik'), ti = f.indexOf('ticker'), ni = f.indexOf('name'), ei = f.indexOf('exchange');
  const m = new Map();
  for (const r of json.data) m.set(normTicker(r[ti]), { cik: r[ci], name: r[ni], exchange: r[ei] });
  return m;
}

export function buildUniverse(listed, secMap) {
  const seen = new Map();
  const log = [];
  for (const r of listed.rows) {
    const symbol = r['Symbol'];
    const dup = seen.has(symbol);
    seen.set(symbol, (seen.get(symbol) || 0) + 1);
    const c = dup ? { include: false, type: 'duplicate', reason: 'DUPLICATE_SYMBOL_IN_DIRECTORY' }
      : classifySecurity({ symbol, name: r['Security Name'], testIssue: r['Test Issue'], etf: r['ETF'], nextShares: r['NextShares'] });
    const sec = secMap?.get(normTicker(symbol)) || null;
    log.push({ symbol, name: r['Security Name'], marketCategory: r['Market Category'], financialStatus: FINANCIAL_STATUS[r['Financial Status']] || r['Financial Status'] || null,
               include: c.include, type: c.type, reason: c.reason, flags: c.flags || [], cik: sec?.cik ?? null, secName: sec?.name ?? null });
  }
  const included = log.filter(x => x.include);
  const issuers = new Map();
  for (const x of included) {
    const key = x.cik ? `CIK${x.cik}` : `SYM:${x.symbol}`;
    if (!issuers.has(key)) issuers.set(key, { key, cik: x.cik, symbols: [] });
    issuers.get(key).symbols.push(x.symbol);
  }
  const duplicates = [...seen].filter(([, n]) => n > 1).map(([s]) => s);
  return { log, included, issuers: [...issuers.values()], duplicates, fileCreated: listed.fileCreated };
}
