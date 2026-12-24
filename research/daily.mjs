#!/usr/bin/env node
// בדיקה יומית: התקדמות ליעד, מחירים, מחקר מניות, דוחות חדשים ומה השתנה באסטרטגיה. מחקר בלבד: הקובץ הזה לא מייצר פקודות. המדריך המלא: research/DAILY-AGENT.he.md
// שימוש: node research/daily.mjs [--asof YYYY-MM-DD] [--since YYYY-MM-DD] [--portfolio portfolio.json] [--data DIR]
// לא מתחבר לברוקר, לא שולח פקודות ולא משנה קבצים במאגר. הפלט ב-<data>/out/daily/ (ברירת מחדל research/net-net, מוחרג מ-Git).
// קודי יציאה: 0 הכול נבדק, 1 יש דוח אבל משהו לא נבדק, 2 נכשל ואין דוח, 3 הכול נבדק אבל אין סריקה מלאה עדכנית, 4 אפשרות לא תקינה.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveSession, sessions, incomplete } from './netnet.mjs';
import { createGlobalSources } from './net-net/global/sources.mjs';
import { LIMITS, ticket } from './orders/decide.mjs';
import { POLICY, israelDay, dayDiff as days } from './policy.mjs';
import { options, exitOn, EXIT, UsageError } from './args.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(here, '..'), N = path.join(here, 'net-net');
const readJ = f => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null), isNum = Number.isFinite;
const n = (v, d = 2) => (isNum(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d }) : '-'), sg = v => (isNum(v) ? `${v >= 0 ? '+' : ''}${(100 * v).toFixed(1)}%` : '-');
export const STATUS = { ready: 'זולה, מאזן מאומת', wait: 'יקרה ממחיר המחקר', verify: 'לא מאומתת', stale: 'מאזן ישן', none: 'אין מחיר' };
export const FULL_SCAN_DAYS = 8;   // סריקה שבועית ביום ראשון, ועוד יום לשבוע עם חג

