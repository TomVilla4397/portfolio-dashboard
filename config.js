// תבנית ברירת מחדל: הגדרות הכללים בלבד, בלי החזקות.
// ההחזקות (כמויות, עלויות, סטופים) לא נשמרות בקוד, כי המאגר ציבורי. הן נטענות מאחד המקורות:
//  - portfolio.json מקומי (לא עולה ל־GitHub, ראה .gitignore) — לתוסף ולשרת המקומי
//  - ייבוא JSON בדף עצמו — לאתר ב־GitHub Pages, נשמר בדפדפן בלבד
//  - הסוד המוצפן PORTFOLIO_JSON ב־GitHub — להתראות מהענן

export const DEFAULT_STATE = {
  version: 2,
  settings: {
    fee: 5,
    taxRate: 25,
    sleeveCap: 20,
    glideStart: '2026-11-27', glideStartPct: null, glideEnd: '2027-05-31',
    cashFloorPct: 3,
    riskCapTotal: 2, riskCapTech: 1,
    riskCapStock: 0.25, riskCapStockVol: 0.15,
    weightCapStock: 2.5, weightCapStockVol: 1.5,
    firstEntryCap: 1,
    splitMinUSD: 2000,          // מעל סכום זה: חצי ביעד 1, השאר ביעד 2 או בסטופ נגרר
    gapPctVol: 20, gapPct: 10,  // הנחת פער בדוח
    gapRiskCap: 0.35,           // % מהתיק: סיכון פער מקסימלי לפני דוח
    earnWarnDays: 7,
    raiseMinPct: 0.5, nearStopPct: 3,
    nearTargetPct: 2,           // התראה מוקדמת: המחיר במרחק עד % זה מהיעד (אין Take Profit עומד)
    analysisDate: '2026-11-19', baselineDate: '2026-11-20',
    reviewDate: '2027-11-20', killLagPct: 2,
    usEstateLimit: 60000,
    cashRate: 4,                // % שנתי, לחישוב מדד ההשוואה של קרנות לונג/שורט
    divTargetPct: 10,           // יעד קרן דיבידנד מתוך רכיב המדדים
    refreshMinutes: 5
  },
  stocks: [],   // { sym, name, qty, qty0, initialStop, stop, t1, t2, reentry, volatile, tech, costILS, exitPlan, ... }
  etfs: [],     // { sym, name, qty, costILS }
  funds: [],    // { id, name, type, kind: 'index'|'active'|'ls', units, priceILA, priceDate, costILS, proxy?, buyDate? }
  journal: [],
  cashILS: 0
};
