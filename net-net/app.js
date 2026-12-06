// Net-Net dashboard (static). Reads generated snapshots; never runs the scanner and never holds a token.
import { STATUS_HE, STATE_HE, COND_HE, TYPE_HE, BASIS_HE, code, nextText } from './i18n.js';
import { CONDITIONS } from './lib/rules.js';
import { renderPositions } from './positions.js';

const DEFAULT_REPO = { owner: 'TomVilla4397', repo: 'portfolio-dashboard' };
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNum = v => typeof v === 'number' && Number.isFinite(v);

// ---------- formatting ----------
export function usd(v, { dp } = {}) {
  if (!isNum(v)) return '<span class="muted" title="לא ידוע">—</span>';
  const a = Math.abs(v), sign = v < 0 ? '−' : '';
  const [d, s] = a >= 1e9 ? [a / 1e9, 'B'] : a >= 1e6 ? [a / 1e6, 'M'] : a >= 1e3 ? [a / 1e3, 'K'] : [a, ''];
  const digits = dp ?? (s ? (d >= 100 ? 0 : d >= 10 ? 1 : 2) : 2);
  return `<span class="num">${sign}$${d.toFixed(digits)}${s}</span>`;
}
export const price = v => (isNum(v) ? `<span class="num">$${v < 1 ? v.toFixed(4) : v.toFixed(2)}</span>` : '<span class="muted">—</span>');
export function range(lo, hi, f = usd) {
  if (!isNum(lo) && !isNum(hi)) return '<span class="muted" title="לא ידוע">—</span>';
  if (isNum(lo) && isNum(hi) && Math.abs(hi - lo) <= Math.max(1, Math.abs(hi) * 1e-9)) return f(lo);
  if (isNum(lo) && !isNum(hi)) return `<span title="חסם תחתון">≥ ${f(lo)}</span>`;
  if (!isNum(lo) && isNum(hi)) return `<span title="חסם עליון">≤ ${f(hi)}</span>`;
  return `<span title="טווח: חסם תחתון עד חסם עליון"><span class="num">${f(lo).replace(/<[^>]+>/g, '')} – ${f(hi).replace(/<[^>]+>/g, '')}</span></span>`;
}
const pct = v => (isNum(v) ? `<span class="num">${(100 * v).toFixed(1)}%</span>` : '—');
const int = v => (isNum(v) ? `<span class="num">${v.toLocaleString('en-US')}</span>` : '—');
export const d8 = s => (s ? `<span class="num">${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}</span>` : '<span class="muted">—</span>');
export function dt(iso, tz = 'Asia/Jerusalem') {
  if (!iso) return '—';
  const f = new Intl.DateTimeFormat('he-IL', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `<span class="num">${f.format(new Date(iso))}</span>`;
}
function age(iso) {
  if (!iso) return '';
  const h = (Date.now() - Date.parse(iso)) / 36e5;
  return h < 1 ? 'פחות משעה' : h < 48 ? `${Math.round(h)} שעות` : `${Math.round(h / 24)} ימים`;
}
export const badge = (st, map = STATUS_HE) => { const m = map[st] || { label: st || '—', icon: '·', tone: 'neutral' };
  return `<span class="badge tone-${m.tone}" title="${esc(m.hint || '')}"><i aria-hidden="true">${m.icon}</i>${esc(m.label)}</span>`; };
const condBadges = c => `<span class="cond">${CONDITIONS.map(k => { const s = STATE_HE[c?.[k]] || STATE_HE.NOT_EVALUATED;
  return `<span class="badge tone-${s.tone}" title="${esc(COND_HE[k].label)}: ${esc(s.label)}"><i aria-hidden="true">${s.icon}</i>${COND_HE[k].short}</span>`; }).join('')}</span>`;
const sym = s => `<bdi class="sym">${esc(s)}</bdi>`;
const name = s => `<bdi>${esc(s)}</bdi>`;
// Escape, then isolate file paths and identifiers (net-net/reviews/, config/ads-ratios.json) so RTL text does not reorder them.
const ltr = t => esc(t).replace(/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]*)+|[A-Za-z0-9_-]+\.json/g, m => `<code>${m}</code>`);

// FCF yield and cap/NNWC shown conservatively, with direction marks when only a bound is known.
function fcfYield(r) {
  if (isNum(r.fcfLo) && isNum(r.capHi) && r.capHi > 0) return { v: r.fcfLo / r.capHi, txt: `≥ ${pct(r.fcfLo / r.capHi)}` };
  if (isNum(r.fcfHi) && isNum(r.capLo) && r.capLo > 0) return { v: r.fcfHi / r.capLo, txt: `≤ ${pct(r.fcfHi / r.capLo)}` };
  return { v: null, txt: '<span class="muted">—</span>' };
}
function capToNnwc(r) {
  if (isNum(r.capHi) && isNum(r.nnwcLo) && r.nnwcLo > 0) return { v: r.capHi / r.nnwcLo, txt: `≤ <span class="num">${(r.capHi / r.nnwcLo).toFixed(2)}</span>` };
  if (isNum(r.capLo) && isNum(r.nnwcHi) && r.nnwcHi > 0) return { v: r.capLo / r.nnwcHi, txt: `≥ <span class="num">${(r.capLo / r.nnwcHi).toFixed(2)}</span>` };
  if (isNum(r.nnwcHi) && r.nnwcHi <= 0) return { v: Infinity, txt: '<span title="NNWC לא חיובי">∞</span>' };
  return { v: null, txt: '<span class="muted">—</span>' };
}

