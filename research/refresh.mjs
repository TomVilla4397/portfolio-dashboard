#!/usr/bin/env node
// רענון הבחירה: סריקה, סינון, רמות, והשוואה לרשימה הקודמת. מחקר בלבד, אין ביצוע פקודות.
// שימוש: SEC_USER_AGENT="Name email" node research/refresh.mjs [--asof YYYY-MM-DD] [--skip-scan] [--cik-map FILE]
// הפלט: research/net-net/out/<asof>/review.md (מקומי, לא ב-Git). הוא לא משנה את shortlist.json: שם חדש נכנס רק אחרי אימות מול הדוח המקורי.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const LIMITS = Object.freeze({ capToNcavMax: 0.75, minYearsOfBurn: 5, dilutionMax: 0.25, bsMaxAgeDays: 200, bsMaxAgeDaysUS: 430 });
const numOr = x => { const v = parseFloat(String(x ?? '').replace('%', '')); return Number.isFinite(v) ? v : null; };
const age = (d, asOf) => (d ? (Date.parse(asOf) - Date.parse(d)) / 864e5 : Infinity);

export function parseCsv(t) {
  const rows = []; let r = [], f = '', q = false; t = t.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { r.push(f); f = ''; } else if (c === '\n') { r.push(f.replace(/\r$/, '')); rows.push(r); r = []; f = ''; } else f += c; }
  if (f || r.length) { r.push(f); rows.push(r); }
  const [h, ...b] = rows; return b.filter(x => x.length > 1).map(x => Object.fromEntries(h.map((k, i) => [k, x[i] ?? ''])));
}
// null = עובר לבדיקה ידנית; אחרת סיבת הדחייה
export function reject(x, asOf, us = false, L = LIMITS) {
  const cap = numOr(x.cap_usd_m), ncav = numOr(x.ncav_usd_m), dil = numOr(x.dilution_12m), fcf = [numOr(x.fcf_reported_usd_m), numOr(x.fcf_normalized_usd_m)].filter(v => v != null);
  if (!(cap > 0)) return 'שווי שוק לא מאומת';
  if (!(ncav > 0) || cap / ncav > L.capToNcavMax) return 'אין מרווח ביטחון';
  if (!(numOr(x.nnwc_usd_m) > 0)) return 'NNWC שלילי או לא ידוע';
  if (!(numOr(x.median_daily_value_usd) > 0)) return 'לא נסחרת';
  if (x.lender && !/^(false|no|0)$/i.test(x.lender)) return 'חברת אשראי';
  if (age(x.bsDate, asOf) > (us ? L.bsMaxAgeDaysUS : L.bsMaxAgeDays)) return 'מאזן ישן';
  if (dil != null && Math.abs(dil) / 100 > L.dilutionMax) return 'דילול או מספר מניות לא יציב';
  if (fcf.length && Math.min(...fcf) < 0 && ncav / -Math.min(...fcf) < L.minYearsOfBurn) return 'שורפת מזומן מהר';
  return null;
}
export function review({ rows, shortlist, levels, asOf }) {
  const known = new Set(shortlist.companies.map(c => c.ticker)), lv = Object.fromEntries(levels.map(l => [l.ticker, l]));
  const pass = rows.filter(x => !reject(x, asOf, x.us)).sort((a, b) => numOr(a.cap_usd_m) / numOr(a.ncav_usd_m) - numOr(b.cap_usd_m) / numOr(b.ncav_usd_m));
  const seen = pass.filter(x => !known.has(x.ticker));
  const active = shortlist.companies.filter(c => c.bs).map(c => { const l = lv[c.ticker], stale = age(c.bsDate, asOf) > LIMITS.bsMaxAgeDays;
    return { c, l, note: !l ? 'אין מחיר' : stale ? 'המאזן ישן: לאמת דוח חדש לפני הכול' : l.price <= l.levels.maxEntry ? 'בטווח הכניסה' : 'יקרה מהכניסה' }; });
  return { fresh: seen, active };
}
const md = ({ fresh, active }, asOf, cov) => `# רענון ${asOf}\n\nמחירים מ-Yahoo, מקור משני. מחקר בלבד.\n\n## הרשימה הקיימת\n\n| חברה | סטטוס | מחיר | כניסה עד | מצב |\n|---|---|---:|---:|---|\n${active.map(({ c, l, note }) => `| ${c.name} (${c.ticker}) | ${c.status} | ${l ? l.price.toFixed(2) : '-'} | ${l ? l.levels.maxEntry.toFixed(2) : '-'} | ${note} |`).join('\n')}\n\n## שמות חדשים לבדיקה מול הדוח המקורי (${fresh.length})\n\n| חברה | שווי/NCAV | NNWC (מ׳ $) | מאזן | מחזור יומי ($) |\n|---|---:|---:|---|---:|\n${fresh.map(x => `| ${x.company} (${x.ticker}) | ${(numOr(x.cap_usd_m) / numOr(x.ncav_usd_m)).toFixed(2)} | ${x.nnwc_usd_m.split('..')[0]} | ${x.bsDate} | ${Math.round(numOr(x.median_daily_value_usd) || 0)} |`).join('\n')}\n\n## כיסוי\n\n${cov.join('\n')}\n`;

