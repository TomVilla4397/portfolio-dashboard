// Hebrew UI strings. Codes produced by the scanner map to Hebrew here; unknown codes fall back to readable English.
export const STATUS_HE = {
  CONFIRMED: { label: 'מאושר', icon: '✓', tone: 'good', hint: 'כל התנאים עברו באימות מלא מול מקור ראשי' },
  PROVISIONAL: { label: 'זמני', icon: '!', tone: 'warn', hint: 'עבר את כל התנאים המספריים, אבל חסר אימות' },
  UNRESOLVED: { label: 'לא מוכרע', icon: '?', tone: 'serious', hint: 'אין כישלון מאומת, אבל לפחות תנאי אחד לא ידוע' },
  FAIL: { label: 'נכשל', icon: '✕', tone: 'neutral', hint: 'לפחות תנאי אחד נכשל באופן מאומת' },
  EXCLUDED: { label: 'מחוץ ליקום', icon: '–', tone: 'neutral', hint: 'לא מניה רגילה או ADS של מניה רגילה' }
};
export const STATE_HE = {
  PASS: { label: 'עבר', icon: '✓', tone: 'good' },
  FAIL: { label: 'נכשל', icon: '✕', tone: 'bad' },
  UNKNOWN: { label: 'לא ידוע', icon: '?', tone: 'serious' },
  NOT_EVALUATED: { label: 'לא נבדק', icon: '·', tone: 'neutral' }
};
export const COND_HE = {
  marketCap: { short: 'שווי', label: 'שווי שוק ≤ 200 מיליון $', formula: '0 < שווי ≤ 200,000,000$' },
  earnings: { short: 'מכפיל', label: 'מכפיל רווח 0–10', formula: '0 < שווי ÷ רווח שנתי לבעלי המניות הרגילות < 10' },
  nnwcPositive: { short: 'NNWC', label: 'NNWC מתואם חיובי', formula: 'NNWC > 0' },
  discount: { short: 'הנחה', label: 'שווי ≤ ⅔ NNWC', formula: '3 × שווי ≤ 2 × NNWC' },
  fcf: { short: 'FCF', label: 'FCF שנתי > שווי השוק', formula: 'תזרים מפעילות − השקעות הוניות > שווי' }
};
export const TYPE_HE = { common: 'מניה רגילה', ads: 'ADS', lp_common_units: 'יחידות שותפות', beneficial_interest: 'זכות הנאה',
  other_equity_review: 'לא מסווג', warrant: 'כתב אופציה', right: 'זכות', unit: 'יחידה', preferred: 'בכורה', debt: 'חוב', etf: 'ETF',
  fund: 'קרן', test_issue: 'נייר בדיקה', nextshares: 'NextShares', duplicate: 'כפילות' };
export const BASIS_HE = { primary: 'ראשי (SEC)', aggregator: 'אגרגטור', conflict_range: 'טווח (סתירה בין מקורות)', exact: 'מדויק',
  lower_bound: 'חסם תחתון', upper_bound: 'חסם עליון', review: 'בדיקה ידנית' };

