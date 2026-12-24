// מנוע הכללים — גרסה 3. ראה ALGORITHM.md לניסוח המלא. היעד והחסימות: research/policy.mjs. אימות נתונים, מעבר ומס: research/transition.mjs.
import { DEFAULT_STATE } from './config.js';
import { POLICY, base, israelDay } from './research/policy.mjs';
import { dataGaps, transition, isSp500, harvestText } from './research/transition.mjs';

export const IN_EXTENSION = typeof chrome !== 'undefined' && !!chrome.storage?.local;
// סביבות: ext = תוסף Chrome · local = server.py במחשב · node = GitHub Actions · static = GitHub Pages
export const ENV = IN_EXTENSION ? 'ext'
  : typeof window === 'undefined' ? 'node'
  : ['127.0.0.1', 'localhost'].includes(location.hostname) ? 'local' : 'static';
const YF = ENV === 'local' ? ['/yf'] : ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
export const MACRO = { vix: '^VIX', spx: '^GSPC', fx: 'ILS=X', ta125: '^TA125.TA' };
const SLOW_TTL = 12 * 3600 * 1000;
const NODE_UA = 'Mozilla/5.0';

/* ---------- אחסון ---------- */
// בענן (node) האחסון מוזרק מבחוץ דרך configure()
let nodeStore = { get: async () => null, set: async () => {} };
export function configure({ storage } = {}) { if (storage) nodeStore = storage; }
async function get(key) {
  if (ENV === 'ext') return (await chrome.storage.local.get(key))[key];
  if (ENV === 'node') return nodeStore.get(key);
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
async function set(key, val) {
  if (ENV === 'ext') await chrome.storage.local.set({ [key]: val });
  else if (ENV === 'node') await nodeStore.set(key, val);
  else localStorage.setItem(key, JSON.stringify(val));
}
export async function loadState() {
  let st = await get('state');
  if (!st || (st.version || 1) < DEFAULT_STATE.version) {
    st = null;
    // תוסף ושרת מקומי: portfolio.json מהתיקייה (לא קיים באתר הציבורי)
    if (ENV === 'ext' || ENV === 'local') {
      try { const r = await fetch('portfolio.json', { cache: 'no-store' }); if (r.ok) st = await r.json(); } catch {}
      if (st) await set('state', st);
    }
    st ??= structuredClone(DEFAULT_STATE);
  }
  return normalize(st);
}
export const isEmpty = st => !st.stocks.length && !st.etfs.length && !st.funds.length;
export const saveState = st => set('state', st);
export function normalize(st) {
  st.settings = { ...DEFAULT_STATE.settings, ...(st.settings || {}) };
  for (const x of st.stocks) {
    if (x.initialStop == null) x.initialStop = x.stop;
    if (x.stop == null) x.stop = x.initialStop;
    if (x.R == null && x.t2 != null && x.initialStop != null) x.R = r2((x.t2 - x.initialStop) / 4);
    if (x.ref == null && x.R != null) x.ref = r2(x.initialStop + x.R);
    x.qty0 ??= x.qty; x.exitPlan ??= 'auto'; x.costILS ??= null;
  }
  st.funds ??= []; st.etfs ??= []; st.journal ??= []; st.cashILS ??= null; st.account ??= null;   // חסר נשאר חסר: לא ממציאים יתרה
  return st;
}

/* ---------- נתונים ---------- */
const dateOf = (t, off = 0) => new Date((t + off) * 1000).toISOString().slice(0, 10);

function parseChart(sym, res) {
  const m = res.meta, q = res.indicators?.quote?.[0] || {}, ts = res.timestamp || [];
  const off = m.gmtoffset || 0;
  const bars = [];
  ts.forEach((t, i) => {
    const c = q.close?.[i];
    if (c == null) return;
    bars.push({ t, date: dateOf(t, off), o: q.open?.[i] ?? c, h: q.high?.[i] ?? c, l: q.low?.[i] ?? c, c });
  });
  const now = Date.now() / 1000, reg = m.currentTradingPeriod?.regular;
  const sessionOpen = !!reg && now >= reg.start && now < reg.end;
  const sessionDate = reg ? dateOf(reg.start, off) : null;
  const done = bars.length && sessionOpen && bars.at(-1).date === sessionDate ? bars.slice(0, -1) : bars;
  const price = m.regularMarketPrice ?? bars.at(-1)?.c;
  const prev = bars.at(-1)?.date !== done.at(-1)?.date ? done.at(-1)?.c : done.at(-2)?.c;
  let state = 'closed';
  const p = m.currentTradingPeriod;
  if (sessionOpen) state = 'regular';
  else if (p?.pre && now >= p.pre.start && now < p.pre.end) state = 'pre';
  else if (p?.post && now >= p.post.start && now < p.post.end) state = 'post';
  const divs = Object.values(res.events?.dividends || {}).map(d => ({ t: d.date, amount: d.amount })).sort((a, b) => a.t - b.t);
  return { sym, price, prev, time: m.regularMarketTime, currency: m.currency, bars, done, divs, sessionOpen, marketState: state };
}

// מגביל בקשות במקביל: Yahoo מחזיר 429 על פרץ של עשרות בקשות
const MAX_PAR = 4;
let active = 0;
const queue = [];
async function limited(fn) {
  if (active >= MAX_PAR) await new Promise(res => queue.push(res));
  active++;
  try { return await fn(); } finally { active--; queue.shift()?.(); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function fetchChart(sym, { range = '6mo', interval = '1d', events = '' } = {}) {
  return limited(async () => {
    let err;
    for (let attempt = 0; attempt < 3; attempt++) {
      const host = YF[attempt % YF.length];
      try {
        const r = await fetch(`${host}/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}${events ? '&events=' + events : ''}`,
          ENV === 'node' ? { headers: { 'User-Agent': NODE_UA } } : { cache: 'no-store' });
        if (r.status === 429) { err = new Error('Yahoo: יותר מדי בקשות (429)'); await sleep(800 * (attempt + 1)); continue; }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        const res = j?.chart?.result?.[0];
        if (!res) throw new Error(j?.chart?.error?.description || 'אין נתונים');
        return parseChart(sym, res);
      } catch (e) { err = e; }
    }
    throw err;
  });
}

// תאריכי דוחות ו־P/E: דורש "crumb" של Yahoo. אם נכשל, עוברים לתאריך דוח ידני.
// ה־crumb נשמר כ־Promise אחד: בקשות מקבילות חולקות אותו (אחרת כל אחת מקבלת עוגייה אחרת ונכשלת ב־401)
let crumbP = null, nodeCookie = '';
function getCrumb() {
  crumbP ??= (async () => {
    if (ENV === 'node') {
      const f = await fetch('https://fc.yahoo.com/', { headers: { 'User-Agent': NODE_UA }, redirect: 'manual' }).catch(() => null);
      nodeCookie = (f?.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
    } else await fetch('https://fc.yahoo.com/', { credentials: 'include' }).catch(() => {});
    const c = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb',
      ENV === 'node' ? { headers: { 'User-Agent': NODE_UA, Cookie: nodeCookie } } : { credentials: 'include' });
    if (!c.ok) throw new Error('crumb ' + c.status);
    return (await c.text()).trim();
  })().catch(e => { crumbP = null; throw e; });
  return crumbP;
}
async function fetchSummary(sym) {
  const mods = 'calendarEvents,summaryDetail';
  let url, opts = {};
  if (ENV === 'node' || ENV === 'ext') {
    const crumb = await getCrumb();
    url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(sym)}?modules=${mods}&crumb=${encodeURIComponent(crumb)}`;
    opts = ENV === 'node' ? { headers: { 'User-Agent': NODE_UA, Cookie: nodeCookie } } : { credentials: 'include' };
  } else url = `/yfq/v10/finance/quoteSummary/${encodeURIComponent(sym)}?modules=${mods}`;
  const r = await limited(() => fetch(url, opts));
  if (r.status === 401) crumbP = null;
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const res = (await r.json())?.quoteSummary?.result?.[0] || {};
  const e = res.calendarEvents?.earnings?.earningsDate?.[0]?.raw;
  return { earn: e ? dateOf(e) : null, pe: res.summaryDetail?.trailingPE?.raw ?? null };
}

export function symbolsOf(st) {
  return [...new Set(['SPY', ...st.stocks.map(x => x.sym), ...st.etfs.map(x => x.sym), ...st.funds.map(f => f.proxy).filter(Boolean),
    MACRO.vix, MACRO.spx, MACRO.fx])];
}

async function slowData(st, force) {
  const cached = await get('slow');
  if (!force && cached && Date.now() - cached.at < SLOW_TTL) return cached;
  const out = { at: Date.now(), summary: {}, errors: [] };
  const jobs = [
    fetchChart(MACRO.ta125, { range: '10y', interval: '1mo' }).then(d => (out.ta125 = slim(d))),
    ...st.stocks.map(x => x.sym).map(s => fetchSummary(s).then(v => (out.summary[s] = v)))
  ];
  (await Promise.allSettled(jobs)).forEach(r => { if (r.status === 'rejected') out.errors.push(String(r.reason?.message || r.reason)); });
  // שמירה רק אם משהו הצליח; אחרת נשתמש במטמון הישן
  if (out.ta125 || Object.keys(out.summary).length) await set('slow', out);
  else if (cached) return cached;
  return out;
}
const slim = d => ({ price: d.price, bars: d.bars.map(b => ({ t: b.t, date: b.date, c: b.c })), divs: d.divs });

export async function fetchAll(st, { forceSlow = false } = {}) {
  // אתר GitHub Pages: הדפדפן לא יכול לפנות ל־Yahoo (CORS). הנתונים מגיעים מקובץ שה־Action מייצר כל 15 דקות.
  if (ENV === 'static') {
    const r = await fetch(`data/market.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`קובץ הנתונים מהענן לא נמצא (HTTP ${r.status})`);
    const j = await r.json();
    return { ...j.data, _fetchedAt: Date.parse(j.generatedAt), _static: true };
  }
  const syms = symbolsOf(st);
  const out = {};
  const [res, slow] = await Promise.all([
    Promise.allSettled(syms.map(s => fetchChart(s))),
    slowData(st, forceSlow).catch(e => ({ errors: [String(e)] }))
  ]);
  // נתון שנכשל: נופלים לנתון האחרון שהצליח, ומסמנים אותו כישן
  const last = (await get('lastGood')) || {};
  res.forEach((r, i) => {
    const s = syms[i];
    if (r.status === 'fulfilled') { out[s] = r.value; last[s] = { ...r.value, savedAt: Date.now() }; }
    else if (last[s]) out[s] = { ...last[s], staleFrom: last[s].savedAt, lastError: String(r.reason?.message || r.reason) };
    else out[s] = { sym: s, error: String(r.reason?.message || r.reason) };
  });
  await set('lastGood', last).catch(() => {});
  out._slow = slow;
  out._fetchedAt = Date.now();
  return out;
}

/* ---------- עזרי חישוב ---------- */
export const r2 = x => Math.round(x * 100) / 100;
const floor2 = x => Math.floor(x * 100 + 1e-9) / 100;
const ok = d => d && !d.error && d.price != null;
export const todayISO = () => israelDay();
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

// ATR בהחלקת Wilder (14): מגיב פחות לפער בודד מממוצע פשוט
export function atrWilder(done, n = 14) {
  if (!done || done.length < n + 1) return null;
  const tr = [];
  for (let i = 1; i < done.length; i++) {
    const b = done[i], pc = done[i - 1].c;
    tr.push(Math.max(b.h, pc) - Math.min(b.l, pc));
  }
  let a = tr.slice(0, n).reduce((s, v) => s + v, 0) / n;
  for (let i = n; i < tr.length; i++) a = (a * (n - 1) + tr[i]) / n;
  return a;
}
export function closeOn(bars, date) {
  let c = null;
  for (const b of bars || []) { if (b.date <= date) c = b.c; else break; }
  return c;
}

/* ---------- הערכה ---------- */
export function evaluate(st, data, { today = todayISO() } = {}) {
  const S = st.settings, slow = data._slow || {};
  const fxD = data[MACRO.fx];
  const fx = ok(fxD) ? fxD.price : null;
  // פער אחד בנתונים: ההתראות נשארות, אבל בלי כמות ובלי סכום למכירה
  const gaps = dataGaps(st, { today, quotes: data }), full = !gaps.length, NOQTY = 'הכמות לא מוצגת, כי הנתונים לא אומתו.';
  const alerts = [];
  const add = (level, key, sym, title, text, notify = true) => alerts.push({ level, key, sym, title, text, notify });

  // --- מדדים וקרנות ---
  const etfRows = st.etfs.map(e => {
    const d = data[e.sym];
    const valueUSD = ok(d) ? e.qty * d.price : null;
    const valueILS = valueUSD != null && fx ? valueUSD * fx : null;
    return { ...e, d, price: ok(d) ? d.price : null, valueUSD, valueILS, gainILS: valueILS != null && e.costILS != null ? valueILS - e.costILS : null };
  });
  const fundRows = st.funds.map(f => {
    const base = f.units * f.priceILA / 100;
    let value = base, live = false;
    const pd = f.proxy && data[f.proxy];
    if (ok(pd)) {
      const at = closeOn(pd.bars, f.priceDate);
      if (at) { value = base * pd.price / at; live = true; }
    }
    return { ...f, value, live, gainILS: f.costILS != null ? value - f.costILS : null };
  });

  for (const e of etfRows) e.sp500 = isSp500(e); for (const f of fundRows) f.sp500 = isSp500(f);
  const sleeveUSD = st.stocks.reduce((a, x) => { const d = data[x.sym]; return a + (ok(d) && x.qty > 0 ? x.qty * d.price : 0); }, 0);
  const etfUSD = etfRows.reduce((a, e) => a + (e.valueUSD || 0), 0);
  const fundsILS = fundRows.reduce((a, f) => a + (f.value || 0), 0);
  const cashILS = Number(st.cashILS) || 0;
  const pvILS = fx ? (sleeveUSD + etfUSD) * fx + fundsILS + cashILS : null;
  const pvUSD = pvILS && fx ? pvILS / fx : null;
  const sleeveILS = fx ? sleeveUSD * fx : null;
  const sleevePct = pvILS ? sleeveILS / pvILS * 100 : null;

  // --- מניות ---
  let riskUSD = 0, techRiskUSD = 0;
  const rows = st.stocks.map(x => {
    const d = data[x.sym];
    const r = { ...x, d, flags: [] };
    if (!ok(d)) { r.error = d?.error || 'אין נתון'; r.flags.push({ level: 'muted', text: 'אין נתון' }); return r; }
    const price = d.price, done = d.done;
    r.price = price; r.prev = d.prev; r.chg = d.prev ? price / d.prev - 1 : null;
    r.atr = atrWilder(done);
    r.lastClose = done.at(-1)?.c; r.lastDate = done.at(-1)?.date;
    r.valueUSD = x.qty * price;
    r.valueILS = fx ? r.valueUSD * fx : null;
    r.gainILS = r.valueILS != null && x.costILS != null && x.qty > 0 ? r.valueILS - x.costILS : null;
    r.gainPct = r.gainILS != null && x.costILS ? r.gainILS / x.costILS * 100 : null;
    r.weight = pvUSD ? r.valueUSD / pvUSD * 100 : null;
    r.maxW = x.volatile ? S.weightCapStockVol : S.weightCapStock;
    r.maxRisk = x.volatile ? S.riskCapStockVol : S.riskCapStock;
    r.distStop = (price - x.stop) / price * 100;
    r.toT1 = (x.t1 - price) / price * 100;
    r.pe = slow.summary?.[x.sym]?.pe ?? null;

    // --- מניה שנמכרה: מעקב חזרה ---
    if (!(x.qty > 0)) {
      r.sold = true;
      r.flags.push({ level: 'muted', text: POLICY.newSingleStocks ? 'נמכרה' : 'נמכרה · אין כניסה חוזרת' });
      return r;
    }

    // --- תוכנית יציאה: פיצול מעל $2,000 ---
    r.plan = x.exitPlan === 'auto' ? (r.valueUSD >= S.splitMinUSD || x.partialDate ? 'split' : 'single') : x.exitPlan;
    const half = Math.floor(x.qty / 2);
    r.firstLeg = r.plan === 'split' && !x.partialDate;

    // --- סטופ נגרר ---
    r.trigger = x.ref + x.R;
    let act = x.partialDate || x.trailDate || null;
    r.trailSrc = x.partialDate ? 'partial' : x.trailDate ? 'auto' : null;
    if (!act) {
      const after = done.filter(b => b.date >= S.baselineDate);
      for (let i = 1; i < after.length; i++) {
        if (after[i].c > r.trigger && after[i - 1].c > r.trigger) { act = after[i].date; r.trailSrc = 'auto'; r.newTrailDate = act; break; }
      }
    }
    r.trailActive = !!act; r.trailFrom = act;
    r.suggested = x.stop;
    if (act && r.atr) {
      const since = done.filter(b => b.date >= act);
      if (since.length) {
        r.highClose = Math.max(...since.map(b => b.c));
        r.calcStop = floor2(r.highClose - 2 * r.atr);
        r.suggested = Math.max(x.stop, r.calcStop);
      }
    }
    r.raiseBy = r.suggested - x.stop;
    r.inNoise = r.atr && price - x.stop < 0.5 * r.atr;

    // --- פקודות לברוקר ---
    // הברוקר מאפשר פקודת מכירה אחת על אותן מניות: הפקודה העומדת היא תמיד Stop MKT על כל הכמות.
    // היעדים הם רמות התראה: כשמגיעים אליהן מחליפים את הפקודה ידנית.
    // הסטופ הקיים מוצג כמו שהוא. סטופ מחושב גבוה יותר הוא הצעה בלבד.
    r.orders = [{ kind: 'stop', type: 'Stop MKT', trigger: x.stop, qty: x.qty, review: r.suggested > x.stop ? r.suggested : null }];
    if (r.firstLeg) {
      r.orders.push({ kind: 'tp1', alert: true, trigger: x.t1, qty: half });
      r.orders.push({ kind: 'tp2', alert: true, trigger: x.t2, qty: x.qty - half });
    } else if (r.plan === 'split') r.orders.push({ kind: 'tp2', alert: true, trigger: x.t2, qty: x.qty });
    else r.orders.push({ kind: 'tp1', alert: true, trigger: x.t1, qty: x.qty });
    r.nextTarget = r.orders.find(o => o.alert);
    // סטופ ליתרה אחרי מימוש חצי: הסטופ הנגרר מתחיל מהיום
    r.restStop = r.atr ? Math.max(x.stop, floor2(price - 2 * r.atr)) : x.stop;

    // --- סיכון ---
    r.riskUSD = x.qty * Math.max(0, price - x.stop) + S.fee;
    r.riskPct = pvUSD ? r.riskUSD / pvUSD * 100 : null;
    riskUSD += r.riskUSD; if (x.tech) techRiskUSD += r.riskUSD;

    // --- דוח קרוב: סיכון פער ---
    r.earn = x.earnDate || slow.summary?.[x.sym]?.earn || null;
    r.daysToEarn = r.earn ? daysBetween(today, r.earn) : null;
    if (r.daysToEarn != null && r.daysToEarn >= 0 && r.daysToEarn <= S.earnWarnDays) {
      const gap = (x.volatile ? S.gapPctVol : S.gapPct) / 100;
      r.gapRiskPct = pvUSD ? r.valueUSD * gap / pvUSD * 100 : null;
      if (r.gapRiskPct > S.gapRiskCap) {
        r.trimGap = x.qty - Math.floor(S.gapRiskCap / 100 * pvUSD / (price * gap));
        r.flags.push({ level: 'warn', text: `דוח בעוד ${r.daysToEarn} ימים${full ? `: צמצם ${r.trimGap}` : ': סיכון פער'}` });
        add('warn', `gap:${x.sym}:${r.earn}`, x.sym, `${x.sym}: דוח ב־${r.earn}`,
          `סיכון פער ${r.gapRiskPct.toFixed(2)}% מהתיק (הנחת פער ${gap * 100}%) מול ${S.gapRiskCap}%. ${full ? `לפי הכלל: צמצום של ${r.trimGap} מניות לפני הדוח.` : `לבדוק לפני הדוח. ${NOQTY}`}`);
      } else r.flags.push({ level: 'info', text: `דוח בעוד ${r.daysToEarn} ימים` });
    }

    // --- טריגרים ---
    if (x.thesisBroken) {
      r.flags.push({ level: 'danger', text: 'תזה נפגעה' });
      add('danger', `thesis:${x.sym}`, x.sym, `${x.sym}: התזה סומנה כפגועה`, 'יציאה לפי טריגר 4, בלי לחכות לסטופ.');
    }
    if (price <= x.stop) {
      r.stopHit = true;
      r.flags.push({ level: 'danger', text: 'הסטופ הופעל' });
      add('danger', `stop:${x.sym}:${x.stop}`, x.sym, `${x.sym}: הסטופ הופעל`, `מחיר ${r2(price)} מתחת לסטופ ${x.stop}. הכלל: יציאה מלאה${full ? ` (${x.qty} מניות)` : ''}. לבדוק בברוקר אם פקודת ה־Stop MKT הקיימת בוצעה.${full ? '' : ` ${NOQTY}`}`);
    } else if (r.trailActive && r.calcStop != null && r.calcStop >= price) {
      r.flags.push({ level: 'danger', text: 'בדיקת יציאה' });
      add('danger', `exitchk:${x.sym}:${r.calcStop}`, x.sym, `${x.sym}: בדיקת יציאה`,
        `הסטופ המחושב ${r.calcStop} גבוה מהמחיר ${r2(price)}. לא להזין פקודה באופן עיוור: בדוק יציאה.`);
    }
    if (r.firstLeg && price >= x.t1) {
      r.flags.push({ level: 'success', text: full ? `יעד 1: מכור ${half}` : 'הגיע ליעד 1' });
      add('success', `t1:${x.sym}`, x.sym, `${x.sym}: הגיע ליעד הראשון`,
        `מחיר ${r2(price)}, יעד ${x.t1}. ${full ? `לפי הכלל: א. ביטול פקודת ה־Stop MKT הקיימת. ב. מכירת ${half} מניות. ג. פקודת Stop MKT חדשה על ${x.qty - half} מניות ב־${r.restStop} (סטופ נגרר מהיום). יעד היתרה: ${x.t2}.` : `לבדוק מימוש חצי מול הברוקר. ${NOQTY}`}`);
    } else if (!r.firstLeg && r.plan === 'split' && price >= x.t2) {
      r.flags.push({ level: 'success', text: full ? 'יעד 2: מכור הכול' : 'הגיע ליעד 2' });
      add('success', `t2:${x.sym}`, x.sym, `${x.sym}: הגיע ליעד השני`, `מחיר ${r2(price)}, יעד ${x.t2}. ${full ? `לפי הכלל: א. ביטול פקודת ה־Stop MKT הקיימת. ב. מכירת כל ${x.qty} המניות.` : `לבדוק מימוש היתרה מול הברוקר. ${NOQTY}`}`);
    } else if (r.plan === 'single' && price >= x.t1) {
      r.flags.push({ level: 'success', text: full ? 'יעד: מכור הכול' : 'הגיע ליעד' });
      add('success', `t1:${x.sym}`, x.sym, `${x.sym}: הגיע ליעד`, `מחיר ${r2(price)}, יעד ${x.t1}. ${full ? `לפי הכלל: א. ביטול פקודת ה־Stop MKT הקיימת. ב. מכירת כל ${x.qty} המניות (פוזיציה קטנה מ־$${S.splitMinUSD}).` : `לבדוק מימוש מול הברוקר. ${NOQTY}`}`);
    } else if (r.nextTarget && price >= r.nextTarget.trigger * (1 - S.nearTargetPct / 100)) {
      // מתקרב ליעד: מאחר שאין Take Profit עומד, ההתראה המוקדמת מחליפה אותו
      const gapPct = (r.nextTarget.trigger - price) / price * 100;
      r.flags.push({ level: 'info', text: `${gapPct.toFixed(1)}% מהיעד` });
      add('info', `near:${x.sym}:${r.nextTarget.trigger}`, x.sym, `${x.sym}: מתקרב ליעד ${r.nextTarget.trigger}`,
        `${gapPct.toFixed(1)}% מהיעד. כדאי להיות זמין.${full ? ` הכמות ביעד: ${r.nextTarget.qty}.` : ''}`);
    }
    if (r.trailActive && r.raiseBy > 0.0001 && !(r.calcStop >= price)) {
      const big = r.raiseBy >= price * S.raiseMinPct / 100;
      r.flags.push({ level: big ? 'warn' : 'muted', text: `סטופ מחושב ${r.suggested}` });
      if (big) add('warn', `raise:${x.sym}:${r.suggested}`, x.sym, `${x.sym}: הסטופ המחושב גבוה מהקיים`,
        `קיים ${x.stop}, מחושב ${r.suggested}: שיא סגירה ${r2(r.highClose)} פחות פעמיים ATR (${r2(r.atr)}). הסטופ הקיים לא שונה. ההחלטה שלך.`);
    } else if (r.trailActive && !r.flags.length) r.flags.push({ level: 'muted', text: 'סטופ נגרר פעיל' });
    if (r.weight != null && r.weight > r.maxW) {
      r.trimW = x.qty - Math.floor(r.maxW / 100 * pvUSD / price);
      r.flags.push({ level: 'warn', text: `משקל מעל ${r.maxW}%` });
    }
    if (r.riskPct != null && r.riskPct > r.maxRisk && price > x.stop) {
      const allowed = Math.max(0, Math.floor((r.maxRisk / 100 * pvUSD - S.fee) / (price - x.stop)));
      r.trimR = x.qty - allowed;
      r.flags.push({ level: 'warn', text: `סיכון מעל ${r.maxRisk}%` });
    }
    if (r.inNoise && !r.stopHit) r.flags.push({ level: 'muted', text: 'סטופ בתוך הרעש היומי' });
    if (!r.stopHit && r.distStop < S.nearStopPct) r.near = true;
    if (!r.flags.length) r.flags.push({ level: 'ok', text: 'תקין' });
    return r;
  });

  const riskPct = pvUSD ? riskUSD / pvUSD * 100 : null;
  const techRiskPct = pvUSD ? techRiskUSD / pvUSD * 100 : null;
  if (riskPct > S.riskCapTotal) add('warn', 'risk:total', null, 'סיכון מצרפי מעל התקרה',
    `${riskPct.toFixed(2)}% מול ${S.riskCapTotal}%. לבדוק את האחזקות שמעל התקרה.`, false);
  if (techRiskPct > S.riskCapTech) add('warn', 'risk:tech', null, 'סיכון טכנולוגיה/צמיחה מעל התקרה',
    `${techRiskPct.toFixed(2)}% מול ${S.riskCapTech}%.`, false);

  // --- מעבר ל-S&P 500 ---
  const T = transition(st, { pvILS, fx, rows, etfRows, fundRows }, today, gaps);
  const heldRest = [...rows, ...etfRows].some(r => r.qty > 0 && !isSp500(r)) || fundRows.some(r => !r.sp500);
  if (T.checkOnly) add('warn', 'verify', null, `נתונים לאימות: ${T.gaps.length}`, 'עד שיאומתו מוצג רק מה לבדוק, בלי כמויות ובלי סכומי מכירה. הפירוט בסעיף "מעבר ל־S&P 500".', false);
  else if (T.rest.length) add('info', 'transition', null, `${T.spPct.toFixed(1)}% ב־S&P 500. היעד ${POLICY.sp500Pct}% עד ${POLICY.targetDate}`, 'מה נשאר מחוץ ליעד ומה אומדן המס: בסעיף "מעבר ל־S&P 500". לא פקודת מכירה.', false);

  // --- יומן, מס ובדיקת ביצוע מול S&P 500 ---
  const journal = journalStats(st, today);
  const bench = benchmark(st, rows, data, journal);
  if (today.slice(5, 7) === '12' && heldRest) add('info', 'harvest', null, 'סוף שנת מס: קיזוז הפסדים', harvestText(T), false);
  const usUSD = sleeveUSD + etfRows.reduce((a, e) => a + (base(e.sym) === POLICY.newMoney ? 0 : e.valueUSD || 0), 0);   // CSPX היא קרן אירית

  // --- קרנות ---
  const funds = fundVerdicts(fundRows, slow, S, pvILS, today);
  for (const f of funds.rows) if (f.verdict === 'exit') add('warn', `fund:${f.id}`, null, `${f.name}: עומדת בתנאי יציאה`, f.why, false);

  const vix = vixInfo(data, today);

  const order = { danger: 0, warn: 1, success: 2, info: 3 };
  alerts.sort((a, b) => order[a.level] - order[b.level]);

  return { fx, pvILS, pvUSD, sleeveUSD, sleeveILS, sleevePct, etfRows, fundRows: funds.rows, funds, cashILS, rows, riskPct, techRiskPct,
           riskUSD, techRiskUSD, transition: T, verified: full, journal, bench, usUSD, vix, alerts, slowErrors: slow.errors || [], fetchedAt: data._fetchedAt };
}

/* ---------- יומן ---------- */
function journalStats(st, today) {
  const year = today.slice(0, 4);
  const sells = st.journal.filter(j => j.side === 'sell');
  const ytd = sells.filter(j => j.date.startsWith(year));
  const ytdRealized = ytd.reduce((a, j) => a + (j.realizedILS || 0), 0);
  const withR = sells.filter(j => j.rMult != null);
  const wins = withR.filter(j => j.rMult > 0).length;
  const avgR = withR.length ? withR.reduce((a, j) => a + j.rMult, 0) / withR.length : null;
  return { ytdRealized, trades: withR.length,
           winRate: withR.length ? wins / withR.length : null, avgR };
}

/* ---------- ביצוע מול S&P 500 כולל תזרימים ---------- */
function benchmark(st, rows, data, journal) {
  const S = st.settings, spy = data.SPY;
  if (!ok(spy)) return null;
  const spy0 = closeOn(spy.bars, S.baselineDate);
  let V0 = 0;
  for (const r of rows) { if (!r.d || r.error) continue; const c = closeOn(r.d.bars, S.baselineDate); if (c) V0 += (r.qty0 || 0) * c; }
  if (!V0 || !spy0) return null;
  let shares = V0 / spy0, out = 0, inn = 0;
  for (const j of st.journal) {
    if (j.date < S.baselineDate) continue;
    const amt = j.qty * j.price, at = closeOn(spy.bars, j.date) || spy.price;
    if (j.side === 'sell') { shares -= amt / at; out += amt; } else { shares += amt / at; inn += amt; }
  }
  const now = rows.reduce((a, r) => a + (r.qty > 0 && r.price ? r.qty * r.price : 0), 0);
  const hypo = shares * spy.price;
  return { sleeve: (now + out - inn) / V0 - 1, spy: spy.price / spy0 - 1, excess: (now - hypo) / V0, V0 };
}

/* ---------- קרנות: פעילה ולונג/שורט ---------- */
function fundVerdicts(fundRows, slow, S, pvILS, today) {
  const ta = slow.ta125;
  const rows = fundRows.map(f => {
    const r = { ...f, weight: pvILS ? f.value / pvILS * 100 : null };
    if (f.kind === 'index') return r;
    r.gainPct = f.costILS ? (f.value / f.costILS - 1) * 100 : null;
    if (f.buyDate && ta) {
      const yrs = daysBetween(f.buyDate, today) / 365.25;
      const b0 = closeOn(ta.bars, f.buyDate) ?? ta.bars[0]?.c;
      r.yrs = yrs;
      r.fundAnn = (Math.pow(f.value / f.costILS, 1 / yrs) - 1) * 100;
      const idx = ta.price / b0 - 1;
      const cash = Math.pow(1 + S.cashRate / 100, yrs) - 1;
      const benchCum = f.kind === 'ls' ? 0.5 * idx + 0.5 * cash : idx;
      r.benchName = f.kind === 'ls' ? 'חצי ת״א־125 + חצי פיקדון' : 'ת״א־125';
      r.benchAnn = (Math.pow(1 + benchCum, 1 / yrs) - 1) * 100;
      r.lag = r.benchAnn - r.fundAnn;
    }
    const minYrs = f.kind === 'ls' ? 2 : 3, maxLag = f.kind === 'ls' ? 3 : 2;
    if (f.changeFlag) { r.verdict = 'exit'; r.why = 'סומן שינוי מנהל/אסטרטגיה.'; }
    else if (r.lag == null) { r.verdict = 'data'; r.why = 'חסר תאריך קנייה לחישוב תשואה שנתית.'; }
    else if (r.yrs >= minYrs && r.lag > maxLag) { r.verdict = 'exit'; r.why = `פיגור של ${r.lag.toFixed(1)} נק׳ בשנה מול ${r.benchName} לאורך ${r.yrs.toFixed(1)} שנים (סף: ${maxLag}).`; }
    else if (r.yrs < minYrs) { r.verdict = 'watch'; r.why = `פחות מ־${minYrs} שנים: מעקב.`; }
    else { r.verdict = 'hold'; r.why = `בטווח: פיגור ${r.lag.toFixed(1)} מול סף ${maxLag}.`; }
    return r;
  });
  const lsW = rows.filter(f => f.kind === 'ls').reduce((a, f) => a + (f.weight || 0), 0);
  const actW = rows.filter(f => f.kind === 'active').reduce((a, f) => a + (f.weight || 0), 0);
  return { rows, lsW, actW, lsCap: 10, actCap: 10 };
}

/* ---------- VIX: מידע בלבד, לא משנה את המדיניות ---------- */
export function vixInfo(data, today = todayISO()) {
  const v = data[MACRO.vix], last = ok(v) ? v.done.at(-1) : null;
  return last ? { close: last.c, date: last.date, live: v.price, stale: daysBetween(last.date, today) > 4 } : { stale: true };
}

// שמירת תאריך ההפעלה של הסטופ הנגרר. הסטופ עצמו לא משתנה כאן.
export function persistDiscoveries(st, ev) {
  let changed = false;
  for (const r of ev.rows) if (r.newTrailDate) {
    const x = st.stocks.find(s => s.sym === r.sym);
    if (x && !x.trailDate) { x.trailDate = r.newTrailDate; changed = true; }
  }
  return changed;
}

/* ---------- תג והתראות כרום ---------- */
export async function applyAlerts(ev) {
  if (!IN_EXTENSION) return;
  const act = ev.alerts.filter(a => a.notify);
  await chrome.action.setBadgeText({ text: act.length ? String(act.length) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: act.some(a => a.level === 'danger') ? '#d23c43' : act.some(a => a.level === 'warn') ? '#b7791f' : '#2f855a' });
  const { seen = [] } = await chrome.storage.local.get('seen');
  for (const a of act) {
    if (seen.includes(a.key)) continue;
    chrome.notifications.create(a.key, { type: 'basic', iconUrl: 'icons/128.png', title: a.title, message: a.text, priority: a.level === 'danger' ? 2 : 1 });
  }
  await chrome.storage.local.set({ seen: act.map(a => a.key) });
}

/* ---------- רישום עסקה ---------- */
function takeLots(x, qty) {   // מוריד qty מהשכבות הישנות ביותר ומחזיר את עלותן בשקלים
  let left = qty, cost = 0; const keep = [];
  for (const l of [...x.lots].sort((a, b) => a.date.localeCompare(b.date))) { const q = Math.min(left, l.qty), c = l.cost * q / l.qty; cost += c * l.fx; left -= q; if (l.qty - q > 1e-9) keep.push({ ...l, qty: l.qty - q, cost: l.cost - c }); }
  x.lots = keep; return cost;
}
export function recordTrade(st, { sym, side, qty, price, date, reason, fx }) {
  const x = st.stocks.find(s => s.sym === sym);
  if (!x || !(qty > 0) || !(price > 0)) throw new Error('נתונים חסרים');
  const fee = st.settings.fee;
  const e = { id: Date.now(), date, sym, side, qty, price, fee, fx, reason };
  if (side === 'sell') {
    if (qty > x.qty) throw new Error('כמות גדולה מההחזקה');
    // יש שכבות מס: FIFO. אין: עלות ממוצעת, כהערכה בלבד
    const lots = Array.isArray(x.lots) && x.lots.reduce((a, l) => a + l.qty, 0) >= qty - 1e-9 ? takeLots(x, qty) : null;
    const costPart = lots ?? (x.costILS != null ? x.costILS * qty / x.qty : null);
    e.costBasis = lots != null ? 'fifo' : 'average';
    e.costILS = costPart;
    e.realizedILS = costPart != null ? qty * price * fx - fee * fx - costPart : null;
    e.rMult = x.R ? r2((price - x.ref) / x.R) : null;
    if (costPart != null) x.costILS -= costPart;
    x.qty -= qty;
    if (x.qty === 0) { x.soldDate = date; x.trailDate = null; x.partialDate = null; }
    else if (!x.partialDate) x.partialDate = date;
  } else {
    x.costILS = (x.costILS || 0) + qty * price * fx;
    if (x.lots || x.qty === 0) (x.lots ??= []).push({ date, qty, cost: qty * price, fx });
    if (x.qty === 0) { x.soldDate = null; x.qty0 ??= 0; }
    x.qty += qty;
  }
  if (st.account) st.account.verifiedOn = null;   // היתרות והמס השתנו: לאמת שוב מול הברוקר
  st.journal.push(e);
  return e;
}
