// Net-Net research page logic. Reads window.NETNET_DATA (research-data.js, built by build.mjs). Public market data only:
// no holdings, orders, alerts or account data.
{
const DATA = window.NETNET_DATA;
const EMBED = new URLSearchParams(location.search).get('embed') === '1';
if (EMBED) {
  document.documentElement.classList.add('embed'); document.documentElement.dataset.theme = 'dark';
  if (parent !== window && 'ResizeObserver' in window) {
    let last = 0;
    new ResizeObserver(() => { const h = Math.ceil(document.documentElement.scrollHeight); if (h !== last) { last = h; parent.postMessage({ type: 'netnet-height', h }, '*'); } }).observe(document.body);
  }
}
const D = DATA.rows, COV = DATA.cov;
const STL = { ver: 'אומתה מול המקור', pass: 'עברה סינון ראשוני', fail: 'לא עברה' };
const STC = { ver: 'ok', pass: 'syn', fail: 'bad' };
const SCR = { all: 'כל המסננים', nn: 'Net-Net (גרהם)', r4: 'תזרים ומכפיל: 4 החוקים', int: 'מעניינת', near: 'כמעט' };
const RGN = { us: 'ארה״ב', ca: 'קנדה', eu: 'אירופה', il: 'ישראל' };
const ST = { C: 'עובר', F: 'נכשל', U: 'לא הוכרע' };
const CUR = { USD: '$', CAD: 'C$', EUR: '€', SEK: 'SEK ', NOK: 'NOK ', DKK: 'DKK ', ISK: 'ISK ', ILA: 'אג׳ ', ILS: '₪', GBp: 'פני ' };
const PAGE = 40;
const S = { st: 'all', region: 'all', scr: 'all', q: '', sort: null, dir: 1, sel: null, lim: PAGE };
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const DASH = '<span class="dim">—</span>';
const N = (v, d = 1) => v == null ? DASH : `<span class="num${v < 0 ? ' neg' : ''}">${(+v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}</span>`;
const P = v => v == null ? DASH : `<span class="num${v < 0 ? ' neg' : ''}">${Math.round(v * 100)}%</span>`;
const f0 = x => `<span class="num">${(x || 0).toLocaleString('en-US')}</span>`;
const fmtD = s => s ? s.split('-').reverse().map(x => +x).join('.') : '';
const per = d => esc((d.per || '').split('..').map(fmtD).join(' עד '));
const yld = d => d.fcfN == null || !d.cap ? null : d.fcfN / d.cap;
const inScr = (d, k) => k === 'all' || (k === 'nn' ? d.nn === 'C' : k === 'r4' ? d.list === 'confirmed' : k === 'int' ? d.list === 'interesting' : d.list === 'near');
const pips = s => `<span class="pips">${[...s].map((c, i) => `<span class="pip ${c}" title="כלל ${i + 1}: ${ST[c]}">${i + 1}</span>`).join('')}</span>`;
const stChip = d => `<span class="chip ${STC[d.st]}" title="${esc(d.stWhy)}">${STL[d.st]}</span>`;
const nnCell = d => d.lender ? '<span class="dim" title="מלווה: NCAV לא רלוונטי">מלווה</span>'
  : `<span class="nn ${d.nn}" title="${esc(d.nn === 'C' ? 'שווי שוק עד ⅔ מה-NCAV' : d.nnWhy || ST[d.nn])}">${d.nnR == null ? (d.ncav != null && d.ncav <= 0 ? 'שלילי' : '—') : `<span class="num">${d.nnR.toFixed(2)}</span>`}</span>`;
const liqS = d => d.liq == null ? DASH : `<span class="num">$${d.liq >= 1e6 ? (d.liq / 1e6).toFixed(1) + 'M' : Math.round(d.liq / 1000) + 'k'}</span>`;
const pxs = d => d.px == null ? '—' : `${CUR[d.cur] ?? d.cur + ' '}${d.px}`;
const cnt = f => D.filter(f).length;
const key = d => d.ex + '|' + d.t;
const src = d => d.sc === 'SEC' ? 'SEC' : 'Yahoo';

// Header: price date and the real coverage per region. A region with no scanned venue says so; Israel says partial.
$('meta').innerHTML = `<span class="chip">סגירה <span class="num">${fmtD(DATA.priceDate)}</span></span>` +
  Object.entries(COV).map(([k, c]) => !c.v.some(v => v.scr) ? `<span class="chip syn">${RGN[k]}: לא נסרקה</span>`
    : k === 'il' ? `<span class="chip syn">${RGN[k]}: כיסוי חלקי, ${f0(c.n)} מתוך ${f0(c.iss)} ברשימה חיצונית</span>`
      : `<span class="chip">${RGN[k]}: ${f0(c.n)} מתוך ${f0(c.iss)}</span>`).join('');

const seg = (el, k, opts) => {
  el.innerHTML = opts.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${S[k] === v}">${t}</button>`).join('');
  el.onclick = e => { const b = e.target.closest('button'); if (!b) return; S[k] = b.dataset.v; S.lim = PAGE; seg(el, k, opts); render(); };
};
const c = n => ` <span class="num dim">${n}</span>`;
seg($('fStatus'), 'st', [['all', 'הכול' + c(D.length)], ...Object.keys(STL).map(k => [k, STL[k] + c(cnt(d => d.st === k))])]);
seg($('fRegion'), 'region', [['all', 'כל האזורים'], ...Object.entries(RGN).map(([k, v]) => [k, v + (k === 'il' ? '*' : '') + c(cnt(d => d.rg === k))])]);
$('fScr').innerHTML = Object.entries(SCR).map(([k, v]) => `<option value="${k}">${v} (${k === 'all' ? D.length : cnt(d => inScr(d, k))})</option>`).join('');
$('fScr').onchange = e => { S.scr = e.target.value; S.lim = PAGE; render(); };
$('q').oninput = e => { S.q = e.target.value.trim().toLowerCase(); S.lim = PAGE; render(); };
$('more').onclick = () => { S.lim += PAGE; render(); };

const COLS = [['t', 'מניה'], ['st', 'סטטוס'], ['nnR', 'Net-Net שווי/NCAV', 'r'], ['rules', 'תזרים ומכפיל'], ['cap', 'שווי מ׳$', 'r'], ['yld', 'FCF מנורמל/שווי', 'r'], ['peN', 'P/E מנורמל', 'r ho'], ['liq', 'מחזור יומי', 'r ho']];
const SO = { ver: 0, pass: 1, fail: 2 };
const val = (d, k) => k === 'yld' ? yld(d) : k === 'st' ? SO[d.st] : k === 'rules' ? -[...d.rules].filter(x => x === 'C').length : k === 't' ? d.t : d[k];
function filtered() {
  let r = D.filter(d => (S.st === 'all' || d.st === S.st) && (S.region === 'all' || d.rg === S.region) && inScr(d, S.scr) && (!S.q || (d.t + ' ' + d.n).toLowerCase().includes(S.q)));
  if (S.sort) r = [...r].sort((a, b) => { const x = val(a, S.sort), y = val(b, S.sort); if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * S.dir; });
  return r;
}
function render() {
  $('hd').innerHTML = COLS.map(([k, t, cl = '']) => `<th class="${cl}" data-k="${k}" ${S.sort === k ? `aria-sort="${S.dir > 0 ? 'ascending' : 'descending'}"` : ''}>${t}${S.sort === k ? (S.dir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('');
  const all = filtered(), sel = all.find(d => key(d) === S.sel), rows = all.slice(0, S.lim);
  if (sel && !rows.includes(sel)) rows.push(sel);
  $('count').textContent = `${all.length} מניות`;
  $('more').hidden = all.length <= S.lim; $('more').textContent = `הצגת עוד ${Math.min(PAGE, all.length - S.lim)} (מוצגות ${Math.min(S.lim, all.length)} מתוך ${all.length})`;
  $('tb').innerHTML = rows.length ? rows.map(d => `<tr class="row${S.sel === key(d) ? ' sel' : ''}" tabindex="0" data-k="${esc(key(d))}">
    <td class="nm"><span class="tk">${esc(d.t)}</span><span class="sub" title="${esc(d.n)}">${esc(d.n)} · ${esc(d.ex)}</span></td>
    <td>${stChip(d)}</td><td class="r">${nnCell(d)}</td><td>${pips(d.rules)}</td><td class="r">${N(d.cap)}</td>
    <td class="r">${P(yld(d))}</td><td class="r ho">${N(d.peN, 1)}</td><td class="r ho">${liqS(d)}</td></tr>`).join('')
    : `<tr><td colspan="8" class="empty">אין מניות שמתאימות לסינון</td></tr>`;
  $('cards').innerHTML = rows.length ? rows.map(d => `<div class="card${S.sel === key(d) ? ' sel' : ''}" tabindex="0" role="button" data-k="${esc(key(d))}">
    <div class="l1"><span class="tk">${esc(d.t)}</span>${stChip(d)}</div><div class="sub">${esc(d.n)} · ${esc(d.ex)}</div>
    <div class="l2"><span><small>שווי מ׳$</small>${N(d.cap)}</span><span><small>Net-Net</small>${nnCell(d)}</span><span><small>FCF/שווי</small>${P(yld(d))}</span><span><small>חוקים</small>${pips(d.rules)}</span></div></div>`).join('')
    : '<div class="empty">אין מניות שמתאימות לסינון</div>';
}
$('hd').onclick = e => { const th = e.target.closest('th'); if (!th) return; const k = th.dataset.k; S.dir = S.sort === k ? -S.dir : 1; S.sort = k; S.lim = PAGE; render(); };

const rule = (i, cd, title, calc) => `<div class="rule"><span class="pip ${cd}">${i}</span><div><b>${title}</b> · ${ST[cd]}${calc ? `<div class="calc">${calc}</div>` : ''}</div></div>`;
const IT = { fcfYield: 'FCF מנורמל לפחות 20% מהשווי', pe: 'מכפיל מנורמל בין 0 ל-12.5', capToNcav: 'שווי עד NCAV' };
function open(k) {
  const d = D.find(x => key(x) === k); if (!d) return;
  S.sel = k; render();
  const dr = $('dr'); dr.hidden = false; $('wrap').classList.add('open');
  const sh = d.sh ? `${(+d.sh).toLocaleString('en-US')} מניות (${fmtD(d.sha)})` : '';
  const capCalc = sh && d.px != null ? `${sh} × ${esc(pxs(d))}${d.fx != null ? ` × שער ${d.fx}` : ''} = ${N(d.cap)} מ׳$${d.cur === 'ILA' ? '<br>המחיר בתל אביב באגורות: 100 אגורות הן שקל אחד, והשער הוא דולר לאגורה.' : ''}` : 'חסר מחיר או מספר מניות';
  const nnBody = d.lender ? 'מלווה (בנק או חברת אשראי): NCAV לא רלוונטי למאזן כזה, ולכן לא נבדק.'
    : d.ca == null ? 'נכסים שוטפים לא מדווחים בנפרד, ולכן אי אפשר לחשב NCAV.'
      : `NCAV = נכסים שוטפים ${N(d.ca)} − סך התחייבויות ${N(d.lb)}${d.cl ? ` − בכורה וזכויות מיעוט ${N(d.cl)}` : ''} = ${N(d.ncavHi)} מ׳$` +
        `<br>שווי ${N(d.cap)} ÷ NCAV = ${d.nnR == null ? 'לא רלוונטי (NCAV שלילי או אפס)' : `<b class="num">${d.nnR.toFixed(2)}</b>`}. הסף של גרהם: עד 0.67` +
        (d.cashSti != null ? `<br>NNWC = מזומן והשקעות קצרות ${N(d.cashSti)} + 75% מהלקוחות ${N(d.ar)} + 50% מהמלאי ${N(d.inv)} − התחייבויות = ${N(d.nnwc)} מ׳$` : '') +
        `<br><span class="dim">מאזן ${fmtD(d.bsd)} · מקור ${src(d)}</span>` + (d.nnWhy ? `<br><span class="warn">${esc(d.nnWhy)}, ולכן לא הוכרע.</span>` : '');
  const itl = d.it.length ? `<div class="calc">${d.it.map(x => `${IT[x.id] || x.id}: ${x.v == null ? 'לא חושב' : x.id === 'fcfYield' ? Math.round(x.v * 100) + '%' : x.v} · ${x.p === true ? 'עובר' : x.p === false ? 'נכשל' : 'לא רלוונטי'}`).join('<br>')}</div>` : '';
  const dataRows = [
    ['מחיר סגירה', esc(pxs(d)), fmtD(d.pd), 'Yahoo'],
    ['מספר מניות', d.sh ? `<span class="num">${(+d.sh).toLocaleString('en-US')}</span>` : DASH, fmtD(d.sha), src(d)],
    ['שווי שוק, מ׳$', N(d.cap), fmtD(d.pd), 'חישוב'],
    ['NCAV / NNWC, מ׳$', `${N(d.ncav)} / ${N(d.nnwc)}`, fmtD(d.bsd), src(d)],
    ['FCF מדווח / מנורמל, מ׳$', `${N(d.fcf)} / ${N(d.fcfN)}`, per(d), src(d)],
    ...(d.lender ? [['FCF אחרי קניית הלוואות', N(d.lfcf), per(d), src(d)]] : []),
    ['P/E מדווח / מנורמל', `${N(d.pe, 2)} / ${N(d.peN, 2)}`, per(d), src(d)],
    ['מחזור יומי חציוני', liqS(d), d.liqS ? `${d.liqS} ימים` : '', 'Yahoo'],
    ...(d.fx != null ? [['שער לדולר', `<span class="num">${d.fx}</span>`, fmtD(d.fxd), 'ECB']] : [])];
  const unv = [
    ...(d.st === 'ver' ? [] : d.sc === 'SEC' ? ['הנתונים נקראו אוטומטית מ-SEC ולא הושוו ידנית לדוח'] : ['הנתונים מ-Yahoo, מקור משני, ולא מהדוח עצמו']),
    'המחיר מ-Yahoo ולא הושווה לבורסה', ...(d.rg === 'il' ? ['דוחות מאיה לא נקראו'] : []), ...d.open, 'זמינות בפסגות'];
  dr.innerHTML = `<div class="dh"><div><h2>${esc(d.t)}</h2><div class="dim small">${esc(d.n)} · ${esc(d.ex)} · ${RGN[d.rg]}</div></div><button class="x" id="cls" type="button" aria-label="סגירה">×</button></div>
  <div class="why">${stChip(d)} <span>${esc(d.stWhy)}</span></div>
  <div class="verdict"><div class="vd"><small>Net-Net (גרהם)</small><b class="${d.lender ? 'dim' : d.nn}">${d.lender ? 'לא רלוונטי' : ST[d.nn]}</b>${d.nnR != null ? ` <span class="num dim">${d.nnR.toFixed(2)}</span>` : ''}</div>
   <div class="vd"><small>תזרים ומכפיל: מדווח · מנורמל</small>${pips(d.rules)} ${pips(d.rulesN)}</div></div>
  ${d.he ? `<h3>בדיקה ידנית${d.lvl === 'official' ? ' מול הדוח הרשמי' : d.lvl === 'secondary' ? ' מול מקור משני' : ''}</h3><p class="small">${esc(d.he)}${d.hs ? ` <a href="${esc(d.hs)}" target="_blank" rel="noopener">מקור</a>` : ''}</p>` : ''}
  ${d.note && !d.he ? `<p class="small dim">${esc(d.note)}</p>` : ''}
  <h3>נוסחת Net-Net</h3><div class="calc">${nnBody}</div>
  <h3>מסנני תזרים ומכפיל</h3>
  ${rule(1, d.rules[0], 'מניה רגילה', '')}${rule(2, d.rules[1], 'שווי מתחת ל-200 מ׳$', capCalc)}
  ${rule(3, d.rules[2], 'FCF גדול מהשווי', `מדווח ${N(d.fcf)} · מנורמל ${N(d.fcfN)} · שחרור הון חוזר ${N(d.wc)}${d.lender ? ` · אחרי קניית הלוואות ${N(d.lfcf)}` : ''}`)}
  ${rule(4, d.rules[3], 'מכפיל רווח בין 0 ל-10', `מדווח ${N(d.pe, 2)} · מנורמל ${N(d.peN, 2)} · רווח ${N(d.e)}, מנורמל ${N(d.eN)}`)}
  ${itl ? `<div class="small dim" style="margin-top:8px">מבחני "מעניינת" (צריך 2 מתוך 3)</div>${itl}` : ''}
  ${d.flags.length ? `<h3>דגלים</h3><ul class="t">${d.flags.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
  <h3>נתונים, תאריך ומקור</h3><div class="dtw"><table class="dt"><tbody>${dataRows.map(([a, b, dt, s]) => `<tr><td>${a}</td><td class="r">${b}</td><td class="dim">${dt}</td><td class="dim">${s}</td></tr>`).join('')}</tbody></table></div>
  <h3>מה עוד לא אומת</h3><ul class="t">${unv.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
  <h3>מקורות</h3><ul class="t">${d.src.map(u => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${d.sc === 'SEC' ? 'דוח ב-SEC' : 'Yahoo Finance'}</a></li>`).join('')}${d.hs ? `<li><a href="${esc(d.hs)}" target="_blank" rel="noopener">מקור הבדיקה הידנית</a></li>` : ''}</ul>`;
  $('cls').onclick = close;
  if (EMBED) {
    if (innerWidth < 760) { dr.style.marginTop = ''; dr.scrollIntoView({ block: 'start' }); }
    else { const row = document.querySelector('#tb tr.sel'), w = $('wrap'); dr.style.marginTop = row ? Math.max(0, Math.min(row.getBoundingClientRect().top - w.getBoundingClientRect().top, w.offsetHeight - dr.offsetHeight)) + 'px' : ''; }
  }
}
function close() { S.sel = null; $('dr').hidden = true; $('dr').style.marginTop = ''; $('wrap').classList.remove('open'); render(); }
for (const id of ['tb', 'cards']) {
  $(id).onclick = e => { const r = e.target.closest('[data-k]'); if (r) open(r.dataset.k); };
  $(id).onkeydown = e => { const r = e.target.closest('[data-k]'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(r.dataset.k); } };
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.sel) close(); });

// Coverage and method, below the results.
$('cov').innerHTML = Object.entries(COV).map(([k, cv]) => {
  const a = cv.v.filter(v => v.scr).length, b = cv.v.length;
  return `<div class="cv"><b>${RGN[k]}${k === 'il' ? ' · כיסוי חלקי' : ''}</b><div class="bar"><i style="width:${b ? 100 * a / b : 0}%"></i></div>
  <small><span class="num">${a}/${b}</span> בורסות נסרקו</small><small>${f0(cv.iss)} ברשימה · ${f0(cv.n)} הוערכו</small>
  <small>${f0(cv.u)} לא הוכרעו · ${f0(cv.m)} בלי נתונים</small><small>${k === 'us' ? 'מקור: דוחות SEC' : a ? 'מקור: Yahoo (משני)' : 'לא נסרקה'}</small>${cv.src ? `<small>${esc(cv.src)}</small>` : ''}</div>`;
}).join('');
$('venues').innerHTML = `<table class="vtbl"><thead><tr><th>בורסה</th><th>אזור</th><th>נסרקה</th><th class="r">מנפיקים</th></tr></thead><tbody>${Object.entries(COV).flatMap(([k, cv]) => cv.v.map(v => `<tr><td>${esc(v.venue)}${v.why ? `<span class="sub">${esc(v.why)}</span>` : ''}</td><td>${RGN[k]}</td><td>${v.scr ? 'כן' : '<span class="neg">לא נסרקה</span>'}</td><td class="r">${v.ord == null ? '' : N(v.ord, 0)}</td></tr>`)).join('')}</tbody></table>
<p class="note">לא נסרקו כלל, כי לא נמצאה רשימת ניירות חינמית שאפשר לקרוא: לונדון (כולל AIM), Xetra ופרנקפורט, שוויץ, ספרד, וינה, ורשה, אתונה, ו-OTC בארה״ב.</p>`;
render();
const h = decodeURIComponent(location.hash.slice(1)); if (h && h !== 'research' && D.some(x => key(x) === h)) open(h);
}
