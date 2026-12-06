// Recorded-position tracker. Private data stays in this browser's localStorage only; nothing is uploaded.
// Aggregation policy: every purchase lot is tracked and signalled on its own (own price target, own calendar deadline).
// Company-level rules (NNWC per share, fundamental deterioration) apply to every lot of that company at once.
import { evaluateLot, isNum } from './lib/rules.js';
import { calendarDeadline, nyDate } from './lib/calendar.js';

const KEY = 'netnet.lots.v1';
const load = () => { try { const j = JSON.parse(localStorage.getItem(KEY)); if (j && Array.isArray(j.lots)) return { lots: j.lots, events: j.events || [] }; } catch {} return { lots: [], events: [] }; };
const save = st => localStorage.setItem(KEY, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), ...st }));
const RULE_HE = { GAIN_50: 'יעד רווח 50%', NNWC_REACHED: 'המחיר הגיע ל־NNWC למניה', CALENDAR_DEADLINE: 'מועד קלנדרי (סוף השנה השנייה)', FUNDAMENTAL_DETERIORATION: 'רווח או FCF שנתי ≤ 0 בדוח חדש' };
const ALERT_HE = { LOT_INCOMPLETE: 'רשומה חסרה: נדרשים תאריך ומחיר קנייה', PRICE_MISSING: 'אין מחיר עדכני בתמונת המצב', NNWC_TARGET_UNAVAILABLE: 'אין NNWC מאומת למניה: יעד הנכסים לא ידוע',
  NNWC_TARGET_BOUNDS_REVIEW: 'המחיר בין החסם התחתון לעליון של NNWC למניה: נדרשת בדיקה', NEW_REPORT_NEEDS_VERIFICATION: 'דוח חדש בלי רווח/FCF מאומתים: נדרשת בדיקה',
  NOT_IN_SNAPSHOT: 'הסימול לא נמצא בתמונת המצב הנוכחית', DETAILS_UNAVAILABLE: 'פרטי החברה לא נטענו' };

function companyFor(d, symbol) {
  if (!d) return null;
  const fcfExact = isNum(d.fcf?.lo) && d.fcf.lo === d.fcf.hi ? d.fcf.hi : isNum(d.fcf?.hi) && d.fcf.hi <= 0 ? d.fcf.hi : null;
  const filed = [...(d.earnings?.parts || []), ...(d.fcf?.parts || [])].map(p => p.filed).filter(Boolean).sort().at(-1) || d.latestFiled;
  const aligned = !(d.outstanding || []).some(o => /PERIOD_OLDER_THAN_LATEST_REPORT/.test(o));
  return {
    nnwcPerUnit: d.nnwcPerUnit?.[symbol] ?? null,
    reports: filed ? [{ filed, periodEnd: d.earnings?.end ?? d.fcf?.period?.end ?? null, ttmEarnings: d.earnings?.value ?? null, ttmFcf: fcfExact,
                        verified: aligned && isNum(d.earnings?.value) && isNum(fcfExact) }] : []
  };
}

