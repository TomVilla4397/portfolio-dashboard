// תבנית ברירת מחדל: הגדרות הסטופים והסיכון בלבד, בלי החזקות. היעד, האיסורים והתאריכים: research/policy.mjs.
// ההחזקות (כמויות, עלויות, סטופים) לא נשמרות בקוד, כי המאגר ציבורי. הן נטענות מאחד המקורות:
//  - portfolio.json מקומי (לא עולה ל־GitHub, ראה .gitignore) — לתוסף ולשרת המקומי
//  - ייבוא JSON בדף עצמו — לאתר ב־GitHub Pages, נשמר בדפדפן בלבד
//  - הסוד המוצפן PORTFOLIO_JSON ב־GitHub — להתראות מהענן

export const DEFAULT_STATE = {
  version: 2,
  settings: {
    fee: 5,
    riskCapTotal: 2, riskCapTech: 1,
    riskCapStock: 0.25, riskCapStockVol: 0.15,
    weightCapStock: 2.5, weightCapStockVol: 1.5,
    splitMinUSD: 2000,          // מעל סכום זה: חצי ביעד 1, השאר ביעד 2 או בסטופ נגרר
    gapPctVol: 20, gapPct: 10,  // הנחת פער בדוח
    gapRiskCap: 0.35,           // % מהתיק: סיכון פער מקסימלי לפני דוח
    earnWarnDays: 7,
    raiseMinPct: 0.5, nearStopPct: 3,
    nearTargetPct: 2,           // התראה מוקדמת: המחיר במרחק עד % זה מהיעד (אין Take Profit עומד)
    baselineDate: '2026-11-20',   // מתי מתחילה המדידה מול SPY
    usEstateLimit: 60000,
    cashRate: 4,                // % שנתי, לחישוב מדד ההשוואה של קרנות לונג/שורט
    refreshMinutes: 5
  },
  stocks: [],   // { sym, name, qty, qty0, initialStop, stop, t1, t2, reentry, volatile, tech, costILS, lots: [{ date, qty, cost, fx }], exitPlan, ... }
  etfs: [],     // { sym, name, qty, costILS, lots? }  SPY, CSPX.L ...
  funds: [],    // { id, name, type, kind: 'index'|'active'|'ls', units, priceILA, priceDate, costILS, lots, proxy?, buyDate? }
  journal: [],
  cashILS: null,
  account: null // { verifiedOn, settledCashILS, emergencyILS, nearTermILS, tax: { year, ratePct, realizedGainsILS, realizedLossesILS, carriedLossesILS, withheldILS } }
};
