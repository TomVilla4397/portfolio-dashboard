import { loadState, saveState, fetchAll, evaluate, budget, applyAlerts, normalize, persistDiscoveries, recordTrade, r2, todayISO, IN_EXTENSION, isEmpty } from './core.js';

window.__dashReady = true;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (d = 2) => new Intl.NumberFormat('he-IL', { minimumFractionDigits: d, maximumFractionDigits: d });
const iso = s => `⁦${s}⁩`; // בידוד כיווניות למספרים
const bad = v => v == null || isNaN(v);
const px = v => bad(v) ? '—' : iso(nf(2).format(v));
const int = v => bad(v) ? '—' : iso(nf(0).format(v));
const ILS = { format: v => `${v < 0 ? '-' : ''}${nf(0).format(Math.abs(v))} ₪` }; // סימן צמוד למספר, ₪ אחריו
const ils = v => bad(v) ? '—' : iso(ILS.format(v));
const sils = v => bad(v) ? '—' : iso((v > 0 ? '+' : '') + ILS.format(v));
const pct = (v, d = 1) => bad(v) ? '—' : iso(`${nf(d).format(v)}%`);
const spct = (v, d = 1) => bad(v) ? '—' : iso(`${v > 0 ? '+' : ''}${nf(d).format(v)}%`);
const dmy = d => d ? iso(d.split('-').reverse().join('.')) : '—';
const f2 = v => Number(v).toFixed(2);
const LEVEL = { danger: 'danger', warn: 'warn', success: 'success', info: 'info', ok: 'ok', muted: 'ok' };
const RANK = { danger: 0, success: 1, warn: 2, info: 3, muted: 4, ok: 4 };
const badges = flags => `<div class="badges">${flags.map(f => `<span class="badge badge--${LEVEL[f.level]}">${esc(f.text)}</span>`).join('')}</div>`;

