#!/usr/bin/env node
// בדיקת תיק מקומית: node research/portfolio-check.mjs portfolio.json [--fill]
// הסטופים והיעדים לפי ALGORITHM.md, המעבר ל-S&P 500 לפי policy.mjs ו-transition.mjs. חסרים יתרות או מס: המלצת בדיקה בלבד. לא שולח פקודות.
// "-" במקום קובץ: קורא מהמשתנה PORTFOLIO_JSON, בלי לכתוב לדיסק.
// --fill משלים רק שדות ריקים (סעיף 3 באלגוריתם) ושומר לאותו קובץ. סטופ או יעד שכבר קיימים לא משתנים אף פעם.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { normalize, fetchAll, evaluate, atrWilder, r2 } from '../core.js';
import { transitionLines } from './transition.mjs';
import { israelDay } from './policy.mjs';

export function validate(p) {
  const err = [], num = v => typeof v === 'number' && Number.isFinite(v);
  for (const k of ['stocks', 'etfs', 'funds']) if (!Array.isArray(p[k])) err.push(`חסר מערך ${k}`);
  if (p.cashILS != null && !num(p.cashILS)) err.push('cashILS חייב להיות מספר בשקלים');   // חסר לגמרי = פער, ולא שגיאה
  if (err.length) return err;
  const seen = new Set();
  for (const [k, L] of [['stocks', p.stocks], ['etfs', p.etfs]]) for (const x of L) {
    if (!/^[A-Z][A-Z0-9-]*$/.test(x.sym || '') && !(k === 'etfs' && x.sym === 'CSPX.L')) err.push(`${k}: ${x.sym || '?'}: רק ניירות שנסחרים בארה"ב בדולר. נייר ישראלי או אירופי נכנס ל-funds עם units ו-priceILA`);
    if (seen.has(x.sym)) err.push(`${x.sym} מופיע פעמיים`); seen.add(x.sym);
    if (!(num(x.qty) && x.qty >= 0)) err.push(`${x.sym}: qty חייב להיות מספר, 0 או יותר`);   // 0 = נמכרה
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
// משלים רק מה שריק. סטופ קיים נשמר, והיעדים החסרים מחושבים ממנו
export function fillMissing(x, L) {
  const stop = x.stop ?? x.initialStop ?? L.stop, ref = x.ref ?? L.ref, R = x.R ?? r2(ref - (x.initialStop ?? stop));
  if (!(R > 0)) return null;
  const v = { ref, initialStop: stop, stop, R, t1: r2(ref + 2 * R), t2: r2(ref + 3 * R), reentry: r2(ref + R) };
  for (const k of Object.keys(v)) if (x[k] == null) x[k] = v[k];
  return x;
}
// אירועי הגנה ויעדים (notify) נשלחים לטלפון מהתראות הענן. כאן הם רק מופיעים כמצב, כדי שלא יישלחו פעמיים.
export function split(alerts) { const line = a => `${a.title}. ${a.text}`; return { cloud: alerts.filter(a => a.notify).map(line), check: alerts.filter(a => !a.notify && !['verify', 'transition'].includes(a.key)).map(line) }; }
// תאריך תחילת המדידה מול SPY בברירת המחדל הוא של בעל המאגר. תיק חדש נמדד מהיום.
export function ownDates(settings, today) { return { baselineDate: today, ...settings }; }
async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('שימוש: node research/portfolio-check.mjs portfolio.json [--fill]');
  const fill = process.argv.includes('--fill'); if (fill && file === '-') throw new Error('--fill עובד רק על קובץ');
  const p = JSON.parse(file === '-' ? process.env.PORTFOLIO_JSON : fs.readFileSync(file, 'utf8')), err = validate(p);
  if (err.length) throw new Error('הקובץ לא תקין:\n- ' + err.join('\n- '));
  const today = israelDay();
  p.version = 2; p.settings = ownDates(p.settings, today); p.journal ??= [];
  const data = await fetchAll(normalize(structuredClone(p))), missing = [];
  for (const x of p.stocks) if (x.qty > 0 && (x.stop == null || x.t1 == null || x.t2 == null)) {
    const L = data[x.sym]?.done ? initialLevels(data[x.sym].done) : null;
    if (L && fill && fillMissing(x, L)) console.log(`${x.sym}: סטופ ${x.stop}, יעד 1 ${x.t1}, יעד 2 ${x.t2}`); else missing.push(x.sym);
  }
  if (fill) fs.writeFileSync(file, JSON.stringify(p, null, 1) + '\n');
  if (missing.length) console.log(`בלי סטופ או יעדים: ${missing.join(' ')}. להשלים בעצמך, או עם --fill (לא משנה סטופ קיים)`);
  const ev = evaluate(normalize(structuredClone(p)), data, { today }), f = (v, d = 2) => (Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d }) : '-'), T = ev.transition;
  console.log(['', 'מעבר ליעד:', ...transitionLines(T)].join('\n'));
  console.log('\nמחירים וסטופים קיימים (לא שונו):');
  for (const r of ev.rows) if (r.qty > 0) console.log(r.error ? `${r.sym}: אין מחיר` : `${r.sym}: ${f(r.price)}$ | סטופ ${r.stop ?? 'אין'}${r.stop ? ` (${f(r.distStop, 1)}%)` : ''} | יעד ${r.t1 ?? 'אין'}`);
  const A = split(ev.alerts.filter(a => !missing.includes(a.sym) && !(missing.length && a.key.startsWith('risk:')))), li = x => x.map(v => `- ${v}`).join('\n') || '- אין';
  console.log(`\nאירועי הגנה ויעדים פעילים (באחריות התראות הענן, לא לשלוח שוב):\n${li(A.cloud)}\n\nלבדיקה:\n${li(A.check)}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error(e.message); process.exit(1); });
