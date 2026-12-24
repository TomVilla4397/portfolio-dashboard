// אימות נתוני התיק, המעבר ל-S&P 500 ואומדן המס. פונקציות טהורות, משותפות לדשבורד, לענן ולאנליסט.
// כל נתון חסר, ישן או לא תקין הוא פער. כשיש פער מציגים מה לבדוק, בלי כמות ובלי סכום. מבנה הנתונים: research/DAILY-AGENT.he.md, סעיף 2.
import { POLICY, SP500, base, isNum, isDay, dayDiff } from './policy.mjs';

const pos = v => isNum(v) && v > 0, nn = v => isNum(v) && v >= 0;
export const isSp500 = x => SP500.includes(base(x.sym || x.proxy));
const held = p => [...(p.stocks || []).map(x => ({ x, id: x.sym, qty: x.qty })), ...(p.etfs || []).map(x => ({ x, id: x.sym, qty: x.qty })), ...(p.funds || []).map(x => ({ x, id: x.name || x.id, qty: x.units, fund: true }))];

/** שכבות מס: כל קנייה בנפרד. { date, qty, cost: העלות הכוללת במטבע הנייר, fx: שקלים ליחידת מטבע ביום הקנייה (1 בשקלים) } */
export function lotGaps(h, today) {
  const { x, id, qty, fund } = h, L = x.lots, g = [];
  if (!Array.isArray(L) || !L.length) return [`${id}: חסרות שכבות מס (תאריך, כמות, עלות ושער לכל קנייה)`];
  L.forEach((l, i) => { if (!l || !isDay(l.date) || l.date > today || !pos(l.qty) || !pos(l.cost) || !pos(l.fx) || (fund && l.fx !== 1)) g.push(`${id}: שכבת מס ${i + 1} לא תקינה`); });
  if (g.length) return g;
  const q = L.reduce((s, l) => s + l.qty, 0), c = L.reduce((s, l) => s + l.cost * l.fx, 0);
  if (Math.abs(q - qty) > 1e-6 * Math.max(1, qty)) g.push(`${id}: סכום הכמויות בשכבות (${q}) שונה מהכמות המוחזקת (${qty})`);
  if (!pos(x.costILS)) g.push(`${id}: חסרה עלות בשקלים (costILS)`); else if (Math.abs(c - x.costILS) > 0.01 * x.costILS) g.push(`${id}: העלות בשקלים לא מתאימה לשכבות המס`);
  return g;
}

