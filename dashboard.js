import { loadState, saveState, fetchAll, evaluate, budget, applyAlerts, normalize, persistDiscoveries, recordTrade, r2, todayISO, IN_EXTENSION, isEmpty } from './core.js';
import { DEFAULT_STATE } from './config.js';

window.__dashReady = true;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (d = 2) => new Intl.NumberFormat('he-IL', { minimumFractionDigits: d, maximumFractionDigits: d });
const iso = s => `⁦${s}⁩`; // בידוד כיווניות למספרים
const bad = v => v == null || isNaN(v);
const px = v => bad(v) ? '—' : iso(nf(2).format(v));
const int = v => bad(v) ? '—' : iso(nf(0).format(v));
const ils = v => bad(v) ? '—' : iso(new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 }).format(v));
const sils = v => bad(v) ? '—' : iso((v > 0 ? '+' : '') + new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 }).format(v));
const pct = (v, d = 1) => bad(v) ? '—' : iso(`${nf(d).format(v)}%`);
const spct = (v, d = 1) => bad(v) ? '—' : iso(`${v > 0 ? '+' : ''}${nf(d).format(v)}%`);
const dmy = d => d ? iso(d.split('-').reverse().join('.')) : '—';
const LEVEL = { danger: 'danger', warn: 'warn', success: 'success', info: 'info', ok: 'ok', muted: 'ok' };
const badges = flags => `<div class="badges">${flags.map(f => `<span class="badge badge--${LEVEL[f.level]}">${esc(f.text)}</span>`).join('')}</div>`;

let state, data, ev, busy = false;

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 3500);
}

async function refresh({ fetch = true, forceSlow = false } = {}) {
  if (busy) return;
  busy = true; $('#refresh').setAttribute('aria-busy', 'true'); $('#refresh').textContent = 'מרענן…';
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
    busy = false; $('#refresh').removeAttribute('aria-busy'); $('#refresh').textContent = 'רענון';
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
    (ev.slowErrors.length ? ` · <span class="muted" title="${esc(ev.slowErrors.join(' | '))}">נתוני דוחות/P/E חלקיים</span>` : '');
  renderAlerts(); renderKpis(); renderPositions(); renderSold(); renderOrders(); renderGlide();
  renderVix(); renderDiv(); renderFunds(); renderJournal(); renderSettings();
}

function renderAlerts() {
  const ul = $('#alerts');
  if (!ev.alerts.length) { ul.innerHTML = '<li class="empty">אין פעולה נדרשת לפי הכללים.</li>'; return; }
  ul.innerHTML = ev.alerts.map(a => {
    let btn = '';
    const r = a.sym && ev.rows.find(x => x.sym === a.sym);
    if (a.key.startsWith('raise:')) btn = `<button class="btn btn--sm btn--warn" data-act="accept" data-sym="${esc(a.sym)}" type="button">עדכנתי ל־${esc(r.suggested)} בברוקר</button>`;
    else if (/^(stop|t1|t2|thesis|exitchk|gap):/.test(a.key)) btn = `<button class="btn btn--sm btn--ghost" data-act="trade" data-sym="${esc(a.sym)}" type="button">רישום מכירה</button>`;
    else if (a.key === 'glide') btn = `<a class="btn btn--sm btn--ghost" href="#h-glide">לתוכנית</a>`;
    else if (a.key.startsWith('fund:')) btn = `<a class="btn btn--sm btn--ghost" href="#h-idx">לקרנות</a>`;
    return `<li class="alert alert--${a.level}"><span class="alert__dot" aria-hidden="true"></span>
      <div><div class="alert__title">${esc(a.title)}</div><div class="alert__text">${esc(a.text)}</div></div>${btn}</li>`;
  }).join('');
}

