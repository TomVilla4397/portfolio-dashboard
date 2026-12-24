#!/usr/bin/env node
// בדיקה יומית: התקדמות ליעד, מחירים, מחקר מניות, דוחות חדשים ומה השתנה באסטרטגיה. מחקר בלבד: הקובץ הזה לא מייצר פקודות. המדריך המלא: research/DAILY-AGENT.he.md
// שימוש: node research/daily.mjs [--asof YYYY-MM-DD] [--since YYYY-MM-DD] [--portfolio portfolio.json] [--out DIR]
// לא מתחבר לברוקר, לא שולח פקודות ולא משנה קבצים במאגר. הפלט ב-research/net-net/out/daily/ (מוחרג מ-Git).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sessions } from './netnet.mjs';
import { createGlobalSources } from './net-net/global/sources.mjs';
import { LIMITS, ticket } from './orders/decide.mjs';
import { POLICY } from './policy.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(here, '..'), N = path.join(here, 'net-net'), argOut = process.argv.indexOf('--out'), OUT = argOut > 0 ? path.resolve(process.argv[argOut + 1]) : path.join(N, 'out'), DAY = path.join(OUT, 'daily'), CACHE = argOut > 0 ? path.join(OUT, 'cache') : path.join(N, '.cache', 'global');
const readJ = f => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null), isNum = Number.isFinite;
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5), n = (v, d = 2) => (isNum(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d }) : '-'), sg = v => (isNum(v) ? `${v >= 0 ? '+' : ''}${(100 * v).toFixed(1)}%` : '-');
export const STATUS = { ready: 'זולה, מאזן מאומת', wait: 'יקרה ממחיר המחקר', verify: 'לא מאומתת', stale: 'מאזן ישן', none: 'אין מחיר' };
export const FULL_SCAN_DAYS = 7;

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

// ---------- אסטרטגיה: מה השתנה ב-Git ----------
const git = (...x) => { const r = spawnSync('git', x, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64e6 }); return r.status === 0 ? r.stdout : null; };
export const RULE_FILES = ['research/policy.mjs', 'ALGORITHM.md', 'config.js', 'core.js', 'research/core/METHOD.md', 'research/core/levels.mjs', 'research/core/watch.json', 'research/orders/decide.mjs', 'research/net-net/lib/rules.js', 'research/net-net/shortlist.json', 'research/DAILY-AGENT.he.md'];
// השוואת ספים בין גרסאות: טוענים את הקובץ בלי ה-import שלו, כי צריך רק את הקבועים
const load = async src => import(`data:text/javascript;base64,${Buffer.from(src.replace(/^import .*?;\s*$/gm, '')).toString('base64')}`);
const PARAMS = [['research/policy.mjs', m => m.POLICY], ['config.js', m => m.DEFAULT_STATE.settings], ['research/orders/decide.mjs', m => ({ LIMITS: m.LIMITS, FEES: m.FEES })], ['research/core/levels.mjs', m => m.PARAMS], ['research/net-net/lib/rules.js', m => m.RULES]];
async function strategy(base, sinceDate) {
  const from = (base && git('cat-file', '-t', base)?.trim() === 'commit' && base) || git('rev-list', '-1', `--before=${sinceDate}T23:59:59Z`, 'HEAD')?.trim();
  if (!from) return { ok: false, lines: ['אין היסטוריית Git לתאריך הבסיס. להריץ git fetch --unshallow ואז שוב'] };
  const files = (git('diff', '--name-only', from, '--', ...RULE_FILES) || '').split('\n').filter(Boolean), lines = [];   // כולל שינויים מקומיים שלא נשמרו
  for (const f of files) {
    const old = git('show', `${from}:${f}`), now = fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), 'utf8') : null, P = PARAMS.find(x => x[0] === f);
    if (old == null || now == null) { lines.push(`${f}: ${old == null ? 'קובץ כללים חדש' : 'קובץ הכללים נמחק'}`); continue; }
    if (f.endsWith('shortlist.json')) { lines.push(...shortlistDiff(JSON.parse(old), JSON.parse(now)).map(x => `רשימת net-net, ${x}`)); continue; }
    if (P) { try { const d = paramDiff(P[1](await load(old)), P[1](await load(now))); lines.push(...(d.length ? d.map(x => `${f}: ${x}`) : [`${f}: הקוד השתנה, הספים לא`])); continue; } catch { /* נופלים להשוואת טקסט */ } }
    lines.push(`${f}: הטקסט או הנתונים השתנו. לקרוא: git diff ${from.slice(0, 8)} -- ${f}`);
  }
  return { ok: true, from, files, lines };
}

