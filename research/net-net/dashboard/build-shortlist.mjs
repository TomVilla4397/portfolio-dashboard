#!/usr/bin/env node
// בונה את לשונית Research מהרשימה הקצרה: node research/net-net/dashboard/build-shortlist.mjs [OUT.html] [REPORT_URL]
// הקובץ עומד בפני עצמו (בלי בקשות רשת). בתוך iframe: ?embed=1&theme=dark|light|auto, והעמוד שולח {type:'netnet-height', h}.
// הקלט: shortlist.json (נתוני מאזן מדוחות החברות + מסקנות). העמוד לא מציג טבלאות מחירים או נתוני Yahoo, כי תנאי השימוש לא מתירים.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { netnetValue } from '../../core/levels.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), out = process.argv[2] || path.join(here, 'index.html');
const D = JSON.parse(fs.readFileSync(path.join(here, '../shortlist.json')));
const REPORT = process.argv[3] || 'https://github.com/TomVilla4397/portfolio-dashboard/blob/main/research/reports/2026-12-21/report.he.md';
const css = fs.readFileSync(path.join(here, 'template.html'), 'utf8').match(/:root\{color-scheme[\s\S]*?(?=\.top\{)/)[0];
const e = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SYM = { EUR: '€', USD: '$', ILS: '₪', ILA: '₪', DKK: 'DKK ' };
const n = (x, d = 1) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const num = s => `<span class="num">${e(s)}</span>`;
const day = d => d.split('-').reverse().map(Number).join('.');
const ST = { candidate: ['מועמדת', 'ok'], limit: ['מועמדת רק במחיר נמוך יותר', 'warn'], watch: ['מעקב', 'info'], rejected: ['פסולה', 'bad'] };
const src = c => (c.sources || []).map(s => `<a href="${e(s.u)}" target="_blank" rel="noopener">${e(s.t)}</a>`).join(' · ');
const head = (c, st) => `<div class="hd"><h3><bdi>${e(c.name)}</bdi></h3><span class="chip ${st[1]}">${e(st[0])}</span></div><p class="sub">${num(c.ticker)} · ${e(c.market)}</p>`;
function full(c) {
  const v = netnetValue(c.bs, c.shares), l = c.levels, m = x => `${n(x)}M`, cur = SYM[c.reportCurrency] || '', u = SYM[l.unit] || '';
  const kv = (k, x) => `<div><small>${k}</small><b>${num(x)}</b></div>`;
  return `<article class="co" data-t="${e(c.ticker)}">${head(c, ST[c.status])}<p>${e(c.thesis)}</p>
<div class="lv">${kv('כניסה עד', u + n(l.maxEntry, 2))}${kv('סטופ מהכניסה', `−${n(100 * l.stopPct)}%`)}${kv('NCAV למניה', u + n(l.ncavPs, 2))}${kv('גרסה שמרנית', u + n(l.nnwcPs, 2))}</div>
<p class="sub">גודל מוצע: ${e(c.size)}</p>
<details><summary>סיכונים, חישוב ומקור</summary><h4>סיכונים</h4><ul>${c.risks.map(r => `<li>${e(r)}</li>`).join('')}</ul>
<h4>מה בודקים בהמשך</h4><p>${e(c.check)}</p>
<h4>החישוב, מאזן ${num(day(c.bsDate))}</h4><p>נכסים שוטפים ${num(cur + m(c.bs.currentAssets))} פחות התחייבויות${c.bs.minority ? ' ומיעוט' : ''} ${num(cur + m(c.bs.liabilities + (c.bs.minority || 0)))} = NCAV ${num(cur + m(v.ncav))}. לפי ${num(m(c.shares))} מניות.</p>
<p class="sub">מקור: ${src(c)}</p></details></article>`;
}
const row = c => `<tr><td><b><bdi>${e(c.name)}</bdi></b><span class="sub">${num(c.ticker)} · ${e(c.market)}</span></td><td>${e(c.why)}${c.sources?.length ? `<span class="sub">${src(c)}</span>` : ''}</td></tr>`;
const by = f => D.companies.filter(f), table = rows => `<table><thead><tr><th>חברה</th><th>למה</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table>`;
const best = by(c => c.status === 'candidate' || c.status === 'limit'), watch = by(c => c.status === 'watch' && c.bs), unv = by(c => c.status === 'watch' && !c.bs), rej = by(c => c.status === 'rejected');
const html = `<!DOCTYPE html>
<html dir="rtl" lang="he"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>מחקר Net-Net</title>
<!-- נבנה מ-shortlist.json על ידי build-shortlist.mjs. לא לערוך ידנית. -->
<style>
${css}
h2{margin:28px 0 10px}h3{margin:0;font-size:16px}h4{margin:12px 0 4px;font-size:13px;font-weight:600;color:var(--ink)}p{margin:6px 0}
.sub{color:var(--mut);font-size:12.5px;display:block}.hd{display:flex;gap:8px;justify-content:space-between;align-items:start}
.chip{border:1px solid currentColor;border-radius:4px;padding:1px 8px;font-size:12px;white-space:nowrap}.ok{color:var(--ok)}.warn{color:var(--warn)}.info{color:var(--info)}.bad{color:var(--bad)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(330px,100%),1fr));gap:12px;align-items:start}
.co{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.lv{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0;padding:10px 0;border-block:1px solid var(--line)}.lv small{display:block;color:var(--mut);font-size:12px}.lv b{color:var(--ink);font-weight:600}
@media (max-width:480px){.lv{grid-template-columns:repeat(2,minmax(0,1fr))}.hd{flex-wrap:wrap}}
summary{cursor:pointer;color:var(--acc);min-height:32px;line-height:32px}summary:focus-visible,a:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
ul{margin:4px 0;padding-inline-start:18px}li{margin:4px 0}a{color:var(--acc);overflow-wrap:anywhere}
.box{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:4px 14px;overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:13.5px}th{font-size:12px;font-weight:500;color:var(--mut);text-align:start}th,td{padding:9px 8px;border-bottom:1px solid var(--line);vertical-align:top}tr:last-child td{border-bottom:0}td:first-child{width:32%}
html.embed body{background:transparent}html.embed #app{padding:0 0 12px;max-width:none}
</style></head><body><div id="app">
<h1>מחקר Net-Net</h1>
<p>${best.filter(c => c.status === 'candidate').length} מועמדות אחרי בדיקה מול הדוחות המקוריים, ועוד ${best.filter(c => c.status === 'limit').length} רק במחיר נמוך יותר. <a href="${REPORT}" target="_blank" rel="noopener">הדוח המלא</a></p>
<p class="sub">סריקה: ${num(day(D.asOf))}. מחקר בלבד, לא הוראת קנייה. מחיר הכניסה מחושב כך שהרווח האפשרי הוא לפחות פי 1.5 מהסיכון.</p>
<h2>מועמדות</h2><div class="grid" id="best">${best.map(full).join('')}</div>
<h2>מעקב</h2><div class="grid" id="watch">${watch.map(full).join('')}</div>
<h2>זולות לפי הסורק, עוד לא אומתו</h2><div class="box" id="unv">${table(unv)}</div>
<details><summary><b>פסולות (${rej.length})</b></summary><div class="box" id="rej">${table(rej)}</div></details>
<details><summary><b>כיסוי הסריקה</b></summary><div class="box" id="cov"><table><thead><tr><th>שוק</th><th>מניות רגילות</th><th>גדולות מדי</th><th>נבדקו</th><th>בלי נתונים</th><th>נתונים ישנים או חסרים</th></tr></thead><tbody>${D.coverage.map(c => `<tr><td>${e(c.region)}</td>${[c.listed, c.capAbove, c.results, c.noData, c.heldOther].map(x => `<td>${num(n(x, 0))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<p class="sub">קטגוריות עשויות לחפוף: מניה עם נתונים חסרים יכולה להופיע גם בין אלה שנבדקו. באירופה נסרקו Euronext ו-Nasdaq Nordic. לא נסרקו: לונדון, פרנקפורט, ציריך, מדריד, וינה, ורשה ואתונה.</p></details>
</div><script>
var q = new URLSearchParams(location.search), theme = q.get('theme') || (q.get('embed') === '1' ? 'dark' : 'auto');
if (theme !== 'auto') document.documentElement.dataset.theme = theme;
if (q.get('embed') === '1') {
  document.documentElement.classList.add('embed');
  var send = function () { parent.postMessage({ type: 'netnet-height', h: document.getElementById('app').offsetHeight + 8 }, '*'); };
  new ResizeObserver(send).observe(document.getElementById('app')); send();
}
</script></body></html>
`;
fs.writeFileSync(out, html); console.log('written', out, html.length, { best: best.length, watch: watch.length, unverified: unv.length, rejected: rej.length });
