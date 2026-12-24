#!/usr/bin/env node
// לחיצה אחת: סריקת net-net בארה"ב, אירופה וישראל → סינון בשתי שיטות → דוח מחקר בעברית. פקודה מופיעה רק אם policy.mjs מאשר אותה.
// שימוש: node research/netnet.mjs [--budget 1000 | --portfolio-ils 500000] [--us-fee 6.5] [--asof YYYY-MM-DD] [--skip-scan] [--data DIR] [--cik-map FILE]
// --budget, --portfolio-ils ו---us-fee נכנסים לחישוב רק בפקודה שאושרה. הכול מקומי, ב-<data>/out/<תאריך>/. לא מתחבר לברוקר ולא שולח פקודות.
// קודי יציאה: 0 הכול נסרק, 1 חלק מהשווקים לא נסרק, 2 נכשל ואין דוח, 4 אפשרות לא תקינה.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGlobalSources } from './net-net/global/sources.mjs';
import { LIMITS, FEES, strict, graham, ticket } from './orders/decide.mjs';
import { context } from './context.mjs';
import { israelDay } from './policy.mjs';
import { options, exitOn, EXIT, UsageError } from './args.mjs';
import { html, csv } from './orders/report.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), N = path.join(here, 'net-net');
const say = s => console.log(`[netnet ${new Date().toTimeString().slice(0, 8)}] ${s}`);
const WORLD = ['euronext', 'uk', 'west', 'east', 'israel'];

// ימי המסחר שהושלמו בניו יורק, מהישן לחדש, 40 יום לפני until ועד אליו
export async function sessions(until = null) {
  const p2 = until ? Math.floor(Date.parse(until) / 1000) + 2 * 86400 : null;
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/SPY?${p2 ? `period1=${p2 - 42 * 86400}&period2=${p2}` : 'range=1mo'}&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error(`Yahoo HTTP ${r.status}: לנסות שוב בעוד כמה דקות`);
  const x = (await r.json()).chart.result[0], end = x.meta.currentTradingPeriod.regular.end, ny = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(t * 1000));
  return [...new Set((x.timestamp || []).map(ny))].filter(d => (d < ny(end) || Date.now() / 1000 > end + 1800) && (!until || d <= until));
}
// asof חייב להיות יום מסחר שהושלם. אחרת הדוח היה מציג מחירים של יום אחר בלי לומר זאת
export async function resolveSession(asof) {
  const S = await sessions(asof || null), last = S.at(-1);
  if (!last) throw new Error('לא נמצאו ימי מסחר');
  if (asof && last !== asof) throw new UsageError(`--asof ${asof}: לא יום מסחר שהושלם בניו יורק. האחרון לפניו: ${last}`);
  return { asOf: last, S };
}
async function secContact(dir) {    // ה-SEC דורש שם ואימייל. נשאל פעם אחת ונשמר רק במחשב הזה (מוחרג מ-Git)
  const f = path.join(dir, '.sec-contact.local.txt');
  if (process.env.SEC_USER_AGENT) return process.env.SEC_USER_AGENT;
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  if (!process.stdin.isTTY) throw new Error('חסר SEC_USER_AGENT="Name email" (דרישת ה-SEC), או --cik-map FILE');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout }), v = (await rl.question('ה-SEC דורש שם ואימייל באנגלית (פעם אחת, נשמר רק אצלך). לדוגמה: Your Name you@mail.com\n> ')).trim(); rl.close();
  if (!/^[\x20-\x7e]+@[\x21-\x7e]+$/.test(v)) throw new Error('צריך שם ואימייל באנגלית');
  fs.writeFileSync(f, v); return v;
}
function run(name, file, args, out, env) {
  return new Promise(ok => { const t = Date.now(), log = fs.openSync(path.join(out, `${name}.log`), 'w');
    spawn(process.execPath, [path.join(here, file), ...args], { stdio: ['ignore', log, log], env: { ...process.env, ...env } }).on('close', c => { say(`${name}: ${c === 0 ? 'הסתיים' : `נכשל, ראה ${name}.log`} (${Math.round((Date.now() - t) / 60000)} דק׳)`); ok(c); }); });
}
// שוק שנכשל, שנעצר בגלל הגבלת קצב, או שלרוב החברות בו חסרים נתונים (בסריקה תקינה יש שווי מאומת ל-40%–80%). סריקה כזו לא נחשבת מלאה
export const MIN_PRICED = 0.25, incomplete = c => !!(c.failed || c.rateLimited || c.checked === 0 || c.priced < MIN_PRICED * c.checked);
const readJ = f => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);