// ---------- פונקציות טהורות (נבדקות ב-test/daily.test.mjs) ----------
export function flat(o, p = '') { return Object.entries(o || {}).reduce((r, [k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? { ...r, ...flat(v, `${p}${k}.`) } : { ...r, [p + k]: JSON.stringify(v) }), {}); }
export function paramDiff(a, b) { const A = flat(a), B = flat(b); return [...new Set([...Object.keys(A), ...Object.keys(B)])].filter(k => A[k] !== B[k]).map(k => `${k}: היה ${A[k] ?? '(לא קיים)'}, עכשיו ${B[k] ?? '(הוסר)'}`); }
export function shortlistDiff(a, b) {
  const A = new Map((a?.companies || []).map(c => [c.ticker, c])), B = new Map((b?.companies || []).map(c => [c.ticker, c])), out = [];
  for (const [t, c] of B) { const o = A.get(t); if (!o) { out.push(`${t}: נוספה (${c.status})`); continue; }
    if (o.status !== c.status) out.push(`${t}: הסטטוס היה ${o.status}, עכשיו ${c.status}`);
    for (const k of ['bsDate', 'shares', 'size', 'check']) if (o[k] !== c[k]) out.push(`${t}: ${k}: היה "${o[k] ?? '-'}", עכשיו "${c[k] ?? '-'}"`);
    if (JSON.stringify(o.bs) !== JSON.stringify(c.bs)) out.push(`${t}: נתוני המאזן עודכנו`); }
  for (const t of A.keys()) if (!B.has(t)) out.push(`${t}: הוסרה מהרשימה`);
  return out;
}
export function statusOf(t, bsDate, asOf, status) { return !t ? 'none' : status === 'verify' ? 'verify' : days(bsDate, asOf) > LIMITS.bsMaxAgeDays ? 'stale' : status === 'watch' ? (t.last <= t.ceiling ? 'verify' : 'wait') : t.status; }
// פוזיציה שכבר נקנתה: היעד וההתראה קבועים מיום הקנייה, ולא זזים עם המחיר
export function positionAlerts(p, last, ncavPs, asOf) {
  const a = [];
  if (!isNum(last)) return [`${p.ticker}: אין מחיר. לבדוק ידנית`];
  if (last >= p.target) a.push(`${p.ticker}: הגיעה ליעד ${p.target}. לבדוק אם פקודת המכירה הקיימת התבצעה`);
  else if (last >= p.target * 0.98) a.push(`${p.ticker}: עד 2% מהיעד ${p.target}`);
  if (last <= p.alert) a.push(`${p.ticker}: ירדה להתראה ${p.alert}. לקרוא את המאזן האחרון ולהחליט`);
  if (isNum(ncavPs) && isNum(p.ncavPsAtBuy) && ncavPs < 0.85 * p.ncavPsAtBuy) a.push(`${p.ticker}: ה-NCAV למניה ירד ביותר מ-15% מאז הקנייה. לבדוק אם התזה נשברה`);
  if (p.buyDate && days(p.buyDate, asOf) > 3 * 365) a.push(`${p.ticker}: 3 שנים מאז הקנייה. לבדוק אם יש התקדמות`);
  return a;
}

/** דוחות SEC בטווח (from, to]. דוח שהוגש אחרי to לא היה ידוע בתאריך הזה, ולכן לא נכנס. */
export function pickFilings(recent, cik, from, to) {
  return recent.form.map((f, i) => ({ form: f, date: recent.filingDate[i], url: `https://www.sec.gov/Archives/edgar/data/${cik}/${recent.accessionNumber[i].replace(/-/g, '')}/${recent.primaryDocument[i]}` })).filter(f => f.date > from && f.date <= to && !/^(3|4|5|144)(\/A)?$/.test(f.form));
}
/** הסגירה האחרונה עד התאריך, עם התאריך שלה */
export function closeAt(bars, d) { const b = bars.filter(z => z.d <= d && isNum(z.c)).at(-1); return b ? { price: b.c, date: b.d } : { price: null, date: null }; }
/** מצב הסריקה המלאה, בנפרד מהבדיקה היומית. סריקה שבה שוק נכשל או נעצר לא נחשבת מלאה. רק סריקות עד asOf. */
export function scanStatus(dir, asOf) {
  const all = !fs.existsSync(dir) ? [] : fs.readdirSync(dir).filter(d => /^\d{4}-\d\d-\d\d$/.test(d) && d <= asOf).sort().map(d => ({ d, j: readJ(path.join(dir, d, 'decisions.json')) }));
  const full = all.filter(x => x.j?.coverage?.length && !x.j.coverage.some(incomplete)), last = full.at(-1) || null, tried = all.at(-1), age = last ? days(last.d, asOf) : null;
  return { last, prev: full.at(-2) || null, age, state: !last ? 'never' : age > FULL_SCAN_DAYS ? 'overdue' : 'ok', attempt: tried && tried !== last ? { d: tried.d, missing: tried.j ? tried.j.coverage.filter(incomplete).map(c => c.g) : null } : null };
}
export const exitCode = (errors, scan) => (errors.length ? EXIT.partial : scan.state !== 'ok' ? EXIT.scanDue : EXIT.ok);

// ---------- אסטרטגיה: מה השתנה ב-Git ----------
const git = (...x) => { const r = spawnSync('git', x, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64e6 }); return r.status === 0 ? r.stdout : null; };
const commitAt = day => git('rev-list', '-1', `--before=${day}T23:59:59Z`, 'HEAD')?.trim() || null;
export const RULE_FILES = ['research/policy.mjs', 'research/transition.mjs', 'ALGORITHM.md', 'config.js', 'core.js', 'research/core/METHOD.md', 'research/core/levels.mjs', 'research/core/watch.json', 'research/orders/decide.mjs', 'research/net-net/lib/rules.js', 'research/net-net/shortlist.json', 'research/DAILY-AGENT.he.md'];
// השוואת ספים בין גרסאות: טוענים את הקובץ בלי ה-import שלו, כי צריך רק את הקבועים
const load = async src => import(`data:text/javascript;base64,${Buffer.from(src.replace(/^import .*?;\s*$/gm, '')).toString('base64')}`);
const PARAMS = [['research/policy.mjs', m => m.POLICY], ['config.js', m => m.DEFAULT_STATE.settings], ['research/orders/decide.mjs', m => ({ LIMITS: m.LIMITS, FEES: m.FEES })], ['research/core/levels.mjs', m => m.PARAMS], ['research/net-net/lib/rules.js', m => m.RULES]];
// base = ה-commit של הריצה הקודמת. חסר, או שלא נמצא בהיסטוריה (למשל אחרי squash): ה-commit האחרון עד תאריך הבסיס. to = null: הקבצים שעל הדיסק
async function strategy(base, sinceDate, to = null) {
  const from = (base && git('cat-file', '-t', base)?.trim() === 'commit' && base) || commitAt(sinceDate);
  if (!from) return { ok: false, lines: ['אין היסטוריית Git לתאריך הבסיס. להריץ git fetch --unshallow ואז שוב'] };
  const files = (git('diff', '--name-only', from, ...(to ? [to] : []), '--', ...RULE_FILES) || '').split('\n').filter(Boolean), lines = [];   // כולל שינויים מקומיים שלא נשמרו
  for (const f of files) {
    const old = git('show', `${from}:${f}`), now = to ? git('show', `${to}:${f}`) : fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), 'utf8') : null, P = PARAMS.find(x => x[0] === f);
    if (old == null || now == null) { lines.push(`${f}: ${old == null ? 'קובץ כללים חדש' : 'קובץ הכללים נמחק'}`); continue; }
    if (f.endsWith('shortlist.json')) { lines.push(...shortlistDiff(JSON.parse(old), JSON.parse(now)).map(x => `רשימת net-net, ${x}`)); continue; }
    if (P) { try { const d = paramDiff(P[1](await load(old)), P[1](await load(now))); lines.push(...(d.length ? d.map(x => `${f}: ${x}`) : [`${f}: הקוד השתנה, הספים לא`])); continue; } catch { /* נופלים להשוואת טקסט */ } }
    lines.push(`${f}: הטקסט או הנתונים השתנו. לקרוא: git diff ${from.slice(0, 8)}${to ? ` ${to.slice(0, 8)}` : ''} -- ${f}`);
  }
  return { ok: true, from, files, lines };
}

