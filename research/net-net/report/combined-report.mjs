// Combined Hebrew dry-numbers report: U.S. run + non-U.S. group runs. Usage: node gen2.mjs OUT.md news.json US_DIR GROUP_DIR...
import fs from 'node:fs';
const out = process.argv[2], news = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')), dirs = process.argv.slice(4);
function parse(t){const rows=[];let r=[],f="",q=false;for(let i=0;i<t.length;i++){const c=t[i];if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}else if(c==='"'){q=true}else if(c===','){r.push(f);f=""}else if(c==='\n'){r.push(f);rows.push(r);r=[];f=""}else if(c!=='\r')f+=c}if(f||r.length){r.push(f);rows.push(r)}return rows}
const rows = [], S = {}, runs = [], coverage = [], held = [], universe = [], ISS = { us: 0, canada: 0, europe: 0, israel: 0 }, USC = { issuers: 0, capAbove: 0, excluded: 0 };
for (const dir of dirs) {
  const [h, ...rs] = parse(fs.readFileSync(`${dir}/results.csv`, 'utf8'));
  const run = JSON.parse(fs.readFileSync(`${dir}/run.json`, 'utf8')); runs.push(run);
  const sj = JSON.parse(fs.readFileSync(`${dir}/scan.json`, 'utf8'));
  const us = !/non-US|Israel/.test(run.scope || sj.scope || '');
  for (const x of sj.results) S[`${x.venue}|${x.ticker}`] = x;
  for (const c of sj.coverage || []) coverage.push({ ...c, scope: us ? 'us' : 'global', group: run.group || 'us' });
  for (const h of sj.held || []) if (h.category === 'missing issuer') held.push({ venue: h.venue, region: us ? 'us' : (sj.coverage || []).find(c => c.venue === h.venue)?.region || '' });
  if (sj.universe) universe.push(sj.universe);
  if (us) { USC.issuers += sj.counts?.issuers || 0; for (const c of sj.coverage || []) { USC.capAbove += c.capAbove || 0; USC.excluded += c.excluded || 0; } ISS.us += sj.counts?.issuers || 0; }
  else if (sj.universe) ISS.israel += sj.universe.companies || 0;
  else for (const c of sj.coverage || []) if (['yes', 'true', true].includes(c.screened) && ISS[c.region] != null) ISS[c.region] += c.ordinary || 0;
  for (const r of rs.filter(r => r.length > 1)) { const o = Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])); o.region = us ? 'us' : (S[`${o.venue}|${o.ticker}`]?.region || ''); o.key = `${o.venue}|${o.ticker}`; rows.push(o); }
}
const LBL = {
  'change in inventories (working capital; positive = cash used)': 'שינוי במלאי (הון חוזר; חיובי = שימוש במזומן)',
  'change in receivables (working capital; positive = cash used)': 'שינוי בלקוחות (הון חוזר; חיובי = שימוש במזומן)',
  'change in payables (working capital)': 'שינוי בספקים (הון חוזר)',
  'change in deferred revenue (working capital)': 'שינוי בהכנסות נדחות (הון חוזר)',
  'other non-operating income/expense': 'הכנסה או הוצאה אחרת שאינה תפעולית',
  'impairment': 'ירידת ערך', 'goodwill impairment': 'ירידת ערך מוניטין',
  'litigation settlement gain/loss': 'רווח או הפסד מפשרה משפטית', 'litigation settlement': 'פשרה משפטית',
  'legal settlement proceeds': 'תקבולי פשרה משפטית', 'discontinued operations': 'פעילות שהופסקה',
  'income tax refunds': 'החזרי מס', 'debt extinguishment': 'סילוק חוב',
  'realized gain on debt securities': 'רווח ממומש על אג״ח', 'gain/loss on investments': 'רווח או הפסד מהשקעות',
  'gain/loss on sale of property': 'רווח או הפסד ממכירת רכוש', 'gain/loss on disposal of assets': 'רווח או הפסד ממימוש נכסים', 'sale-leaseback gain/loss': 'רווח ממכירה וחכירה חוזרת', 'gain/loss on sale of a business': 'רווח ממכירת פעילות', 'gain/loss on disposal': 'רווח ממימוש', 'insurance settlement proceeds (operating)': 'תקבולי ביטוח' };