// ---------- data ----------
function repoInfo() {
  const p = new URLSearchParams(location.search);
  if (p.get('repo')) { const [owner, repo] = p.get('repo').split('/'); return { owner, repo }; }
  if (location.hostname.endsWith('.github.io')) return { owner: location.hostname.split('.')[0], repo: location.pathname.split('/').filter(Boolean)[0] || DEFAULT_REPO.repo };
  return DEFAULT_REPO;
}
const REPO = repoInfo();
function bases() {
  const p = new URLSearchParams(location.search), out = [];
  if (p.get('data')) out.push({ url: p.get('data').replace(/\/?$/, '/'), label: 'כתובת נתונים מותאמת' });
  if (location.hostname.endsWith('.github.io') || p.get('live') === '1')
    out.push({ url: `https://raw.githubusercontent.com/${REPO.owner}/${REPO.repo}/netnet-data/`, label: 'ענף netnet-data ב־GitHub (העדכני ביותר)' });
  out.push({ url: './data/', label: 'עותק שנפרס עם האתר' });
  return out;
}
async function fetchJSON(url, ms = 20000) {
  const r = await fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export const S = { meta: null, status: null, rows: [], bySym: new Map(), history: null, details: null, base: null, errors: [], loadedAt: null };

async function load() {
  const btn = $('#reload'); btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
  const errors = [];
  let got = null;
  for (const b of bases()) {
    try {
      const status = await fetchJSON(b.url + 'status.json').catch(() => null);
      let meta = null, rows = null;
      try { meta = await fetchJSON(b.url + 'latest/meta.json'); rows = (await fetchJSON(b.url + 'latest/rows.json', 60000)).rows; }
      catch (e) {
        // Only a source that has never published a snapshot may be shown without one; otherwise try the next source.
        if (!status || status.lastSuccess) throw e;
        errors.push(`${b.label}: ${e.message}`);
      }
      got = { b, status, meta, rows: rows || [] };
      break;
    } catch (e) { errors.push(`${b.label}: ${e.message}`); }
  }
  btn.removeAttribute('aria-busy'); btn.disabled = false;
  S.errors = errors;
  if (!got && S.meta) {
    // Reload failed: keep the snapshot already on screen, say so, and do not refresh its "loaded" time.
    S.reloadFailedAt = new Date().toISOString();
  } else if (!got) { S.meta = null; S.rows = []; S.status = null; S.base = null; S.loadedAt = null; }
  else {
    S.reloadFailedAt = null; S.loadedAt = new Date().toISOString();
    const changed = S.meta?.snapshotId !== got.meta?.snapshotId;
    Object.assign(S, { base: got.b, status: got.status, meta: got.meta, rows: got.rows });
    S.bySym = new Map(S.rows.map(r => [r.symbol, r]));
    if (changed) { S.details = null; S.history = null; }
  }
  renderHeader(); route();
}
export async function getDetails() {
  if (S.details) return S.details;
  if (!S.base || !S.meta) return {};
  S.details = (await fetchJSON(S.base.url + 'latest/details.json', 90000)).details;
  return S.details;
}

// ---------- header and banner ----------
function renderHeader() {
  const m = S.meta, st = S.status;
  $('#run-scan').href = `https://github.com/${REPO.owner}/${REPO.repo}/actions/workflows/netnet.yml`;
  $('#snap-line').innerHTML = m
    ? `תמונת מצב ${esc(m.snapshotId)} · נוצרה ${dt(m.generatedAt)} (שעון ישראל) · סשן מסחר ${d8(m.quoteSession)} (ניו יורק) · גיל ${age(m.generatedAt)}`
    : 'אין תמונת מצב זמינה';
  const ban = $('#banner'); const msgs = [];
  if (!S.base) msgs.push(['error', `לא ניתן לטעון נתונים. ${S.errors.map(esc).join(' · ')}`]);
  if (S.reloadFailedAt) msgs.push(['error', `טעינה מחדש נכשלה ב־${dt(S.reloadFailedAt)}: ${S.errors.map(esc).join(' · ')}. ממשיכה להיות מוצגת תמונת המצב שנטענה ב־${dt(S.loadedAt)}.`]);
  if (st?.lastAttempt && st.lastAttempt.ok === false)
    msgs.push(['error', `הרענון האחרון נכשל ב־${dt(st.lastAttempt.at)}: <code>${esc(st.lastAttempt.error)}</code>. מוצגת תמונת המצב המוצלחת האחרונה${st.lastSuccess ? ` מ־${dt(st.lastSuccess.at)} (גיל ${age(st.lastSuccess.at)})` : ''}. הנתונים לא סומנו כמעודכנים.`]);
  if (st?.lastAttempt?.skipped) msgs.push(['info', `ריצה מתוזמנת אחרונה דולגה: ${esc(st.lastAttempt.skipped)} (${dt(st.lastAttempt.at)}).`]);
  if (S.base && !m) msgs.push(['warn', 'עדיין לא נוצרה תמונת מצב מוצלחת. אפשר להפעיל סריקה מלאה דרך GitHub Actions.']);
  if (m && (Date.now() - Date.parse(m.generatedAt)) / 864e5 > 4) msgs.push(['warn', `תמונת המצב בת ${age(m.generatedAt)}. ייתכן שהריצות המתוזמנות נעצרו.`]);
  if (m?.fixture) msgs.push(['error', '<b>נתוני דמה סינתטיים לבדיקת התצוגה בלבד.</b> אין לראות בהם תוצאות סריקה אמיתיות.']);
  if (S.base && S.errors.length && S.base.url === './data/') msgs.push(['info', `הנתונים נטענו מהעותק שנפרס עם האתר. המקור העדכני לא נענה: ${S.errors.map(esc).join(' · ')}`]);
  ban.hidden = !msgs.length;
  ban.className = 'banner' + (msgs.some(x => x[0] === 'error') ? ' banner--error' : msgs.some(x => x[0] === 'warn') ? ' banner--warn' : ' banner--info');
  ban.innerHTML = msgs.map(x => `<p style="margin:2px 0">${x[1]}</p>`).join('');
}

// ---------- views ----------
const VIEWS = { overview, confirmed, queue, universe, positions, methodology, history };
let current = 'overview';
function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  const [v, arg] = h.split('/');
  if (v === 's' && arg) { if (!$(`#view-${current}`).innerHTML) show(current); openDetail(arg); return; }
  show(VIEWS[v] ? v : 'overview');
}
function show(v) {
  current = v;
  for (const k of Object.keys(VIEWS)) $(`#view-${k}`).hidden = k !== v;
  $$('.tabs a').forEach(a => a.setAttribute('aria-current', a.dataset.view === v ? 'page' : 'false'));
  if ($('#detail').open) $('#detail').close();
  VIEWS[v]($(`#view-${v}`));
}
function needData(el) {
  if (S.meta) return false;
  el.innerHTML = `<div class="card empty"><strong>אין תמונת מצב להצגה</strong>הסריקה רצה ב־GitHub Actions ושומרת תמונות מצב בענף <code>netnet-data</code>.
    <p><a class="btn" href="https://github.com/${REPO.owner}/${REPO.repo}/actions/workflows/netnet.yml" target="_blank" rel="noopener">פתיחת מסך הרצת הסריקה ↗</a></p></div>`;
  return true;
}

function kpi(label, value, sub = '', tone = '') {
  return `<div class="kpi"><div class="kpi__label">${tone ? `<span class="dot ${tone}" aria-hidden="true"></span>` : ''}${label}</div>
    <span class="kpi__value">${value}</span>${sub ? `<div class="kpi__sub">${sub}</div>` : ''}</div>`;
}
const ORDER = ['CONFIRMED', 'PROVISIONAL', 'UNRESOLVED', 'FAIL'];
const TONE_VAR = { good: '--good', warn: '--warn', serious: '--serious', neutral: '--neutral' };
function stack(counts, label) {
  const total = ORDER.reduce((s, k) => s + (counts?.[k] || 0), 0);
  if (!total) return '<p class="muted">אין נתונים.</p>';
  const seg = ORDER.filter(k => counts[k]).map(k => { const m = STATUS_HE[k], n = counts[k];
    return `<span style="flex:${n} 0 0;background:var(${TONE_VAR[m.tone]})" data-tip="${esc(m.label)}: ${n.toLocaleString('en-US')} (${(100 * n / total).toFixed(1)}%)" aria-label="${esc(m.label)} ${n}"></span>`; }).join('');
  const leg = ORDER.map(k => `<span><span class="dot ${STATUS_HE[k].tone}" aria-hidden="true"></span>${badge(k)} <b class="num">${(counts[k] || 0).toLocaleString('en-US')}</b></span>`).join('');
  return `<div class="stack" role="img" aria-label="${esc(label)}">${seg}</div><div class="legend">${leg}</div>`;
}