const CODES = {
  // reasons
  FAIL_MARKET_CAP: 'שווי השוק מעל 200 מיליון $', FAIL_MARKET_CAP_AGGREGATOR: 'שווי השוק מעל 250 מיליון $ לפי כל האגרגטורים (מרווח ביטחון)',
  FAIL_PE: 'מכפיל רווח 10 ומעלה', FAIL_PE_PRIMARY: 'רווח שנתי לבעלי המניות הרגילות ≤ 0 לפי הדוחות', FAIL_PE_PRIMARY_REVIEW: 'הפסד מדווח, נקבע בבדיקה ידנית',
  FAIL_PE_AGGREGATOR: 'רווח למניה שלילי לפי אגרגטור (אין דוחות SEC)', FAIL_NNWC: 'NNWC לא חיובי', FAIL_DISCOUNT: 'השווי מעל ⅔ מה־NNWC',
  FAIL_FCF: 'FCF שנתי אינו גבוה משווי השוק', FAIL_PRIMARY_REVIEW: 'נפסל בבדיקה ידנית', PROVISIONAL: 'עבר מספרית, ממתין לאימות', UNRESOLVED: 'לא מוכרע: לפחות תנאי אחד לא ידוע',
  CONFIRMED_ALL_VERIFIED: 'כל התנאים אומתו',
  // condition whys
  MARKET_CAP_MISSING: 'חסר שווי שוק', MARKET_CAP_AGGREGATOR_ONLY: 'שווי שוק מאגרגטור בלבד: לא יכול לאשר',
  MARKET_CAP_STRADDLES_LIMIT: 'טווח השווי חוצה את 200 מיליון $', MARKET_CAP_ABOVE_LIMIT: 'מעל התקרה', MARKET_CAP_NOT_POSITIVE: 'שווי לא חיובי',
  EARNINGS_MISSING: 'חסר רווח שנתי', EARNINGS_NOT_POSITIVE: 'רווח ≤ 0', PE_AT_OR_ABOVE_10: 'מכפיל ≥ 10', PE_STRADDLES_LIMIT: 'המכפיל חוצה את 10',
  NNWC_MISSING: 'חסר NNWC', NNWC_NOT_POSITIVE: 'NNWC ≤ 0', NNWC_LOWER_BOUND_INSUFFICIENT: 'החסם התחתון לא חיובי',
  NNWC_LOWER_BOUND_UNAVAILABLE: 'אין חסם תחתון תקף', NNWC_BOUNDS_STRADDLE_THRESHOLD: 'החסמים חוצים את סף ⅔',
  PRICE_ABOVE_TWO_THIRDS_NNWC: 'השווי מעל ⅔ NNWC', FCF_MISSING: 'חסר FCF', FCF_NOT_ABOVE_MARKET_CAP: 'FCF ≤ שווי',
  FCF_LOWER_BOUND_UNAVAILABLE: 'אין חסם תחתון ל־FCF (השקעות הוניות לא מתויגות)', FCF_BOUNDS_STRADDLE_MARKET_CAP: 'חסמי FCF חוצים את השווי',
  STOPPED_AFTER_MARKET_CAP_FAILURE: 'לא נבדק: נפסל קודם על שווי השוק', FUNDAMENTALS_FETCH_FAILED: 'משיכת נתוני SEC נכשלה',
  FUNDAMENTALS_UNAVAILABLE: 'אין נתוני XBRL שמישים', NO_SEC_CIK_MAPPING: 'אין מיפוי ל־CIK ב־SEC', FX_RATE_UNAVAILABLE: 'חסר שער חליפין',
  // blockers / flags
  PRIMARY_REVIEW_MISSING: 'חסרה בדיקה ידנית מול הדוח המקורי', REVIEW_NOT_MATCHING_CURRENT_FILINGS: 'הבדיקה הידנית לא תואמת לדוחות הנוכחיים',
  CASH_FLOW_PERIOD_OLDER_THAN_LATEST_REPORT: 'תקופת התזרים ישנה מהדוח האחרון', EARNINGS_PERIOD_OLDER_THAN_LATEST_REPORT: 'תקופת הרווח ישנה מהדוח האחרון',
  BALANCE_SHEET_OLDER_THAN_LATEST_REPORT: 'המאזן ישן מהדוח האחרון', FOREIGN_ISSUER_6K_INTERIMS_NOT_MACHINE_READ: 'מנפיק זר: דוחות ביניים (6-K) לא נקראים אוטומטית',
  LATEST_REPORT_STALE: 'הדוח האחרון ישן (ייתכן איחור בדיווח)', MARKET_CAP_CONFLICT_SEC_VS_AGGREGATOR: 'סתירה בשווי השוק בין SEC לאגרגטור',
  SHARE_COUNT_OLDER_THAN_150_DAYS: 'ספירת המניות ישנה מ־150 יום', SHARE_COUNT_PREDATES_BALANCE_SHEET: 'ספירת המניות קודמת למאזן',
  SHARE_COUNT_NOT_FROM_COVER_PAGE: 'ספירת מניות מהמאזן, לא מעמוד השער', ADS_RATIO_UNVERIFIED: 'יחס ADS למניה רגילה לא אומת',
  MULTI_CLASS_CAP_BOUNDED_BY_CLASS_PRICES: 'כמה סוגי מניות: השווי חסום בין מחירי הסוגים', SOME_LISTED_CLASSES_UNPRICED: 'לחלק מסוגי המניות אין מחיר',
  MARKET_CAP_UNAVAILABLE: 'אין שווי שוק', CONFLICT_QUOTE_PE_POSITIVE_PRIMARY_EARNINGS_NONPOSITIVE: 'סתירה: מכפיל חיובי בציטוט, הפסד בדוחות',
  CONFLICT_QUOTE_PE_NONPOSITIVE_PRIMARY_EARNINGS_POSITIVE: 'סתירה: מכפיל שלילי בציטוט, רווח בדוחות', EARNINGS_SOURCE_CONFLICT: 'סתירת מקורות ברווח',
  NNWC_IS_A_BOUND_NOT_EXACT: 'ה־NNWC הוא חסם, לא ערך מדויק', LIABILITIES_DERIVED: 'ההתחייבויות חושבו ממשוואת המאזן',
  LIABILITIES_MISSING: 'חסרות התחייבויות', CASH_NOT_TAGGED: 'מזומן לא מתויג', CASH_ONLY_RESTRICTED_INCLUSIVE_TOTAL: 'רק מזומן כולל מוגבל: לא נספר',
  CASH_NET_OF_TAGGED_RESTRICTED: 'מזומן בניכוי מזומן מוגבל', RESTRICTED_CASH_PRESENT_EXCLUDED: 'מזומן מוגבל לא נספר',
  HELD_TO_MATURITY_SECURITIES_EXCLUDED_REVIEW: 'ניירות מוחזקים לפדיון לא נספרו (לבדיקה)', RECEIVABLES_AGGREGATE_TAG_REVIEW: 'לקוחות בתג מצרפי (לבדיקה)',
  RELATED_PARTY_RECEIVABLES_EXCLUDED: 'חייבים צד קשור לא נספרו', FINANCIAL_BALANCE_SHEET_LOANS_EXCLUDED_REVIEW: 'מאזן פיננסי: הלוואות לא נספרו (לבדיקה)',
  PREFERRED_ARREARS_NOT_TAGGED_REVIEW: 'פיגור דיבידנד בכורה לא מתויג (לבדיקה)', PREFERRED_LIQUIDATION_VALUE_UNKNOWN: 'ערך פירוק הבכורה לא ידוע',
  TEMPORARY_EQUITY_DEDUCTED_IN_LOWER_BOUND_REVIEW: 'הון זמני נוכה בחסם התחתון (לבדיקה)', NEGATIVE_NCI_NOT_ADDED_BACK: 'זכויות מיעוט שליליות לא הוספו',
  UNEXPLAINED_EQUITY_RESIDUAL_DEDUCTED: 'שארית הון לא מוסברת נוכתה', CURRENT_ASSETS_NOT_TAGGED_UPPER_BOUND_USES_TOTAL_ASSETS: 'אין נכסים שוטפים: החסם העליון לפי סך הנכסים',
  NNWC_BOUNDS_INCONSISTENT: 'חסמי NNWC לא עקביים', OCF_MISSING: 'חסר תזרים מפעילות', OCF_CONTINUING_OPERATIONS_ONLY: 'תזרים מפעילות נמשכת בלבד',
  CAPEX_NOT_TAGGED_FOR_PERIOD: 'השקעות הוניות לא מתויגות לתקופה', AMBIGUOUS_CAPEX_IN_LOWER_BOUND: 'תוכנה/מוחשיים נוכו בחסם התחתון',
  PREFERRED_DIVIDENDS_NOT_TAGGED: 'דיבידנד בכורה לא מתויג', SHARES_FROM_BALANCE_SHEET_NOT_COVER: 'מניות מהמאזן', NO_BALANCE_SHEET_FACTS: 'אין נתוני מאזן',
  NO_XBRL_COMPANY_FACTS: 'אין XBRL ב־SEC', EXTRACTION_ERROR: 'שגיאת חילוץ', MIXED_CURRENCY_BALANCE_SHEET: 'מאזן בכמה מטבעות',
  MARKET_CAP_AGGREGATOR_ONLY_FLAG: 'שווי מאגרגטור בלבד', FUND_NAME_REVIEW: 'שם דמוי קרן (לבדיקה)', LP_UNITS_REVIEW: 'יחידות שותפות (לבדיקה)',
  BENEFICIAL_INTEREST_REVIEW: 'זכות הנאה (לבדיקה)', SECURITY_TYPE_UNCLASSIFIED_REVIEW: 'סוג נייר לא מסווג (לבדיקה)', GENERIC_SHARES_DESCRIPTOR: 'תיאור כללי "מניות"',
  // universe exclusion reasons
  TEST_ISSUE: 'נייר בדיקה', ETF: 'ETF', EXCHANGE_TRADED_MANAGED_FUND: 'קרן מנוהלת', WARRANT: 'כתב אופציה', RIGHT: 'זכות', UNIT: 'יחידה (SPAC וכד׳)',
  PREFERRED: 'מניית בכורה', PREFERRED_DEPOSITARY: 'תעודת בכורה', NON_ADS_DEPOSITARY_SHARES: 'תעודת פיקדון שאינה ADS (בכורה)', DEBT: 'חוב',
  FUND_NAME: 'קרן סגורה (לפי שם)', DUPLICATE_SYMBOL_IN_DIRECTORY: 'סימול כפול', EMPTY_SYMBOL: 'סימול ריק'
};
export function code(c) {
  if (!c) return '';
  if (CODES[c]) return CODES[c];
  let m = c.match(/^SPLIT_ADJUSTED_(.+)_x(.+)$/); if (m) return `תוקן לפיצול מניות ${m[1]} (×${m[2]})`;
  m = c.match(/^SPLIT_HISTORY_UNAVAILABLE_(.+)$/); if (m) return `היסטוריית פיצולים לא זמינה ל־${m[1]}`;
  m = c.match(/^PRIOR_YTD_MISSING_FOR_(.+)$/); if (m) return `חסרה תקופה מקבילה אשתקד ל־${m[1]}: לא חושב TTM חדש יותר`;
  m = c.match(/^UNRESOLVED_(.+)$/); if (m) return 'לא מוכרע: ' + m[1].split('_').map(k => k.toLowerCase()).join(', ');
  return c.replace(/_/g, ' ').toLowerCase();
}