const M = x => (x == null || !Number.isFinite(x) ? null : x / 1e6);
const f1 = x => (x == null ? NA : (Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(1)) + ' מ׳');
const NA = 'לא ידוע';
const lo = s => { if (s == null || s === '') return null; const v = parseFloat(String(s).split('..')[0]); return Number.isFinite(v) ? v : null; };
const m = s => { if (s == null || s === '') return NA; const p = String(s).split('..'); const f = x => { const v = parseFloat(x); return Number.isFinite(v) ? (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)) : x; }; if (p.length === 2 && p[0] === '') return `לכל היותר ${f(p[1])}`; if (p.length === 2 && p[1] === '') return `לפחות ${f(p[0])}`; return p.length === 2 && p[0] !== p[1] ? `${f(p[0])} עד ${f(p[1])}` : f(p[0]); };
const mm = s => { const x = m(s); return x === NA ? NA : x + ' מ׳'; };
const v = s => (s == null || s === '' ? NA : s);
const ratio = (a, b) => (a == null || b == null || b === 0 ? NA : (a / b).toFixed(2));
const tests = s => (s || '').split(' ').filter(Boolean).map(t => { const [k, rest] = t.split('='); const [val, res] = (rest || '').split(':'); return { k, val, res }; });
const TN = { fcfYield: 'תשואת FCF ≥ 20%', pe: 'מכפיל רווח < 12.5', capToNcav: 'שווי שוק ≤ NCAV' };
const RS = { pass: 'עובר', fail: 'נכשל', '?': 'לא ידוע' };
const ST = { Confirmed: 'מאושר', Failed: 'נכשל', Unresolved: 'לא הוכרע', Yes: 'כן', No: 'לא' };
const FL = s => (s || '').split(';').map(x => x.trim()).filter(Boolean).map(f => f
  .replace(/^lender$/, 'מלווה (בנק או חברת אשראי): FCF ו-NCAV לא משמעותיים כרגיל')
  .replace(/^dilution (.*) in ~12 months$/, 'דילול $1 בכ-12 חודשים')
  .replace(/^one-offs or working capital are (.*) of reported FCF$/, 'פריטים חד-פעמיים או שחרור הון חוזר הם $1 מה-FCF המדווח')
  .replace(/^NCAV ≤ 0$/, 'NCAV שלילי או אפס')
  .replace(/^other non-operating income is (.*) of reported earnings: check the filing$/, 'הכנסה אחרת שאינה תפעולית היא $1 מהרווח המדווח; צריך לבדוק בדוח')
  .replace(/^liquidity unknown$/, 'נזילות לא ידועה')
  .replace(/^reported P\/E below 2: check the filing for a one-off gain$/, 'מכפיל מדווח מתחת ל-2: לבדוק בדוח אם יש רווח חד-פעמי')
  .replace(/^reported FCF above the market cap: check the filing for a one-off inflow$/, 'FCF מדווח מעל שווי השוק: לבדוק בדוח אם יש תקבול חד-פעמי')
  .replace(/^median daily value (.*)$/, 'מחזור יומי חציוני $1'));
