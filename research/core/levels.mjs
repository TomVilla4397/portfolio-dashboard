// סטופ ויעד לאופק ארוך. פונקציות טהורות, בלי רשת. ההיגיון המלא: METHOD.md
export const PARAMS = Object.freeze({
  noiseHitProb: 0.30,          // הסיכוי שהסטופ ייפגע תוך שנה מרעש בלבד (תנועה אקראית בלי מגמה)
  stopMin: 0.15, stopMax: 0.40, // גבולות מרחק הסטופ מהמחיר
  minAtr: 5,                   // הסטופ לא קרוב יותר מ-5 ATR
  supportSnap: 0.06,           // אם שפל 52 שבועות נמצא עד 6% מתחת לסטופ, הסטופ יורד אל מתחתיו (פחות 1 ATR)
  horizonYears: 2, growthCap: 0.15, growthFloor: 0, growthHaircut: 0.75,   // יעד: צמיחה שמרנית קדימה, 75% מהקצב ההיסטורי
  multCap: 30, rerateMax: 1.25, // מכפיל היעד: חציון 5 שנים, אבל לא מעל 30 ולא יותר מ-25% מעל המכפיל של היום
  minRewardRisk: 1.5,          // מתחת ליחס הזה: לא מוסיפים
  riskBudgetPct: 0.75,         // הפסד מרבי מהתיק אם סטופ של מניה אחת מופעל, באחוזים
  maxWeightPct: 3              // תקרת משקל למניה, באחוזים
});
const isNum = Number.isFinite;
export const pct = x => `${(100 * x).toFixed(1)}%`;
export const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, l = Math.floor(i); return s[l] + (s[Math.min(l + 1, s.length - 1)] - s[l]) * (i - l); };
export const median = a => quantile(a, .5);
export function atrWilder(b, n = 14) {
  if (b.length <= n) return null;
  const tr = b.slice(1).map((x, i) => Math.max(x.h - x.l, Math.abs(x.h - b[i].c), Math.abs(x.l - b[i].c)));
  let v = tr.slice(0, n).reduce((s, x) => s + x, 0) / n; for (const x of tr.slice(n)) v = (v * (n - 1) + x) / n; return v;
}
export function annualVol(p) { const r = p.slice(1).map((x, i) => Math.log(x / p[i])), m = r.reduce((s, x) => s + x, 0) / r.length; return Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / (r.length - 1) * 252); }
// נורמלית מצטברת והופכית (Acklam מקוצר בעזרת חיפוש בינארי)
export const ncdf = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
const ninv = p => { let l = -8, h = 8; for (let i = 0; i < 80; i++) { const m = (l + h) / 2; ncdf(m) < p ? l = m : h = m; } return (l + h) / 2; };
// הסתברות פגיעה ברמה שנמצאת dist מתחת למחיר, לאורך T שנים (עקרון ההשתקפות)
export const hitProb = (dist, vol, T = 1) => 2 * ncdf(Math.log(1 - dist) / (vol * Math.sqrt(T)));

export function levels(r, bars, P = PARAMS) {
  const vol = Math.max(r.vol1y, r.vol3y); if (!isNum(vol) || !isNum(r.atr)) return null;
  const raw = 1 - Math.exp(ninv(P.noiseHitProb / 2) * vol);
  let d = Math.min(P.stopMax, Math.max(P.stopMin, raw, P.minAtr * r.atr / r.price)), stop = r.price * (1 - d), snapped = null;
  if (r.lo52 < stop && r.lo52 > stop * (1 - P.supportSnap)) { const s = r.lo52 - r.atr; if (1 - s / r.price <= P.stopMax) { stop = s; snapped = r.lo52; } }
  const stopPct = 1 - stop / r.price;
  // יעד: מכפיל חציוני של 5 שנים על רווח/תזרים למניה, בצמיחה שמרנית לשנתיים. ממוצע של השיטות הזמינות; מכירות רק אם אין רווח ואין תזרים.
  const gs = [r.revG3, r.niG3].filter(isNum), g = Math.min(P.growthCap, Math.max(P.growthFloor, P.growthHaircut * (gs.length ? Math.min(...gs) : 0)));
  const grow = (1 + g) ** P.horizonYears, vals = [];
  const add = (k, per) => { const h = r[`${k}Hist`]?.med; if (!isNum(h) || !(per > 0)) return; const now = r.price / per, m = Math.min(h, now * P.rerateMax, k === 'ps' ? Infinity : P.multCap); vals.push({ k, mult: m, now, hist: h, value: per * m * grow }); };
  add('pe', r.niNorm / r.shares); add('pfcf', r.fcf / r.shares); if (!vals.length) add('ps', r.revenue / r.shares);
  const target = vals.length ? vals.reduce((s, x) => s + x.value, 0) / vals.length : null, targetPct = isNum(target) ? target / r.price - 1 : null;
  const rr = isNum(targetPct) ? targetPct / stopPct : null;
  return { stop, stopPct, hit1y: hitProb(stopPct, vol), snapped, growth: g, valuations: vals, spread: vals.length === 2 ? Math.max(...vals.map(v => v.value)) / Math.min(...vals.map(v => v.value)) : null, target, targetPct, rr, maxEntry: maxEntry(target, stopPct, P), maxWeightPct: Math.min(P.maxWeightPct, P.riskBudgetPct / stopPct) };
}

// מחיר הכניסה הגבוה ביותר שבו יחס סיכוי-סיכון עדיין עומד בסף (הסטופ נמדד באחוזים מהמחיר, ולכן זז איתו)
export const maxEntry = (value, stopPct, P = PARAMS) => (isNum(value) && value > 0 ? value / (1 + P.minRewardRisk * stopPct) : null);

// Net-Net. NCAV = נכסים שוטפים פחות כל ההתחייבויות, מניות בכורה וזכויות מיעוט. NNWC: מזומן 100%, לקוחות וחייבים 75%, מלאי 50%, שאר השוטפים 0.
export function netnetValue(b, shares) {
  const claims = b.liabilities + (b.preferred || 0) + (b.minority || 0);
  const ncav = b.currentAssets - claims, nnwc = b.cash + 0.75 * (b.receivables || 0) + 0.5 * (b.inventory || 0) - claims;
  return { ncav, nnwc, ncavPs: ncav / shares, nnwcPs: nnwc / shares };
}
// סטופ באותה שיטת רעש. יעד: המחיר שבו נעלם מרווח הביטחון (NCAV מלא), אבל לא יותר מ-50% רווח, כי ה-NCAV עצמו עלול להישחק בדרך.
export function netnetLevels(r, P = PARAMS) {
  const vol = Math.max(r.vol1y, r.vol3y), raw = 1 - Math.exp(ninv(P.noiseHitProb / 2) * vol);
  const stopPct = Math.min(P.stopMax, Math.max(P.stopMin, raw, P.minAtr * r.atr / r.price)), stop = r.price * (1 - stopPct);
  const target = Math.min(r.ncavPs, r.price * 1.5), targetPct = target / r.price - 1;
  return { stop, stopPct, target, targetPct, rr: targetPct / stopPct, maxEntry: maxEntry(r.ncavPs, stopPct, P), hit1y: hitProb(stopPct, vol) };
}