export const NEXT_HE = {
  MARKET_CAP_MISSING: 'להשיג מחיר עדכני וספירת מניות רגילות כוללת (כל הסוגים) מעמוד השער האחרון.',
  MARKET_CAP_AGGREGATOR_ONLY: 'לאמת את מספר המניות הרגילות מעמוד השער בדוח SEC האחרון. שווי מאגרגטור לא יכול לאשר.',
  MARKET_CAP_STRADDLES_LIMIT: 'לברר ספירת מניות לכל סוג, כדי שהשווי לא יהיה טווח סביב 200 מיליון $.',
  ADS_RATIO_UNVERIFIED: 'לאמת את יחס המניות הרגילות ל־ADS (עמוד השער של 20-F או הבנק המפקיד) ולהוסיף ל־config/ads-ratios.json.',
  FUNDAMENTALS_FETCH_FAILED: 'להריץ סריקה שוב: הבקשה ל־SEC נכשלה.',
  FUNDAMENTALS_UNAVAILABLE: 'אין מאזן XBRL שמיש: לאמת ידנית מול 10-K/10-Q/20-F האחרון.',
  NO_SEC_CIK_MAPPING: 'למפות את הסימול ל־CIK (מנפיק שאינו מדווח ל־SEC או הנפקה חדשה) ולאמת ידנית.',
  EARNINGS_MISSING: 'למצוא רווח שנתי מתגלגל לבעלי המניות הרגילות בדוחות האחרונים.',
  NNWC_LOWER_BOUND_UNAVAILABLE: 'לאמת ערך פירוק ופיגורי בכורה והתחייבויות, כדי שיהיה חסם תחתון תקף ל־NNWC.',
  NNWC_BOUNDS_STRADDLE_THRESHOLD: 'לסווג את הנכסים השוטפים שורה אחר שורה מהמאזן (מזומן, לקוחות, מלאי, אחר).',
  NNWC_LOWER_BOUND_INSUFFICIENT: 'לסווג את הנכסים השוטפים שורה אחר שורה: החסם השמרני אינו חיובי.',
  FCF_LOWER_BOUND_UNAVAILABLE: 'לאמת השקעות הוניות במזומן לאותה תקופה של 12 חודשים כמו התזרים מפעילות.',
  FCF_BOUNDS_STRADDLE_MARKET_CAP: 'להכריע אם רכישת תוכנה או נכסים בלתי מוחשיים נחשבת השקעה הונית בחברה הזו.',
  FCF_MISSING: 'להרכיב תזרים מפעילות ל־12 חודשים: שנתי + מתחילת השנה − התקופה המקבילה אשתקד (או ארבעה רבעונים).',
  FX_RATE_UNAVAILABLE: 'להשיג שער חליפין רשמי למטבע הדיווח.',
  CASH_FLOW_PERIOD_OLDER_THAN_LATEST_REPORT: 'להשיג תזרים לתקופה של הדוח האחרון: ה־TTM ישן מהדוח האחרון.',
  FOREIGN_ISSUER_6K_INTERIMS_NOT_MACHINE_READ: 'לבדוק דוחות 6-K שהוגשו אחרי ה־20-F ולבנות מהם מחדש תזרים ומאזן.',
  PRIMARY_REVIEW_MISSING: 'להשלים רשומת בדיקה ידנית (net-net/reviews/) מול הדוחות הנוכחיים.',
  MARKET_CAP_CONFLICT_SEC_VS_AGGREGATOR: 'ליישב את ספירת המניות: פיצולים, הנפקות וכל סוגי המניות מאז תאריך עמוד השער.',
  SHARE_COUNT_OLDER_THAN_150_DAYS: 'לאמת מספר מניות מדוח עדכני ולבדוק הנפקות מאז עמוד השער.',
  LATEST_REPORT_STALE: 'לבדוק אם יש דוחות תקופתיים מאוחרים או חסרים.'
};
export const nextText = n => (n ? NEXT_HE[n.code] || code(n.code) : '');