const usd = s => (s === '' || s == null ? NA : `$${Math.round(+s).toLocaleString('en-US')}`);
const debt = r => { const a = ['debt_usd_m'].map(k => r[k]).filter(x => x !== undefined); return a.length ? mm(a[0]) : NA; };
const CUR = { USD: '$', CAD: 'C$', EUR: '€', GBP: '£', GBp: 'פני ', NOK: 'NOK ', SEK: 'SEK ', DKK: 'DKK ', ISK: 'ISK ', ILA: 'אג׳ ', ILS: '₪' };
const pr = x => { const n = parseFloat(x); return Number.isFinite(n) ? String(+n.toPrecision(n >= 1 ? 6 : 4)) : x; };
const px = r => `${CUR[r.currency] ?? (r.currency ? r.currency + ' ' : '$')}${pr(r.price)}`;
const REG = { us: 'ארה״ב', canada: 'קנדה', europe: 'אירופה', israel: 'ישראל' };
LBL['unusual items'] = 'פריטים חריגים (לפי Yahoo)'; LBL['discontinued operations'] = 'פעילות שהופסקה';
LBL['change in working capital (positive = cash released)'] = 'שינוי בהון החוזר (חיובי = מזומן שהשתחרר)';
function card(r) {
  const cap = lo(r.cap_usd_m), ncav = lo(r.ncav_usd_m), x = S[r.key] || {}, b = x.bs || {}, us = r.region === 'us';
  const t = tests(r.interesting_tests).map(z => `${TN[z.k] || z.k}: ${z.val === 'n/a' ? (z.k === 'capToNcav' && z.res === 'fail' ? 'NCAV שלילי' : z.k === 'capToNcav' && r.lender ? 'לא רלוונטי למלווה' : 'חסר נתון') : z.val} (${RS[z.res] || z.res})`).join('; ');
  const n = news[r.key] || (us ? news[r.ticker] : null);
  const L = [];
  L.push(`### ${r.ticker} · ${r.company} (${REG[r.region] || r.region}, ${r.venue})`);
  L.push('');
  L.push(`- **מחיר:** ${px(r)} בסגירה של ${r.priceDate}${!us && r.fxRate ? `; שער ${(+r.fxRate).toPrecision(4)} דולר ליחידה (ECB, ${r.fxDate})` : ''}`);
  L.push(`- **מניות:** ${r.shares ? (+r.shares).toLocaleString('en-US') : NA}${r.sharesAsOf ? ` (נכון ל-${r.sharesAsOf})` : ''}${r.allClasses && r.allClasses !== r.ticker ? `; סוגי מניה: ${r.allClasses}` : ''}`);
  L.push(`- **שווי שוק:** ${m(r.cap_usd_m)} מיליון דולר`);
  L.push(`- **FCF מדווח (12 חודשים):** ${mm(r.fcf_reported_usd_m)}; **מנורמל:** ${mm(r.fcf_normalized_usd_m)}; שחרור הון חוזר ${mm(r.wc_release_usd_m)}`);
  if (r.lender && us) L.push(`- **FCF של מלווה (אחרי שינוי בתיק ההלוואות):** ${mm(r.lender_fcf_usd_m)}`);
  L.push(`- **רווח לבעלי המניות הרגילות:** מדווח ${mm(r.earnings_reported_usd_m)}, מנורמל ${mm(r.earnings_normalized_usd_m)}; **מכפיל רווח:** ${v(r.pe)} (מנורמל ${v(r.pe_normalized)})`);
  L.push(`- **NCAV:** ${mm(r.ncav_usd_m)} (שווי שוק / NCAV: ${ncav > 0 ? ratio(cap, ncav) : ncav == null ? NA : 'NCAV שלילי'}); **NNWC:** ${mm(r.nnwc_usd_m)}`);
  if (x.ocfUSD != null) L.push(`- **תזרים מפעילות:** ${f1(M(x.ocfUSD))}; **השקעות הוניות:** ${f1(M(x.capexUSD))}; חלון ${v(x.ttm)}`);
  if (x.bs) {
    const sti = b.sti ?? b.stiUnsuffixed;
    L.push(`- **מאזן (${v(r.bsDate)}):** מזומן ${f1(M(b.cash))}, השקעות קצרות ${f1(M(sti))}, לקוחות ${f1(M(b.ar))}, מלאי ${f1(M(b.inventory))}, נכסים שוטפים ${f1(M(b.assetsCurrent))}`);
    const derived = b.liabilities == null && b.assets != null && b.seParent != null ? b.assets - b.seParent - (b.nci || 0) : null;
    const liab = b.liabilities != null ? f1(M(b.liabilities)) : derived != null ? `${f1(M(derived))} (נגזר: נכסים פחות הון)` : NA;
    const dc = b.debtCurrent, dn = b.debtNoncurrent;
    const dtxt = dc == null && dn == null ? 'לא מדווח' : `שוטף ${dc == null ? 'לא מדווח' : f1(M(dc))}, ארוך ${dn == null ? 'לא מדווח' : f1(M(dn))}`;
    L.push(`- **התחייבויות:** שוטפות ${f1(M(b.liabilitiesCurrent))}, סך הכול ${liab}; חוב ${dtxt}; חכירות ${f1(M(b.leaseLiabilities))}${b.deposits != null ? `; פיקדונות ${f1(M(b.deposits))}` : ''}`);
  }
  const oo = (x.oneOffItems || []).slice().sort((a, c) => Math.abs(c.valueUSD) - Math.abs(a.valueUSD)).slice(0, 4);
  const oth = (x.oneOffItems || []).find(o => o.concept === 'us-gaap:OtherNonoperatingIncomeExpense');
  if (oth && r.list === 'interesting' && /other non-operating income/.test(r.interesting_flags || '') && x.earningsNormalizedUSD != null) {
    const ex = x.earningsNormalizedUSD - oth.valueUSD, pe = ex > 0 && x.capUSD ? (x.capUSD / ex).toFixed(2) : 'שלילי';
    L.push(`- **רווח מנורמל בלי ההכנסה האחרת שאינה תפעולית (${f1(M(oth.valueUSD))}):** ${f1(M(ex))}, מכפיל ${pe}`);
  }
  if (oo.length) L.push(`- **פריטים שנוטרלו או נבדקו:** ${oo.map(o => `${LBL[o.label] || o.label} ${f1(M(o.valueUSD))}`).join('; ')}`);
  L.push(`- **דילול 12 חודשים:** ${v(r.dilution_12m)}; **מחזור יומי חציוני:** ${usd(r.median_daily_value_usd)}`);
  L.push(`- **ארבעת החוקים:** סוג מניה ${ST[r.rule1] || v(r.rule1)}, שווי < 200 מ׳ ${ST[r.rule2] || v(r.rule2)}, FCF > שווי ${ST[r.rule3] || v(r.rule3)}, מכפיל 0 עד 10 ${ST[r.rule4] || v(r.rule4)}; **גרהם קלאסי:** ${ST[r.classic] || v(r.classic)}`);
  L.push(`- **מבחני "מעניינת":** ${t || NA}`);
  const fl = FL(r.interesting_flags).map(f => f.replace(/^financial company: loans or deposits on the balance sheet$/, 'חברה פיננסית: הלוואות או פיקדונות במאזן')); if (fl.length) L.push(`- **דגלים:** ${fl.join('; ')}`);
  L.push(`- **תקופה:** דוחות עד ${v(r.periodEnd)}, מאזן ${v(r.bsDate)}${x.statementCurrency ? `, מטבע הדוחות ${x.statementCurrency}` : ''}`);
  const OPEN_HE = { 'share count fell by more than half in a year: check for a share consolidation after the share-count date': 'מספר המניות ירד ביותר מחצי בשנה: לבדוק אם היה איחוד מניות אחרי תאריך ספירת המניות', 'possible share-count, unit or currency mismatch': 'ייתכן חוסר התאמה בספירת המניות, ביחידות או במטבע' };
  if (r.open) L.push(`- **לא נבדק:** ${String(r.open).split('; ').map(x => OPEN_HE[x] || x).join('; ')}`);
  if ((x.notes || []).length) L.push(`- **הערה:** ${x.notes.join('; ').replace('capex not reported with OCF: FCF taken from the provider total', 'השקעות הוניות לא דווחו לצד התזרים, ולכן ה-FCF הוא הסכום של הספק')}`);
  if (n?.note) L.push(`- **שורה תחתונה:** ${n.note}`);
  if (n?.he) L.push(`- **בדיקה חיצונית:** ${n.he}${n.src ? ` ([מקור](${n.src}))` : ''}`);
  L.push(`- **זמינות בפסגות:** לא נבדקה`);
  const src = (r.sources || '').split(' ').filter(Boolean);
  if (src.length) L.push(us ? `- **דוחות SEC:** ${src.map((u, i) => `[${i + 1}](${u})`).join(' ')}` : `- **מקור הנתונים:** [Yahoo Finance](${src[0]}), מקור משני שנגזר מהדוחות. המספרים לא נבדקו מול הדוח עצמו.`);
  L.push('');
  return L.join('\n');
}
const regions = ['us', 'canada', 'europe', 'israel'];
const by = (l, g) => rows.filter(r => r.list === l && (!g || r.region === g));
const conf = by('confirmed'), intr = by('interesting'), unres = by('unresolved'), near = by('near-miss');
const classicAll = rows.filter(r => r.classic === 'Confirmed').sort((a, b) => lo(a.cap_usd_m) / lo(a.ncav_usd_m) - lo(b.cap_usd_m) / lo(b.ncav_usd_m));
const yld = r => { const t = tests(r.interesting_tests).find(x => x.k === 'fcfYield'); const y = t ? parseFloat(t.val) : NaN; if (Number.isFinite(y)) return y; const c = lo(r.cap_usd_m), f = lo(r.fcf_normalized_usd_m); return c && f != null ? f / c : null; };
intr.sort((a, b) => (yld(b) ?? -9) - (yld(a) ?? -9));
const date = runs[0]?.priceDate || '';
const O = [];
O.push(`# דוח Net-Net במספרים: ארה״ב, קנדה, אירופה וישראל, סגירה של ${date}`);
O.push('');
O.push('זו רשימת מחקר בלבד, לא הוראה ולא המלצת קנייה. לא נבדקה זמינות של אף מניה בפסגות.');
O.push('');
O.push('**מקורות:** בארה״ב, דוחות XBRL מ-SEC. בקנדה, באירופה ובתל אביב, נתוני הדוחות של Yahoo Finance, שהם מקור משני: הם נגזרים מהדוחות אבל לא נקראו מהדוח עצמו. בכל השווקים, מחירי סגירה מ-Yahoo ושערי מטבע מה-ECB לאותו יום. כל מספר שחסר מסומן "לא ידוע" ולא מאופס.');
O.push('');
const cnt = g => ({ m: held.filter(h => h.region === g).length, n: rows.filter(r => r.region === g).length, c: by('confirmed', g).length, i: by('interesting', g).length, u: by('unresolved', g).length, k: rows.filter(r => r.region === g && r.classic === 'Confirmed').length });
O.push('| אזור | מנפיקים ברשימה | הוערכו (מתחת לתקרה) | בלי נתונים כלל (לא כוסו) | עוברות 4 חוקים (מדווח) | מעניינות | לא הוכרעו | גרהם קלאסי |');
O.push('|---|---|---|---|---|---|---|---|');
for (const g of regions) { const c = cnt(g); O.push(`| ${REG[g]}${g === 'israel' ? ' (כיסוי חלקי)' : ''} | ${ISS[g]} | ${c.n} | ${c.m} | ${c.c} | ${c.i} | ${c.u} | ${c.k} |`); }
O.push('');
O.push(`"הוערכו" הם המנפיקים שנשארו אחרי שהוצאו מנפיקים ששוויים מעל התקרה וקרנות או חברות צ׳ק ריק. בתל אביב רשימת המניות חלקית: ${ISS.israel} חברות מספרייה חיצונית (6ix.com), שלא הושוותה לרשימה של הבורסה, ומהן ${cnt('israel').n} הוערכו.`);
O.push('');
O.push('## למה הספירה בארה״ב שונה בין הדוחות');
O.push('');
O.push(`- **${USC.issuers.toLocaleString('en-US')} מנפיקים** ברשימת הניירות של ארה״ב.`);
O.push(`- **${USC.capAbove.toLocaleString('en-US')}** לא הוערכו, כי שווי השוק שלהם לפי Yahoo מעל 250 מ׳$ (התקרה של 200 מ׳$ עם מרווח של 25%).`);
O.push(`- **${USC.excluded}** הוצאו לפי הרישום ב-SEC: חברות צ׳ק ריק, קרנות השקעה וקרנות נאמנות.`);
O.push(`- **${cnt('us').n.toLocaleString('en-US')} הוערכו**, כולל ${cnt('us').m} בלי דוחות XBRL ב-SEC, שנכנסו ל"לא הוכרעו". זה המספר בטבלה למעלה.`);
O.push('- המספר 1,892 מופיע גם כמספר המניות הרגילות ב-NYSE בטבלת הבורסות. זה צירוף מקרים: שם הוא סופר שורות מסחר ב-NYSE, לא מנפיקים שהוערכו.');
O.push('- בדוח הראשון היו בארה״ב 16 מעניינות. בשלושה בנקים (FGBI, FUSB, LARK) הקטנת תיק ההלוואות נספרה כ-FCF. אחרי התיקון נשארו 13, וזה המספר מאז.');
O.push('');
const fcfT = x => (x.lender && x.lenderFcfUSD != null ? x.lenderFcfUSD : x.fcfNormalizedUSD);
const passN = r => { const x = S[r.key] || {}, cap = x.capLoUSD ?? x.capUSD, f = fcfT(x), pe = x.peNormalized; return cap != null && f != null && f > cap && pe != null && pe > 0 && pe < 10; };
const nPass = conf.filter(passN), hand = r => news[r.key]?.chk || '', kept = nPass.filter(r => hand(r) !== 'fail');
O.push('## מה סופרת "עוברות 4 חוקים"');
O.push('');
O.push(`${conf.length} מניות עוברות את ארבעת החוקים על המספרים המדווחים, וכל נתון בהן מ-200 הימים האחרונים לכל היותר. זה מסנן ולא אישור של המניה: הנתונים לא נבדקו מול הדוח עצמו, חוץ מהבדיקה הידנית למטה.`);
O.push('');
O.push(`- **על מספרים מנורמלים** (FCF בלי שחרור הון חוזר וחד-פעמיים, ואצל מלווים FCF אחרי קניית הלוואות) עוברות ${nPass.length}: ${nPass.map(r => r.ticker).join(', ')}. ${conf.filter(r => !passN(r)).map(r => r.ticker).join(', ')} לא עוברות.`);
O.push(`- **בדיקה ידנית מול Bizportal:** NSTR לא עמדה בה. מספר המניות שנגזר משווי השוק (כ-107 מיליון) לא תואם ל-Yahoo (62.4 מיליון), וב-4 הרבעונים האחרונים יש הפסד לבעלי המניות. SCC תואמת במחיר ובמספר המניות, אבל הרווח וה-FCF שלה חד-פעמיים, מהסדר החוב.`);
O.push('- **SCC עברה סינון ראשוני בלבד, ו-NSTR לא עברה.** שתיהן לא נבדקו מול דוח רשמי, כי דוחות מאיה לא נקראו.');
O.push(`- **נשארות ${kept.length}:** ${kept.map(r => { const x = S[r.key] || {}; return `${r.ticker} (שווי ${m(r.cap_usd_m)} מ׳$, מחזור יומי חציוני ${x.liquidity?.medianDailyUSD == null ? NA : Math.round(x.liquidity.medianDailyUSD).toLocaleString('en-US') + '$'})`; }).join(', ')}.`);
O.push('');
const ageD = (d, p) => (d && p ? (Date.parse(p) - Date.parse(d)) / 864e5 : null);
const stale = rows.filter(r => r.classic === 'Confirmed' && (() => { const x = S[r.key] || {}, a = ageD(x.bsDate || x.periodEnd, x.priceDate), b = ageD(x.sharesAsOf, x.priceDate); return (a != null && a > 200) || (b != null && b > 200); })());
const ver = Object.entries(news).filter(([, n]) => n.chk === 'ok' && n.lvl === 'official').map(([k]) => k.split('|').pop());
const hfail = Object.entries(news).filter(([, n]) => n.chk === 'fail').map(([k]) => k.split('|').pop());
const nfail = conf.filter(r => !passN(r) && r.classic !== 'Confirmed' && hand(r) !== 'fail').map(r => r.ticker);
O.push('## שלושה סטטוסים');
O.push('');
O.push(`- **אומתה מול המקור (${ver.length}):** ${ver.join(', ')}. מחיר, מספר מניות ומאזן נבדקו ידנית מול הדוח ב-SEC ותאמו.`);
O.push(`- **לא עברה (${hfail.length + nfail.length}):** נכשלו בבדיקה ידנית: ${hfail.join(', ')}. נפלו על המספרים המנורמלים ולא עוברות Net-Net: ${nfail.join(', ') || 'אין'}.`);
O.push('- **עברה סינון ראשוני:** כל השאר. הנתונים נקראו אוטומטית (SEC בארה״ב, Yahoo בשאר) ולא הושוו ידנית לדוח.');
O.push('');
O.push('## תיקונים שתועדו');
O.push('');
O.push(`- **עדכניות ב-Net-Net:** מסנן גרהם (lib/research.js, הפונקציה classic) לא בודק את גיל המאזן ומספר המניות, בעוד 4 החוקים דורשים עד 200 יום (periodMaxAgeDays ו-sharesMaxAgeDays ב-global/lib.js). ${stale.length} מעברים של גרהם נשענים על נתון ישן יותר, ובדשבורד הם מוצגים כ"לא הוכרע": ${stale.map(r => r.ticker).join(', ')}. דוגמה: DSWL, מאזן מ-31.3.2026. כללי הסורק עצמם לא שונו, ולכן הרשימה המלאה ב-classic.csv עדיין כוללת אותם.`);
O.push('- **בנקים וחברות אשראי:** ה-FCF שלהם כלל תקבולים ממכירת הלוואות. כלל 3 המנורמל משתמש ב-FCF אחרי קניית הלוואות. דוגמה: CPSS, FCF מדווח של כ-359 מ׳$ מול כ-‎−930 מ׳$ אחרי קניית הלוואות.');
O.push('');
O.push('## אילו בורסות נסרקו');
O.push('');
O.push('| בורסה | אזור | נסרקה | מנפיקים עם מניה רגילה | הערה |');
O.push('|---|---|---|---|---|');
const RSN = s => (s || '').replace(/TASE list not available: tase\.co\.il refuses automated requests \(HTTP 403\); no free machine-readable list found/, 'אתר הבורסה חוסם בקשות אוטומטיות (403), ואין רשימת ניירות חינמית שאפשר לקרוא. לא עקפתי את החסימה.')
  .replace(/^universe: third-party directory, (\d+) companies, completeness not verified; prices and fundamentals: Yahoo \(secondary\)$/, 'רשימת המניות מספרייה חיצונית (6ix.com), $1 חברות, ולא הושוותה לרשימה של הבורסה. מחירים ודוחות מ-Yahoo (.TA), מקור משני. מחירים באגורות הומרו לשקלים ב-100.')
  .replace(/(\d+) issuers not fetched: provider rate limit/, '$1 מנפיקים לא נשלפו בגלל הגבלת קצב של Yahoo').replace(/list not reachable/, 'רשימת הניירות לא זמינה').replace(/out of scope: not an exchange listing/, 'מחוץ לתחום: לא רישום בבורסה').replace(/ \(directory code F, not defined on the Nasdaq Trader definitions page\)/, '').replace(/^Directory code M.*$/, '');