function overview(el) {
  if (needData(el)) return;
  const m = S.meta, c = m.counts, ic = c.issuersStatus || {}, mc = c.issuersMarketCap || {};
  const excluded = Object.values(c.excludedByReason || {}).reduce((a, b) => a + b, 0);
  el.innerHTML = `
    <h2 id="h-overview" class="sr-only">סקירה</h2>
    <div class="kpis">
      ${kpi('רשומות במדריך נאסד״ק', int(c.directoryRows), `${int(excluded)} הוחרגו (ETF, בכורה, אופציות…)`)}
      ${kpi('ניירות ביקום', int(c.includedSecurities), `${int(c.includedIssuers)} מנפיקים ייחודיים`)}
      ${kpi('כיסוי ציטוטים', pct(c.quoteCoverage), `${int(c.securitiesWithPrice)} ניירות עם מחיר`)}
      ${kpi('שווי ≤ 200M$ ידוע', int(mc.PASS || 0), 'מנפיקים, בסיס SEC')}
      ${kpi('שווי מעל 200M$', int(mc.FAIL || 0), 'מנפיקים')}
      ${kpi('שווי לא ידוע', int(mc.UNKNOWN || 0), 'מנפיקים: חסר, טווח או אגרגטור בלבד')}
      ${kpi('מאושרים', int(ic.CONFIRMED || 0), 'כל התנאים אומתו', 'good')}
      ${kpi('זמניים', int(ic.PROVISIONAL || 0), 'עברו מספרית, חסר אימות', 'warn')}
      ${kpi('לא מוכרעים', int(ic.UNRESOLVED || 0), 'בלי כישלון מאומת', 'serious')}
      ${kpi('נכשלו', int(ic.FAIL || 0), 'לפחות תנאי אחד נכשל', 'neutral')}
      ${kpi('כיסוי נתוני SEC', `${int(c.secOk)}/${int(c.secRequested)}`, `${int(c.secFetchFailures)} כשלי משיכה`)}
    </div>
    <div class="grid">
      <div class="card"><h2>מנפיקים עם שווי ≤ 200M$ לפי סטטוס</h2>
        <p class="muted small">רק מנפיקים שתנאי השווי שלהם עבר על בסיס ראשי. כל מנפיק נספר פעם אחת, גם אם יש לו כמה סוגי מניות.</p>
        ${stack(c.smallCapIssuersStatus, 'התפלגות סטטוס, מנפיקים קטנים')}</div>
      <div class="card"><h2>כל המנפיקים ביקום לפי סטטוס</h2>
        <p class="muted small">כולל מנפיקים שנפסלו על שווי השוק בשלב הראשון.</p>
        ${stack(ic, 'התפלגות סטטוס, כל המנפיקים')}</div>
    </div>
    <div class="grid">
      <div class="card"><h2>כיסוי: שלבים נפרדים</h2>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>שלב</th><th class="num">ניירות</th><th class="num">מנפיקים</th></tr></thead><tbody>
          <tr><td>רשומות במדריך (כולל כפילויות)</td><td class="num">${int(c.directoryRows)}</td><td></td></tr>
          <tr><td>ביקום אחרי החרגות</td><td class="num">${int(c.includedSecurities)}</td><td class="num">${int(c.includedIssuers)}</td></tr>
          <tr><td>עם מחיר</td><td class="num">${int(c.securitiesWithPrice)}</td><td></td></tr>
          <tr><td>בלי מיפוי ל־CIK ב־SEC</td><td></td><td class="num">${int(c.issuersWithoutCik)}</td></tr>
          <tr><td>נבדקו מעבר לשלב השווי</td><td></td><td class="num">${int(c.evaluatedIssuers)}</td></tr>
          <tr><td>נתוני SEC התקבלו</td><td></td><td class="num">${int(c.secOk)}</td></tr>
        </tbody></table></div>
        <p class="muted small" style="margin-top:8px">הורדה מלאה של רשימת הסימולים אינה מעידה על ניתוח פיננסי מלא: אלה שלושה כיסויים נפרדים.</p></div>
      <div class="card"><h2>החרגות מהיקום</h2>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>סיבה</th><th class="num">ניירות</th></tr></thead><tbody>
          ${Object.entries(c.excludedByReason || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<tr><td>${esc(code(k))}</td><td class="num">${int(n)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">אין</td></tr>'}
        </tbody></table></div>
        <p class="small" style="margin-top:8px"><a href="${S.base.url}latest/universe-log.csv" download>יומן החלטות היקום המלא (CSV)</a> · כל סימול, סוג והחלטה.</p></div>
    </div>
    <div class="card"><h2>מועדים ומקורות</h2>
      <dl class="kv">
        <dt>נוצרה</dt><dd>${dt(m.generatedAt)} שעון ישראל · ${dt(m.generatedAt, 'America/New_York')} ניו יורק</dd>
        <dt>סשן המחירים</dt><dd>${d8(m.quoteSession)} (ניו יורק, אחרי הסגירה)</dd>
        <dt>מדריך נאסד״ק</dt><dd><a href="${esc(m.sources.listing.url)}" target="_blank" rel="noopener">nasdaqlisted.txt</a> · נוצר <code>${esc(m.sources.listing.fileCreated)}</code></dd>
        <dt>דוחות</dt><dd>${esc(m.sources.fundamentals.source)}${m.sources.fundamentals.dailyIndex ? ` · אינדקס יומי: ${m.sources.fundamentals.dailyIndex.ok.length} ימים` : ''}</dd>
        <dt>מחירים</dt><dd>${esc(m.sources.quotes.primary)}${m.sources.quotes.secondary ? ' + Nasdaq.com screener (אגרגטור שני)' : ' · אגרגטור שני לא זמין בריצה זו'}</dd>
        <dt>שערי חליפין</dt><dd>${m.sources.fx ? `ECB, ${d8(m.sources.fx.date)}` : 'לא זמין'}</dd>
        <dt>מקור הנתונים בדף</dt><dd>${esc(S.base.label)} · נטען ${dt(S.loadedAt)}</dd>
        <dt>ריצה</dt><dd>מצב ${esc(m.mode)} · ${int(m.durationSec)} שניות · סורק ${esc(m.scannerVersion)} · ${int(m.fetchFailures?.length || 0)} כשלי בקשה נרשמו</dd>
      </dl></div>
    <div class="card"><h2>מגבלות ידועות</h2><ul class="prose small">
      <li>שווי שוק מאגרגטור פוסל רק עם מרווח של 25% ולעולם אינו מאשר.</li>
      <li>מנפיקים זרים: דוחות ביניים 6-K לא נקראים אוטומטית, ולכן לכל היותר "זמני".</li>
      <li>"מאושר" דורש רשומת בדיקה ידנית שתואמת לדוחות שבהם השתמשה הסריקה.</li>
      <li>שום תוצאה כאן אינה בדיקת עבר (backtest) ואינה מעידה על רווחיות.</li></ul></div>`;
  wireTips(el);
}

function wireTips(el) {
  let tip = $('#tip'); if (!tip) { tip = document.createElement('div'); tip.id = 'tip'; tip.className = 'tip'; tip.hidden = true; document.body.append(tip); }
  $$('[data-tip]', el).forEach(s => {
    s.addEventListener('mousemove', e => { tip.hidden = false; tip.textContent = s.dataset.tip; tip.style.left = `${e.clientX + 12}px`; tip.style.top = `${e.clientY + 12}px`; });
    s.addEventListener('mouseleave', () => { tip.hidden = true; });
  });
}

function issuersOf(rows) { const m = new Map(); for (const r of rows) if (!m.has(r.issuerKey)) m.set(r.issuerKey, { ...r, allSymbols: [] }); for (const r of rows) m.get(r.issuerKey).allSymbols.push(r.symbol); return [...m.values()]; }

function confirmed(el) {
  if (needData(el)) return;
  const list = issuersOf(S.rows.filter(r => r.status === 'CONFIRMED'));
  el.innerHTML = `<div class="card"><div class="card__head"><h2 id="h-confirmed">מועמדים מאושרים</h2><span class="muted small">${list.length} מנפיקים</span></div>
    <p class="muted small">רק מניות שעברו את כל חמשת התנאים על בסיס דוחות ראשיים, עם תקופות מיושרות ובדיקה ידנית שתואמת לדוחות הנוכחיים. מקרים זמניים מופיעים בלשונית "בבדיקה".</p>
    ${list.length ? issuerTable(list) : `<div class="empty"><strong>אין כרגע מועמדים מאושרים</strong>
      בתמונת המצב הזו אין מניה שעברה את כל התנאים באימות מלא. זו התוצאה הצפויה ברוב התקופות: דרישת FCF שנתי מעל שווי השוק כולו (תשואת FCF מעל 100%) מחמירה מאוד.
      הסינונים לא הוקלו כדי לייצר תוצאות. ${S.rows.some(r => r.status === 'PROVISIONAL') ? `<p><a href="#queue">${issuersOf(S.rows.filter(r => r.status === 'PROVISIONAL')).length} מקרים זמניים ממתינים לאימות ←</a></p>` : ''}</div>`}</div>`;
  bindOpen(el);
}
function issuerTable(list) {
  return `<div class="table-wrap"><table class="tbl"><thead><tr><th>סימול</th><th>שם</th><th class="num">מחיר</th><th class="num">שווי</th><th class="num">מכפיל</th><th class="num">FCF</th><th class="num">NNWC</th><th>תנאים</th><th>תאריכים</th></tr></thead><tbody>
    ${list.map(r => `<tr data-open="${esc(r.symbol)}" tabindex="0"><td class="sym-cell">${r.allSymbols.map(sym).join(' ')}</td><td>${name(r.name)}</td><td class="num">${price(r.price)}</td>
      <td class="num">${range(r.capLo, r.capHi)}</td><td class="num">${isNum(r.pe) ? `<span class="num">${r.pe.toFixed(2)}</span>` : '—'}</td><td class="num">${range(r.fcfLo, r.fcfHi)}</td>
      <td class="num">${range(r.nnwcLo, r.nnwcHi)}</td><td>${condBadges(r.cond)}</td><td class="small">מאזן ${d8(r.bsDate)} · FCF עד ${d8(r.fcfEnd)}</td></tr>`).join('')}</tbody></table></div>`;
}
function bindOpen(el) {
  $$('[data-open]', el).forEach(tr => {
    const go = () => { location.hash = `s/${encodeURIComponent(tr.dataset.open)}`; };
    tr.addEventListener('click', e => { if (!e.target.closest('a,button')) go(); });
    tr.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  });
}