// ---------- רשת ----------
const get = async (u, h) => { const r = await fetch(u, { headers: h }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
async function closes(sym, asOf, base) {
  const p2 = Math.floor(Date.parse(asOf) / 1000) + 2 * 86400, x = (await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=${p2 - 40 * 86400}&period2=${p2}&interval=1d`, { 'User-Agent': 'Mozilla/5.0' })).chart.result[0], off = x.meta.gmtoffset || 0;
  const b = x.timestamp.map((t, i) => ({ d: new Date((t + off) * 1000).toISOString().slice(0, 10), c: x.indicators.quote[0].close[i] })).filter(z => isNum(z.c)), at = d => b.filter(z => z.d <= d).at(-1);
  return { last: at(asOf)?.c, date: at(asOf)?.d, prev: at(base)?.c };
}
const contact = path.join(N, '.sec-contact.local.txt'), UA = process.env.SEC_USER_AGENT || (fs.existsSync(contact) ? fs.readFileSync(contact, 'utf8').trim() : 'NetNetResearchScanner/1.0 (research use)');
async function filings(cik, from) {
  const j = await get(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`, { 'User-Agent': UA }), r = j.filings.recent;
  return r.form.map((f, i) => ({ form: f, date: r.filingDate[i], url: `https://www.sec.gov/Archives/edgar/data/${cik}/${r.accessionNumber[i].replace(/-/g, '')}/${r.primaryDocument[i]}` })).filter(f => f.date > from && !/^(3|4|5|144)(\/A)?$/.test(f.form));
}
function levelsAt(list, asOf, dir) {
  const f = path.join(dir, 'list.json'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, JSON.stringify({ companies: list }));
  const r = spawnSync(process.execPath, [path.join(here, 'core/netnet-levels.mjs'), '--asof', asOf, '--file', f, '--out', dir], { encoding: 'utf8' });
  if (r.status) throw new Error(`חישוב הרמות נכשל: ${r.stderr.slice(-300)}`);
  return new Map(readJ(path.join(dir, 'netnet-levels.json')).map(l => [l.ticker, l]));
}
export function fullScans(dir = OUT) {   // רק סריקות שבהן כל השווקים הצליחו
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(d => /^\d{4}-\d\d-\d\d$/.test(d)).sort().map(d => ({ d, j: readJ(path.join(dir, d, 'decisions.json')) })).filter(x => x.j && x.j.coverage.length && !x.j.coverage.some(c => c.failed));
}

async function main() {
  const a = process.argv.slice(2), arg = (k, d = null) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; }, errors = [], todo = [], changed = [];
  const S = await sessions(), asOf = arg('asof') || S.at(-1), stateF = path.join(DAY, 'state.json'), st = readJ(stateF);
  if (!/^\d{4}-\d\d-\d\d$/.test(asOf)) throw new Error('--asof YYYY-MM-DD');
  // הבסיס להשוואה: הריצה הקודמת. בלי ריצה קודמת (מכונה חדשה): יום המסחר הקודם. הרצה חוזרת באותו יום משחזרת אותו דוח
  const same = st?.asOf === asOf, prior = st && st.asOf < asOf ? st : same ? st.prior : null, base = arg('since') || prior?.asOf || S.filter(d => d < asOf).at(-1);
  if (!base) throw new Error('אין תאריך בסיס. להוסיף --since YYYY-MM-DD');
  console.log(`[daily] סגירה ${asOf}, מול ${base}`);

  // 1. אסטרטגיה
  const strat = await strategy(prior?.commit, base); if (!strat.ok) errors.push(strat.lines[0]);

  // 2. net-net: רשימה מאומתת + מה שעבר את הסריקה המלאה האחרונה
  const scans = fullScans(), last = scans.at(-1), scanAge = last ? days(last.d, asOf) : null, short = readJ(path.join(N, 'shortlist.json')).companies, meta = new Map(short.map(c => [c.ticker, c]));
  const src = createGlobalSources({ cacheDir: CACHE }), fx = await src.fx(asOf), usdPer = c => fx.usdPer(c);
  const list = short.filter(c => c.bs).map(c => ({ ...c, ...(c.fxToPrice ? { fxToPrice: usdPer(c.reportCurrency) / usdPer(c.priceUnit) } : {}) }));
  const extra = (readJ(path.join(OUT, last?.d || '-', 'levels-input.json'))?.companies || []).filter(c => c.status === 'verify' && !meta.get(c.ticker)?.bs && meta.get(c.ticker)?.status !== 'rejected');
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
  if (last && scans.length > 1) { const P = new Set(scans.at(-2).j.items.map(i => i.ticker)), Q = new Set(last.j.items.map(i => i.ticker)); if (last.d > base) { for (const t of Q) if (!P.has(t)) changed.push(`${t}: חדשה בסריקה המלאה של ${last.d}`); for (const t of P) if (!Q.has(t)) changed.push(`${t}: יצאה מהסריקה המלאה של ${last.d}`); } }
  if (scanAge == null || scanAge >= FULL_SCAN_DAYS) todo.push(`סריקה מלאה: ${last ? `האחרונה מ-${last.d}` : 'אין על המכונה הזו'}. להריץ node research/netnet.mjs, ואז שוב את הבדיקה היומית`);

  // 3. פוזיציות net-net שכבר נקנו (קובץ פרטי, מוחרג מ-Git)
  const pos = readJ(path.join(N, 'positions.local.json')) || [];
  for (const p of pos) { let px = rows.find(r => r.ticker === p.ticker)?.now?.last; if (px == null) { try { px = (await closes(p.ticker, asOf, base)).last / (p.priceDivisor || 1); } catch { /* מדווח כאין מחיר */ } } todo.push(...positionAlerts(p, px, rows.find(r => r.ticker === p.ticker)?.l?.ncavPs, asOf)); }

  // 4. מניות ליבה במעקב
  const W = readJ(path.join(here, 'core/watch.json')), core = [];
  for (const c of W.companies) { try { const q = await closes(c.sym, asOf, base), f = await filings(c.cik, c.asOf || W.asOf), rep = f.find(x => /^10-[QK]$/.test(x.form)); const r = { ...c, ...q, f, rep, in: q.last <= c.maxEntry }; core.push(r);
    if (rep) todo.push(`${c.sym}: הוגש דוח ${rep.form} ב-${rep.date}. מחיר המחקר ישן: לחשב מחדש: node research/core/analyze.mjs --tickers ${c.sym} --asof ${asOf}. ${rep.url}`);
    else if (r.in) changed.push(`${c.sym}: ${n(q.last)} מתחת למחיר המחקר ${c.maxEntry}. מחקר בלבד`);
    if (q.prev && (q.prev <= c.maxEntry) !== r.in) changed.push(`${c.sym}: ${r.in ? 'ירדה אל' : 'עלתה מעל'} מחיר הכניסה ${c.maxEntry}`);
  } catch (e) { errors.push(`${c.sym}: ${e.message}`); } }

  // 5. דוחות חדשים ב-SEC לחברות ארה"ב ברשימה, מאז הבסיס
  const CIK = short.filter(c => c.bs && !/\./.test(c.ticker)).map(c => [c.ticker, Number((c.sources || []).map(s => s.u.match(/edgar\/data\/0*(\d+)\//)?.[1]).find(Boolean))]);
  const news = core.flatMap(c => c.f.filter(f => f.date > base).map(f => ({ t: c.sym, ...f })));
  for (const [t, cik] of CIK) { try { if (!cik) throw new Error('אין CIK בקישורי המקור'); news.push(...(await filings(cik, base)).map(f => ({ t, ...f }))); } catch (e) { errors.push(`${t}: דוחות SEC: ${e.message}`); } }
  for (const f of news) changed.push(`${f.t}: דוח חדש ${f.form} מ-${f.date}. ${f.url}`);

  // 6. מדד, VIX ודולר
  let vix = {}, ils = {}, spy = {}, cspx = {}; try { [vix, ils, spy, cspx] = await Promise.all(['^VIX', 'ILS=X', 'SPY', 'CSPX.L'].map(s => closes(s, asOf, base))); } catch (e) { errors.push(`שוק: ${e.message}`); }

  // 7. התיק האישי, אם נטען. בלי --fill: הקובץ נקרא בלבד
  let pf = null; const pFile = arg('portfolio', path.join(ROOT, 'portfolio.json'));
  if (process.env.PORTFOLIO_JSON || fs.existsSync(pFile)) {
    let f = pFile, tmp = null; if (process.env.PORTFOLIO_JSON) { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-')); f = path.join(tmp, 'p.json'); fs.writeFileSync(f, process.env.PORTFOLIO_JSON, { mode: 0o600 }); }
    const r = spawnSync(process.execPath, [path.join(here, 'portfolio-check.mjs'), f], { encoding: 'utf8' }); if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    pf = (r.stdout + r.stderr).trim(); if (r.status) errors.push('בדיקת התיק לא הושלמה, ראה את הסעיף בדוח');
  }

  // ---------- דוח ----------
  const li = (x, none) => (x.length ? x.map(s => `- ${s}`).join('\n') : `- ${none}`), order = Object.keys(STATUS), px = (r, v) => (r.now ? `${n(v)} ${r.now.cur}` : '-');
  rows.sort((p, q) => order.indexOf(p.s) - order.indexOf(q.s) || (p.l?.pNcav ?? 9) - (q.l?.pNcav ?? 9));
  const F = last?.j.funnel, left = Math.max(0, days(new Date().toISOString().slice(0, 10), POLICY.targetDate));
  const md = `# בדיקה יומית ${asOf}

השוואה מול ${base}${same ? '. **הרצה חוזרת: אין יום מסחר חדש מאז הריצה הקודמת**' : ''}. מחירי Yahoo (מקור משני), שערי ECB מ-${fx.date}. מחקר, לא ייעוץ.

**אין פקודות קנייה.** היעד: ${POLICY.sp500Pct}% S&P 500 מההון ארוך הטווח עד ${POLICY.targetDate}, בעוד ${left} ימים. ${POLICY.keep.join(', ')} נשאר, כסף חדש ל-${POLICY.newMoney} בלבד. אין קניות חדשות של מניות בודדות או Net-Net. סטופים קיימים לא משתנים.

## התיק והמעבר ליעד

${pf ? '```\n' + pf + '\n```' : '**המלצת בדיקה בלבד.** לא נטען תיק: אין יתרות ואין נתוני מס, ולכן אין המלצה על סכום, מכירה או קנייה.'}

## מה השתנה

${li(changed, 'אין שינוי')}

## מה השתנה באסטרטגיה

${li(strat.lines, 'הכללים והרשימה לא השתנו')}

## מה לבדוק

${li(todo, 'אין פעולה נדרשת')}

## מחקר Net-Net

הסינון המחמיר (תזרים חופשי מעל שווי השוק, מכפיל 0–10, מתחת ל-NCAV, שווי מתחת ל-$200M): ${F ? `**${F.strict.length} חברות**${F.strict.length ? ` (${F.strict.join(', ')})` : ''} מתוך ${n(F.universe, 0)}, בסריקה של ${last.d}. גרהם אחרי מסנני מלכודות: ${F.graham}` : 'אין סריקה מלאה על המכונה הזו'}.

| חברה | מצב | מחיר | שינוי | מחיר מחקר מרבי | מחיר/NCAV | סינון מחמיר | תאריך מחיר | מאזן |
|---|---|---:|---:|---:|---:|---|---|---|
${rows.map(r => `| ${r.name} (${r.ticker}) | ${STATUS[r.s]} | ${px(r, r.now?.last)} | ${sg(r.chg)} | ${px(r, r.now?.ceiling)} | ${n(r.l?.pNcav)} | ${strictOf.get(r.ticker) || 'לא נבדק'} | ${r.now?.date || '-'} | ${r.c.bsDate} |`).join('\n')}

## מחקר מניות ליבה

| מניה | מחיר | שינוי | מחיר מחקר מרבי | מרחק | מצב |
|---|---:|---:|---:|---:|---|
${core.map(c => `| ${c.name} (${c.sym}) | ${n(c.last)} | ${sg(c.last / c.prev - 1)} | ${c.maxEntry} | ${sg(c.last / c.maxEntry - 1)} | ${c.rep ? 'לחשב מחדש: יש דוח חדש' : c.in ? 'מתחת למחיר המחקר' : 'מעל מחיר המחקר'} |`).join('\n')}

## שוק

- SPY: ${n(spy.last)} USD (${sg(spy.last / spy.prev - 1)}). CSPX בלונדון: ${n(cspx.last)} USD (${sg(cspx.last / cspx.prev - 1)})
- VIX: ${n(vix.last)} (${sg(vix.last / vix.prev - 1)}). לא משנה את המדיניות
- דולר: ₪${n(ils.last, 3)} (${sg(ils.last / ils.prev - 1)})
- סריקה מלאה אחרונה: ${last ? `${last.d}, לפני ${scanAge} ימים` : 'אין'}

## מה לא נבדק

${li([...errors, 'דוחות חדשים של חברות באירופה ובישראל: לבדוק ידנית באתר החברה ובמאיה'], '')}
`;
  fs.mkdirSync(DAY, { recursive: true }); const f = path.join(DAY, `${asOf}.md`); fs.writeFileSync(f, md);
  const head = git('rev-parse', 'HEAD')?.trim() || null;
  fs.writeFileSync(stateF, JSON.stringify({ asOf, commit: head, ranAt: new Date().toISOString(), prior: prior ? { asOf: prior.asOf, commit: prior.commit } : null }, null, 1));
  console.log(md); console.log(`[daily] דוח: ${f}`);
  if (errors.length) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error('[daily]', e.message); process.exit(2); });