export async function renderPositions(el, ctx) {
  const { S, getDetails, esc, price, d8, sym } = ctx;
  const st = load();
  let details = null, detailErr = null;
  if (st.lots.length && S.meta) { try { details = await getDetails(); } catch (e) { detailErr = e.message; } }
  const today = nyDate();
  const evals = st.lots.map(l => {
    const row = S.bySym.get(l.symbol);
    const d = row && details ? details[row.issuerKey] : null;
    const co = companyFor(d, l.symbol);
    const r = evaluateLot(l, row ? { price: row.price, date: row.priceTime?.slice(0, 10) } : null, co, today);
    if (!row) r.alerts.push({ code: 'NOT_IN_SNAPSHOT' });
    else if (!d) r.alerts.push({ code: 'DETAILS_UNAVAILABLE' });
    return { l, row, co, r };
  });
  // Event history: the first time each signal is seen for a lot.
  let changed = false;
  for (const { l, r } of evals) for (const s of r.signals) {
    if (!st.events.some(e => e.lotId === l.id && e.rule === s.rule)) { st.events.push({ lotId: l.id, symbol: l.symbol, rule: s.rule, signalAt: s.at || null, firstSeen: new Date().toISOString(), snapshotId: S.meta?.snapshotId ?? null }); changed = true; }
  }
  if (changed) save(st);

  el.innerHTML = `<div class="card"><div class="card__head"><h2 id="h-positions">מעקב פוזיציות רשומות</h2>
      <span><button class="btn btn--sm" id="p-export" type="button">ייצוא JSON</button>
      <label class="btn btn--sm" for="p-import">ייבוא JSON</label><input id="p-import" type="file" accept="application/json,.json" hidden>
      ${st.lots.length ? '<button class="btn btn--sm btn--danger" id="p-clear" type="button">מחיקת הכול</button>' : ''}</span></div>
    <p class="notice"><b>אין סטופ לוס באחוזים בגרסה הזו.</b> הכללים: יעד 50%, NNWC למניה, מועד קלנדרי ויציאה פונדמנטלית. ירידת מחיר לבדה לא מייצרת אות. זו אינה אסטרטגיה בסיכון נמוך.</p>
    <p class="muted small">הרשומות נשמרות רק ב־localStorage של הדפדפן הזה, ולא עולות ל־GitHub. מחיקת נתוני הדפדפן, מצב גלישה פרטית או מכשיר אחר לא יכילו אותן: ייצאו קובץ גיבוי.
    כל קנייה נרשמת כמנה נפרדת, עם יעד ומועד משלה. כללי NNWC והיציאה הפונדמנטלית חלים על כל המנות של אותה חברה. יעדי מחיר הם תשואת מחיר בלבד, בלי דיבידנדים, מס ועמלות. אין חיבור לברוקר ואין ביצוע פקודות.</p>
    ${detailErr ? `<p class="notice">פרטי החברות לא נטענו: ${esc(detailErr)}</p>` : ''}
    <form id="p-form" class="controls" autocomplete="off">
      <label class="field">סימול<input name="symbol" required maxlength="10" pattern="[A-Za-z.\\-]+" dir="ltr" style="width:110px"></label>
      <label class="field">תאריך קנייה<input name="date" type="date" required max="${today}"></label>
      <label class="field">מחיר למניה/ADS ($)<input name="price" type="number" step="any" min="0.0001" required dir="ltr" style="width:130px"></label>
      <label class="field">כמות<input name="qty" type="number" step="any" min="0" dir="ltr" style="width:110px"></label>
      <label class="field">הערה<input name="note" maxlength="140" style="width:180px"></label>
      <button class="btn btn--primary" type="submit">הוספת מנה</button>
    </form>
    <p class="muted small" id="p-msg" role="status"></p>
    ${st.lots.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>סימול</th><th>קנייה</th><th class="num">מחיר קנייה</th><th class="num">כמות</th><th class="num">מחיר נוכחי</th>
      <th class="num">יעד 50%</th><th class="num">יעד NNWC למניה</th><th>מועד קלנדרי</th><th>מצב פונדמנטלי</th><th>אותות</th><th>התראות בדיקה</th><th></th></tr></thead><tbody>
      ${evals.map(({ l, row, co, r }) => { const dl = calendarDeadline(l.date); const n = co?.nnwcPerUnit; const rep = co?.reports?.[0];
        const chg = row && isNum(row.price) ? (row.price / l.price - 1) : null;
        return `<tr><td>${sym(l.symbol)}${l.note ? `<div class="muted small">${esc(l.note)}</div>` : ''}</td><td>${d8(l.date)}</td><td class="num">${price(l.price)}</td><td class="num">${isNum(l.qty) ? l.qty : '—'}</td>
          <td class="num">${row ? price(row.price) : '—'}${isNum(chg) ? `<div class="small num">${chg >= 0 ? '+' : '−'}${Math.abs(100 * chg).toFixed(1)}%</div>` : ''}</td>
          <td class="num">${price(l.price * 1.5)}</td>
          <td class="num">${n && (isNum(n.lo) || isNum(n.hi)) ? (isNum(n.lo) && n.lo === n.hi ? price(n.lo) : `${isNum(n.lo) ? '≥ ' + price(n.lo) : ''}${isNum(n.lo) && isNum(n.hi) ? '<br>' : ''}${isNum(n.hi) ? '≤ ' + price(n.hi) : ''}`) : '<span class="muted">לא ידוע</span>'}</td>
          <td>${dl ? `${d8(dl.nominal)}<div class="small muted">יום מסחר: ${d8(dl.session)}</div>` : '—'}</td>
          <td class="small">${rep ? `רווח ${rep.ttmEarnings == null ? '—' : ctx.usd(rep.ttmEarnings)} · FCF ${rep.ttmFcf == null ? '—' : ctx.usd(rep.ttmFcf)}<div class="muted">דוח ${d8(rep.filed)} · ${rep.verified ? 'אוטומטי מ־SEC' : 'לא מאומת'}</div>` : '—'}</td>
          <td>${r.signals.length ? r.signals.map(s => `<span class="badge tone-good" title="${esc(s.at || '')}"><i aria-hidden="true">!</i>יציאה: ${esc(RULE_HE[s.rule])}</span>`).join('<br>') : '<span class="muted small">אין</span>'}</td>
          <td class="small">${r.alerts.map(a => esc(ALERT_HE[a.code] || a.code)).join('<br>') || '—'}</td>
          <td><button class="btn btn--sm btn--ghost" data-del="${esc(l.id)}" type="button" aria-label="מחיקת המנה">מחיקה</button></td></tr>`; }).join('')}
      </tbody></table></div>` : '<div class="empty"><strong>אין פוזיציות רשומות</strong>אין כאן החזקות לדוגמה. הוסיפו מנה עם תאריך ומחיר הקנייה בפועל.</div>'}
    </div>
    <div class="card"><h2>יומן אירועים</h2>
      ${st.events.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>נראה לראשונה</th><th>סימול</th><th>כלל</th><th>מועד האות</th><th>תמונת מצב</th></tr></thead><tbody>
        ${[...st.events].reverse().map(e => `<tr><td>${ctx.dt(e.firstSeen)}</td><td>${sym(e.symbol)}</td><td>${esc(RULE_HE[e.rule] || e.rule)}</td><td>${d8(e.signalAt)}</td><td class="small">${esc(e.snapshotId || '')}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">אין אירועים עדיין.</p>'}
      <p class="muted small">אות יציאה הוא התראה למשתמש בלבד. ההחלטה והביצוע בברוקר הם ידניים.</p></div>`;

  const msg = t => { el.querySelector('#p-msg').textContent = t; };
  el.querySelector('#p-form').addEventListener('submit', e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const lot = { id: crypto.randomUUID?.() || String(Date.now()), symbol: String(f.get('symbol')).trim().toUpperCase(), date: f.get('date'),
                  price: Number(f.get('price')), qty: f.get('qty') === '' ? null : Number(f.get('qty')), note: String(f.get('note') || ''), createdAt: new Date().toISOString() };
    if (!lot.symbol || !lot.date || !(lot.price > 0)) { msg('נדרשים סימול, תאריך ומחיר קנייה חיובי.'); return; }
    if (lot.date > today) { msg('תאריך קנייה לא יכול להיות בעתיד.'); return; }
    st.lots.push(lot); save(st); renderPositions(el, ctx);
  });
  el.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    if (!confirm('למחוק את המנה?')) return;
    st.lots = st.lots.filter(l => l.id !== b.dataset.del); st.events = st.events.filter(x => x.lotId !== b.dataset.del); save(st); renderPositions(el, ctx);
  }));
  el.querySelector('#p-clear')?.addEventListener('click', () => { if (confirm('למחוק את כל הפוזיציות והאירועים מהדפדפן הזה? מומלץ לייצא קודם.')) { localStorage.removeItem(KEY); renderPositions(el, ctx); } });
  el.querySelector('#p-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), ...load() }, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `netnet-positions-${today}.json` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  el.querySelector('#p-import').addEventListener('change', async e => {
    const file = e.target.files?.[0]; if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      if (!Array.isArray(j.lots)) throw new Error('חסר מערך lots');
      for (const l of j.lots) if (!l.id || !l.symbol || !/^\d{4}-\d{2}-\d{2}$/.test(l.date) || !(Number(l.price) > 0)) throw new Error(`מנה לא תקינה: ${JSON.stringify(l).slice(0, 80)}`);
      if (st.lots.length && !confirm(`הייבוא יחליף ${st.lots.length} מנות קיימות ב־${j.lots.length} מנות מהקובץ. להמשיך?`)) return;
      save({ lots: j.lots.map(l => ({ ...l, symbol: String(l.symbol).toUpperCase(), price: Number(l.price) })), events: Array.isArray(j.events) ? j.events : [] });
      renderPositions(el, ctx);
    } catch (err) { msg(`הייבוא נכשל: ${err.message}`); }
  });
  if (ctx.pendingSymbol) { el.querySelector('[name=symbol]').value = ctx.pendingSymbol; el.querySelector('[name=date]').focus(); }
}
