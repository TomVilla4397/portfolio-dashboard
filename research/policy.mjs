// המדיניות שבתוקף, במקום אחד: הדשבורד, התראות הענן והאנליסט היומי קוראים מכאן. בלי תלות ב-Node, כי הקובץ נטען גם בדפדפן.
// נכשל סגור: בלי נתונים מאומתים ובלי אישור אין פקודה. שינוי ב-POLICY הוא החלטה של בעל התיק ונכנס רק ב-PR שהוא ממזג.
export const POLICY = Object.freeze({
  targetDate: '2027-06-30', sp500Pct: 100,   // עד התאריך: כל ההון ארוך הטווח ב-S&P 500. כרית חירום וצרכים קרובים מחוץ לו
  keep: Object.freeze(['SPY']),              // לא נמכר
  newMoney: 'CSPX',                          // הנייר היחיד לכסף חדש
  newSingleStocks: false, newNetNet: false,  // סריקה למחקר בלבד
  autoStops: false,                          // סטופ קיים לא משתנה בקוד
  approvalMaxDays: 7,                        // תוקף מרבי של אישור לפקודה
  dataMaxAgeDays: 7,                         // יתרות ונתוני מס שאומתו לפני יותר מזה נחשבים ישנים
  quoteMaxAgeDays: 5                         // ציטוט ישן יותר לא משמש לחישוב סכומים (מכסה סוף שבוע ארוך)
});
export const SP500 = Object.freeze(['SPY', 'CSPX', 'VOO', 'IVV', '^GSPC']);
export const base = t => String(t || '').toUpperCase().replace(/\.L$/, '');
export const isNum = v => typeof v === 'number' && Number.isFinite(v);
export const isDay = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const israelDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(d);

/** אישור מפורש לפקודה אחת: נייר, צד, כמות מרבית, גבול מחיר (maxLimit בקנייה, minLimit במכירה) ותוקף קצר. כל שדה חסר פוסל אותו. */
export function approvalFor(ticker, approvals, today, side = 'buy') {
  const lim = side === 'sell' ? 'minLimit' : 'maxLimit';
  return (Array.isArray(approvals) ? approvals : []).find(a => a && a.side === side && a.ticker === ticker && isNum(a.maxQty) && a.maxQty > 0 && isNum(a[lim]) && a[lim] > 0 && isDay(a.approvedOn) && isDay(a.expires) && isDay(today)
    && a.approvedOn <= today && today <= a.expires && dayDiff(a.approvedOn, a.expires) <= POLICY.approvalMaxDays) || null;
}

/**
 * o = { side: 'buy' | 'sell' | 'stop', kind: 'index' | 'stock' | 'netnet', ticker, qty, limit }
 * ctx = { today, approvals, gaps, strictPass, quoteDate }. מחזיר { ok, reasons }. ok רק כשאין אף סיבה לחסום.
 */
export function gate(o, ctx = {}, P = POLICY) {
  const r = [], c = ctx || {}, gaps = Array.isArray(c.gaps) ? c.gaps : ['לא נבדקו יתרות ומס'], t = base(o?.ticker), side = o?.side;
  if (side === 'stop') return { ok: false, reasons: ['סטופ קיים לא משתנה אוטומטית. רק בעל התיק משנה אותו'] };
  if (side !== 'buy' && side !== 'sell') return { ok: false, reasons: ['סוג פקודה לא מוכר'] };
  if (side === 'sell') { if (P.keep.includes(t)) r.push(`${t} נשאר בתיק`); }
  else if (o.kind === 'index') { if (t !== P.newMoney) r.push(`כסף חדש נכנס רק ל-${P.newMoney}`); }
  else if (o.kind === 'netnet') { if (P.newNetNet !== true) r.push('אין קניות Net-Net חדשות כרגע'); if (c.strictPass !== true) r.push('לא עברה את הסינון המחמיר: תזרים חופשי מעל שווי השוק, מכפיל 0–10, NCAV'); }
  else if (o.kind === 'stock') { if (P.newSingleStocks !== true) r.push('אין קניות חדשות של מניות בודדות כרגע'); }
  else r.push('סוג נייר לא מוכר');
  const a = approvalFor(o.ticker, c.approvals, c.today, side);
  if (!a) r.push('אין אישור מפורש בתוקף'); else if (!(o.qty <= a.maxQty && (side === 'buy' ? o.limit <= a.maxLimit : o.limit >= a.minLimit))) r.push('הכמות או המחיר מחוץ למה שאושר');
  if (!(o.qty > 0 && o.limit > 0)) r.push('חסרים כמות או מחיר');
  if (!isDay(c.quoteDate) || !isDay(c.today) || c.quoteDate > c.today || dayDiff(c.quoteDate, c.today) > P.quoteMaxAgeDays) r.push('המחיר ישן או בלי תאריך');
  if (gaps.length) r.push(`חסרים יתרות או נתוני מס מאומתים (${gaps.length}): ${gaps.slice(0, 3).join('; ')}${gaps.length > 3 ? '; ועוד' : ''}`);
  return { ok: r.length === 0, reasons: r };
}
