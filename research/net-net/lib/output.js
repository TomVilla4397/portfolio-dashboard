// Writes the scan outputs (derived results only; no raw provider payloads).
import fs from 'node:fs';
import path from 'node:path';
import { isNum } from './util.js';

const cell = v => { const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function toCsv(rows, cols) { return [cols.join(','), ...rows.map(r => cols.map(c => cell(typeof c === 'function' ? c(r) : r[c])).join(','))].join('\n') + '\n'; }
const usdM = x => (isNum(x) ? (x / 1e6).toFixed(3) : '');

export function writeOutputs(dir, { meta, matches, held, coverage, entries }) {
  fs.mkdirSync(dir, { recursive: true });
  const w = (f, s) => fs.writeFileSync(path.join(dir, f), s);
  w('run.json', JSON.stringify(meta, null, 1));
  w('matches.json', JSON.stringify({ ...meta, matches }, null, 1));
  w('scan.json', JSON.stringify({ ...meta, matches, held, coverage, entries }));   // everything above in one file, for the Research UI build step
  w('matches.csv', toCsv(matches.map(x => ({ ...x,
    cap_usd_m: usdM(x.capUSD), fcf_usd_m: usdM(x.fcfUSD), earnings_usd_m: usdM(x.earningsUSD), pe: x.pe.toFixed(2),
    nnwc_usd_m: `${usdM(x.nnwcSecondPass.loUSD)}..${usdM(x.nnwcSecondPass.hiUSD)}`,
    one_offs: x.oneOffs.items.map(o => `${o.label} ${usdM(o.valueUSD)}M (${o.period}${o.partial ? ', partial window' : ''})`).join('; '),
    fcf_less_one_off_inflows_usd_m: usdM(x.oneOffs.fcfLessOneOffsUSD),
    filings: [...new Set([...(x.evidence.ocf?.parts || []), ...(x.evidence.earnings?.parts || [])].map(p => p.url))].join(' ') })),
    ['ticker', 'company', 'venue', 'mic', 'currency', 'price', 'priceTime', 'priceBasis', 'shares', 'sharesAsOf', 'cap_usd_m', 'fcf_usd_m', 'earnings_usd_m', 'pe',
     'nnwc_usd_m', 'one_offs', 'fcf_less_one_off_inflows_usd_m', 'cik', 'filings']));
  w('held.csv', toCsv(held.map(h => ({ ...h, open: h.open.join('; ') })), ['ticker', 'allClasses', 'company', 'venue', 'mic', 'cik', 'category', 'open']));
  w('coverage.csv', toCsv(coverage, ['venue', 'mic', 'region', 'screened', 'reason', 'lines', 'nonOrdinary', 'ordinary', 'capAbove', 'excluded', 'missingIssuer', 'fail', 'held', 'match']));
  w('entries.csv', toCsv(entries.map(e => ({ ...e, ceiling: e.ceilingPrice.toFixed(4), fcf_usd_m: usdM(e.fcfUSD), earnings_usd_m: usdM(e.earningsUSD) })),
    ['ticker', 'venue', 'cik', 'shares', 'sharesAsOf', 'fcf_usd_m', 'earnings_usd_m', 'ceiling', 'binding', 'price', 'priceTime', 'status']));
}