function kpi({ label, value, sub = '', level = '', meter = null }) {
  const m = meter == null || isNaN(meter) ? '' : `<div class="meter" aria-hidden="true"><span style="width:${Math.min(100, Math.max(0, meter))}%"></span></div>`;
  return `<div class="kpi ${level ? 'kpi--' + level : ''}"><span class="kpi__label">${label}</span><span class="kpi__value">${value}</span>${m}<span class="kpi__sub">${sub}</span></div>`;
}
function renderKpis() {
  const S = state.settings, g = ev.glide, b = ev.bench, v = ev.vix;
  const lv = (val, cap) => val == null ? '' : val > cap ? 'danger' : val > cap * 0.85 ? 'warn' : 'ok';
  $('#kpis').innerHTML = [
    kpi({ label: 'שווי תיק', value: ils(ev.pvILS), sub: `מזומן ${ils(ev.cashILS)}` }),
    kpi({ label: 'מניות בודדות מהתיק', value: pct(ev.sleevePct), level: lv(ev.sleevePct, g.target), meter: ev.sleevePct / 35 * 100,
      sub: `יעד לסוף החודש ${pct(g.target)} · יעד סופי ${S.sleeveCap}% עד ${dmy(S.glideEnd)}` }),
    kpi({ label: 'סיכון מתוכנן, כל המניות', value: pct(ev.riskPct, 2), level: lv(ev.riskPct, S.riskCapTotal), meter: ev.riskPct / (S.riskCapTotal * 1.5) * 100, sub: `תקרה ${S.riskCapTotal}% · $${int(ev.riskUSD)}` }),
    kpi({ label: 'סיכון טכנולוגיה וצמיחה', value: pct(ev.techRiskPct, 2), level: lv(ev.techRiskPct, S.riskCapTech), meter: ev.techRiskPct / (S.riskCapTech * 1.5) * 100, sub: `תקרה ${S.riskCapTech}%` }),
    kpi({ label: 'VIX (סגירה)', value: v.close != null ? iso(nf(2).format(v.close)) : '—', level: v.stale || v.mult === 0 ? 'danger' : 'ok', sub: esc(v.label) }),
    kpi({ label: `מניות מול S&P 500 מאז ${dmy(S.baselineDate)}`, value: b ? spct(b.excess * 100) : '—', level: b ? (b.excess >= 0 ? 'ok' : b.excess * 100 < -S.killLagPct ? 'danger' : 'warn') : '',
      sub: b ? `מניות ${spct(b.sleeve * 100)} · SPY ${spct(b.spy * 100)} · בדיקה ${dmy(S.reviewDate)}` : '' }),
    kpi({ label: 'רווח ממומש השנה', value: sils(ev.journal.ytdRealized), sub: `מס משוער ${ils(ev.journal.ytdTax)}` }),
    kpi({ label: 'נכסים אמריקאיים (מס עיזבון)', value: iso('$' + nf(0).format(ev.usUSD)), level: ev.usUSD > S.usEstateLimit ? 'warn' : 'ok', sub: `סף לתושב חוץ $${int(S.usEstateLimit)} · לבדוק עם יועץ מס` })
  ].join('');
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

function renderPositions() {
  const rows = ev.rows.filter(r => r.qty > 0);
  const tb = $('#positions tbody');
  if (!rows.length) { tb.innerHTML = '<tr><td colspan="14" class="skeleton">אין מניות בתיק.</td></tr>'; return; }
  const rank = r => r.flags.some(f => f.level === 'danger') ? 0 : r.raiseBy > 0 ? 1 : r.flags.some(f => f.level === 'success') ? 2 : 3;
  rows.sort((a, b) => rank(a) - rank(b) || (a.distStop ?? 99) - (b.distStop ?? 99));
  tb.innerHTML = rows.map(r => {
    if (r.error) return `<tr><td><span class="sym">${esc(r.sym)}</span><span class="sym__name">${esc(r.name)}</span></td>
      <td colspan="12" class="err">${esc(r.error)}</td><td><button class="btn btn--sm btn--ghost" data-act="edit" data-sym="${esc(r.sym)}" type="button">עריכה</button></td></tr>`;
    const danger = r.flags.some(f => f.level === 'danger');
    const raise = r.suggested > r.stop;
    const trailInfo = r.trailActive ? `<span class="sub">נגרר מ־${dmy(r.trailFrom)} · שיא ${px(r.highClose)}</span>` : `<span class="sub">הפעלה מעל ${px(r.trigger)}</span>`;
    const tags = (r.volatile ? '<span class="tag">תנודתית</span>' : '') + (r.tech ? '<span class="tag">טק</span>' : '');
    const earn = r.earn ? ` · דוח ${dmy(r.earn)}` : '';
    const actions = (raise ? `<button class="btn btn--sm btn--warn" data-act="accept" data-sym="${esc(r.sym)}" type="button">עדכנתי ${esc(r.suggested)}</button>` : '') +
      `<button class="btn btn--sm btn--ghost" data-act="trade" data-sym="${esc(r.sym)}" type="button">מכירה/קנייה</button>
       <button class="btn btn--sm btn--ghost" data-act="edit" data-sym="${esc(r.sym)}" type="button" aria-label="עריכת ${esc(r.sym)}">עריכה</button>`;
    return `<tr class="${danger ? 'row--danger' : ''}">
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
      <td class="actions">${actions}</td></tr>`;
  }).join('');
}

function renderSold() {
  const rows = ev.rows.filter(r => !(r.qty > 0));
  $('#sold-wrap').hidden = !rows.length;
  $('#sold tbody').innerHTML = rows.map(r => `<tr>
    <td><span class="sym">${esc(r.sym)}</span><span class="sym__name">${esc(r.name)}${r.soldDate ? ` · נמכרה ${dmy(r.soldDate)}` : ''}</span></td>
    <td class="num">${px(r.price)}</td><td class="num">${px(r.reentryEff)}${r.reentryFixed ? `<span class="sub">תוקן מ־${px(r.reentry)}</span>` : ''}</td>
    <td class="num">${r.daysSinceSale ?? '—'}</td><td>${badges(r.flags)}</td>
    <td class="actions"><button class="btn btn--sm btn--ghost" data-act="trade" data-sym="${esc(r.sym)}" type="button">קנייה</button>
    <button class="btn btn--sm btn--ghost" data-act="edit" data-sym="${esc(r.sym)}" type="button">עריכה</button></td></tr>`).join('');
}

function renderOrders() {
  const cell = o => o ? `<td class="num ${o.pending ? 'hl-warn' : ''}">${px(o.trigger)}</td><td class="num">${int(o.qty)}</td>` : '<td class="num muted">—</td><td></td>';
  $('#orders tbody').innerHTML = ev.rows.filter(r => r.qty > 0 && r.orders).map(r => {
    const st = r.orders.find(o => o.kind === 'stop'), t1 = r.orders.find(o => o.kind === 'tp1'), t2 = r.orders.find(o => o.kind === 'tp2');
    const plan = r.plan === 'split' ? (r.firstLeg ? `ביעד 1: מכור ${t1.qty} והצב Stop MKT על ${t2.qty}` : 'נותרה היתרה: מכירה ביעד 2') : 'ביעד 1: מכור הכול';
    const note = st.pending ? `<span class="hl-warn">לעדכן את ה־Stop MKT מ־${px(r.stop)}</span> · ${plan}` : plan;
    return `<tr><td><span class="sym">${esc(r.sym)}</span></td>${cell(st)}${cell(t1)}${cell(t2)}<td class="small">${note}</td></tr>`;
  }).join('');
}

function renderGlide() {
  const g = ev.glide, S = state.settings;
  $('#glide-sub').innerHTML = `נקודת התחלה ${pct(g.startPct)} ב־${dmy(S.glideStart)}. ירידה שווה בכל חודש עד ${S.sleeveCap}% ב־${dmy(S.glideEnd)} (חודש ${g.k} מתוך ${g.total}). ` +
    `יעד לסוף החודש (${dmy(g.monthEnd)}): ${pct(g.target)}. חסר למכור: ${ils(g.needILS)}. ` +
    `סדר העדיפות: (1) חובה: סטופ, תזה, חריגה ממגבלת משקל, סיכון או פער לפני דוח. (2) אם עדיין חסר: מניות בהפסד, לקיזוז מס. (3) אחר כך מניות עם הרווח הנמוך באחוזים. כסף מהמכירות עובר למדדים.`;
  const tb = $('#glide tbody');
  if (!g.items.length) { tb.innerHTML = '<tr><td colspan="7" class="skeleton">אין מכירה נדרשת החודש.</td></tr>'; return; }
  tb.innerHTML = g.items.map(i => `<tr>
    <td><span class="sym">${esc(i.sym)}</span>${i.full ? '<span class="tag">כל ההחזקה</span>' : ''}</td>
    <td class="num">${int(i.qty)}</td><td class="num">${ils(i.ils)}</td>
    <td class="num ${i.gainILS < 0 ? 'down' : ''}">${sils(i.gainILS)}</td><td class="num">${sils(i.taxILS)}</td>
    <td>${i.mandatory ? '<span class="badge badge--warn">חובה</span> ' : '<span class="badge">השלמה</span> '}<span class="small">${esc(i.reason)}</span></td>
    <td><button class="btn btn--sm btn--ghost" data-act="trade" data-sym="${esc(i.sym)}" data-qty="${i.qty}" type="button">רישום מכירה</button></td></tr>`).join('') +
    `<tr class="total"><td>סה״כ</td><td></td><td class="num">${ils(g.sum.ils)}</td><td></td><td class="num">${sils(g.sum.tax)}</td><td colspan="2" class="small muted">מס משוער ${state.settings.taxRate}% על רווח נומינלי לפי הברוקר. הפסדים מקזזים רווחים באותה שנה.</td></tr>`;
}

function renderVix() {
  const v = ev.vix;
  const rec = v.spxDays ? v.spxDays.map(x => x ? '✓' : '✗').join(' ') : '—';
  $('#vix').innerHTML = `<div class="vix"><span class="vix__big">${v.close != null ? iso(nf(2).format(v.close)) : '—'}</span>
    <div><div class="${v.mult === 0 ? 'err' : ''}">${esc(v.label)}</div><div class="muted small">סגירה ${dmy(v.date)} · עכשיו ${v.live != null ? iso(nf(2).format(v.live)) : '—'}</div></div></div>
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
  $('#div').innerHTML = `<p class="small muted">המדד: פער תשואת הדיבידנד (12 חודשים) בין SCHD לבין SPY, מול ${d.months} חודשי היסטוריה. פער גבוה פירושו שמניות הדיבידנד זולות יחסית ל־S&P 500. SCHD משמש כמד בלבד. את הקרן בפועל בוחרים בנפרד (ראו ALGORITHM.md).</p>
    <div class="vix"><span class="vix__big">${d.share}%</span><div><div>מכסף המדדים לקרן הדיבידנד</div><div class="muted small">אחוזון ${iso(nf(0).format(d.pct))} · ≥67 → 35% · 33–67 → 20% · מתחת → 10%</div></div></div>
    <div class="track" style="margin-block:16px 4px" role="img" aria-label="אחוזון ${nf(0).format(d.pct)}"><span class="track__line"></span>
      <span class="track__tick track__tick--t" style="left:33%;opacity:.4"></span><span class="track__tick track__tick--t" style="left:67%;opacity:.4"></span>
      <span class="track__dot" style="left:${pos}%"></span></div>
    <dl class="kv"><dt>תשואת דיבידנד SCHD</dt><dd>${pct(d.yDiv, 2)}</dd><dt>תשואת דיבידנד SPY</dt><dd>${pct(d.ySpy, 2)}</dd>
    <dt>פער עכשיו (טווח ${pct(d.min, 2)} עד ${pct(d.max, 2)})</dt><dd>${pct(d.now, 2)}</dd>
    <dt>P/E: SCHD / SPY</dt><dd>${d.pe.div ? iso(nf(1).format(d.pe.div)) : '—'} / ${d.pe.spy ? iso(nf(1).format(d.pe.spy)) : '—'}${d.relPE ? ` (יחס ${iso(nf(2).format(d.relPE))})` : ''}</dd>
    <dt>יעד ארוך טווח</dt><dd>${state.settings.divTargetPct}% מרכיב המדדים</dd></dl>`;
}

function renderFunds() {
  const fx = ev.fx;
  const V = { exit: '<span class="badge badge--danger">עומדת בתנאי יציאה</span>', hold: '<span class="badge badge--success">להחזיק</span>', watch: '<span class="badge">מעקב</span>', data: '<span class="badge badge--warn">חסר נתון</span>' };
  const etf = ev.etfRows.map(e => `<tr><td><span class="sym">${esc(e.sym)}</span><span class="sym__name">${esc(e.name)} · ${int(e.qty)} יח׳ · $${px(e.price)}</span></td>
    <td class="num">${ils(e.valueILS)}</td><td class="num">${pct(e.valueILS / ev.pvILS * 100, 2)}</td><td class="num">${sils(e.gainILS)}</td>
    <td class="num muted">חי</td><td></td><td></td><td><span class="badge badge--success">מדד ליבה</span></td></tr>`);
  const funds = ev.fundRows.map(f => `<tr><td>${esc(f.name)}<span class="sym__name">${esc(f.type)} · ${int(f.units)} יח׳${f.live ? ' · מתעדכן לפי המדד' : ` · מחיר מ־${dmy(f.priceDate)}`}</span></td>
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

function renderJournal() {
  const j = ev.journal, b = ev.bench, S = state.settings;
  const verdict = !b ? '—' : b.excess * 100 < -S.killLagPct ? `<span class="hl-danger">בכיוון כלל העצירה</span>` : 'בתוך הטווח';
  $('#journal-stats').innerHTML = [
    kpi({ label: 'עסקאות סגורות', value: int(j.trades), sub: 'צריך כ־30 לפני מסקנה' }),
    kpi({ label: 'אחוז הצלחה', value: j.winRate != null ? pct(j.winRate * 100, 0) : '—', sub: 'נקודת איזון ב־2:1 היא כ־33%' }),
    kpi({ label: 'ממוצע R לעסקה', value: j.avgR != null ? iso(nf(2).format(j.avgR) + 'R') : '—', sub: 'מעל 0 אחרי עלויות = יש יתרון' }),
    kpi({ label: 'כלל עצירה', value: verdict, sub: `ב־${dmy(S.reviewDate)}: פיגור מעל ${S.killLagPct}% מ־SPY → תקרת מניות 10%` })
  ].join('');
  const tb = $('#journal tbody');
  if (!state.journal.length) { tb.innerHTML = '<tr><td colspan="9" class="skeleton">עדיין אין עסקאות. כל מכירה או קנייה נרשמת דרך "מכירה/קנייה".</td></tr>'; return; }
  tb.innerHTML = [...state.journal].reverse().map(e => `<tr><td>${dmy(e.date)}</td><td class="sym">${esc(e.sym)}</td>
    <td>${e.side === 'sell' ? 'מכירה' : 'קנייה'}</td><td class="num">${int(e.qty)}</td><td class="num">${px(e.price)}</td>
    <td class="num">${e.rMult != null ? iso(nf(2).format(e.rMult)) : '—'}</td><td class="num">${sils(e.realizedILS)}</td><td class="small">${esc(e.reason || '')}</td>
    <td><button class="btn btn--sm btn--danger-ghost" data-act="deltrade" data-id="${e.id}" type="button" aria-label="מחיקת רשומה">מחיקה</button></td></tr>`).join('');
}

const SETTINGS_FIELDS = [
  ['fee', 'עמלת מכירה ($)'], ['taxRate', 'שיעור מס רווחי הון (%)'], ['sleeveCap', 'תקרת מניות בודדות (%)'], ['glideEnd', 'מועד הגעה לתקרה', 'date'],
  ['cashFloorPct', 'רצפת מזומן (%)'], ['riskCapTotal', 'תקרת סיכון כוללת (%)'], ['riskCapTech', 'תקרת סיכון טק (%)'],
  ['riskCapStock', 'סיכון למניה (%)'], ['riskCapStockVol', 'סיכון למניה תנודתית (%)'],
  ['weightCapStock', 'משקל מקס׳ למניה (%)'], ['weightCapStockVol', 'משקל מקס׳ תנודתית (%)'],
  ['splitMinUSD', 'פיצול יציאה מעל ($)'], ['gapPctVol', 'פער דוח, תנודתית (%)'], ['gapPct', 'פער דוח, רגילה (%)'], ['gapRiskCap', 'סיכון פער מקס׳ לפני דוח (%)'],
  ['raiseMinPct', 'סף התראה להעלאת סטופ (%)'], ['nearTargetPct', 'התראה מוקדמת לפני יעד (%)'], ['cashRate', 'ריבית פיקדון להשוואה (%)'], ['divTargetPct', 'יעד דיבידנד מרכיב המדדים (%)'],
  ['reviewDate', 'תאריך בדיקת כלל עצירה', 'date'], ['killLagPct', 'פיגור מותר מ־SPY (%)'], ['refreshMinutes', 'רענון ברקע (דקות)']
];
function renderSettings() {
  const f = $('#settings-form');
  if (f.contains(document.activeElement)) return;
  f.innerHTML = SETTINGS_FIELDS.map(([k, l, t = 'number']) =>
    `<div class="field"><label for="set-${k}">${l}</label><input id="set-${k}" data-set="${k}" type="${t}" step="any" value="${esc(state.settings[k])}"></div>`).join('');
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
  if (!sym) return toast('חסר סימול');
  let x = state.stocks.find(s => s.sym === (editing || sym));
  if (!editing && x) return toast('הסימול כבר קיים');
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

/* ---------- אירועים ---------- */
document.addEventListener('click', async e => {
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
  } catch (err) { toast(err.message); }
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
  refresh({ fetch: false });
});
$('#export').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
  a.download = `portfolio-${todayISO()}.json`; a.click(); URL.revokeObjectURL(a.href);
});
const onImport = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const st = normalize(JSON.parse(await file.text()));
    if (!Array.isArray(st.stocks)) throw new Error('קובץ לא תקין');
    await saveState(st); toast('יובא'); refresh();
  } catch (err) { toast('ייבוא נכשל: ' + err.message); }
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

refresh();
setInterval(() => { if (document.visibilityState === 'visible' && !document.querySelector('dialog[open]')) refresh(); }, 2 * 60 * 1000);
