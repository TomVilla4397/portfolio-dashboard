// Offline data sources read from a directory of recorded or synthetic files (tests, local UI development).
// Layout: nasdaqlisted.txt, company_tickers_exchange.json, quotes.json, splits.json, ecb.json, companyfacts/<cik>.json
import fs from 'node:fs/promises';
import path from 'node:path';

export async function fixtureSources(dir) {
  const read = f => fs.readFile(path.join(dir, f), 'utf8');
  const json = async f => JSON.parse(await read(f));
  const opt = async f => { try { return await json(f); } catch { return null; } };
  const quotes = (await opt('quotes.json')) || {};
  const splits = (await opt('splits.json')) || {};
  const at = new Date().toISOString();
  return {
    nasdaqListed: async () => ({ text: await read('nasdaqlisted.txt'), url: `fixture:${dir}/nasdaqlisted.txt`, retrievedAt: at }),
    secTickers: async () => ({ json: await json('company_tickers_exchange.json'), url: 'fixture', retrievedAt: at }),
    yahooQuotes: async syms => ({ quotes: Object.fromEntries(syms.filter(s => quotes[s]).map(s => [s, quotes[s]])), errors: [], retrievedAt: at }),
    yahooChartPrice: async () => null,
    nasdaqScreener: async () => { const s = await opt('screener.json'); if (!s) throw new Error('no screener fixture'); return { rows: s, url: 'fixture', retrievedAt: at }; },
    companyFacts: async cik => { const f = await opt(`companyfacts/${cik}.json`); if (f && f.__fail) throw new Error(f.__fail); return f ? { ...f, retrievedAt: at } : { cik, facts: null, notFound: true }; },
    dailyFilers: null,
    ecb: async () => { const e = await opt('ecb.json'); if (!e) throw new Error('no ecb fixture'); return { ...e, url: 'fixture' }; },
    yahooFx: async () => ({}),
    yahooSplits: async s => { if (splits[s] === undefined) throw new Error('no split fixture'); return splits[s]; }
  };
}