const here = path.dirname(fileURLToPath(import.meta.url));
async function main() {
  const a = process.argv.slice(2), arg = k => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : null; };
  const last = () => { const d = new Date(Date.now() - 864e5); while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
  const asOf = arg('asof') || last(), out = path.join(here, 'net-net/out', asOf), skip = a.includes('--skip-scan'), map = arg('cik-map');
  if (!/^\d{4}-\d\d-\d\d$/.test(asOf)) throw new Error('--asof YYYY-MM-DD');
  if (!skip && !process.env.SEC_USER_AGENT && !map) throw new Error('חסר SEC_USER_AGENT (שם ואימייל, דרישת ה-SEC) או --cik-map');
  console.log(`[refresh] as-of ${asOf}`);
  const run = (name, file, args) => new Promise(ok => { const t = Date.now(); fs.mkdirSync(out, { recursive: true }); const log = fs.openSync(path.join(out, `${name}.log`), 'w');
    spawn(process.execPath, [path.join(here, file), '--asof', asOf, ...args], { stdio: ['ignore', log, log] }).on('close', c => { console.log(`[refresh] ${name}: exit ${c}, ${Math.round((Date.now() - t) / 60000)} min`); ok(c); }); });
  const G = { us: ['net-net/scan.mjs', ['--mode', 'snapshot', ...(map ? ['--cik-map', path.resolve(map)] : [])]], euronext: ['net-net/global/scan-global.mjs', ['--group', 'euronext']], nordic: ['net-net/global/scan-global.mjs', ['--group', 'nordic-israel']], tase: ['net-net/tase/scan-tase.mjs', []] };
  if (!skip) await Promise.all(Object.entries(G).map(([k, [f, x]]) => { fs.mkdirSync(path.join(out, k), { recursive: true }); return run(k, f, [...x, '--out', path.join(out, k)]); }));
  const rows = [], cov = [];
  for (const k of Object.keys(G)) { const f = path.join(out, k, 'results.csv'); if (!fs.existsSync(f)) { cov.push(`- **${k}: הסריקה נכשלה, אין תוצאות.** ראה ${k}.log`); continue; } const r = parseCsv(fs.readFileSync(f, 'utf8')).map(x => ({ ...x, us: k === 'us' })); rows.push(...r); cov.push(`- ${k}: ${r.length} נבדקו`); }
  const lvDir = path.join(out, 'levels'); if (await run('levels', 'core/netnet-levels.mjs', ['--out', lvDir])) throw new Error('חישוב הרמות נכשל, ראה levels.log');
  const R = review({ rows, asOf, shortlist: JSON.parse(fs.readFileSync(path.join(here, 'net-net/shortlist.json'))), levels: JSON.parse(fs.readFileSync(path.join(lvDir, 'netnet-levels.json'))) });
  fs.writeFileSync(path.join(out, 'review.md'), md(R, asOf, cov));
  R.active.forEach(({ c, note }) => console.log(`[refresh] ${c.ticker}: ${note}`));
  console.log(`[refresh] ${R.fresh.length} new names to verify -> ${path.relative(process.cwd(), path.join(out, 'review.md'))}`);
  if (cov.some(x => /נכשלה/.test(x))) process.exitCode = 1;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error('[refresh]', e.message); process.exit(1); });