/* ---------- אייקונים (קו 1.8, בסגנון lucide) ---------- */
const IC = {
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  down: '<path d="M3 6l7 7 4-4 7 7"/><path d="M21 10v6h-6"/>',
  pie: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>',
  redo: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2"/>',
  grid: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-7"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2.5"/><path d="M3 10h18M16 15h2"/>',
  book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  swap: '<path d="M7 4L3 8l4 4"/><path d="M3 8h14M17 20l4-4-4-4"/><path d="M21 16H7"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  dl: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17"/>',
  ul: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'
};
const svg = k => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[k] || IC.info}</svg>`;

let state, data, ev, tickets = [], busy = false, settled = false;

/* ---------- הודעות ---------- */
function toast(msg, kind = 'ok') {
  const box = $('#toasts');
  const t = document.createElement('div');
  t.className = `toast ${kind === 'err' ? 'toast--err' : ''}`;
  t.innerHTML = `${svg(kind === 'err' ? 'alert' : 'check')}<span>${esc(msg)}</span>`;
  box.append(t);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => { t.classList.add('is-out'); setTimeout(() => t.remove(), 320); }, 3600);
}

async function copyText(text, btn) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  if (btn) { btn.classList.add('is-done'); setTimeout(() => btn.classList.remove('is-done'), 1400); }
  toast(text.includes('\n') ? `הועתקו ${text.split('\n').length} שורות` : `הועתק: ${text}`);
}

/* ---------- גיליונות ---------- */
const SHEETS = ['overview', 'orders', 'positions', 'glide', 'money', 'funds', 'journal', 'settings'];
const SHEET_NAMES = { overview: 'סקירה', orders: 'פקודות לברוקר', positions: 'מניות', glide: 'תוכנית ירידה', money: 'כסף פנוי ו־VIX', funds: 'מדדים וקרנות', journal: 'יומן עסקאות', settings: 'הגדרות וגיבוי' };
const SHEET_ICONS = { overview: 'grid', orders: 'list', positions: 'chart', glide: 'down', money: 'wallet', funds: 'pie', journal: 'book', settings: 'gear' };
let sheet = 'overview';
function go(id, sym = null, { focusTab = false } = {}) {
  if (!SHEETS.includes(id)) id = 'overview';
  const changed = id !== sheet;
  sheet = id;
  for (const s of $$('.sheet')) s.hidden = s.dataset.sheet !== id;
  for (const t of $$('[role="tab"]')) {
    const on = t.dataset.go === id;
    t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1;
    if (on) { t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); if (focusTab) t.focus(); }
  }
  history.replaceState(null, '', '#/' + id);
  if (sym) requestAnimationFrame(() => highlight(id, sym));
  else if (changed) window.scrollTo({ top: 0 });
}
function highlight(id, sym) {
  const el = id === 'orders' ? $(`#tk-${CSS.escape(sym)}`) || $(`#orders tr[data-sym="${CSS.escape(sym)}"]`) : $(`#positions tr[data-sym="${CSS.escape(sym)}"], #sold tr[data-sym="${CSS.escape(sym)}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  el.classList.remove('is-flash'); void el.offsetWidth; el.classList.add('is-flash');
  setTimeout(() => el.classList.remove('is-flash'), 1800);
}
const fromHash = () => (location.hash.match(/^#\/(\w+)/) || [])[1];

/* ---------- רענון ---------- */
async function refresh({ fetch = true, forceSlow = false } = {}) {
  if (busy) return;
  busy = true; $('#refresh').setAttribute('aria-busy', 'true'); $('#refresh span').textContent = 'מרענן…';
  try {
    state = await loadState();
    const empty = isEmpty(state);
    document.body.classList.toggle('is-empty', empty);
    $('#onboard').hidden = !empty;
    if (empty) { $('#updated').textContent = 'אין תיק טעון בדפדפן הזה'; return; }
    if (fetch || !data) data = await fetchAll(state, { forceSlow });
    ev = evaluate(state, data);
    if (persistDiscoveries(state, ev)) { await saveState(state); ev = evaluate(state, data); }
    render();
    applyAlerts(ev).catch(() => {});
  } catch (e) {
    console.error(e);
    $('#updated').innerHTML = `<span class="err">שגיאה: ${esc(e.message)}</span>`;
  } finally {
    busy = false; document.body.classList.remove('is-loading');
    $('#refresh').removeAttribute('aria-busy'); $('#refresh span').textContent = 'רענון';
  }
}

/* ---------- רינדור ---------- */
function render() {
  const errs = Object.values(data).filter(d => d && d.error);
  const stale = Object.values(data).filter(d => d && d.staleFrom);
  if (stale.length) errs.push({ sym: `${stale.length} סימולים מציגים נתון שמור מ־${new Date(Math.min(...stale.map(d => d.staleFrom))).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}` });
  const t = new Date(ev.fetchedAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
  const ms = data.SPY?.marketState;
  const msLabel = { regular: 'מסחר פתוח', pre: 'טרום מסחר', post: 'אחרי המסחר', closed: 'השוק סגור' }[ms] || '';
  $('#market').textContent = msLabel; $('#market').dataset.state = ms || '';
  const priceTime = data.SPY?.time ? new Date(data.SPY.time * 1000).toLocaleString('he-IL', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  $('#updated').innerHTML = `${data._static ? 'נתונים מהענן מ־' : 'עודכן '}${t} · מחיר אחרון ${esc(priceTime)} · דולר ${ev.fx ? iso(nf(3).format(ev.fx)) : '—'} ₪` +
    (errs.length ? ` · <span class="err">חסרים: ${errs.map(e => esc(e.sym)).join(', ')}</span>` : '') +
    (ev.slowErrors.length ? ` · <span title="${esc(ev.slowErrors.join(' | '))}">נתוני דוחות/P/E חלקיים</span>` : '');
  tickets = buildTickets();
  renderHero(); renderAlerts(); renderKpis(); renderNextOrders(); renderTiles();
  renderTickets(); renderOrders(); renderPositions(); renderSold(); renderGlide();
  renderVix(); renderDiv(); renderFunds(); renderJournal(); renderSettings(); renderCounts();
  if (!settled) setTimeout(() => { settled = true; document.body.classList.add('settled'); }, 1200);
}

function setCount(id, n, level = '') {
  const el = $(`#cnt-${id}`); if (!el) return;
  el.hidden = !n; el.textContent = n || ''; el.dataset.level = level;
}
function renderCounts() {
  const act = tickets.filter(t => t.level !== 'muted');
  const worst = act.reduce((w, t) => RANK[t.level] < RANK[w] ? t.level : w, 'muted');
  setCount('orders', act.length, worst === 'danger' ? 'danger' : worst === 'success' ? 'success' : 'warn');
  const dangerAlerts = ev.alerts.filter(a => a.level === 'danger').length;
  setCount('overview', dangerAlerts, 'danger');
  setCount('positions', ev.rows.filter(r => r.qty > 0 && r.flags.some(f => f.level === 'danger')).length, 'danger');
  setCount('glide', ev.glide.items.length, 'warn');
  setCount('funds', ev.fundRows.filter(f => f.verdict === 'exit').length, 'danger');
}

/* ---------- סקירה ---------- */
function countUp(el, to, fmt) {
  const from = Number(el.dataset.v);
  el.dataset.v = to;
  if (bad(to) || bad(from) || from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.innerHTML = fmt(to); return; }
  const t0 = performance.now(), dur = 700;
  const step = now => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.innerHTML = fmt(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function renderHero() {
  const pvEl = $('#pv');
  if (pvEl.dataset.v == null && !bad(ev.pvILS)) pvEl.dataset.v = ev.pvILS * 0.985;
  countUp(pvEl, ev.pvILS, ils);
  let day = 0;
  if (ev.fx) {
    for (const r of ev.rows) if (r.qty > 0 && r.price && r.prev) day += r.qty * (r.price - r.prev) * ev.fx;
    for (const e of ev.etfRows) if (e.price && e.d?.prev) day += e.qty * (e.price - e.d.prev) * ev.fx;
  }
  const base = ev.pvILS - day;
  $('#pv-delta').innerHTML = ev.pvILS ? `<span class="delta ${day >= 0 ? 'up' : 'down'}">${sils(day)} · ${spct(base ? day / base * 100 : 0, 2)}</span><span class="muted">היום, מניות ומדדי ליבה</span>` : '';
  const held = ev.rows.filter(r => r.qty > 0).length;
  $('#pv-meta').innerHTML = `${int(held)} מניות · ${int(ev.etfRows.length + ev.fundRows.length)} מדדים וקרנות · דולר ${ev.fx ? iso(nf(3).format(ev.fx)) : '—'} ₪`;

  const etfILS = ev.etfRows.reduce((a, e) => a + (e.valueILS || 0), 0);
  const fundILS = ev.fundRows.reduce((a, f) => a + (f.value || 0), 0);
  const parts = [
    { k: 's1', label: 'מניות בודדות', v: ev.sleeveILS || 0 },
    { k: 's2', label: 'מדדי ליבה (ETF)', v: etfILS },
    { k: 's3', label: 'קרנות ומדדים בישראל', v: fundILS },
    { k: 's4', label: 'מזומן', v: ev.cashILS || 0 }
  ];
  const total = parts.reduce((a, p) => a + p.v, 0);
  if (!total) { $('#alloc').innerHTML = ''; return; }
  const share = p => p.v / total * 100;
  $('#alloc').innerHTML = `<div class="alloc__head"><span class="eyebrow">הרכב התיק</span><span class="muted small">מניות בודדות ${pct(ev.sleevePct)} · יעד החודש ${pct(ev.glide.target)}</span></div>
    <div class="alloc__bar" role="img" aria-label="${esc(parts.map(p => `${p.label} ${nf(1).format(share(p))}%`).join(', '))}">
      ${parts.filter(p => p.v > 0).map((p, i) => `<span class="alloc__seg" data-k="${p.k}" title="${esc(p.label)}: ${esc(ILS.format(p.v))} (${nf(1).format(share(p))}%)"
        style="flex:${p.v} 1 0;background:var(--${p.k});animation-delay:${i * 70}ms">${share(p) >= 8 ? iso(nf(0).format(share(p)) + '%') : ''}</span>`).join('')}
    </div>
    <ul class="alloc__legend">${parts.map(p => `<li><i style="background:var(--${p.k})"></i><span class="lbl">${p.label}</span><span class="val">${ils(p.v)}<small>${pct(share(p))}</small></span></li>`).join('')}</ul>`;
}

const alertIcon = a => /^(stop|exitchk|thesis):/.test(a.key) ? 'alert' : a.key.startsWith('raise:') ? 'up' : /^(t1|t2|near):/.test(a.key) ? 'target'
  : a.key === 'glide' ? 'down' : a.key.startsWith('fund:') ? 'pie' : a.key.startsWith('gap:') ? 'cal' : a.key.startsWith('risk:') ? 'shield' : a.key.startsWith('re:') ? 'redo' : 'info';
function renderAlerts() {
  const ul = $('#alerts');
  $('#alerts-count').textContent = ev.alerts.length ? `${ev.alerts.length} פריטים` : '';
  if (!ev.alerts.length) { ul.innerHTML = `<li class="empty-state"><span class="alert__icon">${svg('check')}</span><b>אין פעולה נדרשת</b><span class="small">כל המניות בתוך הכללים.</span></li>`; return; }
  ul.innerHTML = ev.alerts.map((a, i) => {
    let btn = '';
    const r = a.sym && ev.rows.find(x => x.sym === a.sym);
    if (a.key.startsWith('raise:')) btn = `<button class="btn btn--sm btn--warn" data-act="accept" data-sym="${esc(a.sym)}" type="button">${svg('check')}עדכנתי ל־${esc(r.suggested)}</button>`;
    else if (/^(stop|t1|t2|thesis|exitchk|gap):/.test(a.key)) btn = `<button class="btn btn--sm" data-go="orders" data-sym="${esc(a.sym)}" type="button">לפקודה</button>`;
    else if (a.key === 'glide') btn = `<button class="btn btn--sm btn--ghost" data-go="glide" type="button">לתוכנית</button>`;
    else if (a.key.startsWith('fund:')) btn = `<button class="btn btn--sm btn--ghost" data-go="funds" type="button">לקרנות</button>`;
    else if (a.sym) btn = `<button class="btn btn--sm btn--ghost" data-go="positions" data-sym="${esc(a.sym)}" type="button">למניה</button>`;
    return `<li class="alert alert--${a.level}" style="--i:${i}"><span class="alert__icon">${svg(alertIcon(a))}</span>
      <div><div class="alert__title">${esc(a.title)}</div><div class="alert__text">${esc(a.text)}</div></div>${btn}</li>`;
  }).join('');
}

function kpi({ label, value, sub = '', level = '', meter = null, mark = null }, i = 0) {
  const clamp = v => Math.min(100, Math.max(0, v));
  const m = meter == null || isNaN(meter) ? '' : `<div class="meter" aria-hidden="true"><span style="width:${clamp(meter)}%"></span>${mark != null ? `<i style="left:${clamp(mark)}%"></i>` : ''}</div>`;
  return `<div class="kpi ${level ? 'kpi--' + level : ''}" style="--i:${i}"><span class="kpi__label">${label}</span><span class="kpi__value">${value}</span>${m}<span class="kpi__sub">${sub}</span></div>`;
}
function renderKpis() {
  const S = state.settings, g = ev.glide, b = ev.bench, v = ev.vix;
  const lv = (val, cap) => val == null ? '' : val > cap ? 'danger' : val > cap * 0.85 ? 'warn' : 'ok';
  $('#kpis').innerHTML = [
    kpi({ label: 'מניות בודדות מהתיק', value: pct(ev.sleevePct), level: lv(ev.sleevePct, g.target), meter: ev.sleevePct / 35 * 100, mark: g.target / 35 * 100,
      sub: `יעד החודש ${pct(g.target)} · ${S.sleeveCap}% עד ${dmy(S.glideEnd)}` }),
    kpi({ label: 'סיכון מתוכנן, כל המניות', value: pct(ev.riskPct, 2), level: lv(ev.riskPct, S.riskCapTotal), meter: ev.riskPct / (S.riskCapTotal * 1.5) * 100, mark: 100 / 1.5, sub: `תקרה ${S.riskCapTotal}% · $${int(ev.riskUSD)}` }),
    kpi({ label: 'סיכון טכנולוגיה וצמיחה', value: pct(ev.techRiskPct, 2), level: lv(ev.techRiskPct, S.riskCapTech), meter: ev.techRiskPct / (S.riskCapTech * 1.5) * 100, mark: 100 / 1.5, sub: `תקרה ${S.riskCapTech}%` }),
    kpi({ label: 'VIX (סגירה)', value: v.close != null ? iso(nf(2).format(v.close)) : '—', level: v.stale || v.mult === 0 ? 'danger' : 'ok', sub: esc(v.label) }),
    kpi({ label: `מניות מול S&P 500 מאז ${dmy(S.baselineDate)}`, value: b ? spct(b.excess * 100) : '—', level: b ? (b.excess >= 0 ? 'ok' : b.excess * 100 < -S.killLagPct ? 'danger' : 'warn') : '',
      sub: b ? `מניות ${spct(b.sleeve * 100)} · SPY ${spct(b.spy * 100)} · בדיקה ${dmy(S.reviewDate)}` : '' }),
    kpi({ label: 'רווח ממומש השנה', value: sils(ev.journal.ytdRealized), sub: `מס משוער ${ils(ev.journal.ytdTax)}` }),
    kpi({ label: 'נכסים אמריקאיים (מס עיזבון)', value: iso('$' + nf(0).format(ev.usUSD)), level: ev.usUSD > S.usEstateLimit ? 'warn' : 'ok', meter: ev.usUSD / (S.usEstateLimit * 3) * 100, mark: 100 / 3, sub: `סף לתושב חוץ $${int(S.usEstateLimit)} · לבדוק עם יועץ מס` })
  ].map((h, i) => h.replace('style="--i:0"', `style="--i:${i}"`)).join('');
}

/* ---------- פקודות לברוקר ---------- */
// כל מה שצריך להזין בברוקר עכשיו, לפי סדר דחיפות. הלוגיקה זהה להתראות של core.js; כאן היא מתורגמת לשלבי פקודה.
function buildTickets() {
  const out = [], S = state.settings, seen = new Set();
  const stopNow = r => ({ verb: 'cancel', label: 'ביטול', body: `Stop MKT · ${int(r.qty)} מניות · ${px(r.stop)}`, short: 'ביטול הסטופ', copy: `${r.sym} CANCEL STOP MKT ${r.qty} @ ${f2(r.stop)}` });
  const sell = (r, q) => ({ verb: 'sell', label: 'מכירה', body: `${int(q)} מניות · MKT${q === r.qty ? ' <small>כל הכמות</small>' : ''}`, short: `מכירת ${q}`, copy: `${r.sym} SELL ${q} MKT` });
  const place = (r, q, p) => ({ verb: 'place', label: 'הצבה', body: `Stop MKT · ${int(q)} מניות · ${px(p)} <small>GTC</small>`, short: `סטופ ${f2(p)} על ${q}`, copy: `${r.sym} SELL ${q} STOP MKT @ ${f2(p)} GTC` });
  const modify = (r, a, b) => ({ verb: 'modify', label: 'שינוי', body: `Stop MKT · ${int(r.qty)} מניות · <span class="from">${px(a)}</span><span class="arrow">←</span>${px(b)} <small>GTC</small>`, short: `סטופ ${f2(a)} ← ${f2(b)}`, copy: `${r.sym} MODIFY STOP MKT ${r.qty}: ${f2(a)} -> ${f2(b)} GTC` });
  for (const r of ev.rows) {
    if (!(r.qty > 0) || r.error) continue;
    const half = Math.floor(r.qty / 2), keep = Math.max(r.stop, r.suggested ?? r.stop);
    const exitChk = r.trailActive && r.calcStop != null && r.calcStop >= r.price;
    let t = null;
    if (r.stopHit || r.thesisBroken || exitChk) {
      t = { level: 'danger', tag: r.stopHit ? 'הסטופ הופעל' : r.thesisBroken ? 'התזה נפגעה' : 'בדיקת יציאה',
        why: r.stopHit ? `המחיר ${px(r.price)} מתחת לסטופ ${px(r.stop)}. אם ה־Stop MKT כבר בוצע בברוקר, רק רושמים את המכירה.`
          : r.thesisBroken ? 'יציאה לפי טריגר 4, בלי לחכות לסטופ.' : `הסטופ המחושב ${px(r.calcStop)} גבוה מהמחיר. בודקים יציאה, לא מזינים פקודה באופן עיוור.`,
        steps: [stopNow(r), sell(r, r.qty)], act: { kind: 'trade', qty: r.qty } };
    } else if (r.firstLeg && r.price >= r.t1) {
      t = { level: 'success', tag: 'יעד 1 הושג', why: `מממשים חצי. היתרה ממשיכה עם סטופ נגרר מהיום ויעד ${px(r.t2)}.`,
        steps: [stopNow(r), sell(r, half), place(r, r.qty - half, r.restStop)], act: { kind: 'trade', qty: half } };
    } else if ((!r.firstLeg && r.plan === 'split' && r.price >= r.t2) || (r.plan === 'single' && r.price >= r.t1)) {
      t = { level: 'success', tag: r.plan === 'single' ? 'היעד הושג' : 'יעד 2 הושג', why: r.plan === 'single' ? `פוזיציה קטנה מ־$${int(S.splitMinUSD)}: יציאה מלאה ביעד.` : 'מוכרים את היתרה.',
        steps: [stopNow(r), sell(r, r.qty)], act: { kind: 'trade', qty: r.qty } };
    } else if (r.trimGap > 0) {
      const rest = r.qty - r.trimGap;
      t = { level: 'warn', tag: `צמצום לפני דוח ${dmy(r.earn)}`, why: `סיכון פער ${pct(r.gapRiskPct, 2)} מהתיק, מעל ${S.gapRiskCap}%. אין קנייה ביומיים שלפני הדוח.`,
        steps: [stopNow(r), sell(r, r.trimGap), ...(rest > 0 ? [place(r, rest, keep)] : [])], act: { kind: 'trade', qty: r.trimGap } };
    } else if (r.suggested > r.stop) {
      const big = r.raiseBy >= r.price * S.raiseMinPct / 100;
      t = { level: big ? 'warn' : 'muted', tag: big ? 'העלאת סטופ' : 'העלאה קטנה, לא חובה', why: `שיא סגירה ${px(r.highClose)} פחות 2×ATR (${px(r.atr)}). מעדכנים את ה־Stop MKT הקיים.`,
        steps: [modify(r, r.stop, r.suggested)], act: { kind: 'accept' } };
    }
    if (t) { out.push({ sym: r.sym, price: r.price, ...t }); seen.add(r.sym); }
  }
  for (const i of ev.glide.items) {
    if (seen.has(i.sym)) continue;
    const r = ev.rows.find(x => x.sym === i.sym); if (!r) continue;
    const rest = r.qty - i.qty;
    out.push({ sym: i.sym, price: r.price, level: i.mandatory ? 'warn' : 'info', tag: i.mandatory ? 'תוכנית ירידה: חובה' : 'תוכנית ירידה',
      why: `${esc(i.reason)}. סכום ${ils(i.ils)} · מס משוער ${ils(Math.max(0, i.taxILS))}.`,
      steps: [stopNow(r), sell(r, i.qty), ...(rest > 0 ? [place(r, rest, Math.max(r.stop, r.suggested ?? r.stop))] : [])], act: { kind: 'trade', qty: i.qty } });
  }
  return out.sort((a, b) => RANK[a.level] - RANK[b.level]);
}
const ticketCopy = t => t.steps.map(s => s.copy).join('\n');
function actBtn(t) {
  if (t.act.kind === 'accept') return `<button class="btn btn--sm btn--ok" data-act="accept" data-sym="${esc(t.sym)}" type="button">${svg('check')}עדכנתי בברוקר</button>`;
  return `<button class="btn btn--sm btn--ok" data-act="trade" data-sym="${esc(t.sym)}" data-qty="${t.act.qty}" type="button">${svg('check')}בוצע: רישום מכירה</button>`;
}
function renderTickets() {
  const box = $('#tickets');
  $('#copy-all').hidden = !tickets.length;
  const n = l => tickets.filter(t => t.level === l).length;
  const held = ev.rows.filter(r => r.qty > 0 && !r.error).length;
  $('#orders-stats').innerHTML = [
    ['danger', n('danger'), 'יציאות דחופות'], ['success', n('success'), 'מימוש ביעד'], ['warn', n('warn') + n('info'), 'עדכונים ומכירות'], ['', held, 'פקודות עומדות']
  ].map(([l, v, s]) => `<div class="stat ${l ? 'stat--' + l : ''}"><b>${int(v)}</b><span>${s}</span></div>`).join('');
  if (!tickets.length) { box.innerHTML = `<div class="empty-state"><span class="alert__icon">${svg('check')}</span><b>אין פקודה חדשה להזין</b><span class="small">הפקודות העומדות בברוקר תואמות את הכללים.</span></div>`; return; }
  box.innerHTML = tickets.map((t, i) => `<article class="ticket ticket--${t.level}" id="tk-${esc(t.sym)}" style="--i:${i}">
    <div class="ticket__head"><span class="ticket__sym">${esc(t.sym)}</span><span class="ticket__price">${px(t.price)}</span><span class="badge badge--${LEVEL[t.level]}">${esc(t.tag)}</span></div>
    <p class="ticket__why">${t.why}</p>
    <ol class="steps">${t.steps.map(s => `<li class="step"><span class="verb verb--${s.verb}">${s.label}</span><span class="step__body">${s.body}</span>
      <button class="copy" type="button" data-copy="${esc(s.copy)}" aria-label="העתקת השלב" title="${esc(s.copy)}">${svg('copy')}</button></li>`).join('')}</ol>
    <div class="ticket__foot">${actBtn(t)}${t.steps.length > 1 ? `<button class="btn btn--sm btn--ghost" type="button" data-copy="${esc(ticketCopy(t))}">${svg('copy')}העתקת השלבים</button>` : ''}</div>
  </article>`).join('');
}
function renderNextOrders() {
  const box = $('#next-orders');
  const top = tickets.filter(t => t.level !== 'muted').slice(0, 5);
  if (!top.length) { box.innerHTML = `<div class="empty-state"><span class="alert__icon">${svg('check')}</span><b>אין מה להזין בברוקר</b><span class="small">כל ה־Stop MKT מעודכנים.</span></div>`; return; }
  const more = tickets.filter(t => t.level !== 'muted').length - top.length;
  box.innerHTML = `<div class="tickets tickets--compact">${top.map((t, i) => `<article class="ticket ticket--compact ticket--${t.level}" data-go="orders" data-sym="${esc(t.sym)}" tabindex="0" role="link" style="--i:${i}">
      <span class="ticket__sym">${esc(t.sym)}</span>
      <span class="ticket__line">${esc(t.tag)}<br><span>${esc(t.steps.map(s => s.short).join(' · '))}</span></span>
      <span class="badge badge--${LEVEL[t.level]}">${t.steps.length} ${t.steps.length === 1 ? 'שלב' : 'שלבים'}</span></article>`).join('')}</div>` +
    (more > 0 ? `<p class="muted small" style="margin-top:12px">ועוד ${more} בגיליון הפקודות.</p>` : '');
}
function renderOrders() {
  const cell = o => o ? `<td class="num">${px(o.trigger)}</td><td class="num">${int(o.qty)}</td>` : '<td class="num muted">—</td><td></td>';
  $('#orders tbody').innerHTML = ev.rows.filter(r => r.qty > 0 && r.orders).map(r => {
    const st = r.orders[0], t1 = r.orders.find(o => o.kind === 'tp1'), t2 = r.orders.find(o => o.kind === 'tp2');
    const plan = r.plan === 'split' ? (r.firstLeg ? `ביעד 1: מכור ${t1.qty} והצב Stop MKT על ${t2.qty}` : 'נותרה היתרה: מכירה ביעד 2') : 'ביעד 1: מכור הכול';
    return `<tr data-sym="${esc(r.sym)}"><td><span class="sym">${esc(r.sym)}</span></td>
      <td class="num">${px(r.stop)}</td><td class="num">${int(r.qty)}</td>
      <td class="num">${st.pending ? `<span class="new-stop">${px(st.trigger)}</span>` : '<span class="muted">ללא שינוי</span>'}</td>
      ${cell(t1)}${cell(t2)}<td class="small">${plan}</td></tr>`;
  }).join('');
}

/* ---------- אריחים ---------- */
const rank = r => r.flags.some(f => f.level === 'danger') ? 0 : r.raiseBy > 0 ? 1 : r.flags.some(f => f.level === 'success') ? 2 : 3;
const sortRows = rows => rows.sort((a, b) => rank(a) - rank(b) || (a.distStop ?? 99) - (b.distStop ?? 99));
function renderTiles() {
  const rows = sortRows(ev.rows.filter(r => r.qty > 0 && !r.error));
  $('#tiles').innerHTML = rows.map((r, i) => {
    const danger = r.flags.some(f => f.level === 'danger');
    const nt = r.nextTarget, toT = nt ? (nt.trigger - r.price) / r.price * 100 : null;
    const f = [...r.flags].sort((a, b) => (RANK[a.level] ?? 5) - (RANK[b.level] ?? 5))[0];
    return `<article class="tile ${danger ? 'tile--danger' : ''}" data-go="positions" data-sym="${esc(r.sym)}" tabindex="0" role="link" aria-label="${esc(r.sym)}: ${esc(f.text)}" style="--i:${i}">
      <div class="tile__head"><div><span class="tile__sym">${esc(r.sym)}</span>${r.volatile ? '<span class="tag">תנודתית</span>' : ''}<span class="tile__name">${esc(r.name)} · ${int(r.qty)} מניות</span></div>
        <div class="tile__px">${px(r.price)}<small class="${r.chg > 0 ? 'up' : r.chg < 0 ? 'down' : ''}">${spct(r.chg * 100, 2)}</small></div></div>
      ${track(r)}
      <div class="tile__foot"><span>לסטופ <span class="num ${danger ? 'down' : r.near ? 'hl-warn' : ''}">${pct(r.distStop)}</span></span><span>ליעד <span class="num">${toT != null && toT > 0 ? pct(toT) : 'הושג'}</span></span>
        <span class="badge badge--${LEVEL[f.level]}">${esc(f.text)}</span></div></article>`;
  }).join('');
}

function track(r) {
  const lo = Math.min(r.stop, r.price), hi = Math.max(r.t2, r.price);
  const pad = (hi - lo) * 0.04, a = lo - pad, z = hi + pad;
  const x = v => ((v - a) / (z - a) * 100).toFixed(2);
  const sugg = r.suggested > r.stop ? `<span class="track__tick track__tick--sugg" style="left:${x(r.suggested)}%"></span>` : '';
  return `<div class="track" role="img" aria-label="סטופ ${r.stop}, מחיר ${r2(r.price)}, יעד ראשון ${r.t1}, יעד שני ${r.t2}">
    <span class="track__line"></span>
    <span class="track__risk" style="left:${x(r.stop)}%;width:${Math.max(0, x(r.price) - x(r.stop))}%"></span>
    <span class="track__gain" style="left:${x(Math.min(r.price, r.t1))}%;width:${Math.max(0, x(r.t1) - x(Math.min(r.price, r.t1)))}%"></span>
    <span class="track__tick track__tick--stop" style="left:${x(r.stop)}%"></span>${sugg}
    <span class="track__tick track__tick--t" style="left:${x(r.t1)}%"></span>
    <span class="track__tick track__tick--t" style="left:${x(r.t2)}%;opacity:.55"></span>
    <span class="track__dot" style="left:${x(r.price)}%"></span></div>`;
}

/* ---------- מניות ---------- */
let posFilter = 'all', posQuery = '';
const FILTERS = {
  all: () => true,
  action: r => r.flags.some(f => ['danger', 'warn', 'success'].includes(f.level)) || r.suggested > r.stop,
  near: r => r.near || r.stopHit,
  target: r => r.flags.some(f => f.level === 'success' || (f.level === 'info' && f.text.includes('מהיעד'))),
  trail: r => r.trailActive
};
function renderPositions() {
  const held = ev.rows.filter(r => r.qty > 0);
  for (const b of $$('#pos-filter button')) {
    b.dataset.label ??= b.textContent;
    const n = held.filter(r => !r.error && FILTERS[b.dataset.filter](r)).length;
    b.innerHTML = `${esc(b.dataset.label)}${b.dataset.filter === 'all' || !n ? '' : `<span class="count">${n}</span>`}`;
  }
  const q = posQuery.trim().toLowerCase();
  const rows = sortRows(held.filter(r => (r.error || FILTERS[posFilter](r)) && (!q || `${r.sym} ${r.name}`.toLowerCase().includes(q))));
  const tb = $('#positions tbody');
  if (!rows.length) { tb.innerHTML = `<tr><td colspan="14" class="skeleton">${held.length ? 'אין מניות שעונות על הסינון.' : 'אין מניות בתיק.'}</td></tr>`; return; }
  tb.innerHTML = rows.map(r => {
    if (r.error) return `<tr data-sym="${esc(r.sym)}"><td><span class="sym">${esc(r.sym)}</span><span class="sym__name">${esc(r.name)}</span></td>
      <td colspan="12" class="err">${esc(r.error)}</td><td><button class="btn btn--sm btn--ghost" data-act="edit" data-sym="${esc(r.sym)}" type="button">עריכה</button></td></tr>`;
    const danger = r.flags.some(f => f.level === 'danger');
    const raise = r.suggested > r.stop;
    const trailInfo = r.trailActive ? `<span class="sub">נגרר מ־${dmy(r.trailFrom)} · שיא ${px(r.highClose)}</span>` : `<span class="sub">הפעלה מעל ${px(r.trigger)}</span>`;
    const tags = (r.volatile ? '<span class="tag">תנודתית</span>' : '') + (r.tech ? '<span class="tag">טק</span>' : '');
    const earn = r.earn ? ` · דוח ${dmy(r.earn)}` : '';
    const actions = (raise ? `<button class="btn btn--sm btn--warn" data-act="accept" data-sym="${esc(r.sym)}" type="button">עדכנתי ${esc(r.suggested)}</button>` : '') +
      `<button class="btn btn--sm btn--ghost" data-act="trade" data-sym="${esc(r.sym)}" type="button">מכירה/קנייה</button>
       <button class="btn btn--sm btn--ghost" data-act="edit" data-sym="${esc(r.sym)}" type="button" aria-label="עריכת ${esc(r.sym)}">עריכה</button>`;
    return `<tr class="${danger ? 'row--danger' : ''}" data-sym="${esc(r.sym)}">
      <td><span class="sym">${esc(r.sym)}</span>${tags}<span class="sym__name">${esc(r.name)} · ${int(r.qty)} מניות${earn}${r.pe ? ` · P/E ${iso(nf(0).format(r.pe))}` : ''}</span></td>
      <td class="num sym">${px(r.price)}</td>
      <td class="num ${r.chg > 0 ? 'up' : r.chg < 0 ? 'down' : ''}">${spct(r.chg * 100, 2)}</td>
      <td class="num">${px(r.stop)}${r.stopUpdatedAt ? `<span class="sub">עודכן ${dmy(r.stopUpdatedAt)}</span>` : ''}</td>
      <td class="num ${raise ? 'hl-warn' : ''}">${raise ? px(r.suggested) : '—'}${trailInfo}</td>
      <td class="num ${danger ? 'hl-danger' : r.near ? 'hl-warn' : ''}">${pct(r.distStop)}<span class="sub">ATR ${px(r.atr)}</span></td>
      <td class="num">${px(r.t1)}<span class="sub">${r.plan === 'split' ? (r.firstLeg ? `חצי · עוד ${pct(r.toT1)}` : 'מומש') : r.toT1 > 0 ? `הכול · עוד ${pct(r.toT1)}` : 'הושג'}</span></td>
      <td class="num">${px(r.t2)}<span class="sub">${r.plan === 'split' ? 'היתרה' : '—'}</span></td>
      <td>${track(r)}</td>
      <td class="num ${r.gainILS < 0 ? 'down' : ''}">${sils(r.gainILS)}<span class="sub">${r.gainPct != null ? spct(r.gainPct, 0) + ' · ' : ''}מס ${ils(Math.max(0, r.taxIfSold || 0))}</span></td>
      <td class="num ${r.trimW ? 'hl-warn' : ''}">${pct(r.weight, 2)}<span class="sub">מקס׳ ${r.maxW}%${r.trimW ? ` · צמצם ${r.trimW}` : ''}</span></td>
      <td class="num ${r.trimR ? 'hl-warn' : ''}">${pct(r.riskPct, 2)}<span class="sub">$${int(r.riskUSD)} · מקס׳ ${r.maxRisk}%${r.trimR ? ` · צמצם ${r.trimR}` : ''}</span></td>
      <td>${badges(r.flags)}</td>
      <td><div class="actions">${actions}</div></td></tr>`;
  }).join('');
}

function renderSold() {
  const rows = ev.rows.filter(r => !(r.qty > 0));
  $('#sold-wrap').hidden = !rows.length;
  $('#sold tbody').innerHTML = rows.map(r => `<tr data-sym="${esc(r.sym)}">
    <td><span class="sym">${esc(r.sym)}</span><span class="sym__name">${esc(r.name)}${r.soldDate ? ` · נמכרה ${dmy(r.soldDate)}` : ''}</span></td>
    <td class="num">${px(r.price)}</td><td class="num">${px(r.reentryEff)}${r.reentryFixed ? `<span class="sub">תוקן מ־${px(r.reentry)}</span>` : ''}</td>
    <td class="num">${r.daysSinceSale ?? '—'}</td><td>${badges(r.flags)}</td>
    <td><div class="actions"><button class="btn btn--sm btn--ghost" data-act="trade" data-sym="${esc(r.sym)}" type="button">קנייה</button>
    <button class="btn btn--sm btn--ghost" data-act="edit" data-sym="${esc(r.sym)}" type="button">עריכה</button></div></td></tr>`).join('');
}

/* ---------- תוכנית ירידה ---------- */
function renderGlide() {
  const g = ev.glide, S = state.settings;
  const span = (g.startPct ?? 0) - S.sleeveCap;
  if (span > 0 && ev.sleevePct != null) {
    const at = v => Math.min(100, Math.max(0, ((g.startPct - v) / span) * 100)).toFixed(1);
    $('#glide-progress').innerHTML = `<div class="gp">
      <div class="gp__labels"><span>התחלה <b>${pct(g.startPct)}</b></span><span>עכשיו <b>${pct(ev.sleevePct)}</b> · יעד החודש <b>${pct(g.target)}</b></span><span>יעד סופי <b>${pct(S.sleeveCap, 0)}</b></span></div>
      <div class="gp__bar" role="img" aria-label="התקדמות: ${nf(0).format(at(ev.sleevePct))}% מהדרך"><span class="gp__fill" style="left:auto;right:0;transform-origin:right;width:${at(ev.sleevePct)}%"></span>
        <span class="gp__mark" style="right:${at(g.target)}%" title="יעד החודש"></span><span class="gp__mark gp__mark--end" style="left:0"></span></div></div>`;
  } else $('#glide-progress').innerHTML = '';
  $('#glide-sub').innerHTML = `נקודת התחלה ${pct(g.startPct)} ב־${dmy(S.glideStart)}. ירידה שווה בכל חודש עד ${S.sleeveCap}% ב־${dmy(S.glideEnd)} (חודש ${g.k} מתוך ${g.total}). ` +
    `יעד לסוף החודש (${dmy(g.monthEnd)}): ${pct(g.target)}. חסר למכור: <b>${ils(g.needILS)}</b>. ` +
    `סדר העדיפות: (1) חובה: סטופ, תזה, חריגה ממגבלת משקל, סיכון או פער לפני דוח. (2) אם עדיין חסר: מניות בהפסד, לקיזוז מס. (3) אחר כך מניות עם הרווח הנמוך באחוזים. כסף מהמכירות עובר למדדים.`;
  const tb = $('#glide tbody');
  if (!g.items.length) { tb.innerHTML = '<tr><td colspan="7" class="skeleton">אין מכירה נדרשת החודש.</td></tr>'; return; }
  tb.innerHTML = g.items.map(i => `<tr data-sym="${esc(i.sym)}">
    <td><span class="sym">${esc(i.sym)}</span>${i.full ? '<span class="tag">כל ההחזקה</span>' : ''}</td>
    <td class="num">${int(i.qty)}</td><td class="num">${ils(i.ils)}</td>
    <td class="num ${i.gainILS < 0 ? 'down' : ''}">${sils(i.gainILS)}</td><td class="num">${sils(i.taxILS)}</td>
    <td>${i.mandatory ? '<span class="badge badge--warn">חובה</span> ' : '<span class="badge">השלמה</span> '}<span class="small">${esc(i.reason)}</span></td>
    <td><button class="btn btn--sm btn--ghost" data-act="trade" data-sym="${esc(i.sym)}" data-qty="${i.qty}" type="button">רישום מכירה</button></td></tr>`).join('') +
    `<tr class="total"><td>סה״כ</td><td></td><td class="num">${ils(g.sum.ils)}</td><td></td><td class="num">${sils(g.sum.tax)}</td><td colspan="2" class="small muted">מס משוער ${state.settings.taxRate}% על רווח נומינלי לפי הברוקר. הפסדים מקזזים רווחים באותה שנה.</td></tr>`;
}

/* ---------- כסף פנוי ---------- */
function renderVix() {
  const v = ev.vix;
  const rec = v.spxDays ? v.spxDays.map(x => x ? '✓' : '✗').join(' ') : '—';
  $('#vix').innerHTML = `<div class="vix"><span class="vix__big">${v.close != null ? iso(nf(2).format(v.close)) : '—'}</span>
    <div><div class="${v.mult === 0 ? 'err' : ''}"><b>${esc(v.label)}</b></div><div class="muted small">סגירה ${dmy(v.date)} · עכשיו ${v.live != null ? iso(nf(2).format(v.live)) : '—'}</div></div></div>
    <dl class="kv"><dt>אישור התאוששות (2 ימים: VIX יורד ו־S&P מעל שיא אתמול)</dt><dd>${rec}</dd>
    <dt>מדדים</dt><dd>${v.indexAccel ? '<span class="hl-warn">VIX ≥ 30: מותר להקדים קניית מדדים מהמזומן</span>' : 'קנייה רגילה'}</dd></dl>`;
  if (document.activeElement !== $('#cash')) $('#cash').value = state.cashILS || '';
  const b = budget(ev, state.settings, Number(state.cashILS) || 0);
  if (!b) { $('#budget').innerHTML = '<p class="muted">אין מספיק נתונים.</p>'; return; }
  $('#budget').innerHTML = `<dl class="kv">
    <dt>רצפת מזומן (${state.settings.cashFloorPct}%)</dt><dd>${ils(b.floor)}</dd>
    <dt>פנוי להשקעה אחרי הרצפה</dt><dd>${ils(b.free)}</dd>
    <dt>מדרגת משקל המניות (${pct(ev.sleevePct)})</dt><dd>${b.tierPct}% מהפנוי × VIX ${ev.vix.mult}</dd>
    <dt class="total">תקרה למניות בודדות</dt><dd class="total">${ils(b.stockCap)}</dd>
    <dt>S&P 500 (${100 - b.divShare}%)</dt><dd>${ils(b.sp500)}</dd>
    <dt>קרן דיבידנד (${b.divShare}%, לפי האות)</dt><dd>${ils(b.dividend)}</dd>
    <dt>מנה ראשונה למניה חדשה (עד ${state.settings.firstEntryCap}%)</dt><dd>${ils(b.firstEntryILS)}</dd></dl>`;
}

function renderDiv() {
  const d = ev.div;
  if (!d.ok) { $('#div').innerHTML = '<p class="muted">אין מספיק היסטוריית דיבידנדים. ברירת מחדל: 20% מכסף המדדים.</p>'; return; }
  const pos = ((d.now - d.min) / (d.max - d.min) * 100).toFixed(1);
  $('#div').innerHTML = `<div class="vix"><span class="vix__big">${d.share}%</span><div><div><b>מכסף המדדים לקרן הדיבידנד</b></div><div class="muted small">אחוזון ${iso(nf(0).format(d.pct))} · ≥67 → 35% · 33–67 → 20% · מתחת → 10%</div></div></div>
    <div class="track" style="margin-block:20px 6px" role="img" aria-label="אחוזון ${nf(0).format(d.pct)}"><span class="track__line"></span>
      <span class="track__tick track__tick--t" style="left:33%;opacity:.4"></span><span class="track__tick track__tick--t" style="left:67%;opacity:.4"></span>
      <span class="track__dot" style="left:${pos}%"></span></div>
    <dl class="kv"><dt>תשואת דיבידנד SCHD</dt><dd>${pct(d.yDiv, 2)}</dd><dt>תשואת דיבידנד SPY</dt><dd>${pct(d.ySpy, 2)}</dd>
    <dt>פער עכשיו (טווח ${pct(d.min, 2)} עד ${pct(d.max, 2)})</dt><dd>${pct(d.now, 2)}</dd>
    <dt>P/E: SCHD / SPY</dt><dd>${d.pe.div ? iso(nf(1).format(d.pe.div)) : '—'} / ${d.pe.spy ? iso(nf(1).format(d.pe.spy)) : '—'}${d.relPE ? ` (יחס ${iso(nf(2).format(d.relPE))})` : ''}</dd>
    <dt>יעד ארוך טווח</dt><dd>${state.settings.divTargetPct}% מרכיב המדדים</dd></dl>
    <p class="small muted" style="margin-top:16px">המדד: פער תשואת הדיבידנד (12 חודשים) בין SCHD לבין SPY, מול ${d.months} חודשי היסטוריה. פער גבוה פירושו שמניות הדיבידנד זולות יחסית ל־S&P 500. SCHD משמש כמד בלבד. את הקרן בפועל בוחרים בנפרד (ראו ALGORITHM.md).</p>`;
}

/* ---------- קרנות ---------- */
function renderFunds() {
  const V = { exit: '<span class="badge badge--danger">עומדת בתנאי יציאה</span>', hold: '<span class="badge badge--success">להחזיק</span>', watch: '<span class="badge">מעקב</span>', data: '<span class="badge badge--warn">חסר נתון</span>' };
  const etf = ev.etfRows.map(e => `<tr><td><span class="sym">${esc(e.sym)}</span><span class="sym__name">${esc(e.name)} · ${int(e.qty)} יח׳ · $${px(e.price)}</span></td>
    <td class="num">${ils(e.valueILS)}</td><td class="num">${pct(e.valueILS / ev.pvILS * 100, 2)}</td><td class="num">${sils(e.gainILS)}</td>
    <td class="num muted">חי</td><td></td><td></td><td><span class="badge badge--success">מדד ליבה</span></td></tr>`);
  const funds = ev.fundRows.map(f => `<tr><td><span class="sym" style="font-family:var(--font)">${esc(f.name)}</span><span class="sym__name">${esc(f.type)} · ${int(f.units)} יח׳${f.live ? ' · מתעדכן לפי המדד' : ` · מחיר מ־${dmy(f.priceDate)}`}</span></td>
    <td class="num">${ils(f.value)}</td><td class="num">${pct(f.weight, 2)}</td>
    <td class="num ${f.gainILS < 0 ? 'down' : ''}">${sils(f.gainILS)}<span class="sub">${f.costILS ? spct((f.value / f.costILS - 1) * 100, 0) : ''}</span></td>
    <td class="num"><label class="sr-only" for="fp-${esc(f.id)}">מחיר ${esc(f.name)} באגורות</label><input class="in-sm" id="fp-${esc(f.id)}" data-fund="${esc(f.id)}" data-k="priceILA" type="number" step="any" value="${esc(f.priceILA)}"></td>
    <td>${f.kind === 'index' ? '' : `<label class="sr-only" for="fb-${esc(f.id)}">תאריך קנייה</label><input class="in-sm" id="fb-${esc(f.id)}" data-fund="${esc(f.id)}" data-k="buyDate" type="date" value="${esc(f.buyDate || '')}">`}</td>
    <td class="num">${f.lag != null ? `${pct(f.fundAnn)} מול ${pct(f.benchAnn)}<span class="sub">${esc(f.benchName)}</span>` : '—'}</td>
    <td>${f.kind === 'index' ? '<span class="badge badge--success">מדד</span>' : `${V[f.verdict]}<span class="sub wrap">${esc(f.why)}</span>
      <label class="check check--sm"><input type="checkbox" data-fund="${esc(f.id)}" data-k="changeFlag" ${f.changeFlag ? 'checked' : ''}> שינוי מנהל/אסטרטגיה</label>`}</td></tr>`);
  $('#funds tbody').innerHTML = [...etf, ...funds].join('');
  const F = ev.funds;
  $('#fund-caps').innerHTML = `תקרות: לונג/שורט ביחד עד ${F.lsCap}% מהתיק (עכשיו ${pct(F.lsW)}${F.lsW > F.lsCap ? ' <span class="hl-warn">מעל</span>' : ''}). קרן פעילה עד ${F.actCap}% (עכשיו ${pct(F.actW)}). ` +
    `יציאה מקרן נעשית בבקשת פדיון, לא בפקודת סטופ. כדאי לבדוק מראש תקופת הודעה, עמלת פדיון ומיסוי.`;
}

/* ---------- יומן ---------- */
function renderJournal() {
  const j = ev.journal, b = ev.bench, S = state.settings;
  const verdict = !b ? '—' : b.excess * 100 < -S.killLagPct ? `<span class="hl-danger">בכיוון כלל העצירה</span>` : 'בתוך הטווח';
  $('#journal-stats').innerHTML = [
    kpi({ label: 'עסקאות סגורות', value: int(j.trades), sub: 'צריך כ־30 לפני מסקנה', meter: j.trades / 30 * 100 }),
    kpi({ label: 'אחוז הצלחה', value: j.winRate != null ? pct(j.winRate * 100, 0) : '—', sub: 'נקודת איזון ב־2:1 היא כ־33%', level: j.winRate == null ? '' : j.winRate >= 0.33 ? 'ok' : 'warn' }),
    kpi({ label: 'ממוצע R לעסקה', value: j.avgR != null ? iso(nf(2).format(j.avgR) + 'R') : '—', sub: 'מעל 0 אחרי עלויות = יש יתרון', level: j.avgR == null ? '' : j.avgR > 0 ? 'ok' : 'danger' }),
    kpi({ label: 'כלל עצירה', value: verdict, sub: `ב־${dmy(S.reviewDate)}: פיגור מעל ${S.killLagPct}% מ־SPY → תקרת מניות 10%` })
  ].join('');
  const tb = $('#journal tbody');
  if (!state.journal.length) { tb.innerHTML = '<tr><td colspan="9" class="skeleton">עדיין אין עסקאות. כל מכירה או קנייה נרשמת דרך "מכירה/קנייה".</td></tr>'; return; }
  tb.innerHTML = [...state.journal].reverse().map(e => `<tr><td>${dmy(e.date)}</td><td class="sym">${esc(e.sym)}</td>
    <td>${e.side === 'sell' ? '<span class="badge badge--danger">מכירה</span>' : '<span class="badge badge--info">קנייה</span>'}</td><td class="num">${int(e.qty)}</td><td class="num">${px(e.price)}</td>
    <td class="num ${e.rMult > 0 ? 'up' : e.rMult < 0 ? 'down' : ''}">${e.rMult != null ? iso(nf(2).format(e.rMult)) : '—'}</td><td class="num ${e.realizedILS < 0 ? 'down' : ''}">${sils(e.realizedILS)}</td><td class="small">${esc(e.reason || '')}</td>
    <td><button class="btn btn--sm btn--danger-ghost" data-act="deltrade" data-id="${e.id}" type="button" aria-label="מחיקת רשומה">מחיקה</button></td></tr>`).join('');
}

/* ---------- הגדרות ---------- */
const SETTINGS_GROUPS = [
  ['עמלות ומס', 'wallet', [['fee', 'עמלת מכירה ($)'], ['taxRate', 'שיעור מס רווחי הון (%)']]],
  ['תקרה ותוכנית ירידה', 'down', [['sleeveCap', 'תקרת מניות בודדות (%)'], ['glideEnd', 'מועד הגעה לתקרה', 'date'], ['cashFloorPct', 'רצפת מזומן (%)']]],
  ['סיכון ומשקל', 'shield', [['riskCapTotal', 'תקרת סיכון כוללת (%)'], ['riskCapTech', 'תקרת סיכון טק (%)'], ['riskCapStock', 'סיכון למניה (%)'], ['riskCapStockVol', 'סיכון למניה תנודתית (%)'],
    ['weightCapStock', 'משקל מקס׳ למניה (%)'], ['weightCapStockVol', 'משקל מקס׳ תנודתית (%)']]],
  ['יציאה ודוחות', 'cal', [['splitMinUSD', 'פיצול יציאה מעל ($)'], ['gapPctVol', 'פער דוח, תנודתית (%)'], ['gapPct', 'פער דוח, רגילה (%)'], ['gapRiskCap', 'סיכון פער מקס׳ לפני דוח (%)']]],
  ['התראות ורענון', 'target', [['raiseMinPct', 'סף התראה להעלאת סטופ (%)'], ['nearTargetPct', 'התראה מוקדמת לפני יעד (%)'], ['refreshMinutes', 'רענון ברקע (דקות)']]],
  ['מדידה והשוואה', 'chart', [['reviewDate', 'תאריך בדיקת כלל עצירה', 'date'], ['killLagPct', 'פיגור מותר מ־SPY (%)'], ['cashRate', 'ריבית פיקדון להשוואה (%)'], ['divTargetPct', 'יעד דיבידנד מרכיב המדדים (%)']]]
];
function renderSettings() {
  const f = $('#settings-form');
  if (f.contains(document.activeElement)) return;
  f.innerHTML = SETTINGS_GROUPS.map(([title, ic, fields]) => `<fieldset class="settings-group"><legend>${svg(ic)}${title}</legend>${fields.map(([k, l, t = 'number']) =>
    `<div class="field"><label for="set-${k}">${l}</label><input id="set-${k}" data-set="${k}" type="${t}" step="any" value="${esc(state.settings[k])}"></div>`).join('')}</fieldset>`).join('');
}

/* ---------- עריכת מניה ---------- */
const EDIT_FIELDS = [
  ['sym', 'סימול', 'text'], ['name', 'שם', 'text'], ['qty', 'כמות'], ['costILS', 'עלות ₪ (מהברוקר)'],
  ['stop', 'סטופ פעיל'], ['t1', 'יעד ראשון'], ['t2', 'יעד שני'], ['reentry', 'סף לבחינת חזרה'],
  ['initialStop', 'סטופ ראשוני'], ['ref', 'מחיר ייחוס'], ['R', 'R'], ['earnDate', 'תאריך דוח (ידני)', 'date'],
  ['partialDate', 'תאריך מימוש חלקי', 'date'], ['soldDate', 'תאריך מכירה', 'date'], ['trailDate', 'הפעלת סטופ נגרר', 'date']
];
let editing = null;
function openEdit(sym) {
  const x = sym ? state.stocks.find(s => s.sym === sym) : { sym: '', name: '', qty: 0, exitPlan: 'auto' };
  editing = sym || null;
  $('#edit-title').textContent = sym ? `עריכת ${sym}` : 'הוספת מניה';
  $('#edit-delete').hidden = !sym;
  $('#edit-fields').innerHTML = EDIT_FIELDS.map(([k, l, t = 'number']) =>
    `<div class="field"><label for="e-${k}">${l}</label><input id="e-${k}" name="${k}" type="${t}" step="any" ${k === 'sym' && sym ? 'readonly' : ''} value="${esc(x[k] ?? '')}"></div>`).join('') +
    `<div class="field"><label for="e-exitPlan">תוכנית יציאה</label><select id="e-exitPlan" name="exitPlan">
       <option value="auto" ${x.exitPlan === 'auto' ? 'selected' : ''}>אוטומטי: פיצול מעל $${state.settings.splitMinUSD}</option>
       <option value="single" ${x.exitPlan === 'single' ? 'selected' : ''}>יציאה מלאה ביעד הראשון</option>
       <option value="split" ${x.exitPlan === 'split' ? 'selected' : ''}>פיצול: חצי ביעד 1, היתרה ביעד 2</option></select></div>
     <label class="check"><input type="checkbox" name="volatile" ${x.volatile ? 'checked' : ''}> מסווגת תנודתית</label>
     <label class="check"><input type="checkbox" name="tech" ${x.tech ? 'checked' : ''}> קבוצת טכנולוגיה וצמיחה</label>
     <label class="check"><input type="checkbox" name="thesisBroken" ${x.thesisBroken ? 'checked' : ''}> התזה העסקית נפגעה</label>
     <p class="muted small wide">מכירות וקניות עדיף לרשום דרך "מכירה/קנייה", כדי שהכמות, העלות, היומן והסטופ הנגרר יתעדכנו יחד. אם מחיר הייחוס ו־R ריקים, הם יחושבו מהסטופ הראשוני ומהיעד השני.</p>`;
  $('#edit').showModal();
}
async function saveEdit(fd) {
  const num = k => fd.get(k) === '' || fd.get(k) == null ? null : Number(fd.get(k));
  const str = k => (fd.get(k) || '').trim() || null;
  const sym = (str('sym') || '').toUpperCase();
  if (!sym) return toast('חסר סימול', 'err');
  let x = state.stocks.find(s => s.sym === (editing || sym));
  if (!editing && x) return toast('הסימול כבר קיים', 'err');
  if (!x) { x = { sym, qty0: 0 }; state.stocks.push(x); }
  const oldStop = x.stop;
  Object.assign(x, {
    name: str('name') || sym, qty: num('qty') ?? 0, costILS: num('costILS'), stop: num('stop'), t1: num('t1'), t2: num('t2'), reentry: num('reentry'),
    initialStop: num('initialStop') ?? num('stop'), ref: num('ref'), R: num('R'), earnDate: str('earnDate'),
    partialDate: str('partialDate'), soldDate: str('soldDate'), trailDate: str('trailDate'),
    exitPlan: fd.get('exitPlan'), volatile: fd.get('volatile') === 'on', tech: fd.get('tech') === 'on', thesisBroken: fd.get('thesisBroken') === 'on'
  });
  if (oldStop != null && x.stop != null && x.stop < oldStop && x.qty > 0 &&
      !confirm(`הסטופ יורד מ־${oldStop} ל־${x.stop}. לפי הכללים לא מורידים סטופ פעיל. לשמור בכל זאת?`)) x.stop = oldStop;
  if (x.stop !== oldStop) x.stopUpdatedAt = todayISO();
  normalize(state);
  await saveState(state);
  toast('נשמר');
  refresh({ fetch: !data?.[sym] });
}

/* ---------- רישום עסקה ---------- */
let trading = null;
function openTrade(sym, qty) {
  const r = ev.rows.find(x => x.sym === sym);
  if (!r) return;
  trading = sym;
  const side = r.qty > 0 ? 'sell' : 'buy';
  const defQty = qty || (r.qty > 0 ? (r.firstLeg && r.price >= r.t1 ? Math.floor(r.qty / 2) : r.qty) : '');
  $('#trade-title').textContent = `רישום עסקה: ${sym}`;
  $('#trade-fields').innerHTML = `
    <div class="field"><label for="t-side">פעולה</label><select id="t-side" name="side"><option value="sell" ${side === 'sell' ? 'selected' : ''}>מכירה</option><option value="buy" ${side === 'buy' ? 'selected' : ''}>קנייה</option></select></div>
    <div class="field"><label for="t-qty">כמות (מחזיק ${r.qty})</label><input id="t-qty" name="qty" type="number" min="1" step="1" value="${esc(defQty)}" required></div>
    <div class="field"><label for="t-price">מחיר ביצוע ($)</label><input id="t-price" name="price" type="number" step="any" value="${esc(r.price ? r2(r.price) : '')}" required></div>
    <div class="field"><label for="t-date">תאריך</label><input id="t-date" name="date" type="date" value="${todayISO()}" required></div>
    <div class="field wide"><label for="t-reason">סיבה</label><select id="t-reason" name="reason">
      ${['סטופ', 'יעד 1', 'יעד 2', 'סטופ נגרר', 'צמצום לתקרה', 'צמצום לפני דוח', 'תזה נפגעה', 'קיזוז מס', 'כניסה מחודשת', 'אחר'].map(s => `<option>${s}</option>`).join('')}</select></div>
    <p class="muted small wide">מכירה חלקית מפעילה סטופ נגרר ליתרה. מכירה מלאה מעבירה את המניה למעקב חזרה. העלות והרווח הממומש מחושבים בשער ${iso(nf(3).format(ev.fx))}.</p>
    ${entryPlanHTML(r)}`;
  const reason = r.stopHit ? 'סטופ' : r.firstLeg && r.price >= r.t1 ? 'יעד 1' : r.plan === 'split' && !r.firstLeg && r.price >= r.t2 ? 'יעד 2' : r.thesisBroken ? 'תזה נפגעה' : r.trimGap ? 'צמצום לפני דוח' : null;
  if (reason) $('#t-reason').value = reason;
  $('#trade').showModal();
}

// כניסה חדשה / חוזרת: סטופ = min(שפל 10 ימים − 0.5×ATR, מחיר − 2×ATR), יעדים 2R/3R, כמות לפי כל המגבלות
function entryPlan(r) {
  const S = state.settings, done = r.d?.done, atr = r.atr;
  if (!done?.length || !atr || !r.price || !ev.pvUSD) return null;
  const low10 = Math.min(...done.slice(-10).map(b => b.l));
  const stop = r2(Math.min(low10 - 0.5 * atr, r.price - 2 * atr));
  const R = r.price - stop;
  const maxRisk = r.volatile ? S.riskCapStockVol : S.riskCapStock, maxW = r.volatile ? S.weightCapStockVol : S.weightCapStock;
  const byRisk = Math.floor((maxRisk / 100 * ev.pvUSD - S.fee) / R);
  const byWeight = Math.floor(maxW / 100 * ev.pvUSD / r.price);
  const byFirst = Math.floor(S.firstEntryCap / 100 * ev.pvUSD / r.price);
  let qty = Math.max(0, Math.min(byRisk, byWeight, byFirst));
  if (r.sold) qty = Math.floor(qty / 2);
  return { stop, R: r2(R), ref: r2(r.price), t1: r2(r.price + 2 * R), t2: r2(r.price + 3 * R), qty, byRisk, byWeight, byFirst };
}
function entryPlanHTML(r) {
  const p = entryPlan(r);
  if (!p) return '';
  const blocked = ev.sleevePct >= state.settings.sleeveCap;
  return `<div class="wide entry-plan"><div class="lbl">לקנייה: חישוב לפי הכללים</div>
    <dl class="kv"><dt>סטופ התחלתי</dt><dd>${px(p.stop)}</dd><dt>יעד 1 / יעד 2</dt><dd>${px(p.t1)} / ${px(p.t2)}</dd>
    <dt>כמות מקסימלית${r.sold ? ' (כניסה חוזרת: חצי)' : ''}</dt><dd>${int(p.qty)}</dd>
    <dt class="muted">לפי סיכון / משקל / מנה ראשונה</dt><dd class="muted">${int(p.byRisk)} / ${int(p.byWeight)} / ${int(p.byFirst)}</dd></dl>
    ${blocked ? `<p class="err small">המשקל במניות בודדות (${pct(ev.sleevePct)}) מעל התקרה: לפי הכללים אין קנייה כרגע.</p>` : ''}
    <label class="check"><input type="checkbox" name="applyLevels" checked> בקנייה: להחיל סטופ ויעדים אלה על המניה</label></div>`;
}

/* ---------- פלטת פקודות (Ctrl+K) ---------- */
let cmds = [], cmdSel = 0, cmdShown = [];
function buildCommands() {
  const C = [];
  for (const t of tickets) C.push({ group: 'פקודות לביצוע', icon: t.level === 'danger' ? 'alert' : t.level === 'success' ? 'target' : t.tag.includes('ירידה') ? 'down' : 'up', tone: LEVEL[t.level],
    title: `${t.sym}: ${t.tag}`, sub: t.steps.map(s => s.short).join(' · '), kw: 'order פקודה ברוקר', run: () => go('orders', t.sym) });
  if (tickets.length) C.push({ group: 'פקודות לביצוע', icon: 'copy', title: 'העתקת כל הפקודות החדשות', kw: 'copy all', run: () => copyText(tickets.map(ticketCopy).join('\n')) });
  SHEETS.forEach((id, i) => C.push({ group: 'גיליונות', icon: SHEET_ICONS[id], title: SHEET_NAMES[id], sub: `מקש ${i + 1}`, kw: `sheet tab ${id}`, run: () => go(id) }));
  for (const r of ev?.rows || []) {
    const held = r.qty > 0;
    C.push({ group: 'מניות', icon: 'chart', title: `${r.sym} · ${r.name}`, sub: r.price ? `$${f2(r.price)}${held ? ` · ${r.qty} מניות` : ' · נמכרה'}` : '', kw: 'stock מניה', run: () => go('positions', r.sym) });
    C.push({ group: 'מניות', icon: 'swap', title: `${held ? 'מכירה/קנייה' : 'קנייה'}: ${r.sym}`, kw: 'trade sell buy מכירה קנייה רישום', run: () => openTrade(r.sym) });
    C.push({ group: 'מניות', icon: 'edit', title: `עריכה: ${r.sym}`, kw: 'edit עריכה', run: () => openEdit(r.sym) });
  }
  C.push(
    { group: 'פעולות', icon: 'redo', title: 'רענון נתונים', kw: 'refresh רענון', run: () => refresh({ forceSlow: true }) },
    { group: 'פעולות', icon: 'plus', title: 'הוספת מניה', kw: 'add new הוספה', run: () => openEdit(null) },
    { group: 'פעולות', icon: 'dl', title: 'ייצוא JSON (גיבוי)', kw: 'export backup גיבוי', run: () => $('#export').click() },
    { group: 'פעולות', icon: 'ul', title: 'ייבוא JSON', kw: 'import', run: () => $('#import').click() },
    { group: 'פעולות', icon: 'moon', title: 'החלפת ערכת צבעים (בהיר/כהה)', kw: 'theme dark light ערכה', run: toggleTheme }
  );
  return C;
}
function renderCmds() {
  const q = $('#cmdk-q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  cmdShown = cmds.filter(c => { const h = `${c.title} ${c.sub || ''} ${c.kw || ''}`.toLowerCase(); return q.every(t => h.includes(t)); })
    .filter(c => q.length || !['מכירה/קנייה', 'קנייה:', 'עריכה:'].some(p => c.title.startsWith(p))).slice(0, 40);
  cmdSel = Math.min(cmdSel, Math.max(0, cmdShown.length - 1));
  const list = $('#cmdk-list');
  if (!cmdShown.length) { list.innerHTML = '<li class="cmdk__empty">לא נמצא. נסו סימול, "מכירה" או שם גיליון.</li>'; return; }
  let g = '';
  list.innerHTML = cmdShown.map((c, i) => {
    const head = c.group !== g ? `<li class="grp-h" role="presentation">${esc((g = c.group))}</li>` : '';
    return `${head}<li class="cmd" role="option" id="cmd-${i}" data-i="${i}" aria-selected="${i === cmdSel}"><span class="cmd__ic ${c.tone ? 'cmd__ic--' + c.tone : ''}">${svg(c.icon)}</span>
      <bdi class="cmd__t">${esc(c.title)}</bdi>${c.sub ? `<bdi class="cmd__s">${esc(c.sub)}</bdi>` : ''}</li>`;
  }).join('');
  $('#cmdk-q').setAttribute('aria-activedescendant', `cmd-${cmdSel}`);
  $(`#cmd-${cmdSel}`)?.scrollIntoView({ block: 'nearest' });
}
function openCmdk() {
  if ($('#cmdk').open) return;
  cmds = buildCommands(); cmdSel = 0; $('#cmdk-q').value = '';
  renderCmds(); $('#cmdk').showModal(); $('#cmdk-q').focus();
}
function runCmd(i) { const c = cmdShown[i]; if (!c) return; $('#cmdk').close(); c.run(); }
$('#cmdk-q').addEventListener('input', () => { cmdSel = 0; renderCmds(); });
$('#cmdk-q').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cmdSel = (cmdSel + (e.key === 'ArrowDown' ? 1 : -1) + cmdShown.length) % Math.max(1, cmdShown.length); renderCmds(); }
  else if (e.key === 'Enter') { e.preventDefault(); runCmd(cmdSel); }
});
$('#cmdk-list').addEventListener('click', e => { const li = e.target.closest('.cmd'); if (li) runCmd(Number(li.dataset.i)); });
$('#cmdk-list').addEventListener('mousemove', e => { const li = e.target.closest('.cmd'); if (li && Number(li.dataset.i) !== cmdSel) { cmdSel = Number(li.dataset.i); for (const x of $$('#cmdk-list .cmd')) x.setAttribute('aria-selected', x === li); } });
$('#cmdk').addEventListener('click', e => { if (e.target === $('#cmdk')) $('#cmdk').close(); });
$('#cmdk-open').addEventListener('click', openCmdk);

/* ---------- ערכת צבעים ---------- */
function toggleTheme() {
  const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('theme', t); } catch {}
}
$('#theme').addEventListener('click', toggleTheme);

/* ---------- אירועים ---------- */
const typing = el => el && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName));
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmdk(); return; }
  if (document.querySelector('dialog[open]') || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); openCmdk(); return; }
  if (/^[1-8]$/.test(e.key) && !document.body.classList.contains('is-empty')) { go(SHEETS[Number(e.key) - 1]); return; }
  if (e.key === 'Enter' && e.target.matches?.('[data-go][role="link"]')) e.target.click();
});
$('#tabs').addEventListener('keydown', e => {
  const i = SHEETS.indexOf(sheet);
  // RTL: חץ שמאלה = הגיליון הבא
  const d = { ArrowLeft: 1, ArrowRight: -1, Home: -i, End: SHEETS.length - 1 - i }[e.key];
  if (d == null) return;
  e.preventDefault(); go(SHEETS[(i + d + SHEETS.length) % SHEETS.length], null, { focusTab: true });
});
document.addEventListener('click', async e => {
  const c = e.target.closest('[data-copy]');
  if (c) { copyText(c.dataset.copy, c); return; }
  const g = e.target.closest('[data-go]');
  if (g) { go(g.dataset.go, g.dataset.sym || null); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const sym = b.dataset.sym;
  if (b.dataset.act === 'edit') openEdit(sym);
  if (b.dataset.act === 'trade') openTrade(sym, Number(b.dataset.qty) || null);
  if (b.dataset.act === 'accept') {
    const r = ev.rows.find(x => x.sym === sym), x = state.stocks.find(s => s.sym === sym);
    if (!r || !x || !(r.suggested > x.stop)) return;
    x.stop = r.suggested; x.stopUpdatedAt = todayISO();
    await saveState(state); toast(`הסטופ של ${sym} עודכן ל־${r.suggested}`); refresh({ fetch: false });
  }
  if (b.dataset.act === 'deltrade') {
    if (!confirm('למחוק את הרשומה מהיומן? הכמות והעלות של המניה לא ישתנו. אם צריך, תקן אותן ידנית בעריכה.')) return;
    state.journal = state.journal.filter(j => String(j.id) !== b.dataset.id);
    await saveState(state); refresh({ fetch: false });
  }
});
$('#copy-all').addEventListener('click', e => copyText(tickets.map(ticketCopy).join('\n'), e.currentTarget));
$('#pos-filter').addEventListener('click', e => {
  const b = e.target.closest('[data-filter]'); if (!b) return;
  posFilter = b.dataset.filter;
  for (const x of $$('#pos-filter button')) x.setAttribute('aria-pressed', x === b);
  renderPositions();
});
$('#pos-search').addEventListener('input', e => { posQuery = e.target.value; renderPositions(); });
$('#refresh').addEventListener('click', () => refresh({ forceSlow: true }));
$('#add-stock').addEventListener('click', () => openEdit(null));
$('#edit-form').addEventListener('submit', async e => {
  const v = e.submitter?.value;
  if (v === 'save') { e.preventDefault(); await saveEdit(new FormData(e.target)); $('#edit').close(); }
  if (v === 'delete' && editing) {
    e.preventDefault();
    if (confirm(`למחוק את ${editing} מהדשבורד?`)) {
      state.stocks = state.stocks.filter(s => s.sym !== editing); await saveState(state); $('#edit').close(); refresh({ fetch: false });
    }
  }
});
$('#trade-form').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'save') return;
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const t = recordTrade(state, { sym: trading, side: fd.get('side'), qty: Number(fd.get('qty')), price: Number(fd.get('price')), date: fd.get('date'), reason: fd.get('reason'), fx: ev.fx });
    if (t.side === 'buy' && fd.get('applyLevels') === 'on') {
      const r = ev.rows.find(x => x.sym === trading), p = entryPlan({ ...r, price: t.price });
      const x = state.stocks.find(s => s.sym === trading);
      if (p && x) Object.assign(x, { initialStop: p.stop, stop: p.stop, R: p.R, ref: p.ref, t1: p.t1, t2: p.t2, reentry: r2(p.ref + p.R),
        trailDate: null, partialDate: null, stopUpdatedAt: t.date });
    }
    await saveState(state); $('#trade').close();
    toast(t.side === 'sell' ? `נרשמה מכירה של ${t.qty} ${trading}. לעדכן גם את הפקודות בברוקר.` : `נרשמה קנייה של ${t.qty} ${trading}. הגדר סטופ ויעדים בעריכה.`);
    refresh({ fetch: false });
  } catch (err) { toast(err.message, 'err'); }
});
$('#cash').addEventListener('change', async e => { state.cashILS = Number(e.target.value) || 0; await saveState(state); refresh({ fetch: false }); });
$('#funds').addEventListener('change', async e => {
  const id = e.target.dataset.fund, k = e.target.dataset.k; if (!id || !k) return;
  const f = state.funds.find(x => x.id === id);
  if (k === 'priceILA') { f.priceILA = Number(e.target.value); f.priceDate = todayISO(); }
  else if (k === 'buyDate') f.buyDate = e.target.value || null;
  else if (k === 'changeFlag') f.changeFlag = e.target.checked;
  await saveState(state); refresh({ fetch: false });
});
$('#settings-form').addEventListener('change', async e => {
  const k = e.target.dataset.set; if (!k) return;
  state.settings[k] = e.target.type === 'number' ? Number(e.target.value) : e.target.value;
  await saveState(state);
  if (k === 'refreshMinutes' && IN_EXTENSION) chrome.runtime.sendMessage({ type: 'reschedule' }).catch(() => {});
  toast('ההגדרה נשמרה');
  refresh({ fetch: false });
});
$('#export').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
  a.download = `portfolio-${todayISO()}.json`; a.click(); URL.revokeObjectURL(a.href);
  toast('הקובץ ירד לתיקיית ההורדות');
});
const onImport = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const st = normalize(JSON.parse(await file.text()));
    if (!Array.isArray(st.stocks)) throw new Error('קובץ לא תקין');
    await saveState(st); toast('יובא'); refresh();
  } catch (err) { toast('ייבוא נכשל: ' + err.message, 'err'); }
  e.target.value = '';
};
$('#import').addEventListener('change', onImport);
$('#import-first').addEventListener('change', onImport);
$('#reset').addEventListener('click', async () => {
  if (!confirm('למחוק את התיק מהדפדפן הזה? שינויים והיומן יימחקו. כדאי לייצא גיבוי קודם.')) return;
  await saveState(null); refresh();
});
let lastVis = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastVis > 60000 && !document.querySelector('dialog[open]')) { lastVis = Date.now(); refresh(); }
});
window.addEventListener('hashchange', () => { const h = fromHash(); if (h && h !== sheet) go(h); });

document.body.classList.add('is-loading');
go(fromHash() || 'overview');
refresh();
setInterval(() => { if (document.visibilityState === 'visible' && !document.querySelector('dialog[open]')) refresh(); }, 2 * 60 * 1000);