async function main() {
  const o = options({ asof: 'day', budget: 'num', 'portfolio-ils': 'num', 'us-fee': 'num', 'skip-scan': 'flag', data: 'text', 'cik-map': 'text' }), DATA = o.data ? path.resolve(o.data) : N, CACHE = path.join(DATA, '.cache');
  const { asOf } = await resolveSession(o.asof), out = path.join(DATA, 'out', asOf), map = o['cik-map'];
  fs.mkdirSync(out, { recursive: true }); say(`סגירה: ${asOf}. תוצאות: ${out}`);
  if (!o['skip-scan']) {
    const env = map ? {} : { SEC_USER_AGENT: await secContact(DATA) };
    say('סורק. הרצה ראשונה ביום: כ-20–40 דקות. אפשר לעקוב בקובצי ה-log');
    await Promise.all([ run('us', 'net-net/scan.mjs', ['--mode', 'snapshot', '--asof', asOf, '--out', path.join(out, 'us'), '--cache', CACHE, ...(map ? ['--cik-map', path.resolve(map)] : [])], out, env),
      (async () => { for (const g of WORLD) await run(g, 'net-net/world/scan-world.mjs', ['--asof', asOf, '--group', g, '--out', path.join(out, g), '--cache', path.join(CACHE, 'global')], out, {}); })() ]);
  }
  // ---- איחוד וסינון בשתי השיטות ----
  const rows = [], coverage = [];
  for (const g of ['us', ...WORLD]) {
    const j = readJ(path.join(out, g, 'scan.json'));
    if (!j) { coverage.push({ g, failed: true }); say(`${g}: אין תוצאות. השוק הזה לא נסרק`); continue; }
    const R = j.results.map(x => ({ ...x, g })); rows.push(...R);
    if (g === 'us') for (const x of R) { const s = x.cik && readJ(path.join(CACHE, 'sec/subs', `${Number(x.cik)}.json`)), b = s?.addresses?.business; x.hq = b?.countryCode || b?.stateOrCountry || null; }
    coverage.push({ g, checked: R.length, priced: R.filter(x => x.capUSD > 0).length, rateLimited: !!j.meta?.stoppedByRateLimit || !!j.stoppedByRateLimit });
  }
  const universe = rows.filter(x => x.capUSD > 0 && x.capUSD < LIMITS.capMaxUSD), S = universe.map(x => ({ x, s: strict(x), g: graham(x, { asOf }) }));
  const count = f => S.filter(f).length, why = {};
  for (const { g, x } of S) if (!g.pass && x.ncavLoUSD > 0 && x.capUSD <= LIMITS.capToNcavMax * x.ncavLoUSD) why[g.why] = (why[g.why] || 0) + 1;
  const funnel = { checked: rows.length, universe: universe.length, fcf: count(z => z.s.rules.fcf), pe: count(z => z.s.rules.pe), ncav: count(z => z.s.rules.ncav), three: count(z => z.s.rules.cap && z.s.rules.pe && z.s.rules.ncav), strict: S.filter(z => z.s.pass).map(z => z.x.ticker),
    classic: count(z => z.x.ncavLoUSD > 0 && z.x.capUSD <= LIMITS.capToNcavMax * z.x.ncavLoUSD), graham: count(z => z.g.pass), why };

  // ---- רמות מחיר: רשימה מאומתת + מועמדות חדשות ----
  const src = createGlobalSources({ cacheDir: path.join(CACHE, 'global') }), fx = await src.fx(asOf), usdPer = c => fx.usdPer(c);
  const short = readJ(path.join(N, 'shortlist.json')).companies, known = new Map(short.map(c => [c.ticker, c]));
  for (const c of short) if (c.bs && c.fxToPrice) c.fxToPrice = usdPer(c.reportCurrency) / usdPer(c.priceUnit);   // שער עדכני במקום השער ששמור בקובץ
  const fresh = S.filter(z => z.g.pass && !(known.get(z.x.ticker)?.bs || known.get(z.x.ticker)?.status === 'rejected')).map(z => z);
  const ILA = x => (x.currency === 'ILA' || x.currency === 'GBp' ? 100 : 1);
  const temp = { companies: fresh.map(({ x }) => ({ ticker: x.ticker, status: 'verify', shares: x.shares / 1e6, bsDate: x.bsDate, bs: { currentAssets: x.ncavLoUSD / 1e6, liabilities: 0, cash: x.nnwcLoUSD / 1e6 }, fxToPrice: 1 / (x.fxRate || 1) / ILA(x), priceDivisor: ILA(x) })) };
  const list = path.join(out, 'levels-input.json'), lv = path.join(out, 'levels');
  fs.writeFileSync(list, JSON.stringify({ companies: [...short.filter(c => c.bs), ...temp.companies] }));
  if (await run('levels', 'core/netnet-levels.mjs', ['--asof', asOf, '--file', list, '--out', lv], out, {})) throw new Error('חישוב הרמות נכשל, ראה levels.log');
  const levels = new Map(readJ(path.join(lv, 'netnet-levels.json')).map(l => [l.ticker, l]));

  const F = { ...FEES, us: { ...FEES.us, min: o['us-fee'] ?? FEES.us.min } }, portfolioILS = o['portfolio-ils'] ?? 0, fixed = o.budget ?? 1000;
  const pctOf = c => Number(String(c?.size || '').match(/([\d.]+)%/)?.[1] || 0.5), budget = c => (portfolioILS > 0 ? (portfolioILS * usdPer('ILS') * pctOf(c)) / 100 : (fixed * pctOf(c)) / 0.5);
  const auth = context(israelDay()), byRow = new Map(rows.map(x => [x.ticker, x])), items = [];
  const cur = l => ({ GBp: 'GBP', ILA: 'ILA' }[l.cur] || l.cur), add = (l, c, x, verified, extra = {}) => {
    const t = ticket({ ...l, cur: cur(l), name: c?.name || x?.company }, { budgetUSD: budget(c), usdPer, verified, F, auth: { ...auth, strictPass: x ? strict(x).pass : false }, hold: extra.hold });
    items.push({ ...t, ...extra, c, x, ncavPs: l.ncavPs, nnwcPs: l.nnwcPs, pNcav: l.pNcav, div: l.divTTM / l.price, strict: x ? strict(x) : null, sizePct: pctOf(c) }); };
  for (const c of short.filter(c => c.bs)) { const l = levels.get(c.ticker); if (!l) { say(`${c.ticker}: אין מחיר`); continue; }
    const stale = (Date.parse(asOf) - Date.parse(c.bsDate)) / 864e5 > LIMITS.bsMaxAgeDays; add(l, c, byRow.get(c.ticker), !stale, c.status === 'watch' ? { status: 'wait', hold: 'במעקב בלבד' } : stale ? { note: 'המאזן ישן: לקרוא דוח חדש לפני הכול' } : {}); }
  for (const { x, g } of fresh) { const l = levels.get(x.ticker); if (l) add(l, known.get(x.ticker), x, false, { flags: g.flags }); }
  const order = { ready: 0, wait: 1, verify: 2 }; items.sort((p, q) => order[p.status] - order[q.status] || p.pNcav - q.pNcav);
  const D = { asOf, fxDate: fx.date, items, funnel, coverage, fixed, portfolioILS, fees: F };
  fs.writeFileSync(path.join(out, 'netnet-report.html'), html(D)); fs.writeFileSync(path.join(out, 'research.csv'), csv(D)); fs.writeFileSync(path.join(out, 'decisions.json'), JSON.stringify(D, null, 1));
  say(`נבדקו ${funnel.checked}, מתחת ל-$200M עם שווי מאומת: ${funnel.universe}`);
  say(`השיטה המחמירה: ${funnel.strict.length} (${funnel.strict.join(' ') || '-'}). גרהם קלאסי: ${funnel.classic}, אחרי מסנני מלכודות: ${funnel.graham}`);
  for (const t of items) if (t.status === 'ready') say(t.buy ? `${t.ticker}: אושרה קנייה LMT DAY ${t.limit} ${t.cur} × ${t.qty}` : `${t.ticker}: מחקר בלבד. שער ${Number(t.last.toFixed(4))} ${t.cur}, כניסה עד ${t.ceiling}`);
  say(`פקודות קנייה: ${items.filter(t => t.buy).length}`);
  say(`דוח: ${path.join(out, 'netnet-report.html')}`);
  if (o['us-fee'] != null || o.budget != null || o['portfolio-ils'] != null) say(items.some(t => t.buy) ? `עמלת מינימום בארה"ב בחישוב: $${F.us.min}` : 'תקציב ועמלה נקלטו, אבל אין פקודה מאושרת, ולכן הם לא משפיעים על הדוח');
  if (coverage.some(incomplete)) { say(`סריקה חלקית: ${coverage.filter(incomplete).map(c => c.g).join(', ')}`); process.exitCode = EXIT.partial; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(exitOn('netnet'));