/** כל מה שחסר, ישן או לא תקין. quotes = הציטוטים של core.js, כשיש. ניירות S&P 500 לא נמכרים, ולכן לא נדרשות להם שכבות מס. */
export function dataGaps(p, { today, quotes, P = POLICY } = {}) {
  if (!p) return ['לא נטען תיק: אין יתרות ואין נתוני מס'];
  if (!isDay(today)) return ['לא ידוע מה התאריך היום'];
  const g = [], A = p.account || {}, T = A.tax || {}, year = Number(today.slice(0, 4)), old = d => dayDiff(d, today) > P.dataMaxAgeDays;
  if (!isDay(A.verifiedOn)) g.push('היתרות לא אומתו מול הברוקר, או שהן השתנו מאז האימות (account.verifiedOn)');
  else if (A.verifiedOn > today) g.push('תאריך האימות עתידי'); else if (old(A.verifiedOn)) g.push(`היתרות אומתו ב-${A.verifiedOn}, לפני יותר מ-${P.dataMaxAgeDays} ימים`);
  if (!nn(p.cashILS)) g.push('חסרה יתרת מזומן כוללת (cashILS)');
  if (!nn(A.settledCashILS)) g.push('חסר מזומן מסולק (account.settledCashILS)'); else if (nn(p.cashILS) && A.settledCashILS > p.cashILS + 0.5) g.push('המזומן המסולק גדול מהמזומן הכולל');
  if (!nn(A.emergencyILS)) g.push('לא הוגדרה כרית חירום (account.emergencyILS, גם 0 תקין)');
  if (!nn(A.nearTermILS)) g.push('לא הוגדרו צרכים קרובים (account.nearTermILS, גם 0 תקין)');
  if (T.year !== year) g.push(isNum(T.year) ? `נתוני המס הם של ${T.year}, ולא של ${year}` : 'חסרה שנת המס (account.tax.year)');
  if (!(pos(T.ratePct) && T.ratePct < 100)) g.push('חסר שיעור מס תקין (account.tax.ratePct)');
  for (const [k, n] of [['realizedGainsILS', 'רווח ממומש השנה'], ['realizedLossesILS', 'הפסד ממומש השנה, כמספר חיובי'], ['carriedLossesILS', 'הפסד מועבר משנים קודמות, כמספר חיובי'], ['withheldILS', 'מס שכבר נוכה השנה']]) if (!nn(T[k])) g.push(`חסר ${n} (account.tax.${k})`);
  if (T.realizedGainsILS === 0 && T.withheldILS > 0) g.push('נוכה מס בלי רווח ממומש: לבדוק בדוח הברוקר');
  const H = held(p); if (!H.length) g.push('אין אחזקות בקובץ');
  for (const h of H) {
    const { x, id, qty, fund } = h;
    if (!nn(qty)) { g.push(`${id}: כמות חסרה או לא תקינה`); continue; }
    if (qty === 0) continue;
    if (fund) {
      if (!pos(x.priceILA)) g.push(`${id}: חסר מחיר יחידה באגורות`);
      if (!isDay(x.priceDate) || x.priceDate > today) g.push(`${id}: תאריך המחיר חסר או לא תקין`); else if (x.proxy ? dayDiff(x.priceDate, today) > 90 : old(x.priceDate)) g.push(`${id}: מחיר היחידה מ-${x.priceDate} ישן`);
    } else if (x.currency != null && x.currency !== 'USD') g.push(`${id}: מטבע ${x.currency} לא נתמך כאן. נייר שלא נסחר בדולר נרשם כקרן, בשקלים`);
    if (!isSp500(x)) g.push(...lotGaps(h, today));
    if (quotes && (!fund || x.proxy)) g.push(...quoteGaps(id, quotes[fund ? x.proxy : x.sym], today, fund ? null : 'USD', P));
  }
  if (quotes) g.push(...quoteGaps('שער הדולר', quotes['ILS=X'], today, 'ILS', P));
  return g;
}
export function quoteGaps(id, d, today, currency, P = POLICY) {
  if (!d || d.error || !pos(d.price)) return [`${id}: אין מחיר`];
  const on = d.time ? new Date(d.time * 1000).toISOString().slice(0, 10) : d.done?.at(-1)?.date;
  if (d.staleFrom) return [`${id}: המחיר שמור מריצה קודמת`];
  if (!isDay(on) || dayDiff(on, today) > P.quoteMaxAgeDays) return [`${id}: המחיר ${isDay(on) ? `מ-${on} ישן` : 'בלי תאריך'}`];
  return currency && d.currency !== currency ? [`${id}: המחיר במטבע ${d.currency || 'לא ידוע'}, ולא ${currency}`] : [];
}

/**
 * רווח לצורכי מס במכירת qty יחידות, FIFO. שתי שיטות, כי בנייר זר השינוי בשער הדולר מטופל בנפרד מהרווח:
 *   ils = תמורה פחות עלות, בשקלים. usd = הרווח במטבע הנייר, בשער של היום. הברוקר קובע איזה סכום נכנס לחישוב.
 */