const Q = { status: 'all', next: 'all', q: '', page: 0 };
function queue(el) {
  if (needData(el)) return;
  const all = issuersOf(S.rows.filter(r => r.status === 'PROVISIONAL' || r.status === 'UNRESOLVED'))
    .sort((a, b) => (a.status === b.status ? (a.capHi ?? 9e12) - (b.capHi ?? 9e12) : a.status === 'PROVISIONAL' ? -1 : 1));
  const nexts = [...new Set(all.map(r => r.next?.code).filter(Boolean))];
  const q = Q.q.trim().toUpperCase();
  const list = all.filter(r => (Q.status === 'all' || r.status === Q.status) && (Q.next === 'all' || r.next?.code === Q.next) &&
    (!q || r.allSymbols.some(s => s.includes(q)) || r.name.toUpperCase().includes(q)));
  const per = 30, pages = Math.max(1, Math.ceil(list.length / per)); Q.page = Math.min(Q.page, pages - 1);
  const slice = list.slice(Q.page * per, Q.page * per + per);
  el.innerHTML = `<div class="card"><div class="card__head"><h2 id="h-queue">תור אימות: זמניים ולא מוכרעים</h2><span class="muted small">${list.length} מתוך ${all.length} מנפיקים</span></div>
    <p class="muted small">זמני: כל התנאים המספריים עברו, אבל חסר אימות (תקופה ישנה, סתירת מקורות, מנפיק זר או בדיקה ידנית). לא מוכרע: אין כישלון מאומת, אבל לפחות תנאי אחד לא ידוע. כל פריט מציג את צעד האימות הבא.</p>
    <div class="controls">
      <label class="field">חיפוש<input type="search" id="q-q" value="${esc(Q.q)}" placeholder="סימול או שם"></label>
      <label class="field">סטטוס<select id="q-status"><option value="all">הכול</option><option value="PROVISIONAL">זמני</option><option value="UNRESOLVED">לא מוכרע</option></select></label>
      <label class="field">צעד הבא<select id="q-next"><option value="all">הכול</option>${nexts.map(n => `<option value="${esc(n)}">${esc(code(n))}</option>`).join('')}</select></label>
    </div>
    <div class="qlist">${slice.map(r => `<article class="qitem" data-open="${esc(r.symbol)}" tabindex="0">
      <div class="qitem__top">${r.allSymbols.map(sym).join(' ')} ${badge(r.status)} <span class="muted small">${name(r.name)}</span></div>
      <div>${condBadges(r.cond)}</div>
      <div class="qitem__next"><b>הצעד הבא:</b> ${ltr(nextText(r.next) || '—')}</div>
      ${r.outstanding?.length ? `<div class="chips">${r.outstanding.slice(0, 6).map(o => `<span class="chip">${esc(code(o))}</span>`).join('')}${r.outstanding.length > 6 ? `<span class="chip">+${r.outstanding.length - 6}</span>` : ''}</div>` : ''}
      <div class="small muted">שווי ${range(r.capLo, r.capHi)} · FCF ${range(r.fcfLo, r.fcfHi)} · NNWC ${range(r.nnwcLo, r.nnwcHi)} · מאזן ${d8(r.bsDate)} · תזרים ${d8(r.fcfStart)}–${d8(r.fcfEnd)}</div>
    </article>`).join('') || '<div class="empty">אין פריטים בתור לפי הסינון.</div>'}</div>
    ${pager(Q, pages, list.length)}</div>`;
  $('#q-status', el).value = Q.status; $('#q-next', el).value = Q.next;
  $('#q-q', el).addEventListener('input', debounce(e => { Q.q = e.target.value; Q.page = 0; queue(el); keepFocus('#q-q'); }));
  $('#q-status', el).addEventListener('change', e => { Q.status = e.target.value; Q.page = 0; queue(el); });
  $('#q-next', el).addEventListener('change', e => { Q.next = e.target.value; Q.page = 0; queue(el); });
  wirePager(el, Q, () => queue(el)); bindOpen(el);
}
function pager(st, pages, n) {
  return `<div class="pager"><span class="muted">עמוד <span class="num">${st.page + 1}</span> מתוך <span class="num">${pages}</span> · ${int(n)} שורות</span>
    <span><button class="btn btn--sm" data-page="-1" ${st.page === 0 ? 'disabled' : ''}>הקודם</button> <button class="btn btn--sm" data-page="1" ${st.page >= pages - 1 ? 'disabled' : ''}>הבא</button></span></div>`;
}
function wirePager(el, st, rerender) { $$('[data-page]', el).forEach(b => b.addEventListener('click', () => { st.page += Number(b.dataset.page); rerender(); el.scrollIntoView({ block: 'start' }); })); }
const debounce = (f, ms = 200) => { let t; return e => { clearTimeout(t); t = setTimeout(() => f(e), ms); }; };
const keepFocus = s => { const i = $(s); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } };

