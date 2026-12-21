// Writes the scan outputs (derived results only; no raw provider payloads).
import fs from 'node:fs';
import path from 'node:path';
import { isNum } from './util.js';

const cell = v => { const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function toCsv(rows, cols) { return [cols.join(','), ...rows.map(r => cols.map(c => cell(typeof c === 'function' ? c(r) : r[c])).join(','))].join('\n') + '\n'; }
const usdM = x => (isNum(x) ? (x / 1e6).toFixed(3) : '');

export function writeOutputs(dir, { meta, matches, held, coverage, entries, results }) {
  fs.mkdirSync(dir, { recursive: true });
  const w = (f, s) => fs.writeFileSync(path.join(dir, f), s);
  w('run.json', JSON.stringify(meta, null, 1));
  w('matches.json', JSON.stringify({ ...meta, matches }, null, 1));
  w('scan.json', JSON.stringify({ ...meta, matches, held, coverage, entries, results }));   // everything above in one file, for the Research UI build step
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
  const R = results || [];
  const RES_COLS = ['list', 'screen', 'ticker', 'allClasses', 'company', 'venue', 'mic', 'country', 'currency', 'price', 'priceDate', 'cap_usd_m', 'fxRate', 'fxDate',
    'fcf_reported_usd_m', 'fcf_normalized_usd_m', 'wc_release_usd_m', 'earnings_reported_usd_m', 'earnings_normalized_usd_m', 'pe', 'pe_normalized',
    'ncav_usd_m', 'nnwc_usd_m', 'cash_usd_m', 'sti_usd_m', 'debt_usd_m', 'liabilities_usd_m', 'shares', 'sharesAsOf', 'lender', 'lender_fcf_usd_m', 'dilution_12m', 'median_daily_value_usd', 'periodEnd', 'bsDate',
    'rule1', 'rule2', 'rule3', 'rule4', 'classic', 'classic_why', 'interesting', 'interesting_tests', 'interesting_flags', 'open', 'cik', 'sources'];
  const range = (lo, hi) => (isNum(lo) || isNum(hi) ? `${usdM(lo)}..${usdM(hi)}` : '');
  const flat = x => ({ ...x, cap_usd_m: usdM(x.capUSD), fcf_reported_usd_m: usdM(x.fcfReportedUSD), fcf_normalized_usd_m: usdM(x.fcfNormalizedUSD),
    wc_release_usd_m: usdM(x.workingCapitalReleaseUSD), earnings_reported_usd_m: usdM(x.earningsReportedUSD), earnings_normalized_usd_m: usdM(x.earningsNormalizedUSD),
    pe: isNum(x.pe) ? x.pe.toFixed(2) : '', pe_normalized: isNum(x.peNormalized) ? x.peNormalized.toFixed(2) : '',
    ncav_usd_m: range(x.ncavLoUSD, x.ncavHiUSD), nnwc_usd_m: range(x.nnwcLoUSD, x.nnwcHiUSD), lender_fcf_usd_m: usdM(x.lenderFcfUSD),
    dilution_12m: isNum(x.dilution) ? (100 * x.dilution).toFixed(1) + '%' : '', median_daily_value_usd: x.liquidity ? Math.round(x.liquidity.medianDailyUSD) : '',
    cash_usd_m: usdM(x.bs?.cash), sti_usd_m: usdM(isNum(x.bs?.sti) ? x.bs.sti : x.bs?.stiUnsuffixed),
    debt_usd_m: isNum(x.bs?.debtCurrent) || isNum(x.bs?.debtNoncurrent) ? usdM((x.bs.debtCurrent || 0) + (x.bs.debtNoncurrent || 0)) : '', liabilities_usd_m: usdM(x.bs?.liabilities),
    rule1: x.rules?.r1, rule2: x.rules?.r2, rule3: x.rules?.r3, rule4: x.rules?.r4, classic: x.classic?.status, classic_why: x.classic?.why,
    interesting: x.interesting?.status, interesting_tests: (x.interesting?.tests || []).map(t => `${t.id}=${isNum(t.value) ? t.value.toFixed(2) : 'n/a'}:${t.pass === null ? '?' : t.pass ? 'pass' : 'fail'}`).join(' '),
    interesting_flags: (x.interesting?.flags || []).join('; '),
    open: (x.open || []).join('; '), sources: (x.sources || []).join(' ') });
  w('results.csv', toCsv(R.map(flat), RES_COLS));
  w('interesting.csv', toCsv(R.filter(x => x.interesting?.status === 'Yes' && x.list !== 'confirmed').map(flat), RES_COLS));
  w('classic.csv', toCsv(R.filter(x => x.classic?.status === 'Confirmed').map(flat), RES_COLS));
  w('entries.csv', toCsv(entries.map(e => ({ ...e, ceiling: e.ceilingPrice.toFixed(4), fcf_usd_m: usdM(e.fcfUSD), earnings_usd_m: usdM(e.earningsUSD) })),
    ['ticker', 'venue', 'cik', 'shares', 'sharesAsOf', 'fcf_usd_m', 'earnings_usd_m', 'ceiling', 'binding', 'price', 'priceTime', 'status']));
}