export function taxGain(lots, qty, price, fx) {
  let left = qty, ils = 0, usd = 0;
  for (const l of [...lots].sort((a, b) => a.date.localeCompare(b.date))) { const q = Math.min(left, l.qty), c = l.cost * q / l.qty; if (!(q > 0)) break; ils += q * price * fx - c * l.fx; usd += (q * price - c) * fx; left -= q; }
  return left > 1e-6 * Math.max(1, qty) ? null : { ils, usd };
}
/** השינוי במס השנה בגלל רווח או הפסד נוסף: אחרי קיזוז הפסדי השנה והפסדים מועברים. שלילי = חיסכון. הפסד לא מחזיר יותר מהמס שכבר נוצר. */
export function taxChange(T, gain) { const net = T.realizedGainsILS - T.realizedLossesILS - T.carriedLossesILS, due = v => Math.max(0, v) * T.ratePct / 100; return due(net + gain) - due(net); }
export function taxRange(T, g) { const v = [taxChange(T, g.ils), taxChange(T, g.usd)]; return { low: Math.min(...v), high: Math.max(...v) }; }

/** מצב המעבר ליעד. v = { pvILS, fx, rows, etfRows, fundRows } מ-core.js, gaps = dataGaps. עם פער אחד אין אף סכום. */
export function transition(p, v, today, gaps, P = POLICY) {
  const months = Math.max(0, dayDiff(today, P.targetDate) / 30.44), miss = Array.isArray(gaps) ? [...gaps] : ['הנתונים לא נבדקו'], stop = () => ({ checkOnly: true, gaps: miss, months });
  if (!isNum(v.pvILS) || !pos(v.fx)) miss.push('לא ניתן לחשב את שווי התיק');
  if (miss.length) return stop();
  const A = p.account, T = A.tax, reserveILS = A.emergencyILS + A.nearTermILS, longILS = v.pvILS - reserveILS;
  if (!(longILS > 0)) { miss.push('הכרית והצרכים הקרובים גדולים מהתיק: אין הון ארוך טווח'); return stop(); }
  const H = [...v.rows.filter(x => x.qty > 0).map(x => ({ x, id: x.sym, qty: x.qty, ils: x.valueILS, price: x.price, fx: v.fx })), ...v.etfRows.filter(x => x.qty > 0).map(x => ({ x, id: x.sym, qty: x.qty, ils: x.valueILS, price: x.price, fx: v.fx })), ...v.fundRows.filter(x => x.units > 0).map(x => ({ x, id: x.name || x.id, qty: x.units, ils: x.value, price: x.value / x.units, fx: 1 }))];
  const spILS = H.filter(h => isSp500(h.x)).reduce((s, h) => s + h.ils, 0), rest = [];
  for (const h of H.filter(h => !isSp500(h.x))) { const gain = taxGain(h.x.lots, h.qty, h.price, h.fx); if (!gain) { miss.push(`${h.id}: אין די שכבות מס לכמות`); continue; } rest.push({ id: h.id, ils: h.ils, gain, tax: taxRange(T, gain) }); }
  if (miss.length) return stop();
  const all = rest.reduce((s, h) => ({ ils: s.ils + h.gain.ils, usd: s.usd + h.gain.usd }), { ils: 0, usd: 0 }), restILS = rest.reduce((s, h) => s + h.ils, 0), loss = h => h.gain.ils < 0 && h.gain.usd < 0;
  rest.sort((a, b) => loss(b) - loss(a) || a.tax.high / a.ils - b.tax.high / b.ils);
  const losses = rest.filter(loss), L = losses.reduce((s, h) => ({ ils: s.ils + h.gain.ils, usd: s.usd + h.gain.usd }), { ils: 0, usd: 0 }), saved = taxRange(T, L);
  const net = T.realizedGainsILS - T.realizedLossesILS - T.carriedLossesILS, dueILS = Math.max(0, net) * T.ratePct / 100;
  return { checkOnly: false, gaps: [], months, longILS, reserveILS, spILS, spPct: 100 * spILS / longILS, restILS, rest, paceILS: months >= 1 ? restILS / months : restILS,
    newMoneyILS: Math.max(0, A.settledCashILS - reserveILS), pendingILS: p.cashILS - A.settledCashILS, reserveShortILS: Math.max(0, reserveILS - p.cashILS), taxAll: taxRange(T, all),
    year: { netILS: net, dueILS, withheldILS: T.withheldILS, openILS: dueILS - T.withheldILS },
    harvest: { names: losses.map(h => h.id), lossILS: { low: Math.min(L.ils, L.usd), high: Math.max(L.ils, L.usd) }, savedILS: { low: Math.max(0, -saved.high), high: Math.max(0, -saved.low) } } };
}