const scrd = c => ['yes', 'true', true].includes(c.screened);
for (const c of coverage.filter(c => (c.scope !== 'us' || (c.region === 'US' && !/^Directory code M/.test(c.venue))) && (scrd(c) || !coverage.some(d => d !== c && d.venue === c.venue && scrd(d))))) O.push(`| ${c.venue.replace(/ \(directory code F.*\)$/, '')} | ${REG[c.region] || (c.region === 'US' ? 'ארה״ב' : c.region) || ''} | ${['yes','true',true].includes(c.screened) ? 'כן' : 'לא'} | ${c.ordinary ?? ''} | ${RSN(c.reason) || (c.scope === 'us' ? '' : '')} |`);
O.push('');
O.push('לא נסרקו כלל, כי לא מצאתי להן רשימת ניירות חינמית שאפשר לקרוא אוטומטית: הבורסה של לונדון (כולל AIM), Xetra ופרנקפורט, שוויץ, ספרד, וינה, ורשה, ואתונה. מניות מהשווקים האלה שנסחרות גם בארה״ב נכללות בסריקת ארה״ב.');
O.push('');
O.push('## מה זו מניה "מעניינת"');
O.push('');
O.push('מניה רגילה עם שווי שוק מאומת מתחת ל-250 מיליון דולר, שעוברת לפחות 2 מתוך 3 מבחנים על נתונים מאומתים:');
O.push('');
O.push('1. **תשואת FCF:** FCF מנורמל (בלי שחרור הון חוזר וחד-פעמיים) הוא לפחות 20% משווי השוק.');
O.push('2. **מכפיל רווח:** בין 0 ל-12.5 על רווח מנורמל לבעלי המניות הרגילות.');
O.push('3. **NCAV:** שווי השוק לא גבוה מה-NCAV (נכסים שוטפים פחות כל ההתחייבויות, המניות הבכורה וזכויות המיעוט).');
O.push('');
O.push('מניה עם נתון חסר או ישן שעדיין יכולה לעבור מסומנת "לא הוכרע" ולא נכנסת לרשימה. דגלים לא מוציאים מהרשימה אבל מסמנים סיכון: דילול מעל 10%, מחזור יומי חציוני מתחת ל-50 אלף דולר, חד-פעמיים מעל 25% מה-FCF, NCAV שלילי.');
O.push('');
O.push('## סיכום: עוברות 4 חוקים ומעניינות');
O.push('');
O.push('| מניה | אזור | רשימה | מחיר | שווי (מ׳$) | תשואת FCF מנורמלת | מכפיל מנורמל | שווי/NCAV | דגל עיקרי |');
O.push('|---|---|---|---|---|---|---|---|---|');
for (const r of [...conf, ...intr]) { const c = lo(r.cap_usd_m), n = lo(r.ncav_usd_m), y = yld(r); O.push(`| ${r.ticker} | ${REG[r.region]} | ${r.list === 'confirmed' ? (r.region === 'israel' ? 'התאמה ראשונית, לא אושרה' : 'עוברת 4 חוקים') : 'מעניינת'} | ${px(r)} | ${m(r.cap_usd_m)} | ${y == null ? NA : (y * 100).toFixed(0) + '%' + (tests(r.interesting_tests).find(t => t.k === 'fcfYield')?.res === '?' ? ' (לא מאומת)' : '')} | ${v(r.pe_normalized)} | ${n > 0 ? ratio(c, n) : n == null ? NA : 'שלילי'} | ${FL(r.interesting_flags)[0] || 'אין'} |`); }
O.push('');
for (const g of regions) {
  const C = by('confirmed', g), I = by('interesting', g).sort((a, b) => (yld(b) ?? -9) - (yld(a) ?? -9));
  if (!C.length && !I.length) continue;
  O.push(`## ${REG[g]}: עוברות 4 חוקים ומעניינות, מפורט`);
  O.push('');
  if (C.length) { O.push(`### ${g === 'israel' ? 'התאמות ראשוניות שלא אושרו: עוברות 4 חוקים על נתוני Yahoo' : 'עוברות את ארבעת החוקים על המספרים המדווחים'} (${C.length})`); O.push(''); for (const r of C) O.push(card(r).replace(/^### /, '#### ')); }
  if (I.length) { O.push(`### מעניינות (${I.length})`); O.push(''); for (const r of I) O.push(card(r).replace(/^### /, '#### ')); }
}
O.push('## גרהם קלאסי: שווי שוק עד ⅔ מה-NCAV');
O.push('');
const pos = classicAll.filter(r => (lo(r.fcf_normalized_usd_m) ?? -1) > 0 || (lo(r.earnings_normalized_usd_m) ?? -1) > 0);
O.push(`${classicAll.length} מניות עוברות בכל האזורים. ${classicAll.length - pos.length} מהן שורפות מזומנים (FCF ורווח מנורמלים שליליים או לא ידועים), כלומר ה-NCAV הולך וקטן. ב-TSXV וב-CSE, ל-11 מתוך 36 המניות ברשימה יש סימול שנגמר ב-P.V. אלה חברות מעטפת שנרשמו כדי למצוא עסק לרכוש (Capital Pool Companies), והנכס שלהן הוא בעיקר מזומן. הרשימה המלאה ב-classic.csv.`);
O.push('');
O.push(`### עם FCF או רווח מנורמל חיובי (${pos.length})`);
O.push('');
O.push('| מניה | אזור | מחיר | שווי (מ׳$) | NCAV (מ׳$) | שווי/NCAV | FCF מנורמל | רווח מנורמל | שינוי במניות |');
O.push('|---|---|---|---|---|---|---|---|---|');
for (const r of pos) O.push(`| ${r.ticker} | ${REG[r.region]} | ${px(r)} | ${m(r.cap_usd_m)} | ${m(r.ncav_usd_m)} | ${ratio(lo(r.cap_usd_m), lo(r.ncav_usd_m))} | ${m(r.fcf_normalized_usd_m)} | ${m(r.earnings_normalized_usd_m)} | ${v(r.dilution_12m)} |`);
O.push('');
O.push('## לא הוכרעו');
O.push('');
for (const g of regions) { const U = by('unresolved', g); if (U.length) O.push(`- **${REG[g]}:** ${U.length} מנפיקים, בעיקר בגלל נתון חסר או ישן מ-200 יום (דוח, ספירת מניות או מחיר סגירה). הפירוט ב-unresolved.csv.`); }
O.push('');
O.push('## מה לא אומת');
O.push('');
O.push('- זמינות בפסגות: לא נבדקה לאף מניה.');
O.push('- קנדה ואירופה: המספרים מ-Yahoo ולא מהדוח עצמו. לפני כל החלטה צריך לפתוח את הדוח (SEDAR+ בקנדה, אתר החברה או ESEF באירופה) ולוודא תזרים, השקעות הוניות, רווח, מאזן וספירת מניות.');
O.push('- פריטים חד-פעמיים מחוץ לארה״ב מזוהים רק לפי "פריטים חריגים" ו"פעילות שהופסקה" של Yahoo, וזה גס יותר מהזיהוי בארה״ב.');
O.push('- ישראל: רשימת המניות של תל אביב באה מספרייה חיצונית ולא מהבורסה, ולכן ייתכן שחסרות חברות. ל-' + held.filter(h => h.region === 'israel').length + ' מהחברות ב-Yahoo אין נתוני דוחות, והן לא כוסו. דוחות מאיה לא נקראו, כי האתר נטען רק בדפדפן. חברות ישראליות שנסחרות גם בארה״ב מופיעות גם בסריקת ארה״ב, ולפעמים בשני המקומות.');
O.push('- ישראל, בדיקה ידנית של מדגם מול ביזפורטל (מקור ציבורי ישראלי, לא אתר הבורסה עצמו, שנטען רק בדפדפן): ב-GLRS, ISI ו-SCC מספר המניות תואם את שווי השוק שם, ולכן ההמרה מאגורות לשקלים נכונה. ב-NSTR מספר המניות של Yahoo (62.4 מיליון) נמוך בהרבה מזה שעולה מביזפורטל (כ-107 מיליון), והרווח שם הוא הפסד. לכן האישור של NSTR לא אמין.');
O.push('- חברות רשומות כפולות (תל אביב וארה״ב), כמו FRSX ו-CANF: מספר המניות של Yahoo לא נבדק מול יחס ה-ADS, ולכן שווי השוק שלהן בתל אביב לא אומת.');
O.push('- מחירים בודדים נבדקו מול חדשות בלבד, כמפורט ליד כל מניה.');
fs.writeFileSync(out, O.join('\n') + '\n');
console.log('written', out, { conf: conf.length, intr: intr.length, classic: classicAll.length, unres: unres.length });
