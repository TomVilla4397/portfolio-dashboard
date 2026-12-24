#!/usr/bin/env node
// בדיקת תיק מקומית: node research/portfolio-check.mjs portfolio.json [--fill]
// הסטופים והיעדים לפי ALGORITHM.md, המעבר ל-S&P 500 לפי policy.mjs. חסרים יתרות או מס: המלצת בדיקה בלבד. לא שולח פקודות.
// --fill משלים רק שדות ריקים (סעיף 3 באלגוריתם) ושומר לאותו קובץ. סטופ או יעד שכבר קיימים לא משתנים אף פעם.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { normalize, fetchAll, evaluate, atrWilder, r2 } from '../core.js';
import { POLICY, transition } from './policy.mjs';

export function validate(p) {
  const err = [], num = v => typeof v === 'number' && Number.isFinite(v);
  for (const k of ['stocks', 'etfs', 'funds']) if (!Array.isArray(p[k])) err.push(`חסר מערך ${k}`);
  if (p.cashILS != null && !num(p.cashILS)) err.push('cashILS חייב להיות מספר בשקלים');   // חסר לגמרי = פער, ולא שגיאה
  if (err.length) return err;
  const seen = new Set();
  for (const [k, L] of [['stocks', p.stocks], ['etfs', p.etfs]]) for (const x of L) {
    if (!/^[A-Z][A-Z0-9-]*$/.test(x.sym || '') && !(k === 'etfs' && x.sym === 'CSPX.L')) err.push(`${k}: ${x.sym || '?'}: רק ניירות שנסחרים בארה"ב בדולר. נייר ישראלי או אירופי נכנס ל-funds עם units ו-priceILA`);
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
// משלים רק מה שריק. סטופ קיים נשמר, והיעדים החסרים מחושבים ממנו
export function fillMissing(x, L) {
  const stop = x.stop ?? x.initialStop ?? L.stop, ref = x.ref ?? L.ref, R = x.R ?? r2(ref - (x.initialStop ?? stop));
  if (!(R > 0)) return null;
  const v = { ref, initialStop: stop, stop, R, t1: r2(ref + 2 * R), t2: r2(ref + 3 * R), reentry: r2(ref + R) };
  for (const k of Object.keys(v)) if (x[k] == null) x[k] = v[k];
  return x;
}
// התראות המנוע כהצעות לבדיקה. בלי נתונים מלאים מוצג רק מה לבדוק, בלי כמות ובלי פקודה
const TOPIC = { stop: 'המחיר מתחת לסטופ הקיים', exitchk: 'הסטופ המחושב גבוה מהמחיר', thesis: 'התזה סומנה כפגועה', t1: 'הגיע ליעד 1', t2: 'הגיע ליעד 2', near: 'קרוב ליעד', gap: 'דוח קרוב וסיכון פער', raise: 'הסטופ המחושב גבוה מהקיים. הסטופ הקיים לא שונה', risk: 'סיכון מעל התקרה', vix: 'נתון VIX חסר או ישן', harvest: 'קיזוז הפסדים עד סוף השנה' };
export function advice(alerts, checkOnly) {   // glide, re, fund: כללים ישנים (20%, כניסה חוזרת, חלוקת קרנות) שהמדיניות החליפה
  return alerts.map(a => ({ ...a, topic: a.key.split(':')[0] })).filter(a => TOPIC[a.topic]).map(a => `לבדוק${a.sym ? ` ${a.sym}` : ''}: ${TOPIC[a.topic]}${checkOnly || ['raise', 'risk'].includes(a.topic) ? '' : `. לפי הכללים: ${a.text}`}`);
}
export function transitionLines(T) {
  const f = v => `₪${Math.round(v).toLocaleString('en-US')}`;
  if (T.checkOnly) return ['המלצת בדיקה בלבד. להשלים לפני כל פעולה:', ...T.gaps.map(g => `- ${g}`)];
  return [`S&P 500: ${T.spPct.toFixed(1)}% מההון ארוך הטווח. היעד ${POLICY.sp500Pct}% עד ${POLICY.targetDate}, בעוד ${T.months.toFixed(1)} חודשים`, `נשאר להעביר, כולל מזומן פנוי: ${f(T.moveILS)}, כ-${f(T.perMonthILS)} בחודש`, `כסף חדש זמין ל-${POLICY.newMoney}: ${f(T.newMoneyILS)}. פקודה רק אחרי אישור מפורש`,
    `מס משוער אם כל השאר נמכר היום: ${f(T.taxILS)}. לאמת מול הברוקר`, ...T.rest.sort((a, b) => a.gainILS - b.gainILS).map(h => `- ${h.name}: שווי ${f(h.ils)}, ${h.gainILS < 0 ? 'הפסד' : 'רווח'} ${f(Math.abs(h.gainILS))}`), `${POLICY.keep.join(', ')} נשאר. סדר המכירות ולוח הזמנים הם החלטה של בעל התיק`];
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
  const raw = structuredClone(p), today = new Date().toISOString().slice(0, 10);
  p.version = 2; p.settings = ownDates(p.settings, today); p.journal ??= [];
  const data = await fetchAll(normalize(structuredClone(p))), missing = [];
  for (const x of p.stocks) if (x.stop == null || x.t1 == null || x.t2 == null) {
    const L = data[x.sym]?.done ? initialLevels(data[x.sym].done) : null;
    if (L && process.argv.includes('--fill') && fillMissing(x, L)) console.log(`${x.sym}: סטופ ${x.stop}, יעד 1 ${x.t1}, יעד 2 ${x.t2}`); else missing.push(x.sym);
  }
  if (process.argv.includes('--fill')) fs.writeFileSync(file, JSON.stringify(p, null, 1) + '\n');
  if (missing.length) console.log(`בלי סטופ או יעדים: ${missing.join(' ')}. להשלים בעצמך, או עם --fill (לא משנה סטופ קיים)`);
  const ev = evaluate(normalize(structuredClone(p)), data), f = (v, d = 2) => (Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d }) : '-'), T = transition(raw, ev, today);
  console.log(['', 'מעבר ליעד:', ...transitionLines(T)].join('\n'));
  console.log('\nמחירים וסטופים קיימים (לא שונו):');
  for (const r of ev.rows) if (r.qty > 0) console.log(r.error ? `${r.sym}: אין מחיר` : `${r.sym}: ${f(r.price)}$ | סטופ ${r.stop ?? 'אין'}${r.stop ? ` (${f(r.distStop, 1)}%)` : ''} | יעד ${r.t1 ?? 'אין'}`);
  const A = advice(ev.alerts.filter(a => !missing.includes(a.sym) && !(missing.length && a.key.startsWith('risk:'))), T.checkOnly); console.log(`\nלבדיקה:\n${A.map(x => `- ${x}`).join('\n') || '- אין'}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error(e.message); process.exit(1); });