const f = v => `₪${Math.round(v).toLocaleString('en-US')}`, span = r => (Math.round(r.low) === Math.round(r.high) ? f(r.low) : `${f(r.low)} עד ${f(r.high)}`);
/** קיזוז הפסדים: מה אפשר לומר, ומה לבדוק. לא הוראת מכירה. */
export function harvestText(T) {
  const check = 'לבדוק מול הברוקר את יום המסחר האחרון שנספר לשנה. לפי המדיניות לא קונים שוב את אותו נייר';
  if (T.checkOnly) return 'לבדוק בדוח הברוקר: רווח והפסד ממומשים, הפסדים מועברים ומס שנוכה. בלי הנתונים אין אומדן.';
  if (!T.harvest.names.length) return 'אין אחזקה בהפסד בשתי שיטות החישוב. אין מה לקזז.';
  return `אחזקות בהפסד: ${T.harvest.names.join(', ')}. ${T.harvest.savedILS.high > 0 ? `חיסכון מס משוער השנה אם יימכרו: ${span(T.harvest.savedILS)}` : 'אין השנה רווח חייב לקזז. הפסד שיימומש עובר לשנים הבאות, אם מדווחים עליו'}. ${check}.`;
}
/** שורות הטקסט של האנליסט ושל הדשבורד. */
export function transitionLines(T, P = POLICY) {
  if (T.checkOnly) return ['המלצת בדיקה בלבד. להשלים או לתקן לפני כל פעולה:', ...T.gaps.map(g => `- ${g}`)];
  return [`S&P 500: ${T.spPct.toFixed(1)}% מההון ארוך הטווח (${f(T.longILS)}, בלי כרית וצרכים קרובים של ${f(T.reserveILS)}). היעד ${P.sp500Pct}% עד ${P.targetDate}, ${T.months > 0 ? `בעוד ${T.months.toFixed(1)} חודשים` : 'והתאריך עבר'}`,
    ...(T.reserveShortILS > 0 ? [`המזומן לא מכסה את הכרית והצרכים הקרובים: חסרים ${f(T.reserveShortILS)}`] : []),
    `כסף חדש ל-${P.newMoney}: ${f(T.newMoneyILS)} ממזומן מסולק${T.pendingILS > 0.5 ? `. עוד ${f(T.pendingILS)} עדיין לא מסולק` : ''}. פקודה רק אחרי אישור מפורש`,
    ...(T.rest.length ? [`מחוץ ל-S&P 500: ${f(T.restILS)}. קצב ממוצע נדרש: ${f(T.paceILS)} בחודש`, `אומדן מס נוסף אם הכול יימכר היום: ${span(T.taxAll)}. לא כולל מס יסף ועמלות. הברוקר קובע`,
      ...T.rest.map(h => `- ${h.id}: שווי ${f(h.ils)}, רווח לצורכי מס ${span({ low: Math.min(h.gain.ils, h.gain.usd), high: Math.max(h.gain.ils, h.gain.usd) })}, מס אם תימכר לבדה ${span(h.tax)}`)] : ['אין אחזקות מחוץ ל-S&P 500']),
    `מס השנה עד עכשיו: חבות משוערת ${f(T.year.dueILS)}, נוכו ${f(T.year.withheldILS)}`, `${P.keep.join(', ')} נשאר. מה למכור ומתי: החלטה של בעל התיק`];
}