// ---------- full universe ----------
const U = { q: '', status: 'all', type: 'all', condKey: 'all', condState: 'FAIL', basis: 'all', sort: 'symbol', dir: 1, page: 0, per: 50 };
const COLS = [
  { k: 'symbol', h: 'סימול', v: r => r.symbol, cell: r => sym(r.symbol), cls: 'sym-cell' },
  { k: 'name', h: 'שם', v: r => r.name, cell: r => `<span class="small">${name(r.name)}</span>` },
  { k: 'type', h: 'סוג', v: r => r.type, cell: r => `<span class="small">${esc(TYPE_HE[r.type] || r.type)}</span>` },
  { k: 'status', h: 'סטטוס', v: r => ORDER.indexOf(r.status), cell: r => badge(r.status) },
  { k: 'price', h: 'מחיר', num: 1, v: r => r.price, cell: r => price(r.price) },
  { k: 'cap', h: 'שווי שוק', num: 1, v: r => r.capLo ?? r.capHi, cell: r => `${range(r.capLo, r.capHi)}${r.capBasis === 'aggregator' ? ' <span class="chip" title="אגרגטור בלבד">אגר׳</span>' : ''}` },
  { k: 'pe', h: 'מכפיל', num: 1, v: r => r.pe ?? (isNum(r.earnings) && r.earnings <= 0 ? -1 : null), cell: r => isNum(r.pe) ? `<span class="num">${r.pe.toFixed(2)}</span>` : isNum(r.earnings) && r.earnings <= 0 ? '<span class="small" title="רווח לא חיובי">הפסד</span>' : '—' },
  { k: 'fcf', h: 'FCF', num: 1, v: r => r.fcfLo ?? r.fcfHi, cell: r => range(r.fcfLo, r.fcfHi) },
  { k: 'fcfy', h: 'תשואת FCF', num: 1, v: r => fcfYield(r).v, cell: r => fcfYield(r).txt },
  { k: 'nnwc', h: 'NNWC', num: 1, v: r => r.nnwcLo ?? r.nnwcHi, cell: r => range(r.nnwcLo, r.nnwcHi) },
  { k: 'ratio', h: 'שווי/NNWC', num: 1, v: r => capToNnwc(r).v, cell: r => capToNnwc(r).txt },
  { k: 'cond', h: 'תנאים', v: r => CONDITIONS.filter(k => r.cond[k] === 'PASS').length, cell: r => condBadges(r.cond) },
  { k: 'reason', h: 'סיבה', v: r => r.reason, cell: r => `<span class="small">${esc(code(r.reason))}</span>` },
  { k: 'dates', h: 'מאזן / תזרים', v: r => r.bsDate || '', cell: r => `<span class="small">${d8(r.bsDate)} / ${d8(r.fcfEnd)}</span>` }
];
function filteredUniverse() {
  const q = U.q.trim().toUpperCase();
  const out = S.rows.filter(r => (!q || r.symbol.includes(q) || r.name.toUpperCase().includes(q)) && (U.status === 'all' || r.status === U.status) &&
    (U.type === 'all' || r.type === U.type) && (U.basis === 'all' || (r.capBasis || 'none') === U.basis) &&
    (U.condKey === 'all' || r.cond[U.condKey] === U.condState));
  const col = COLS.find(c => c.k === U.sort);
  return out.sort((a, b) => { const x = col.v(a), y = col.v(b);
    if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * U.dir; });
}
function universe(el) {
  if (needData(el)) return;
  const list = filteredUniverse();
  const pages = Math.max(1, Math.ceil(list.length / U.per)); U.page = Math.min(U.page, pages - 1);
  const slice = list.slice(U.page * U.per, U.page * U.per + U.per);
  const types = [...new Set(S.rows.map(r => r.type))];
  el.innerHTML = `<div class="card"><div class="card__head"><h2 id="h-universe">כל היקום</h2>
      <span><button class="btn btn--sm" id="u-export" type="button">ייצוא התצוגה המסוננת (CSV)</button>
      <a class="btn btn--sm btn--ghost" href="${S.base.url}latest/scan.csv" download>CSV מלא</a></span></div>
    <p class="muted small">כל נייר רגיל ו־ADS ברשימת נאסד״ק. "—" פירושו לא ידוע או לא נבדק, לעולם לא אפס. "≥" ו־"≤" הם חסמים, לא ערכים מדויקים. לחיצה על שורה פותחת את פרטי החברה.</p>
    <div class="controls">
      <label class="field">חיפוש<input type="search" id="u-q" value="${esc(U.q)}" placeholder="סימול או שם"></label>
      <label class="field">סטטוס<select id="u-status"><option value="all">הכול</option>${ORDER.map(k => `<option value="${k}">${STATUS_HE[k].label}</option>`).join('')}</select></label>
      <label class="field">סוג<select id="u-type"><option value="all">הכול</option>${types.map(t => `<option value="${esc(t)}">${esc(TYPE_HE[t] || t)}</option>`).join('')}</select></label>
      <label class="field">תנאי<select id="u-ck"><option value="all">כל התנאים</option>${CONDITIONS.map(k => `<option value="${k}">${esc(COND_HE[k].label)}</option>`).join('')}</select></label>
      <label class="field">מצב התנאי<select id="u-cs">${Object.keys(STATE_HE).map(k => `<option value="${k}">${STATE_HE[k].label}</option>`).join('')}</select></label>
      <label class="field">בסיס השווי<select id="u-basis"><option value="all">הכול</option><option value="primary">ראשי (SEC)</option><option value="aggregator">אגרגטור</option><option value="conflict_range">טווח סתירה</option><option value="none">אין</option></select></label>
      <label class="field">שורות בעמוד<select id="u-per"><option>25</option><option>50</option><option>100</option><option>250</option></select></label>
    </div>
    <div class="table-wrap" role="region" aria-label="טבלת היקום" tabindex="0"><table class="tbl"><thead><tr>
      ${COLS.map(c => `<th scope="col" class="${c.num ? 'num' : ''}" aria-sort="${U.sort === c.k ? (U.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-sort="${c.k}">${c.h}${U.sort === c.k ? (U.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}
    </tr></thead><tbody>
      ${slice.map(r => `<tr data-open="${esc(r.symbol)}" tabindex="0">${COLS.map(c => `<td class="${c.num ? 'num' : ''} ${c.cls || ''}">${c.cell(r)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${COLS.length}" class="empty">אין שורות לפי הסינון.</td></tr>`}
    </tbody></table></div>${pager(U, pages, list.length)}</div>`;
  for (const [id, key] of [['#u-status', 'status'], ['#u-type', 'type'], ['#u-ck', 'condKey'], ['#u-cs', 'condState'], ['#u-basis', 'basis'], ['#u-per', 'per']]) {
    const s = $(id, el); s.value = String(U[key]);
    s.addEventListener('change', e => { U[key] = key === 'per' ? Number(e.target.value) : e.target.value; U.page = 0; universe(el); });
  }
  $('#u-q', el).addEventListener('input', debounce(e => { U.q = e.target.value; U.page = 0; universe(el); keepFocus('#u-q'); }));
  $$('[data-sort]', el).forEach(b => b.addEventListener('click', () => { const k = b.dataset.sort; U.dir = U.sort === k ? -U.dir : 1; U.sort = k; universe(el); $(`[data-sort="${k}"]`)?.focus(); }));
  $('#u-export', el).addEventListener('click', () => exportCSV(list));
  wirePager(el, U, () => universe(el)); bindOpen(el);
}
function exportCSV(list) {
  const cols = ['symbol', 'name', 'type', 'status', 'reason', 'price', 'capLo', 'capHi', 'capBasis', 'earnings', 'pe', 'peQuote', 'fcfLo', 'fcfHi', 'nnwcLo', 'nnwcHi',
    ...CONDITIONS.map(k => `cond_${k}`), 'bsDate', 'fcfStart', 'fcfEnd', 'earnEnd', 'next'];
  const cell = v => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [cols.join(','), ...list.map(r => cols.map(c => cell(c.startsWith('cond_') ? r.cond[c.slice(5)] : c === 'next' ? r.next?.text : r[c])).join(','))];
  const blob = new Blob(['﻿' + lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `netnet-${S.meta.snapshotId}-filtered.csv` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- company details ----------
async function openDetail(symbol) {
  const dlg = $('#detail'), body = $('#detail-body');
  const row = S.bySym.get(symbol);
  $('#detail-title').innerHTML = row ? `${sym(symbol)} · ${name(row.name)}` : sym(symbol);
  body.innerHTML = '<p class="muted">טוען פרטים…</p>';
  if (!dlg.open) dlg.showModal();
  if (!row) { body.innerHTML = '<p>הסימול לא נמצא בתמונת המצב הנוכחית.</p>'; return; }
  let d;
  try { d = (await getDetails())[row.issuerKey]; } catch (e) { body.innerHTML = `<p class="notice">טעינת הפרטים נכשלה: ${esc(e.message)}</p>`; return; }
  if (!d) { body.innerHTML = '<p>אין פרטים למנפיק הזה.</p>'; return; }
  body.innerHTML = detailHTML(row, d);
  $$('[data-add-lot]', body).forEach(b => b.addEventListener('click', () => { dlg.close(); location.hash = `positions`; setTimeout(() => window.dispatchEvent(new CustomEvent('netnet:add-lot', { detail: b.dataset.addLot })), 50); }));
}
const ccy = (v, cur) => (isNum(v) ? `<span class="num">${(v < 0 ? '−' : '') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })} ${esc(cur || '')}</span>` : '<span class="muted">לא מתויג</span>');
function detailHTML(row, d) {
  const c = d.nnwc?.components || {}, cur = d.currency || 'USD', fx = d.nnwc?.fxRate;
  const mc = d.marketCap || {};
  const condRows = CONDITIONS.map(k => { const x = d.conditions[k] || {};
    return `<tr><td>${esc(COND_HE[k].label)}<div class="muted small">${esc(COND_HE[k].formula)}</div></td><td>${badge(x.state, STATE_HE)}</td>
      <td class="small">${esc(code(x.why) || '')}${x.basis ? ` · בסיס: ${esc(BASIS_HE[x.basis] || x.basis)}` : ''}</td></tr>`; }).join('');
  const parts = list => (list || []).map(p => `<li class="small"><span class="num">${p.start}</span> עד <span class="num">${p.end}</span>: ${ccy(p.val, cur)} · ${esc(p.form || '')} הוגש ${d8(p.filed)}${p.accn ? ` · <a href="https://www.sec.gov/Archives/edgar/data/${Number(d.cik)}/${p.accn.replace(/-/g, '')}/" target="_blank" rel="noopener">${esc(p.accn)}</a>` : ''}</li>`).join('');
  const boundNote = isNum(d.nnwc?.lo) && isNum(d.nnwc?.hi) && d.nnwc.lo !== d.nnwc.hi ? '<p class="notice notice--info">ה־NNWC מוצג כחסמים. החסם התחתון כולל רק רכיבים מתויגים וכשירים, בניכוי חסם עליון לכל התביעות הקודמות. החסם העליון מניח את המקסימום האפשרי. אף אחד מהם אינו ערך מדויק.</p>' : '';
  const sources = d.sources || {};
  return `
    <div class="qitem__top">${badge(d.status)} <span>${esc(code(d.reason))}</span></div>
    ${d.nextStep ? `<p class="notice"><b>הצעד הבא:</b> ${ltr(nextText(d.nextStep))}</p>` : ''}
    ${d.outstanding?.length ? `<div><h3>חוסם אישור</h3><div class="chips">${d.outstanding.map(o => `<span class="chip">${esc(code(o))}</span>`).join('')}</div></div>` : ''}
    <div><h3>תנאי כניסה</h3><div class="table-wrap"><table class="tbl"><thead><tr><th>תנאי</th><th>מצב</th><th>פירוט</th></tr></thead><tbody>${condRows}</tbody></table></div></div>

    <div><h3>שווי שוק של החברה (כל סוגי המניות הרגילות)</h3>
      <dl class="kv">
        <dt>שווי לבדיקה</dt><dd>${range(mc.lo, mc.hi)} · בסיס: ${esc(BASIS_HE[mc.basis] || mc.basis || '—')}</dd>
        ${mc.detail ? `<dt>מניות (SEC)</dt><dd>${int(mc.detail.shares)} נכון ל־${d8(mc.detail.sharesAsOf)} · <code>${esc(mc.detail.sharesConcept)}</code>${sources.sharesFiling ? ` · <a href="${esc(sources.sharesFiling)}" target="_blank" rel="noopener">דוח</a>` : ''}</dd>
          <dt>לפי סוג נייר</dt><dd>${mc.detail.perClass.map(u => `${sym(u.symbol)}: <span class="num">${Math.round(u.units).toLocaleString('en-US')}</span> יחידות × ${price(u.price)} = ${usd(u.cap)}`).join('<br>')}</dd>` : '<dt>מניות (SEC)</dt><dd class="muted">לא זמין, או חסר יחס ADS מאומת</dd>'}
        <dt>אגרגטורים</dt><dd>${(d.securities || []).map(s => `${sym(s.symbol)}: Yahoo ${usd(s.quote?.marketCap)} · Nasdaq ${usd(s.quote?.marketCapAlt)} · מחיר ${price(s.quote?.price)} (${esc(s.quote?.source || '—')}, ${s.quote?.time ? dt(s.quote.time, 'America/New_York') + ' ניו יורק' : 'ללא זמן'})`).join('<br>')}</dd>
        <dt>סוג נייר</dt><dd>${(d.securities || []).map(s => `${sym(s.symbol)} ${esc(TYPE_HE[s.type] || s.type)}`).join(' · ')}</dd>
      </dl></div>

    <div><h3>NNWC מתואם: הנוסחה עם הנתונים</h3>${boundNote}
      ${d.nnwc ? `<div class="formula">
        <div class="row"><span>מזומן לא מוגבל + השקעות קצרות כשירות (100%)</span>${ccy(c.cashAndShortTermInvestments?.value, cur)}</div>
        <div class="row"><span>+ 75% × לקוחות נטו כשירים (${ccy(c.receivablesAt75?.gross, cur)})</span>${ccy(c.receivablesAt75?.value, cur)}</div>
        <div class="row"><span>+ 50% × מלאי (${ccy(c.inventoryAt50?.gross, cur)})</span>${ccy(c.inventoryAt50?.value, cur)}</div>
        <div class="row"><span>− כל ההתחייבויות, שוטפות ולא שוטפות (${esc(c.liabilities?.source || '')})</span>${ccy(c.liabilities?.value != null ? -c.liabilities.value : null, cur)}</div>
        <div class="row"><span>− בכורה: ערך פירוק + פיגורים (חסם עליון)</span>${ccy(c.preferred ? -c.preferred.upper : null, cur)}</div>
        <div class="row"><span>− הון זמני (חסם עליון)</span>${ccy(c.temporaryEquity ? -c.temporaryEquity.upper : null, cur)}</div>
        <div class="row"><span>− זכויות מיעוט חיוביות + שארית הון לא מוסברת</span>${ccy(c.nonControlling ? -(c.nonControlling.value + c.nonControlling.residualDeducted) : null, cur)}</div>
        <div class="row"><span>= חסם תחתון (USD לפי שער ${isNum(fx) ? fx.toPrecision(6) : '—'})</span>${usd(d.nnwc.lo)}</div>
      </div>
      <dl class="kv" style="margin-top:8px">
        <dt>חסם עליון</dt><dd>${usd(d.nnwc.hi)} · מבוסס על ${c.upperBoundSource === 'current_assets' ? 'סך הנכסים השוטפים' : c.upperBoundSource === 'total_assets' ? 'סך הנכסים (אין נכסים שוטפים מתויגים)' : '—'}</dd>
        <dt>לא נספר</dt><dd>נכסים שוטפים אחרים ${ccy(c.excludedFromLower?.otherCurrentAssets, cur)} (הוצאות מראש, מסים, נכסים לא מסווגים). מוניטין ורכוש קבוע לא נספרים לעולם.</dd>
        <dt>מאזן</dt><dd>${d8(d.bsDate)}${sources.balanceSheetFiling ? ` · <a href="${esc(sources.balanceSheetFiling)}" target="_blank" rel="noopener">הדוח ב־EDGAR</a>` : ''} · מטבע ${esc(cur)}${d.fx?.source ? ` · שער: ${esc(d.fx.source)} ${d8(d.fx.date)}` : ''}</dd>
      </dl>` : '<p class="muted">לא חושב: חסרים נתוני SEC או שהמנפיק נפסל לפני השלב הזה.</p>'}</div>

    <div><h3>רווח שנתי מתגלגל לבעלי המניות הרגילות</h3>
      ${d.earnings ? `<dl class="kv"><dt>ערך</dt><dd>${usd(d.earnings.value)} · ${esc(d.earnings.basis)} · <code>${esc(d.earnings.concept)}</code></dd>
        <dt>תקופה</dt><dd>${d8(d.earnings.start)} עד ${d8(d.earnings.end)} · שיטה: ${esc(d.earnings.method)}</dd>
        <dt>מכפיל בציטוט (ראיה בלבד)</dt><dd>${isNum(d.evidence?.quotePE) ? `<span class="num">${d.evidence.quotePE.toFixed(2)}</span>` : '—'}${d.flags.some(f => f.startsWith('CONFLICT_QUOTE_PE')) ? ' · <b>סותר את הדוחות; הדוחות קובעים</b>' : ''}</dd></dl>
        <ul>${parts(d.earnings.parts)}</ul>` : `<p class="muted">לא זמין${isNum(d.evidence?.quotePE) ? `. מכפיל בציטוט: ${d.evidence.quotePE.toFixed(2)} (לא משמש לאישור)` : ''}.</p>`}</div>

    <div><h3>FCF = תזרים מפעילות − השקעות הוניות במזומן</h3>
      ${d.fcf ? `<dl class="kv"><dt>תזרים מפעילות</dt><dd>${usd(d.fcf.ocf)} · <code>${esc(d.fcf.ocfConcept || '—')}</code></dd>
        <dt>השקעות הוניות</dt><dd>${usd(d.fcf.capex)} · <code>${esc(d.fcf.capexConcept || 'לא מתויג')}</code></dd>
        <dt>השקעות עמומות</dt><dd>${usd(d.fcf.ambiguousCapex)} (תוכנה/בלתי מוחשיים, נוכו רק בחסם התחתון)</dd>
        <dt>FCF</dt><dd>${range(d.fcf.lo, d.fcf.hi)} מול שווי ${range(mc.lo, mc.hi)}</dd>
        <dt>תקופה</dt><dd>${d.fcf.period ? `${d8(d.fcf.period.start)} עד ${d8(d.fcf.period.end)} · ${esc(d.fcf.period.method)}` : '—'}${d.latestPeriodEnd && d.fcf.period?.end && d.fcf.period.end < d.latestPeriodEnd ? ` · <b>ישנה מהדוח האחרון (${d8(d.latestPeriodEnd)})</b>` : ''}</dd></dl>
        <ul>${parts(d.fcf.parts)}</ul>` : '<p class="muted">לא זמין.</p>'}</div>

    <div><h3>יישור תקופות</h3><dl class="kv">
      <dt>סוג מדווח</dt><dd>${d.filerType === 'foreign_private_issuer' ? 'מנפיק זר (20-F); דוחות ביניים 6-K לא נקראים אוטומטית' : d.filerType === 'domestic' ? 'מקומי (10-K/10-Q)' : '—'}</dd>
      <dt>סוף התקופה האחרונה</dt><dd>${d8(d.latestPeriodEnd)} · הגשה אחרונה ${d8(d.latestFiled)}</dd>
      <dt>מאזן / רווח / תזרים</dt><dd>${d8(d.bsDate)} / ${d8(d.earnings?.end)} / ${d8(d.fcf?.period?.end)}</dd></dl></div>

    <div><h3>דגלים</h3><div class="chips">${(d.flags || []).map(f => `<span class="chip" title="${esc(f)}">${esc(code(f))}</span>`).join('') || '<span class="muted">אין</span>'}</div></div>
    ${d.review ? `<div><h3>בדיקה ידנית</h3><p class="small">${esc(d.review.outcome)} · ${d8(d.review.reviewedAt)} · ${d.review.matchesCurrentFilings ? 'תואמת לדוחות הנוכחיים' : 'לא תואמת לדוחות הנוכחיים'}</p></div>` : ''}
    <div><h3>מקורות</h3><ul class="small">
      ${sources.edgar ? `<li><a href="${esc(sources.edgar)}" target="_blank" rel="noopener">רשימת הדוחות ב־EDGAR</a></li>` : ''}
      ${sources.companyfacts ? `<li><a href="${esc(sources.companyfacts)}" target="_blank" rel="noopener">SEC companyfacts (JSON)</a> · נמשך ${dt(d.fundamentalsRetrievedAt)}</li>` : ''}
      ${(sources.cashFlowFilings || []).map(u => `<li><a href="${esc(u)}" target="_blank" rel="noopener">דוח תזרים: ${esc(u.split('/').filter(Boolean).pop())}</a></li>`).join('')}
      ${d.evidence?.fetchError ? `<li>שגיאת משיכה: <code>${esc(d.evidence.fetchError)}</code></li>` : ''}
    </ul></div>
    <div><button class="btn" type="button" data-add-lot="${esc(row.symbol)}">רישום קנייה של ${esc(row.symbol)} במעקב הפוזיציות</button>
      <p class="muted small">רישום ידני בדפדפן הזה בלבד. אין חיבור לברוקר ואין ביצוע פקודות.</p></div>`;
}

// ---------- methodology ----------
function methodology(el) {
  el.innerHTML = `<div class="card prose"><h2 id="h-methodology">מתודולוגיה</h2>
    <p><b>זהות האסטרטגיה:</b> סינון ערך <b>מותאם אישית</b> בהשראת שיטת ה־net-net של בנג׳מין גראהם. השילוב כולו אינו נוסחה היסטורית של גראהם או של וורן באפט.
    מגראהם מגיעים רעיון הקנייה מתחת ל־⅔ מההון החוזר נטו (Security Analysis, 1934) וכלל היציאה של 50% רווח או סוף השנה הקלנדרית השנייה (ראיון ב־Medical Economics, 1976, שם צורף לשיטה אחרת).
    מכפיל מתחת ל־10, נאסד״ק בלבד, תקרת 200 מיליון $, FCF מעל שווי השוק, יציאה ב־NNWC ויציאה פונדמנטלית הם תוספות מותאמות.</p>
    <h3>תנאי כניסה: כולם חייבים לעבור</h3>
    <ol>
      <li><b>יקום:</b> מניות רגילות ו־ADS של מניות רגילות ברשימת נאסד״ק. מוחרגים ETF, קרנות סגורות, בכורה ותעודות בכורה, אופציות, זכויות, חוב, ניירות בדיקה ויחידות. מניות רגילות של SPAC לא מוחרגות אוטומטית.</li>
      <li><b>שווי שוק:</b> 0 &lt; שווי החברה ≤ 200,000,000$, כולל כל סוגי המניות הרגילות ויחס ADS נכון. לא שווי צף ולא שווי פעילות. פער של יותר מ־15% בין SEC לאגרגטור הופך את השווי לטווח של שניהם, ותנאי עובר רק אם הוא עובר בכל המקורות.</li>
      <li><b>רווח:</b> 0 &lt; מכפיל &lt; 10 לפי רווח מדווח לבעלי המניות הרגילות. מכפיל שלילי לא עובר. מכפיל חיובי בציטוט לא מציל הפסד בדוחות.</li>
      <li><b>NNWC מתואם &gt; 0</b>, כאשר NNWC = מזומן לא מוגבל והשקעות קצרות כשירות + 0.75 × לקוחות כשירים + 0.5 × מלאי − כל ההתחייבויות − תביעות בכורה (ערך פירוק ופיגורים) − זכויות מיעוט חיוביות.</li>
      <li><b>הנחה:</b> שווי ≤ ⅔ × NNWC, נבדק כ־3 × שווי ≤ 2 × NNWC. בדיוק שני שלישים עובר. אין עיגול ל־0.67.</li>
      <li><b>FCF:</b> תזרים מפעילות פחות השקעות הוניות במזומן, ל־12 החודשים האחרונים שאפשר לאמת, <b>גבוה</b> משווי השוק כולו. שוויון נכשל.</li>
      <li><b>אימות:</b> לא ידוע אינו אפס ואינו מעבר. "מאושר" דורש בדיקה ידנית שתואמת לדוחות הנוכחיים.</li>
    </ol>
    <h3>עד כמה מחמיר FCF מעל שווי השוק</h3>
    <p>זו דרישה לתשואת FCF של יותר מ־100%: תזרים חופשי של שנה אחת גבוה ממחיר החברה כולה. מניה "זולה" רגילה מציגה 10%–15%. לכן התוצאה הצפויה ברוב התקופות היא אפס מועמדים מאושרים.
    החברות שעוברות הן בעיקר כאלה שהתזרים שלהן מנופח בתנודה חד־פעמית בהון החוזר (גביית לקוחות, פיקדונות לקוחות, החזר הלוואות בחברות פיננסיות). הכלל נשאר כמו שהוא. מאזנים פיננסיים מסומנים לבדיקה ולא מוחרגים.</p>
    <h3>חסמים ולא ידוע</h3>
    <p>כשאין ערך מדויק, הסורק מחשב חסם תחתון (רק רכיבים מתויגים וכשירים, בניכוי המקסימום של כל תביעה) וחסם עליון (נכסים שוטפים בניכוי ההפחתות, בלי תביעות לא ידועות).
    חסם עליון יכול להוכיח כישלון בלבד. חסם תחתון יכול להוכיח את תנאי הנכסים אם כל התביעות הקודמות כוסו. בכל מקרה אחר המצב הוא "לא ידוע".
    במסך AND, כישלון מאומת אחד פוסל את המניה גם אם תנאי אחר לא ידוע.</p>
    <h3>תזרים ל־12 חודשים</h3>
    <p>שנתי + מתחילת השנה − התקופה המקבילה אשתקד, או ארבעה רבעונים רצופים. תקופות חופפות מתחילת השנה לא מסוכמות, רבעון בודד לא מוכפל, ושנה ישנה לא נקראת "TTM עדכני". תאריך סוף התקופה מוצג תמיד.
    אם יש מאזן או דוח רווח חדשים יותר בלי תזרים מתאים, זה מסומן והמניה לא תאושר.</p>
    <h3>כללי יציאה לפוזיציות רשומות</h3>
    <ol>
      <li>המחיר מגיע ל־150% ממחיר הקנייה הרשום (רווח מחיר של 50% לפני מס ועמלות).</li>
      <li>המחיר מגיע ל־NNWC המתואם המאומת האחרון למניה (או ל־ADS), גם לפני יעד ה־50%.</li>
      <li>סוף השנה הקלנדרית השנייה <b>אחרי</b> שנת הקנייה, ברווח או בהפסד. קנייה בכל מועד ב־2026 ← 31.12.2028, ובפועל יום המסחר האחרון שלפניו (29.12.2028). זו אינה תקופה של 24 חודשים.</li>
      <li>דוח מאומת חדש מראה רווח שנתי ≤ 0 או FCF שנתי ≤ 0 (כלל מותאם).</li>
    </ol>
    <p class="notice"><b>אין סטופ לוס באחוזים בגרסה הזו.</b> אין יציאה אוטומטית בירידה של 10%, 15% או 20%. זו אינה אסטרטגיה בסיכון נמוך: מניה יכולה לרדת עד אפס לפני שאחד מכללי היציאה מופעל.</p>
    <p>התקרה של 200 מיליון $ היא תנאי כניסה בלבד. עלייה מעליה, ירידת ה־FCF מתחת לשווי עולה או מכפיל מעל 10 אינם יציאה בפני עצמם. נתונים חסרים או ישנים מייצרים התראת בדיקה, לא יעד מומצא ולא פקודה.</p>
    <h3>מגבלות נתונים</h3>
    <ul>
      <li>שווי שוק מאגרגטור (Yahoo, Nasdaq.com) יכול לפסול רק עם מרווח 25% (מעל 250 מיליון $ בכל המקורות), ולעולם לא לאשר. פסילות כאלה מסומנות "אגרגטור".</li>
      <li>מנפיקים זרים: דוחות 6-K אינם XBRL, ולכן לכל היותר "זמני".</li>
      <li>יחס ADS אינו קיים ב־XBRL. בלי רשומה מאומתת ב־<code>config/ads-ratios.json</code>, שווי ה־ADS אינו ראשי.</li>
      <li>מזומן מוגבל, חייבים מצד קשור, נזילות ניירות ערך ואירועים אחרי תאריך המאזן דורשים קריאה של הביאורים, ולכן בדיקה ידנית.</li>
      <li>אין כאן בדיקת עבר. כל טענת ביצועים תדרוש מבחן נקודת־זמן עם מניות שנמחקו, זמינות נתונים, עלויות עסקה והטיית הסתכלות קדימה.</li>
    </ul>
    <p class="small">המסמכים המלאים: <a href="https://github.com/${REPO.owner}/${REPO.repo}/blob/main/net-net/docs/METHODOLOGY.md" target="_blank" rel="noopener">METHODOLOGY.md</a> ·
      <a href="https://github.com/${REPO.owner}/${REPO.repo}/blob/main/net-net/docs/VALIDATION.md" target="_blank" rel="noopener">VALIDATION.md</a></p></div>`;
}

// ---------- history ----------
async function history(el) {
  el.innerHTML = '<div class="card"><h2 id="h-history">היסטוריית סריקות</h2><p class="muted">טוען…</p></div>';
  if (!S.base) { el.innerHTML = '<div class="card"><h2 id="h-history">היסטוריית סריקות</h2><p>אין מקור נתונים.</p></div>'; return; }
  try { S.history ??= await fetchJSON(S.base.url + 'history.json'); } catch (e) { el.innerHTML = `<div class="card"><h2 id="h-history">היסטוריית סריקות</h2><p class="notice">לא נטען: ${esc(e.message)}</p></div>`; return; }
  const runs = [...(S.history.runs || [])].reverse();
  const st = S.status || {};
  const lastTrans = runs.find(r => r.ok && r.transitions?.length);
  el.innerHTML = `<div class="card"><h2 id="h-history">היסטוריית סריקות</h2>
    <dl class="kv"><dt>הצלחה אחרונה</dt><dd>${st.lastSuccess ? `${dt(st.lastSuccess.at)} · ${esc(st.lastSuccess.snapshotId)} · גיל ${age(st.lastSuccess.at)}` : '—'}</dd>
      <dt>ניסיון אחרון</dt><dd>${st.lastAttempt ? `${dt(st.lastAttempt.at)} · ${st.lastAttempt.ok === false ? `<b>נכשל</b>: <code>${esc(st.lastAttempt.error)}</code>` : st.lastAttempt.skipped ? `דולג: ${esc(st.lastAttempt.skipped)}` : 'הצליח'}` : '—'}</dd></dl>
    <div class="table-wrap" style="margin-top:12px"><table class="tbl"><thead><tr><th>זמן (ישראל)</th><th>תוצאה</th><th>מצב</th><th class="num">ניירות</th><th class="num">מאושרים</th><th class="num">זמניים</th><th class="num">לא מוכרעים</th><th class="num">מעברי סטטוס</th></tr></thead><tbody>
      ${runs.slice(0, 200).map(r => `<tr><td>${dt(r.at)}</td><td>${r.ok ? '✓ פורסם' : `✕ <span class="small">${esc(r.error || '')}</span>`}</td><td>${esc(r.mode || '')}</td>
        <td class="num">${int(r.counts?.includedSecurities)}</td><td class="num">${int(r.counts?.issuersStatus?.CONFIRMED ?? (r.counts ? 0 : null))}</td>
        <td class="num">${int(r.counts?.issuersStatus?.PROVISIONAL ?? (r.counts ? 0 : null))}</td><td class="num">${int(r.counts?.issuersStatus?.UNRESOLVED ?? (r.counts ? 0 : null))}</td>
        <td class="num">${r.ok ? int(r.transitions?.length || 0) : '—'}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">אין ריצות.</td></tr>'}
    </tbody></table></div></div>
    <div class="card"><h2>מעברי סטטוס בריצה האחרונה שהיו בה שינויים</h2>
      ${lastTrans ? `<p class="muted small">${dt(lastTrans.at)} · ${esc(lastTrans.snapshotId)}</p><div class="table-wrap"><table class="tbl"><thead><tr><th>סימול</th><th>מ־</th><th>ל־</th></tr></thead><tbody>
        ${lastTrans.transitions.filter(t => t.from !== null).slice(0, 500).map(t => `<tr data-open="${esc(t.symbol)}" tabindex="0"><td>${sym(t.symbol)}</td><td>${t.from ? badge(t.from) : 'חדש'}</td><td>${t.to ? badge(t.to) : 'יצא מהמדריך'}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">הריצה הראשונה: אין מעברים להשוואה.</td></tr>'}
      </tbody></table></div>` : '<p class="muted">אין עדיין שתי תמונות מצב להשוואה.</p>'}
      <p class="muted small">אין כאן ביצועי השקעה. ההיסטוריה מתעדת רק ריצות ושינויי סיווג.</p></div>`;
  bindOpen(el);
}

let pendingSymbol = null;
window.addEventListener('netnet:add-lot', e => { pendingSymbol = e.detail; if (current === 'positions') positions($('#view-positions')); });
function positions(el) { renderPositions(el, { S, getDetails, esc, price, usd, d8, dt, sym, pendingSymbol }); pendingSymbol = null; }

// ---------- boot ----------
$('#reload').addEventListener('click', () => load());
$('#theme').addEventListener('click', () => {
  const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  const next = cur === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next; try { localStorage.setItem('netnet.theme', next); } catch {}
});
$('#detail-close').addEventListener('click', () => $('#detail').close());
$('#detail').addEventListener('close', () => { if (location.hash.startsWith('#s/')) history_back(); });
function history_back() { const v = current || 'universe'; window.history.replaceState(null, '', `#${v}`); }
window.addEventListener('hashchange', route);
load();
