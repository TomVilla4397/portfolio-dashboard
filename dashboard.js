import { loadState, saveState, fetchAll, evaluate, applyAlerts, normalize, persistDiscoveries, recordTrade, r2, todayISO, IN_EXTENSION, isEmpty } from './core.js';
import { POLICY } from './research/policy.mjs';
import { isSp500, lotGaps } from './research/transition.mjs';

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
  renderAlerts(); renderKpis(); renderPositions(); renderSold(); renderOrders(); renderTransition();
  renderAccount(); renderFunds(); renderJournal(); renderSettings();
}

function renderAlerts() {
  const ul = $('#alerts');
  if (!ev.alerts.length) { ul.innerHTML = '<li class="empty">אין פעולה נדרשת לפי הכללים.</li>'; return; }
  ul.innerHTML = ev.alerts.map(a => {
    let btn = '';
    const r = a.sym && ev.rows.find(x => x.sym === a.sym);
    if (a.key.startsWith('raise:')) btn = `<button class="btn btn--sm btn--warn" data-act="accept" data-sym="${esc(a.sym)}" type="button">כבר עדכנתי בברוקר ל־${esc(r.suggested)}</button>`;
    else if (/^(stop|t1|t2|thesis|exitchk|gap):/.test(a.key)) btn = `<button class="btn btn--sm btn--ghost" data-act="trade" data-sym="${esc(a.sym)}" type="button">רישום מכירה</button>`;
    else if (a.key === 'transition' || a.key === 'harvest') btn = `<a class="btn btn--sm btn--ghost" href="#h-transition">לפירוט</a>`;
    else if (a.key === 'verify') btn = `<a class="btn btn--sm btn--ghost" href="#h-transition">מה חסר</a>`;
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
  const S = state.settings, T = ev.transition, b = ev.bench, v = ev.vix;
  const lv = (val, cap) => val == null ? '' : val > cap ? 'danger' : val > cap * 0.85 ? 'warn' : 'ok';
  $('#kpis').innerHTML = [
    kpi({ label: 'שווי תיק', value: ils(ev.pvILS), sub: `מזומן ${ils(ev.cashILS)}` }),
    kpi({ label: 'S&P 500 מההון ארוך הטווח', value: T.checkOnly ? 'לא אומת' : pct(T.spPct), level: T.checkOnly ? 'warn' : '', meter: T.checkOnly ? null : T.spPct,
      sub: `יעד ${POLICY.sp500Pct}% עד ${dmy(POLICY.targetDate)}` }),
    kpi({ label: 'מניות בודדות מהתיק', value: pct(ev.sleevePct), sub: 'אין קניות חדשות' }),
    kpi({ label: 'סיכון מתוכנן, כל המניות', value: pct(ev.riskPct, 2), level: lv(ev.riskPct, S.riskCapTotal), meter: ev.riskPct / (S.riskCapTotal * 1.5) * 100, sub: `תקרה ${S.riskCapTotal}% · $${int(ev.riskUSD)}` }),
    kpi({ label: 'סיכון טכנולוגיה וצמיחה', value: pct(ev.techRiskPct, 2), level: lv(ev.techRiskPct, S.riskCapTech), meter: ev.techRiskPct / (S.riskCapTech * 1.5) * 100, sub: `תקרה ${S.riskCapTech}%` }),
    kpi({ label: 'VIX (סגירה)', value: v.close != null ? iso(nf(2).format(v.close)) : '—', level: v.stale ? 'warn' : '', sub: v.stale ? 'נתון חסר או ישן' : `סגירה ${dmy(v.date)} · מידע בלבד` }),
    kpi({ label: `מניות מול S&P 500 מאז ${dmy(S.baselineDate)}`, value: b ? spct(b.excess * 100) : '—', level: b ? (b.excess >= 0 ? 'ok' : 'warn') : '',
      sub: b ? `מניות ${spct(b.sleeve * 100)} · SPY ${spct(b.spy * 100)}` : '' }),
    kpi({ label: 'רווח ממומש השנה', value: sils(T.checkOnly ? ev.journal.ytdRealized : state.account.tax.realizedGainsILS - state.account.tax.realizedLossesILS), sub: T.checkOnly ? 'לפי היומן. המס: לבדוק בדוח הברוקר' : `חבות משוערת ${ils(T.year.dueILS)} · נוכה ${ils(T.year.withheldILS)}` }),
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
    const actions = (raise ? `<button class="btn btn--sm btn--warn" data-act="accept" data-sym="${esc(r.sym)}" type="button">כבר עדכנתי בברוקר ל־${esc(r.suggested)}</button>` : '') +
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
      <td class="num ${r.gainILS < 0 ? 'down' : ''}">${sils(r.gainILS)}<span class="sub">${r.gainPct != null ? spct(r.gainPct, 0) : ''}</span></td>
      <td class="num ${r.trimW ? 'hl-warn' : ''}">${pct(r.weight, 2)}<span class="sub">מקס׳ ${r.maxW}%${r.trimW && ev.verified ? ` · צמצם ${r.trimW}` : ''}</span></td>
      <td class="num ${r.trimR ? 'hl-warn' : ''}">${pct(r.riskPct, 2)}<span class="sub">$${int(r.riskUSD)} · מקס׳ ${r.maxRisk}%${r.trimR && ev.verified ? ` · צמצם ${r.trimR}` : ''}</span></td>
      <td>${badges(r.flags)}</td>
      <td class="actions">${actions}</td></tr>`;
  }).join('');
}

function renderSold() {
  const rows = ev.rows.filter(r => !(r.qty > 0));
  $('#sold-wrap').hidden = !rows.length;
  $('#sold tbody').innerHTML = rows.map(r => `<tr>
    <td><span class="sym">${esc(r.sym)}</span><span class="sym__name">${esc(r.name)}${r.soldDate ? ` · נמכרה ${dmy(r.soldDate)}` : ''}</span></td>
    <td class="num">${px(r.price)}</td><td>${badges(r.flags)}</td>
    <td class="actions"><button class="btn btn--sm btn--ghost" data-act="trade" data-sym="${esc(r.sym)}" type="button">רישום עסקה</button>
    <button class="btn btn--sm btn--ghost" data-act="edit" data-sym="${esc(r.sym)}" type="button">עריכה</button></td></tr>`).join('');
}

function renderOrders() {
  const cell = o => o ? `<td class="num">${px(o.trigger)}</td><td class="num">${o.kind === 'stop' || ev.verified ? int(o.qty) : '—'}</td>` : '<td class="num muted">—</td><td></td>';
  $('#orders tbody').innerHTML = ev.rows.filter(r => r.qty > 0 && r.orders).map(r => {
    const st = r.orders.find(o => o.kind === 'stop'), t1 = r.orders.find(o => o.kind === 'tp1'), t2 = r.orders.find(o => o.kind === 'tp2');
    const plan = r.plan === 'split' ? (r.firstLeg ? 'ביעד 1: חצי, והיתרה עם סטופ' : 'נותרה היתרה: יעד 2') : 'ביעד 1: הכול';
    const note = st.review ? `<span class="hl-warn">סטופ מחושב ${px(st.review)}. הקיים לא שונה</span> · ${plan}` : plan;
    return `<tr><td><span class="sym">${esc(r.sym)}</span></td>${cell(st)}${cell(t1)}${cell(t2)}<td class="small">${note}</td></tr>`;
  }).join('');
}

const span = r => Math.round(r.low) === Math.round(r.high) ? sils(r.low) : `${sils(r.low)} עד ${sils(r.high)}`;
function renderTransition() {
  const T = ev.transition, months = T.months > 0 ? `בעוד ${iso(nf(1).format(T.months))} חודשים` : 'התאריך עבר';
  $('#tr-policy').innerHTML = `היעד: ${POLICY.sp500Pct}% מההון ארוך הטווח ב־S&P 500 עד ${dmy(POLICY.targetDate)}, ${months}. ${POLICY.keep.join(', ')} נשאר. כסף חדש ל־${POLICY.newMoney} בלבד. אין קניות חדשות של מניות בודדות או Net-Net.`;
  $('#tr-wrap').hidden = T.checkOnly || !T.rest.length;
  if (T.checkOnly) {
    $('#tr-body').innerHTML = `<p><strong>המלצת בדיקה בלבד.</strong> להשלים או לתקן לפני כל פעולה:</p><ul class="gaps">${T.gaps.map(g => `<li>${esc(g.replace(/account\.[\w.]+(, )?|cashILS|costILS/, '').replace(' ()', ''))}</li>`).join('')}</ul>`;
    $('#tr-note').textContent = 'עד אז לא מוצגים כמויות, סכומי מכירה או אומדן מס. התראות הסטופ והיעדים ממשיכות לפעול.';
    return;
  }
  $('#tr-body').innerHTML = `<dl class="kv"><dt>הון ארוך טווח</dt><dd>${ils(T.longILS)}</dd><dt>כרית חירום וצרכים קרובים, מחוץ להון הארוך</dt><dd>${ils(T.reserveILS)}</dd>
    <dt>כבר ב־S&P 500</dt><dd>${ils(T.spILS)} (${pct(T.spPct)})</dd><dt>מזומן מסולק ל־${POLICY.newMoney}</dt><dd>${ils(T.newMoneyILS)}</dd>
    ${T.pendingILS > 0.5 ? `<dt>מזומן שעדיין לא מסולק</dt><dd>${ils(T.pendingILS)}</dd>` : ''}${T.reserveShortILS > 0 ? `<dt class="hl-warn">חסר לכרית ולצרכים הקרובים</dt><dd>${ils(T.reserveShortILS)}</dd>` : ''}
    <dt>מחוץ ל־S&P 500</dt><dd>${ils(T.restILS)}</dd>${T.rest.length ? `<dt>קצב ממוצע נדרש בחודש</dt><dd>${ils(T.paceILS)}</dd><dt>מס נוסף משוער אם הכול יימכר היום</dt><dd>${span(T.taxAll)}</dd>` : ''}</dl>`;
  $('#tr-table tbody').innerHTML = T.rest.map(h => { const x = state.stocks.find(s => s.sym === h.id); return `<tr><td class="sym">${esc(h.id)}</td><td class="num">${ils(h.ils)}</td>
    <td class="num">${span({ low: Math.min(h.gain.ils, h.gain.usd), high: Math.max(h.gain.ils, h.gain.usd) })}</td><td class="num">${span(h.tax)}</td>
    <td>${x ? `<button class="btn btn--sm btn--ghost" data-act="trade" data-sym="${esc(h.id)}" type="button">רישום עסקה</button>` : ''}</td></tr>`; }).join('');
  $('#tr-note').textContent = 'לא פקודות. הטווח נובע משתי שיטות: רווח בשקלים, ורווח במטבע הנייר לפי שער היום. המס מחושב אחרי קיזוז הפסדי השנה, בלי מס יסף ועמלות. הברוקר קובע את הסכום.';
}

const ACCOUNT_FIELDS = [['cashILS', 'מזומן כולל בחשבון (₪)'], ['settledCashILS', 'מתוכו מסולק (₪)'], ['emergencyILS', 'כרית חירום בתיק הזה (₪)'], ['nearTermILS', 'צרכים קרובים (₪)'],
  ['tax.ratePct', 'שיעור מס רווחי הון (%)'], ['tax.realizedGainsILS', 'רווח ממומש השנה (₪)'], ['tax.realizedLossesILS', 'הפסד ממומש השנה (₪, חיובי)'], ['tax.carriedLossesILS', 'הפסד מועבר משנים קודמות (₪, חיובי)'], ['tax.withheldILS', 'מס שכבר נוכה השנה (₪)']];
const acc = k => k === 'cashILS' ? state.cashILS : k.startsWith('tax.') ? state.account?.tax?.[k.slice(4)] : state.account?.[k];
function renderAccount() {
  const f = $('#account-form'), A = state.account || {};
  if (!f.contains(document.activeElement)) f.innerHTML = ACCOUNT_FIELDS.map(([k, l]) => `<div class="field"><label for="acc-${k}">${l}</label><input id="acc-${k}" data-acc="${k}" type="number" inputmode="decimal" min="0" step="any" value="${esc(acc(k) ?? '')}"></div>`).join('');
  $('#verify-state').innerHTML = A.verifiedOn ? `אומת ב־${dmy(A.verifiedOn)}. בתוקף ${POLICY.dataMaxAgeDays} ימים.` : 'לא אומת, או שהנתונים השתנו מאז האימות.';
  const H = [...state.stocks.filter(x => x.qty > 0), ...state.etfs, ...state.funds].filter(x => !isSp500(x));
  $('#lots').innerHTML = H.map(x => `<li><span><bdi>${esc(x.sym || x.name)}</bdi> · <span class="muted small">${x.lots?.length ? (x.lots.length === 1 ? 'שכבה אחת' : `${iso(x.lots.length)} שכבות`) : 'חסרות'}</span></span>
    <button class="btn btn--sm btn--ghost" data-act="lots" data-id="${esc(x.sym || x.id)}" type="button">עריכת שכבות</button></li>`).join('') || '<li class="muted small">אין אחזקות שדורשות שכבות מס.</li>';
}
function changed() { if (state.account) state.account.verifiedOn = null; }   // נתון השתנה: האימות הקודם לא תקף

function renderFunds() {
  const fx = ev.fx;
  const V = { exit: '<span class="badge badge--danger">עומדת בתנאי יציאה</span>', hold: '<span class="badge badge--success">להחזיק</span>', watch: '<span class="badge">מעקב</span>', data: '<span class="badge badge--warn">חסר נתון</span>' };
  const NEW = `${POLICY.newMoney}.L`, etfs = ev.etfRows.some(e => e.sym === NEW) ? ev.etfRows : [...ev.etfRows, { sym: NEW, name: 'כסף חדש', qty: 0, sp500: true, valueILS: 0, price: null }];
  const etf = etfs.map(e => `<tr><td><span class="sym">${esc(e.sym)}</span><span class="sym__name">${esc(e.name)} · ${int(e.qty)} יח׳ · $${px(e.price)}</span></td>
    <td class="num">${ils(e.valueILS)}</td><td class="num">${pct(e.valueILS / ev.pvILS * 100, 2)}</td><td class="num">${sils(e.gainILS)}</td>
    <td class="num"><label class="small" for="eq-${esc(e.sym)}">כמות</label> <input class="in-sm" id="eq-${esc(e.sym)}" data-etf="${esc(e.sym)}" type="number" min="0" step="any" value="${esc(e.qty)}"></td><td></td><td></td><td>${e.sp500 ? '<span class="badge badge--success">S&amp;P 500</span>' : '<span class="badge">כלול במעבר</span>'}</td></tr>`);
  const funds = ev.fundRows.map(f => `<tr><td>${esc(f.name)}<span class="sym__name">${esc(f.type)} · ${int(f.units)} יח׳${f.live ? ' · מתעדכן לפי המדד' : ` · מחיר מ־${dmy(f.priceDate)}`}</span></td>
    <td class="num">${ils(f.value)}</td><td class="num">${pct(f.weight, 2)}</td>
    <td class="num ${f.gainILS < 0 ? 'down' : ''}">${sils(f.gainILS)}<span class="sub">${f.costILS ? spct((f.value / f.costILS - 1) * 100, 0) : ''}</span></td>
    <td class="num"><label class="sr-only" for="fp-${esc(f.id)}">מחיר ${esc(f.name)} באגורות</label><input class="in-sm" id="fp-${esc(f.id)}" data-fund="${esc(f.id)}" data-k="priceILA" type="number" step="any" value="${esc(f.priceILA)}"></td>
    <td>${f.kind === 'index' ? '' : `<label class="sr-only" for="fb-${esc(f.id)}">תאריך קנייה</label><input class="in-sm" id="fb-${esc(f.id)}" data-fund="${esc(f.id)}" data-k="buyDate" type="date" value="${esc(f.buyDate || '')}">`}</td>
    <td class="num">${f.lag != null ? `${pct(f.fundAnn)} מול ${pct(f.benchAnn)}<span class="sub">${esc(f.benchName)}</span>` : '—'}</td>
    <td>${f.sp500 ? '<span class="badge badge--success">S&amp;P 500</span>' : f.kind === 'index' ? '<span class="badge">כלול במעבר</span>' : `${V[f.verdict]}<span class="sub wrap">${esc(f.why)}</span>
      <label class="check check--sm"><input type="checkbox" data-fund="${esc(f.id)}" data-k="changeFlag" ${f.changeFlag ? 'checked' : ''}> שינוי מנהל/אסטרטגיה</label>`}</td></tr>`);
  $('#funds tbody').innerHTML = [...etf, ...funds].join('');
  const F = ev.funds;
  $('#fund-caps').innerHTML = `תקרות: לונג/שורט ביחד עד ${F.lsCap}% מהתיק (עכשיו ${pct(F.lsW)}${F.lsW > F.lsCap ? ' <span class="hl-warn">מעל</span>' : ''}). קרן פעילה עד ${F.actCap}% (עכשיו ${pct(F.actW)}). ` +
    `יציאה מקרן נעשית בבקשת פדיון, לא בפקודת סטופ. כדאי לבדוק מראש תקופת הודעה, עמלת פדיון ומיסוי.`;
}

function renderJournal() {
  const j = ev.journal;
  $('#journal-stats').innerHTML = [
    kpi({ label: 'עסקאות סגורות', value: int(j.trades), sub: 'צריך כ־30 לפני מסקנה' }),
    kpi({ label: 'אחוז הצלחה', value: j.winRate != null ? pct(j.winRate * 100, 0) : '—', sub: 'נקודת איזון ב־2:1 היא כ־33%' }),
    kpi({ label: 'ממוצע R לעסקה', value: j.avgR != null ? iso(nf(2).format(j.avgR) + 'R') : '—', sub: 'מעל 0 אחרי עלויות = יש יתרון' })
  ].join('');
  const tb = $('#journal tbody');
  if (!state.journal.length) { tb.innerHTML = '<tr><td colspan="9" class="skeleton">עדיין אין עסקאות. כל מכירה או קנייה נרשמת דרך "מכירה/קנייה".</td></tr>'; return; }
  tb.innerHTML = [...state.journal].reverse().map(e => `<tr><td>${dmy(e.date)}</td><td class="sym">${esc(e.sym)}</td>
    <td>${e.side === 'sell' ? 'מכירה' : 'קנייה'}</td><td class="num">${int(e.qty)}</td><td class="num">${px(e.price)}</td>
    <td class="num">${e.rMult != null ? iso(nf(2).format(e.rMult)) : '—'}</td><td class="num">${sils(e.realizedILS)}</td><td class="small">${esc(e.reason || '')}</td>
    <td><button class="btn btn--sm btn--danger-ghost" data-act="deltrade" data-id="${e.id}" type="button" aria-label="מחיקת רשומה">מחיקה</button></td></tr>`).join('');
}

const SETTINGS_FIELDS = [
  ['fee', 'עמלת מכירה ($)'], ['riskCapTotal', 'תקרת סיכון כוללת (%)'], ['riskCapTech', 'תקרת סיכון טק (%)'],
  ['riskCapStock', 'סיכון למניה (%)'], ['riskCapStockVol', 'סיכון למניה תנודתית (%)'],
  ['weightCapStock', 'משקל מקס׳ למניה (%)'], ['weightCapStockVol', 'משקל מקס׳ תנודתית (%)'],
  ['splitMinUSD', 'פיצול יציאה מעל ($)'], ['gapPctVol', 'פער דוח, תנודתית (%)'], ['gapPct', 'פער דוח, רגילה (%)'], ['gapRiskCap', 'סיכון פער מקס׳ לפני דוח (%)'],
  ['raiseMinPct', 'סף התראה להעלאת סטופ (%)'], ['nearTargetPct', 'התראה מוקדמת לפני יעד (%)'], ['cashRate', 'ריבית פיקדון להשוואה (%)'],
  ['refreshMinutes', 'רענון ברקע (דקות)']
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
  const oldStop = x.stop, was = `${x.qty}|${x.costILS}`;
  Object.assign(x, {
    name: str('name') || sym, qty: num('qty') ?? 0, costILS: num('costILS'), stop: num('stop'), t1: num('t1'), t2: num('t2'), reentry: num('reentry'),
    initialStop: num('initialStop') ?? num('stop'), ref: num('ref'), R: num('R'), earnDate: str('earnDate'),
    partialDate: str('partialDate'), soldDate: str('soldDate'), trailDate: str('trailDate'),
    exitPlan: fd.get('exitPlan'), volatile: fd.get('volatile') === 'on', tech: fd.get('tech') === 'on', thesisBroken: fd.get('thesisBroken') === 'on'
  });
  if (oldStop != null && x.stop != null && x.stop < oldStop && x.qty > 0 &&
      !confirm(`הסטופ יורד מ־${oldStop} ל־${x.stop}. לפי הכללים לא מורידים סטופ פעיל. לשמור בכל זאת?`)) x.stop = oldStop;
  if (x.stop !== oldStop) x.stopUpdatedAt = todayISO();
  if (`${x.qty}|${x.costILS}` !== was) changed();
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
  const defQty = qty || (r.qty > 0 && ev.verified ? (r.firstLeg && r.price >= r.t1 ? Math.floor(r.qty / 2) : r.qty) : '');
  $('#trade-title').textContent = `רישום עסקה: ${sym}`;
  $('#trade-fields').innerHTML = `
    <div class="field"><label for="t-side">פעולה</label><select id="t-side" name="side"><option value="sell" ${side === 'sell' ? 'selected' : ''}>מכירה</option><option value="buy" ${side === 'buy' ? 'selected' : ''}>קנייה</option></select></div>
    <div class="field"><label for="t-qty">כמות (מחזיק ${r.qty})</label><input id="t-qty" name="qty" type="number" min="1" step="1" value="${esc(defQty)}" required></div>
    <div class="field"><label for="t-price">מחיר ביצוע ($)</label><input id="t-price" name="price" type="number" step="any" value="${esc(r.price ? r2(r.price) : '')}" required></div>
    <div class="field"><label for="t-date">תאריך</label><input id="t-date" name="date" type="date" value="${todayISO()}" required></div>
    <div class="field wide"><label for="t-reason">סיבה</label><select id="t-reason" name="reason">
      ${['סטופ', 'יעד 1', 'יעד 2', 'סטופ נגרר', 'מעבר ל־S&P 500', 'צמצום לפני דוח', 'תזה נפגעה', 'קיזוז מס', 'אחר'].map(s => `<option>${s}</option>`).join('')}</select></div>
    <p class="muted small wide">רישום של עסקה שכבר בוצעה בברוקר. לא נשלחת פקודה. מכירה חלקית מפעילה סטופ נגרר ליתרה. השער לחישוב: ${iso(nf(3).format(ev.fx))}. אחרי הרישום צריך לאמת שוב את היתרות.</p>
    ${entryPlanHTML(r)}`;
  $('#trade').showModal();
}

// נרשמה קנייה שכבר בוצעה: סטופ = min(שפל 10 ימים − 0.5×ATR, מחיר − 2×ATR), יעדים 2R/3R. להגנה בלבד: אין כאן כמות לקנייה
function entryPlan(r) {
  const done = r.d?.done, atr = r.atr;
  if (!done?.length || !atr || !r.price) return null;
  const stop = r2(Math.min(Math.min(...done.slice(-10).map(b => b.l)) - 0.5 * atr, r.price - 2 * atr)), R = r.price - stop;
  return { stop, R: r2(R), ref: r2(r.price), t1: r2(r.price + 2 * R), t2: r2(r.price + 3 * R) };
}
function entryPlanHTML(r) {
  const p = !(r.qty > 0) && entryPlan(r);   // רק לפוזיציה חדשה: תוספת למניה קיימת לא משנה סטופ או יעד
  return `<div class="wide entry-plan"><p class="err small">לפי המדיניות אין קניות חדשות של מניות בודדות. כסף חדש נכנס ל־${POLICY.newMoney}.</p>${p ? `<dl class="kv"><dt>סטופ התחלתי מחושב</dt><dd>${px(p.stop)}</dd><dt>יעד 1 / יעד 2</dt><dd>${px(p.t1)} / ${px(p.t2)}</dd></dl>
    <label class="check"><input type="checkbox" name="applyLevels"> אם נרשמת קנייה: להחיל סטופ ויעדים אלה</label>` : ''}</div>`;
}

/* ---------- אירועים ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const sym = b.dataset.sym;
  if (b.dataset.act === 'edit') openEdit(sym);
  if (b.dataset.act === 'lots') openLots(b.dataset.id);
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
      state.stocks = state.stocks.filter(s => s.sym !== editing); changed(); await saveState(state); $('#edit').close(); refresh({ fetch: false });
    }
  }
});
$('#trade-form').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'save') return;
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const had = ev.rows.find(x => x.sym === trading)?.qty > 0;
    const t = recordTrade(state, { sym: trading, side: fd.get('side'), qty: Number(fd.get('qty')), price: Number(fd.get('price')), date: fd.get('date'), reason: fd.get('reason'), fx: ev.fx });
    if (t.side === 'buy' && !had && fd.get('applyLevels') === 'on') {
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
$('#account-form').addEventListener('change', async e => {
  const k = e.target.dataset.acc; if (!k) return;
  const v = e.target.value === '' ? null : Number(e.target.value);
  state.account ??= {}; if (k === 'cashILS') state.cashILS = v; else if (k.startsWith('tax.')) (state.account.tax ??= {})[k.slice(4)] = v; else state.account[k] = v;
  changed(); await saveState(state); refresh({ fetch: false });
});
$('#account-form').addEventListener('submit', e => e.preventDefault());
$('#verify-today').addEventListener('click', async () => {
  const miss = ACCOUNT_FIELDS.filter(([k]) => !Number.isFinite(acc(k)));
  if (miss.length) return toast(`חסר: ${miss[0][1]}`);
  if (!confirm('בדקת היום מול הברוקר את כל הכמויות, המזומן ונתוני המס?')) return;
  state.account.verifiedOn = todayISO(); state.account.tax.year = Number(todayISO().slice(0, 4));
  await saveState(state); refresh({ fetch: false });
});

/* ---------- שכבות מס ---------- */
let lotsFor = null;
const holding = id => state.stocks.find(x => x.sym === id) || state.etfs.find(x => x.sym === id) || state.funds.find(x => x.id === id);
function openLots(id) {
  const x = holding(id); if (!x) return; lotsFor = id;
  const fund = x.units != null;
  $('#lots-title').textContent = `שכבות מס: ${x.sym || x.name}`;
  $('#lots-text').value = (x.lots || []).map(l => [l.date, l.qty, l.cost, l.fx].join(', ')).join('\n');
  $('#lots-help').textContent = `סכום הכמויות צריך להיות ${fund ? x.units : x.qty}. ${fund ? 'קרן בשקלים: השער הוא 1.' : 'השער הוא שקלים לדולר ביום הקנייה.'} העלות הכוללת בשקלים אצל הברוקר: ${x.costILS ?? 'חסרה, להשלים בעריכה'}.`;
  $('#lots-dialog').showModal();
}
$('#lots-form').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'save') return;
  e.preventDefault();
  const x = holding(lotsFor), lots = $('#lots-text').value.split('\n').filter(l => l.trim()).map(l => { const [date, qty, cost, fx] = l.split(',').map(v => v.trim()); return { date, qty: Number(qty), cost: Number(cost), fx: Number(fx ?? (x.units != null ? 1 : NaN)) }; });
  const g = lotGaps({ x: { ...x, lots }, id: x.sym || x.name, qty: x.units ?? x.qty, fund: x.units != null }, todayISO());
  if (lots.length && g.length) return toast(g[0]);
  x.lots = lots; changed(); await saveState(state); $('#lots-dialog').close(); refresh({ fetch: false });
});
$('#funds').addEventListener('change', async e => {
  if (e.target.dataset.etf) {   // רישום של כמות שכבר קיימת אצל הברוקר
    const sym = e.target.dataset.etf, q = Number(e.target.value); let x = state.etfs.find(s => s.sym === sym);
    if (!(q >= 0)) return toast('כמות לא תקינה');
    if (!x) { x = { sym, name: 'iShares Core S&P 500 UCITS', costILS: null }; state.etfs.push(x); }
    x.qty = q; changed(); await saveState(state); return refresh({ fetch: !data?.[sym] });
  }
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
