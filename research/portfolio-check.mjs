#!/usr/bin/env node
// בדיקת תיק מקומית לפי ALGORITHM.md, בלי דשבורד: node research/portfolio-check.mjs portfolio.json [--fill]
// --fill משלים סטופ, יעדים ומחיר חזרה למניות שאין להן (סעיף 3 באלגוריתם) ושומר לאותו קובץ. לא שולח פקודות.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { normalize, fetchAll, evaluate, atrWilder, r2 } from '../core.js';

export function validate(p) {
  const err = [], num = v => typeof v === 'number' && Number.isFinite(v);
  for (const k of ['stocks', 'etfs', 'funds']) if (!Array.isArray(p[k])) err.push(`חסר מערך ${k}`);
  if (!num(p.cashILS)) err.push('cashILS חייב להיות מספר בשקלים');
  if (err.length) return err;
  const seen = new Set();
  for (const [k, L] of [['stocks', p.stocks], ['etfs', p.etfs]]) for (const x of L) {
    if (!/^[A-Z][A-Z0-9-]*$/.test(x.sym || '')) err.push(`${k}: ${x.sym || '?'}: רק ניירות שנסחרים בארה"ב בדולר. נייר ישראלי או אירופי נכנס ל-funds עם units ו-priceILA`);
    if (seen.has(x.sym)) err.push(`${x.sym} מופיע פעמיים`); seen.add(x.sym);
    if (!(num(x.qty) && x.qty > 0)) err.push(`${x.sym}: qty חייב להיות מספר חיובי`);
    if (x.costILS != null && !num(x.costILS)) err.push(`${x.sym}: costILS הוא העלות הכוללת בשקלים, או null`);
    if (k === 'stocks') for (const f of ['volatile', 'tech']) if (typeof x[f] !== 'boolean') err.push(`${x.sym}: ${f} חייב להיות true או false`);
  }
  for (const f of p.funds) { if (!f.id || !f.name || !['index', 'active', 'ls'].includes(f.kind)) err.push(`קרן ${f.name || '?'}: צריך id, name ו-kind (index / active / ls)`); if (!num(f.units) || !num(f.priceILA) || !f.priceDate) err.push(`קרן ${f.name || '?'}: צריך units, priceILA (אגורות) ו-priceDate`); }
  return err;
}
export function initialLevels(bars) {   // ALGORITHM.md סעיף 3, ממחיר הסגירה האחרון
  const atr = atrWilder(bars), ref = bars.at(-1)?.c;
  if (!(atr > 0) || !(ref > 0)) return null;
  const stop = r2(Math.min(Math.min(...bars.slice(-10).map(b => b.l)) - 0.5 * atr, ref - 2 * atr)), R = r2(ref - stop);
  return stop > 0 ? { ref, initialStop: stop, stop, R, t1: r2(ref + 2 * R), t2: r2(ref + 3 * R), reentry: r2(ref + R) } : null;
}
// התאריכים בברירת המחדל הם של בעל המאגר. תיק חדש מודד מהיום, עם חצי שנה למסלול הירידה ושנה עד הסקירה.
export function ownDates(settings, today) {
  const plus = m => { const d = new Date(`${today}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };
  return { analysisDate: today, baselineDate: today, glideStart: today, glideEnd: plus(6), reviewDate: plus(12), ...settings };
}
async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('שימוש: node research/portfolio-check.mjs portfolio.json [--fill]');
  const p = JSON.parse(fs.readFileSync(file, 'utf8')), err = validate(p);
  if (err.length) throw new Error('הקובץ לא תקין:\n- ' + err.join('\n- '));
  p.version = 2; p.settings = ownDates(p.settings, new Date().toISOString().slice(0, 10)); p.journal ??= [];
  const data = await fetchAll(normalize(structuredClone(p))), missing = [];
  for (const x of p.stocks) if (x.stop == null || x.t1 == null || x.t2 == null) {
    const L = data[x.sym]?.done ? initialLevels(data[x.sym].done) : null;
    if (L && process.argv.includes('--fill')) { Object.assign(x, L); console.log(`${x.sym}: סטופ ${L.stop}, יעד 1 ${L.t1}, יעד 2 ${L.t2}`); } else missing.push(x.sym);
  }
  if (process.argv.includes('--fill')) fs.writeFileSync(file, JSON.stringify(p, null, 1) + '\n');
  if (missing.length) { console.log(`בלי סטופ או יעדים: ${missing.join(' ')}. להריץ שוב עם --fill`); process.exitCode = 1; return; }
  const ev = evaluate(normalize(p), data), f = (v, d = 2) => (Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d }) : '-');
  console.log(`שווי התיק: ₪${f(ev.pvILS, 0)} | מניות בודדות: ${f(ev.sleevePct, 1)}% (תקרה ${ev.S?.sleeveCap ?? p.settings.sleeveCap ?? 20}%)`);
  for (const r of ev.rows) console.log(r.error ? `${r.sym}: אין מחיר` : `${r.sym}: ${f(r.price)}$ | משקל ${f(r.weight)}% מתוך ${r.maxW}% | סטופ ${r.stop} (${f(r.distStop, 1)}%) | יעד ${r.t1}`);
  console.log('\nמה לעשות:'); for (const a of ev.alerts) console.log(`- ${a.title}: ${a.text}`); if (!ev.alerts.length) console.log('- אין');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error(e.message); process.exit(1); });