// ---------- רשת ----------
const get = async (u, h) => { const r = await fetch(u, { headers: h }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
async function closes(sym, asOf, base) {
  const p2 = Math.floor(Date.parse(asOf) / 1000) + 2 * 86400, x = (await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=${p2 - 42 * 86400}&period2=${p2}&interval=1d`, { 'User-Agent': 'Mozilla/5.0' })).chart.result[0], day = t => new Date((t + (x.meta.gmtoffset || 0)) * 1000).toISOString().slice(0, 10);
  const b = (x.timestamp || []).map((t, i) => ({ d: day(t), c: x.indicators.quote[0].close[i] }));
  // Yahoo משאיר לפעמים את היום האחרון ריק. אם מחיר הסגירה שבכותרת הוא מאותו יום, משתמשים בו
  if (isNum(x.meta.regularMarketPrice) && day(x.meta.regularMarketTime) === asOf && !b.some(z => z.d === asOf && isNum(z.c))) b.push({ d: asOf, c: x.meta.regularMarketPrice });
  const last = closeAt(b, asOf), prev = closeAt(b, base);
  return { last: last.price, date: last.date, prev: prev.price, prevDate: prev.date };
}
async function filings(cik, from, to, UA) {
  const j = await get(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`, { 'User-Agent': UA }), r = j.filings.recent, oldest = r.filingDate.at(-1);
  if (oldest > from && j.filings.files?.length) throw new Error(`הרשימה של ה-SEC מתחילה ב-${oldest}. דוחות קודמים לא נבדקו`);
  return pickFilings(r, cik, from, to);
}
function levelsAt(list, asOf, dir) {
  const f = path.join(dir, 'list.json'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, JSON.stringify({ companies: list }));
  const r = spawnSync(process.execPath, [path.join(here, 'core/netnet-levels.mjs'), '--asof', asOf, '--file', f, '--out', dir], { encoding: 'utf8' });
  if (r.status) throw new Error(`חישוב הרמות נכשל: ${r.stderr.slice(-300)}`);
  return new Map(readJ(path.join(dir, 'netnet-levels.json')).map(l => [l.ticker, l]));
}
const writeSafe = (f, s) => { fs.writeFileSync(`${f}.tmp`, s); fs.renameSync(`${f}.tmp`, f); };   // קובץ מצב לא נשאר חצי כתוב

async function main() {
  const NO = 'לא רלוונטי לבדיקה היומית: היא לא מחשבת פקודות, עמלות או תקציב. האפשרות קיימת רק ב-netnet.mjs';
  const o = options({ asof: 'day', since: 'day', portfolio: 'text', data: 'text' }, { refuse: { 'us-fee': NO, budget: NO, 'portfolio-ils': NO } });
  const DATA = o.data ? path.resolve(o.data) : N, OUT = path.join(DATA, 'out'), DAY = path.join(OUT, 'daily'), errors = [], todo = [], changed = [], latest = (await sessions()).at(-1), { asOf, S } = await resolveSession(o.asof), hist = asOf < latest;
  // הבסיס להשוואה: הריצה הקודמת. בלי ריצה קודמת (מכונה חדשה): יום המסחר הקודם. הרצה חוזרת באותו יום משחזרת אותו דוח. הרצה היסטורית לא נוגעת במצב
  const stateF = path.join(DAY, 'state.json'), st = hist ? null : readJ(stateF), same = st?.asOf === asOf, prior = st && st.asOf < asOf ? st : same ? st.prior : null, base = o.since || prior?.asOf || S.filter(d => d < asOf).at(-1);
  if (!base) throw new Error('אין תאריך בסיס. להוסיף --since YYYY-MM-DD');
  if (base >= asOf) throw new UsageError(`--since ${base} חייב להיות לפני ${asOf}`);
  console.log(`[daily] סגירה ${asOf}, מול ${base}${hist ? ', הרצה היסטורית' : ''}`);
  // הרצה היסטורית קוראת את הרשימות כפי שהיו ב-Git באותו תאריך, כדי שמידע מאוחר לא ייכנס
  const then = hist ? commitAt(asOf) : null, repoJ = f => { if (!hist) return readJ(path.join(ROOT, f)); const s = then && git('show', `${then}:${f}`); return s ? JSON.parse(s) : null; };

  // 1. אסטרטגיה
  const strat = await strategy(o.since ? null : prior?.commit, base, then); if (!strat.ok) errors.push(strat.lines[0]);

  // 2. net-net: רשימה מאומתת + מה שעבר את הסריקה המלאה האחרונה
  const scan = scanStatus(OUT, asOf), last = scan.last, shortJ = repoJ('research/net-net/shortlist.json'); if (!shortJ) errors.push(`אין רשימת net-net ב-Git מ-${asOf}: לא חושבה`);
  const short = shortJ?.companies || [], meta = new Map(short.map(c => [c.ticker, c]));
  const src = createGlobalSources({ cacheDir: path.join(DATA, '.cache', 'global') }), fx = await src.fx(asOf), usdPer = c => fx.usdPer(c);
  if (!fx.date) throw new Error(`אין שערי ECB ל-${asOf} (ההיסטוריה היא 90 יום)`); if (days(fx.date, asOf) > POLICY.quoteMaxAgeDays) errors.push(`שערי ECB מ-${fx.date} ישנים`);
  const list = short.filter(c => c.bs).map(c => ({ ...c, ...(c.fxToPrice ? { fxToPrice: usdPer(c.reportCurrency) / usdPer(c.priceUnit) } : {}) }));
  const extra = (last ? readJ(path.join(OUT, last.d, 'levels-input.json'))?.companies || [] : []).filter(c => c.status === 'verify' && !meta.get(c.ticker)?.bs && meta.get(c.ticker)?.status !== 'rejected');
  const L1 = levelsAt([...list, ...extra], asOf, path.join(DAY, 'now')), L0 = levelsAt([...list, ...extra], base, path.join(DAY, 'base'));
  const names = new Map((last?.j.items || []).map(i => [i.ticker, i.name])), strictOf = new Map((last?.j.items || []).map(i => [i.ticker, !i.strict ? null : i.strict.pass ? 'עברה' : Object.values(i.strict.rules).includes(false) ? 'לא עברה' : 'חסר נתון']));
  const tk = (l, c) => l && ticket({ ...l, cur: { GBp: 'GBP' }[l.cur] || l.cur, name: c.name }, { budgetUSD: 0, usdPer, verified: c.status !== 'verify' });   // בלי הרשאה, ולכן תמיד חסום
  const rows = [...list, ...extra].map(c => { const now = tk(L1.get(c.ticker), c), was = tk(L0.get(c.ticker), c);
    return { ticker: c.ticker, name: c.name || names.get(c.ticker) || c.ticker, c, now, was, s: statusOf(now, c.bsDate, asOf, c.status), s0: statusOf(was, c.bsDate, base, c.status), chg: now && was ? now.last / was.last - 1 : null, l: L1.get(c.ticker) }; });
  for (const r of rows) {
    if (r.s === 'none') { errors.push(`${r.ticker}: אין מחיר`); continue; }
    if (r.s !== r.s0) changed.push(`${r.ticker}: המצב היה "${STATUS[r.s0]}", עכשיו "${STATUS[r.s]}"`);
    if (Math.abs(r.chg) >= 0.05) changed.push(`${r.ticker}: ${sg(r.chg)} מאז ${base}. לחפש הודעת חברה`);
    if (r.s === 'stale') todo.push(`${r.ticker}: המאזן מ-${r.c.bsDate} ישן מ-${LIMITS.bsMaxAgeDays} ימים. למצוא דוח חדש`);
    if (days(r.now.date, asOf) > 7) todo.push(`${r.ticker}: לא נסחרה מאז ${r.now.date}. לבדוק השעיה או מחיקה מהמסחר`);
    if (r.s === 'wait' && r.now.last <= r.now.ceiling * 1.05) changed.push(`${r.ticker}: עד 5% מעל מחיר המחקר ${n(r.now.ceiling)}`);
  }
  if (last && scan.prev && last.d > base) { const P = new Set(scan.prev.j.items.map(i => i.ticker)), Q = new Set(last.j.items.map(i => i.ticker)); for (const t of Q) if (!P.has(t)) changed.push(`${t}: חדשה בסריקה המלאה של ${last.d}`); for (const t of P) if (!Q.has(t)) changed.push(`${t}: יצאה מהסריקה המלאה של ${last.d}`); }

  // 3. פוזיציות net-net שכבר נקנו (קובץ פרטי, מוחרג מ-Git)
  const pos = hist ? [] : readJ(path.join(DATA, 'positions.local.json')) || [];
  for (const p of pos) { let px = rows.find(r => r.ticker === p.ticker)?.now?.last; if (px == null) { try { const q = await closes(p.ticker, asOf, base); if (days(q.date, asOf) <= 7) px = q.last / (p.priceDivisor || 1); } catch { /* מדווח כאין מחיר */ } } todo.push(...positionAlerts(p, px, rows.find(r => r.ticker === p.ticker)?.l?.ncavPs, asOf)); }

  // 4. מניות ליבה במעקב. בארה"ב הסגירה חייבת להיות מ-asOf עצמו
  const contact = path.join(DATA, '.sec-contact.local.txt'), UA = process.env.SEC_USER_AGENT || (fs.existsSync(contact) ? fs.readFileSync(contact, 'utf8').trim() : 'NetNetResearchScanner/1.0 (research use)');
  const W = repoJ('research/core/watch.json') || { companies: [] }, core = []; if (!W.companies.length) errors.push(`אין רשימת מניות ליבה ב-Git מ-${asOf}: לא חושבה`);
  for (const c of W.companies) { try { const from = c.asOf || W.asOf; if (from > asOf) throw new Error(`מחיר המחקר חושב ב-${from}, אחרי ${asOf}`);
    const q = await closes(c.sym, asOf, base), f = await filings(c.cik, from < base ? from : base, asOf, UA), rep = f.find(x => x.date > from && /^10-[QK]$/.test(x.form)); if (q.date !== asOf) errors.push(`${c.sym}: הסגירה האחרונה היא מ-${q.date || 'תאריך לא ידוע'}, ולא מ-${asOf}`);
    const r = { ...c, ...q, f, rep, in: isNum(q.last) && q.last <= c.maxEntry }; core.push(r);
    if (rep) todo.push(`${c.sym}: הוגש דוח ${rep.form} ב-${rep.date}. מחיר המחקר ישן: לחשב מחדש: node research/core/analyze.mjs --tickers ${c.sym} --asof ${asOf}. ${rep.url}`);
    else if (r.in) changed.push(`${c.sym}: ${n(q.last)} מתחת למחיר המחקר ${c.maxEntry}. מחקר בלבד`);
    if (q.prev && (q.prev <= c.maxEntry) !== r.in) changed.push(`${c.sym}: ${r.in ? 'ירדה אל' : 'עלתה מעל'} מחיר המחקר ${c.maxEntry}`);
  } catch (e) { errors.push(`${c.sym}: ${e.message}`); } }

  // 5. דוחות חדשים ב-SEC לחברות ארה"ב ברשימה, אחרי הבסיס ועד asOf
  const CIK = short.filter(c => c.bs && !/\./.test(c.ticker)).map(c => [c.ticker, Number((c.sources || []).map(s => s.u.match(/edgar\/data\/0*(\d+)\//)?.[1]).find(Boolean))]);
  const news = core.flatMap(c => c.f.filter(f => f.date > base).map(f => ({ t: c.sym, ...f })));
  for (const [t, cik] of CIK) { try { if (!cik) throw new Error('אין CIK בקישורי המקור'); news.push(...(await filings(cik, base, asOf, UA)).map(f => ({ t, ...f }))); } catch (e) { errors.push(`${t}: דוחות SEC: ${e.message}`); } }
  for (const f of news) changed.push(`${f.t}: דוח חדש ${f.form} מ-${f.date}. ${f.url}`);

  // 6. מדד, VIX ודולר. SPY ו-VIX נסחרים בימי ניו יורק. לונדון והדולר יכולים להיות בחג אחר, ולכן מוצג התאריך
  const mk = {}; for (const [k, s, maxAge] of [['spy', 'SPY', 0], ['cspx', 'CSPX.L', 4], ['vix', '^VIX', 0], ['ils', 'ILS=X', 4]]) { try { mk[k] = await closes(s, asOf, base); if (!mk[k].date || days(mk[k].date, asOf) > maxAge) errors.push(`${s}: הציטוט מ-${mk[k].date || 'תאריך לא ידוע'}, ולא מ-${asOf}`); } catch (e) { mk[k] = {}; errors.push(`${s}: ${e.message}`); } }

  // 7. התיק האישי, אם נטען. נקרא בלבד. מחיריו חיים, ולכן אין לו הרצה היסטורית
  let pf = null; const pFile = o.portfolio || path.join(ROOT, 'portfolio.json'), env = !o.portfolio && !!process.env.PORTFOLIO_JSON;
  if (o.portfolio && !fs.existsSync(pFile)) throw new UsageError(`--portfolio: הקובץ לא נמצא: ${pFile}`);
  if (!hist && (env || fs.existsSync(pFile))) { const r = spawnSync(process.execPath, [path.join(here, 'portfolio-check.mjs'), env ? '-' : pFile], { encoding: 'utf8' }); pf = (r.stdout + r.stderr).trim(); if (r.status) errors.push('בדיקת התיק לא הושלמה, ראה את הסעיף בדוח'); }

  // ---------- דוח ----------
  const li = (x, none) => (x.length ? x.map(s => `- ${s}`).join('\n') : `- ${none}`), order = Object.keys(STATUS), px = (r, v) => (r.now ? `${n(v)} ${r.now.cur}` : '-'), code = exitCode(errors, scan), q = k => `${n(mk[k].last, k === 'ils' ? 3 : 2)} (${sg(mk[k].last / mk[k].prev - 1)}, ${mk[k].date || 'אין תאריך'})`;
  rows.sort((p, q) => order.indexOf(p.s) - order.indexOf(q.s) || (p.l?.pNcav ?? 9) - (q.l?.pNcav ?? 9));
  const F = last?.j.funnel, left = Math.max(0, days(hist ? asOf : israelDay(), POLICY.targetDate));
  const scanLine = { ok: `בוצעה. האחרונה: ${last?.d}, לפני ${scan.age} ימים`, overdue: `**לא בוצעה בזמן.** האחרונה: ${last?.d}, לפני ${scan.age} ימים. להריץ: node research/run.mjs weekly --force`, never: '**לא בוצעה על המכונה הזו.** להריץ: node research/run.mjs weekly --force' }[scan.state] + (scan.attempt ? `. ניסיון מ-${scan.attempt.d} ${scan.attempt.missing ? `היה חלקי, חסרו: ${scan.attempt.missing.join(', ')}` : 'נכשל לפני שנוצר דוח'}` : '');
  const md = `# בדיקה יומית ${asOf}

השוואה מול ${base}${same ? '. **הרצה חוזרת: אין יום מסחר חדש מאז הריצה הקודמת**' : ''}${hist ? `. **הרצה היסטורית:** רשימות ודוחות עד ${asOf} בלבד, בלי התיק` : ''}. מחירי Yahoo (מקור משני), שערי ECB מ-${fx.date}. מחקר, לא ייעוץ.

**אין פקודות קנייה.** היעד: ${POLICY.sp500Pct}% S&P 500 מההון ארוך הטווח עד ${POLICY.targetDate}, בעוד ${left} ימים. ${POLICY.keep.join(', ')} נשאר, כסף חדש ל-${POLICY.newMoney} בלבד. אין קניות חדשות של מניות בודדות או Net-Net. סטופים קיימים לא משתנים.

## התיק והמעבר ליעד

${pf ? '```\n' + pf + '\n```' : hist ? 'לא נבדק בהרצה היסטורית.' : '**המלצת בדיקה בלבד.** לא נטען תיק: אין יתרות ואין נתוני מס, ולכן אין המלצה על סכום, מכירה או קנייה.'}

## מה השתנה

${li(changed, 'אין שינוי')}

## מה השתנה באסטרטגיה

${li(strat.lines, 'הכללים והרשימה לא השתנו')}

## מה לבדוק

${li(todo, 'אין')}

## סריקה מלאה

${scanLine}.

## מועמדות למחקר: Net-Net

מועמדת למחקר אינה פעולה מאושרת. הסינון המחמיר (תזרים חופשי מעל שווי השוק, מכפיל 0–10, מתחת ל-NCAV, שווי מתחת ל-$200M) הוא תנאי חובה לכל קנייה עתידית: ${F ? `**${F.strict.length} חברות**${F.strict.length ? ` (${F.strict.join(', ')})` : ''} מתוך ${n(F.universe, 0)}, בסריקה של ${last.d}. גרהם אחרי מסנני מלכודות: ${F.graham}` : 'לא נבדק, כי אין סריקה מלאה'}.

| חברה | מצב | מחיר | שינוי | מחיר מחקר מרבי | מחיר/NCAV | סינון מחמיר | תאריך מחיר | מאזן |
|---|---|---:|---:|---:|---:|---|---|---|
${rows.map(r => `| ${r.name} (${r.ticker}) | ${STATUS[r.s]} | ${px(r, r.now?.last)} | ${sg(r.chg)} | ${px(r, r.now?.ceiling)} | ${n(r.l?.pNcav)} | ${strictOf.get(r.ticker) || 'לא נבדק'} | ${r.now?.date || '-'} | ${r.c.bsDate} |`).join('\n')}

## מועמדות למחקר: מניות ליבה

| מניה | מחיר | שינוי | מחיר מחקר מרבי | מרחק | תאריך מחיר | מצב |
|---|---:|---:|---:|---:|---|---|
${core.map(c => `| ${c.name} (${c.sym}) | ${n(c.last)} | ${sg(c.last / c.prev - 1)} | ${c.maxEntry} | ${sg(c.last / c.maxEntry - 1)} | ${c.date || '-'} | ${c.rep ? 'לחשב מחדש: יש דוח חדש' : c.in ? 'מתחת למחיר המחקר' : 'מעל מחיר המחקר'} |`).join('\n')}

## פעולות מאושרות

אין. הבדיקה היומית לא מאשרת ולא מייצרת פקודות.

## שוק

- SPY: ${q('spy')} USD
- CSPX בלונדון: ${q('cspx')} USD
- VIX: ${q('vix')}. מידע בלבד
- דולר: ₪${q('ils')}

## מה לא נבדק

${li([...errors, 'מגבלה קבועה: דוחות חדשים באירופה ובישראל. לבדוק ידנית באתר החברה ובמאיה'], '')}
`;
  fs.mkdirSync(DAY, { recursive: true }); const f = path.join(DAY, `${asOf}${hist ? '-historical' : ''}`), head = git('rev-parse', 'HEAD')?.trim() || null;
  writeSafe(`${f}.md`, md);
  // סיכום לקריאת מכונה, בלי אף נתון מהתיק
  writeSafe(`${f}.json`, JSON.stringify({ asOf, base, historical: hist, rerun: same, exitCode: code, commit: head, comparedCommit: strat.from || null, orders: 0, portfolio: pf ? 'checked' : 'none', scan: { state: scan.state, last: last?.d || null, ageDays: scan.age, attempt: scan.attempt }, strictPass: F?.strict || null, strategyChanges: strat.lines.length, notChecked: errors, quotes: Object.fromEntries(Object.entries(mk).map(([k, v]) => [k, v.date || null])), ranAt: new Date().toISOString() }, null, 1));
  if (!hist) writeSafe(stateF, JSON.stringify({ schema: 2, asOf, commit: head, ranAt: new Date().toISOString(), prior: prior ? { asOf: prior.asOf, commit: prior.commit } : null }, null, 1));
  console.log(md); console.log(`[daily] דוח: ${f}.md`); console.log(`[daily] קוד יציאה ${code}: ${{ 0: 'הכול נבדק', 1: `לא נבדק: ${errors.length}`, 3: 'הבדיקה היומית מלאה, הסריקה המלאה לא בוצעה בזמן' }[code]}`);
  process.exitCode = code;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(exitOn('daily'));
