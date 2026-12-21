// TASE universe without the exchange's API: a public third-party company directory (6ix.com, "Tel Aviv Stock
// Exchange (TASE) stocks"), read page by page. It is a secondary list: the scan reports its size and does not
// claim it is complete. Symbols map to Yahoo as SYMBOL.TA. robots.txt is read first and respected.
import { yahooSymbol } from '../global/lib.js';

export const UNIVERSE_SOURCE = 'https://6ix.com/stocks/exchange/tase';

const text = s => s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, '\n')
  .replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ');

// Returns [{ symbol, name }] in page order. A name is the nearest preceding text line that is not a label or a count.
export function parseDirectoryPage(html) {
  // Server-rendered schema.org ItemList: [{ name, url: https://6ix.com/stock/tase-<symbol>/<slug> }]
  const ld = [], seenLd = new Set();
  for (const [, body] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    let j; try { j = JSON.parse(body); } catch { continue; }
    for (const it of j?.mainEntity?.itemListElement || []) {
      const m = String(it?.url || '').match(/\/stock\/tase-([a-z0-9][a-z0-9.\-]{0,11})\//i);
      if (!m) continue;
      const symbol = m[1].toUpperCase();
      if (!seenLd.has(symbol)) { seenLd.add(symbol); ld.push({ symbol, name: it.name || null }); }
    }
  }
  if (ld.length) return ld;
  const lines = text(html).split('\n').map(s => s.trim()).filter(Boolean), out = [], seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^TASE\s*:\s*([A-Z0-9][A-Z0-9.\-]{0,11})$/) || (lines[i] === 'TASE:' && /^[A-Z0-9][A-Z0-9.\-]{0,11}$/.test(lines[i + 1] || '') ? [null, lines[i + 1]] : null);
    if (!m || seen.has(m[1])) continue;
    seen.add(m[1]);
    let name = null;
    for (let j = i - 1; j >= Math.max(0, i - 6); j--) { const l = lines[j]; if (/^(TASE|Israel|\d[\d,.]*\s*\w*)$/i.test(l) || l.length < 2) continue; name = l; break; }
    out.push({ symbol: m[1], name });
  }
  return out;
}

export function robotsAllows(robots, path, agent = '*') {
  let applies = false, rules = [];
  for (const raw of (robots || '').split(/\r?\n/)) {
    const l = raw.replace(/#.*/, '').trim(); if (!l) continue;
    const [k, ...v] = l.split(':'); const val = v.join(':').trim();
    if (/^user-agent$/i.test(k)) applies = val === '*' || val.toLowerCase() === agent.toLowerCase();
    else if (applies && /^disallow$/i.test(k) && val) rules.push(val);
  }
  return !rules.some(r => path.startsWith(r));
}

export async function taseUniverse({ get, log = () => {}, maxPages = 20, pause = 1500, debug = null }) {
  const notes = [];
  let robots = '';
  try { robots = await get('https://6ix.com/robots.txt', { as: 'text' }); } catch (e) { notes.push(`robots.txt not read: ${e.message}`); }
  if (!robotsAllows(robots, '/stocks/exchange/tase')) return { companies: [], source: UNIVERSE_SOURCE, notes: ['directory disallowed by robots.txt: not read'] };
  const all = [], seen = new Set();
  for (let p = 1; p <= maxPages; p++) {
    let html;
    try { html = await get(p === 1 ? UNIVERSE_SOURCE : `${UNIVERSE_SOURCE}?page=${p}`, { as: 'text' }); } catch (e) { notes.push(`page ${p}: ${e.message}`); break; }
    if (p === 1 && debug) debug({ length: html.length, taseMentions: (html.match(/TASE/g) || []).length, head: html.slice(0, 1500).replace(/\s+/g, ' ') });
    const rows = parseDirectoryPage(html).filter(r => !seen.has(r.symbol));
    log(`TASE directory page ${p}: ${rows.length} new symbols`);
    if (!rows.length) break;
    for (const r of rows) { seen.add(r.symbol); all.push(r); }
    await new Promise(r => setTimeout(r, pause));
  }
  if (!all.length) notes.push('directory answered without any TASE symbol');
  const companies = all.map(r => ({ company: r.name || r.symbol, venue: 'TASE', symbols: [{ symbol: r.symbol, yahoo: yahooSymbol(r.symbol, 'TASE'), name: r.name || r.symbol, type: 'ordinary' }], excluded: [] }));
  return { companies, source: `${UNIVERSE_SOURCE} (third-party directory, ${all.length} companies; completeness not verified against the exchange)`, notes };
}
