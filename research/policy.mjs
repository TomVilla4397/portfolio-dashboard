// המדיניות שבתוקף לסוכן האנליסט, והשער שכל פקודה חייבת לעבור. נכשל סגור: בלי מידע ובלי אישור אין פקודה.
// שינוי ב-POLICY הוא החלטה של בעל התיק ונכנס רק ב-PR שהוא ממזג. אישור לפקודה בודדת נמצא ב-approvals.local.json (פרטי, לא ב-Git).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const POLICY = Object.freeze({
  targetDate: '2027-06-30', sp500Pct: 100,   // עד התאריך: כל ההון ארוך הטווח ב-S&P 500
  keep: Object.freeze(['SPY']),              // לא נמכר
  newMoney: 'CSPX',                          // הנייר היחיד לכסף חדש
  newSingleStocks: false, newNetNet: false,  // סריקה למחקר בלבד
  autoStops: false,                          // סטופ קיים לא משתנה בקוד
  approvalMaxDays: 7
});
export const SP500 = Object.freeze(['SPY', 'CSPX', 'VOO', 'IVV', '^GSPC']);
export const base = t => String(t || '').toUpperCase().replace(/\.L$/, '');
const here = () => path.dirname(fileURLToPath(import.meta.url)), num = v => typeof v === 'number' && Number.isFinite(v), day = s => /^\d{4}-\d\d-\d\d$/.test(s || '');

/** אישור מפורש לפקודת קנייה אחת: נייר, כמות ומחיר מרביים, ותוקף קצר. כל שדה חסר פוסל אותו. */
export function approvalFor(ticker, approvals, today) {
  return (Array.isArray(approvals) ? approvals : []).find(a => a && a.side === 'buy' && a.ticker === ticker && num(a.maxQty) && a.maxQty > 0 && num(a.maxLimit) && a.maxLimit > 0 && day(a.approvedOn) && day(a.expires) && day(today)
    && a.approvedOn <= today && today <= a.expires && Date.parse(a.expires) - Date.parse(a.approvedOn) <= POLICY.approvalMaxDays * 864e5) || null;
}

/** מה חסר בתיק כדי להמליץ על פעולה. כל פער = המלצת בדיקה בלבד. */
export function dataGaps(p) {
  if (!p) return ['לא נטען תיק: אין יתרות ואין נתוני מס'];
  const g = [], S = p.settings || {};
  if (!num(p.cashILS)) g.push('חסרה יתרת מזומן (cashILS)');
  if (!num(S.shortTermILS)) g.push('לא הוגדר כמה כסף אינו לטווח ארוך (settings.shortTermILS, גם 0 תקין)');
  if (!num(S.taxRate)) g.push('חסר שיעור מס (settings.taxRate)');
  for (const x of [...(p.stocks || []), ...(p.etfs || [])]) { if (!num(x.qty)) g.push(`${x.sym}: חסרה כמות`); else if (x.qty > 0 && !num(x.costILS)) g.push(`${x.sym}: חסרה עלות, אי אפשר לחשב מס`); }
  for (const f of p.funds || []) { if (!num(f.units) || !num(f.priceILA)) g.push(`${f.name || f.id}: חסרה יתרה`); if (!num(f.costILS)) g.push(`${f.name || f.id}: חסרה עלות, אי אפשר לחשב מס`); }
  return g;
}

/**
 * o = { side: 'buy' | 'sell' | 'stop', kind: 'index' | 'stock' | 'netnet', ticker, qty, limit }
 * ctx = { today, approvals, gaps, strictPass }. מחזיר { ok, reasons }. ok רק כשאין אף סיבה לחסום.
 */
export function gate(o, ctx = {}, P = POLICY) {
  const r = [], c = ctx || {}, gaps = Array.isArray(c.gaps) ? c.gaps : ['לא נבדקו יתרות ומס'], t = base(o?.ticker);
  if (o?.side === 'stop') return { ok: false, reasons: ['סטופ קיים לא משתנה אוטומטית. רק בעל התיק משנה אותו'] };
  if (o?.side === 'sell') { if (P.keep.includes(t)) r.push(`${t} נשאר בתיק`); }
  else if (o?.side === 'buy') {
    if (o.kind === 'index') { if (t !== P.newMoney) r.push(`כסף חדש נכנס רק ל-${P.newMoney}`); }
    else if (o.kind === 'netnet') { if (P.newNetNet !== true) r.push('אין קניות Net-Net חדשות כרגע'); if (c.strictPass !== true) r.push('לא עברה את הסינון המחמיר: תזרים חופשי מעל שווי השוק, מכפיל 0–10, NCAV'); }
    else if (o.kind === 'stock') { if (P.newSingleStocks !== true) r.push('אין קניות חדשות של מניות בודדות כרגע'); }
    else r.push('סוג נייר לא מוכר');
    const a = approvalFor(o.ticker, c.approvals, c.today);
    if (!a) r.push('אין אישור מפורש בתוקף'); else if (!(o.qty <= a.maxQty && o.limit <= a.maxLimit)) r.push('הכמות או המחיר מעל מה שאושר');
    if (!(o.qty > 0 && o.limit > 0)) r.push('חסרים כמות או מחיר');
  } else r.push('סוג פקודה לא מוכר');
  if (gaps.length) r.push(`חסרים יתרות או נתוני מס: ${gaps.join('; ')}`);
  return { ok: r.length === 0, reasons: r };
}

const readJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
export function context(today, file = path.join(here(), '..', 'portfolio.json')) {
  let p = null; try { p = process.env.PORTFOLIO_JSON ? JSON.parse(process.env.PORTFOLIO_JSON) : readJ(file); } catch { /* תיק לא קריא = אין תיק */ }
  return { today, approvals: readJ(path.join(here(), 'approvals.local.json')) || [], gaps: dataGaps(p) };
}

/** מצב המעבר ליעד. ev מגיע מ-evaluate ב-core.js. עם פערים אין סכומים, רק מה לבדוק. */
export function transition(p, ev, today, P = POLICY) {
  const gaps = dataGaps(p), failed = [...ev.rows, ...ev.etfRows].filter(x => x.qty > 0 && !num(x.valueILS)).map(x => `${x.sym}: אין מחיר`);
  if (!num(ev.pvILS)) failed.push('אין שער דולר');
  if (gaps.length || failed.length) return { checkOnly: true, gaps: [...gaps, ...failed] };
  const isSp = x => SP500.includes(base(x.sym || x.proxy)), H = [...ev.rows.filter(x => x.qty > 0), ...ev.etfRows, ...ev.fundRows].map(x => ({ name: x.sym || x.name, ils: x.valueILS ?? x.value, gainILS: x.gainILS, sp: isSp(x) }));
  const short = p.settings.shortTermILS, longILS = ev.pvILS - short, spILS = H.filter(h => h.sp).reduce((s, h) => s + h.ils, 0), rest = H.filter(h => !h.sp && h.ils > 0);
  const months = Math.max(0, (Date.parse(P.targetDate) - Date.parse(today)) / 864e5 / 30.44), newMoneyILS = Math.max(0, p.cashILS - short), moveILS = Math.max(0, longILS * P.sp500Pct / 100 - spILS);
  return { checkOnly: false, gaps: [], longILS, spILS, spPct: longILS > 0 ? 100 * spILS / longILS : null, moveILS, newMoneyILS, months, perMonthILS: months >= 1 ? moveILS / months : moveILS, rest, gainILS: rest.reduce((s, h) => s + h.gainILS, 0), taxILS: Math.max(0, rest.reduce((s, h) => s + h.gainILS, 0)) * p.settings.taxRate / 100 };
}
