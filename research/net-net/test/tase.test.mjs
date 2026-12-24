import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseDirectoryPage, robotsAllows, taseUniverse } from '../tase/universe.mjs';
import { runTase } from '../tase/scan-tase.mjs';
import { createGlobalSources } from '../global/sources.mjs';
import { GROUPS } from '../global/scan-global.mjs';

const PAGE = `<html><body><ul>
<li><a href="/c/teva"><div><span>Teva Pharmaceutical Industries Limited</span></div><div>TASE: TEVA</div><div>Israel</div><span>12 news</span></a></li>
<li><a href="/c/lumi"><h3>Bank Leumi Le-Israel B.M.</h3><p>TASE:</p><p>LUMI</p></a></li>
<li><a href="/c/dup"><h3>Teva again</h3><div>TASE: TEVA</div></a></li>
</ul><script>var x="TASE: FAKE"</script></body></html>`;

test('directory parser: symbols, names, duplicates, scripts ignored', () => {
  assert.deepEqual(parseDirectoryPage(PAGE), [{ symbol: 'TEVA', name: 'Teva Pharmaceutical Industries Limited' }, { symbol: 'LUMI', name: 'Bank Leumi Le-Israel B.M.' }]);
  assert.deepEqual(parseDirectoryPage('<p>no symbols</p>'), []);
});

test('directory parser: schema.org ItemList in the server-rendered page', () => {
  const j = { mainEntity: { '@type': 'ItemList', numberOfItems: 3, itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Teva Pharmaceutical Industries Limited', url: 'https://6ix.com/stock/tase-teva/teva-pharmaceutical-industries-ltd' },
    { '@type': 'ListItem', position: 2, name: 'Bank Leumi Le-Israel B.M.', url: 'https://6ix.com/stock/tase-lumi/bank-leumi-le-israel-bm' },
    { '@type': 'ListItem', position: 3, name: 'Breadcrumb', url: 'https://6ix.com/stocks' }] } };
  const html = `<head><script type="application/ld+json">${JSON.stringify(j)}</script></head><body>TASE: OTHER</body>`;
  assert.deepEqual(parseDirectoryPage(html), [{ symbol: 'TEVA', name: 'Teva Pharmaceutical Industries Limited' }, { symbol: 'LUMI', name: 'Bank Leumi Le-Israel B.M.' }]);
});

test('robots.txt is respected', () => {
  assert.equal(robotsAllows('User-agent: *\nDisallow: /stocks/', '/stocks/exchange/tase'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /admin', '/stocks/exchange/tase'), true);
  assert.equal(robotsAllows('User-agent: badbot\nDisallow: /\n', '/stocks/exchange/tase'), true);
  assert.equal(robotsAllows('', '/x'), true);
});

test('universe: blocked by robots gives an empty list with a note, never a partial claim', async () => {
  const u = await taseUniverse({ get: async url => (url.endsWith('robots.txt') ? 'User-agent: *\nDisallow: /stocks' : PAGE), pause: 0 });
  assert.equal(u.companies.length, 0); assert.match(u.notes[0], /robots/);
  const v = await taseUniverse({ get: async url => (url.endsWith('robots.txt') ? '' : url.includes('page=2') ? '<p></p>' : PAGE), pause: 0 });
  assert.deepEqual(v.companies.map(c => c.symbols[0].yahoo), ['TEVA.TA', 'LUMI.TA']);
});

// End to end with a mocked provider: a price of 1,500 agorot is 15 shekels before the market cap.
const S = (type, rows, cur = 'ILS') => ({ meta: { type: [type] }, [type]: rows.map(([d, v]) => ({ asOfDate: d, periodType: '12M', currencyCode: cur, reportedValue: { raw: v } })) });
const t = Date.parse('2026-12-10T15:30:00Z') / 1000;
const resp = (j, status = 200) => ({ status, ok: status < 400, json: async () => j, text: async () => (typeof j === 'string' ? j : JSON.stringify(j)) });
const fetchImpl = async url => {
  if (url.includes('ecb')) return resp('<Cube time="2026-12-10"><Cube currency="USD" rate="1.10"/><Cube currency="ILS" rate="4.00"/></Cube>');
  if (url.includes('timeseries/AAA.TA')) return resp({ timeseries: { result: [S('trailingOperatingCashFlow', [['2026-09-30', 210e6]]), S('trailingCapitalExpenditure', [['2026-09-30', -10e6]]),
    S('trailingNetIncomeCommonStockholders', [['2026-09-30', 30e6]]), S('quarterlyCurrentAssets', [['2026-09-30', 300e6]]), S('quarterlyTotalLiabilitiesNetMinorityInterest', [['2026-09-30', 100e6]]),
    S('quarterlyOrdinarySharesNumber', [['2026-09-30', 10e6]])] } });
  if (url.includes('chart/AAA.TA')) return resp({ chart: { result: [{ meta: { currency: 'ILA', gmtoffset: 7200, instrumentType: 'EQUITY', exchangeTimezoneName: 'Asia/Jerusalem' }, timestamp: [t], indicators: { quote: [{ close: [1500], volume: [200000] }] } }] } });
  return resp(null, 404);
};

test('TASE scan: agorot converted to shekels, missing issuers held, existing groups untouched', async () => {
  const before = Object.keys(GROUPS).filter(k => k !== 'tase').sort();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tase-'));
  const list = path.join(dir, 'list.txt'); fs.writeFileSync(list, 'AAA\nZZZ\n');
  const src = createGlobalSources({ cacheDir: path.join(dir, 'cache'), fetchImpl, pause: 0 });
  const res = await runTase({ src, get: async () => { throw new Error('not used'); }, asOf: '2026-12-10', listFile: list });
  const r = res.results.find(x => x.ticker === 'AAA.TA');
  assert.ok(r, 'AAA.TA scanned');
  const cap = r.capUSD;
  const expected = 15 * 10e6 * (1.10 / 4.00);   // 15 ILS × 10M shares × USD per ILS
  assert.ok(Math.abs(cap - expected) / expected < 1e-9, `cap ${cap} vs ${expected}`);
  assert.equal(r.currency, 'ILA'); assert.ok(Math.abs(r.fxRate - 0.01 * 1.10 / 4.00) < 1e-12, 'USD per agora');
  assert.equal(r.list, 'confirmed');
  assert.ok(res.held.some(h => h.ticker === 'ZZZ.TA' && /no fundamentals/.test(h.open[0])), 'issuer without data is held, not dropped');
  assert.equal(res.meta.universe.companies, 2);
  assert.deepEqual(Object.keys(GROUPS).filter(k => k !== 'tase').sort(), before);
});
