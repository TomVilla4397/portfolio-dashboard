// דוח עברית (קובץ אחד, בלי רשת) וקובץ CSV. מקבל את הנתונים מ-netnet.mjs ולא מחשב דבר בעצמו.
import { POLICY } from '../policy.mjs';
const e = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = (v, d = 2) => (Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d }) : '–'), b = s => `<bdi dir="ltr">${s}</bdi>`, pc = v => (Number.isFinite(v) ? b(`${(100 * v).toFixed(1)}%`) : '–');
const SIGN = { USD: '$', EUR: '€', ILS: '₪', GBP: '£' }, money = (v, c) => b(SIGN[c] ? `${SIGN[c]}${n(v)}` : `${n(v)} ${c}`), MK = { us: 'ארה"ב', europe: 'אירופה', israel: 'ישראל' }, G = { us: 'ארה"ב', euronext: 'יורונקסט ואוסלו', uk: 'לונדון', west: 'גרמניה, שווייץ, ספרד, אוסטריה', east: 'פולין, יוון, נורדיות', israel: 'ישראל' };
const px = (t, v) => `${money(v, t.cur)}${t.market === 'israel' ? ` = ${b(n(v * 100, 0))} אג׳` : t.cur === 'GBP' ? ` = ${b(n(v * 100, 1))} פני` : ''}`;
const A = s => (s ? [['cap', 'שווי'], ['fcf', 'תזרים'], ['pe', 'מכפיל'], ['ncav', 'NCAV']].map(([k, l]) => `<span class="${s.rules[k] === true ? 'ok' : s.rules[k] === false ? 'no' : 'un'}">${l} ${s.rules[k] === true ? '✓' : s.rules[k] === false ? '✗' : '?'}</span>`).join(' ') : '<span class="un">לא נסרקה</span>');

function card(t) {
  const c = t.c || {}, src = (c.sources || []).map(s => `<a href="${e(s.u)}">${e(s.t)}</a>`).join(' · ');
  return `<article><h3>${e(t.name)} ${b(e(t.ticker))}</h3><p class="mut">${MK[t.market]} · שער ${px(t, t.last)} (${e(t.date)}) · מחיר/NCAV ${b(n(t.pNcav))}</p>
${t.buy ? `<table><tr><th>1. קנייה</th><td><b>${b('LMT')} · ${b('DAY')}</b></td><td>${b(n(t.qty, 0))} מניות</td><td>${px(t, t.limit)}</td></tr>
<tr><th>2. אחרי שהקנייה בוצעה: מכירה</th><td><b>${b('LMT')} · ${b('GTC')}</b></td><td>כל הכמות שנקנתה</td><td>${px(t, t.target)}</td></tr></table>
<p>סכום ${b('$' + n(t.valueUSD, 0))}. עמלות קנייה ומכירה: ${pc(t.feePct)}.</p>` : `<p><b>מחקר בלבד, אין פקודה.</b> ${e((t.blocked || ['לא עבר את שער המדיניות']).join(' · '))}</p>`}
<p class="mut">רמות מחקר: כניסה עד ${px(t, t.ceiling)}, ערך יעד ${px(t, t.target)}, בדיקה מחדש ב-${px(t, t.alert)}.</p>
${c.thesis ? `<p>${e(c.thesis)}</p>` : ''}${c.risks ? `<ul>${c.risks.map(r => `<li>${e(r)}</li>`).join('')}</ul>` : ''}${c.check ? `<p><b>הבדיקה הבאה:</b> ${e(c.check)}</p>` : ''}
<p class="mut">הסינון המחמיר: ${A(t.strict)}</p>${src ? `<p class="mut">${src}</p>` : ''}</article>`;
}
const row = t => `<tr><td><b>${e(t.name)}</b><br>${b(e(t.ticker))}</td><td>${px(t, t.last)}</td><td>${b(n(t.pNcav))}</td><td>${px(t, t.ceiling)}</td><td>${px(t, t.target)}</td><td>${b('$' + n(t.avgDayUSD, 0))}</td><td>${e([t.note, ...(t.flags || [])].filter(Boolean).join('; ')) || (t.status === 'wait' ? 'יקרה מהכניסה' : 'לקרוא את הדוח המקורי')}</td></tr>`;
const table = (L, last) => `<div class="scroll"><table><tr><th>חברה</th><th>שער</th><th>מחיר/NCAV</th><th>כניסה עד (מחקר)</th><th>ערך יעד</th><th>מחזור יומי</th><th>${last}</th></tr>${L.map(row).join('')}</table></div>`;

export function html(D) {
  const by = s => D.items.filter(t => t.status === s), F = D.funnel, R = by('ready').filter(t => !t.buy), O = D.items.filter(t => t.buy);
  return `<!DOCTYPE html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Net-Net ${D.asOf}</title><style>
:root{color-scheme:light dark;--bg:#fff;--fg:#1a1c1f;--mut:#5d636b;--line:#dcdfe3;--ok:#19703f;--no:#b3261e}@media(prefers-color-scheme:dark){:root{--bg:#0f1011;--fg:#e4e7eb;--mut:#9aa0a8;--line:#2b2e33;--ok:#4cc38a;--no:#ff7b7f}}
*{box-sizing:border-box}body{margin:0 auto;max-width:860px;padding:20px 16px 60px;background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,"Heebo",Arial,sans-serif}h1{font-size:24px;margin:0 0 4px}h2{font-size:19px;margin:36px 0 8px}h3{font-size:17px;margin:0}
article{border-top:1px solid var(--line);padding:18px 0}table{border-collapse:collapse;width:100%;font-size:14.5px}th,td{text-align:right;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}th{font-weight:600}.scroll{overflow-x:auto}.scroll table{min-width:640px}.mut{color:var(--mut);font-size:14px}.ok{color:var(--ok)}.no{color:var(--no)}.un{color:var(--mut)}a{color:inherit}bdi{unicode-bidi:isolate;white-space:nowrap}</style>
<h1>Net-Net: מחקר ומועמדות</h1><p class="mut">מחירי סגירה ${D.asOf} · שערי ECB ${D.fxDate} · מחקר, לא ייעוץ.</p>
<p><b>${O.length ? `${O.length} פקודות אושרו במפורש.` : 'אין פקודות קנייה.'}</b> היעד: ${b(POLICY.sp500Pct + '%')} S&amp;P 500 מההון ארוך הטווח עד ${b(POLICY.targetDate)}. כסף חדש ל-${b(POLICY.newMoney)} בלבד.</p>
<h2>פעולות שאושרו (${O.length})</h2>${O.map(card).join('') || '<p>אין. כל מה שמתחת הוא מחקר בלבד.</p>'}
${R.length || !O.length ? `<h2>מועמדות למחקר: זולות לפי גרהם, מאזן מאומת (${R.length})</h2>` : ''}${R.map(card).join('') || '<p>אין כרגע.</p>'}
${O.length ? `<h2>איך מזינים את מה שאושר</h2><ul><li>${b('LMT')} בלבד, ולא מעל הלימיט שאושר.</li><li>${b('DAY')}: מה שלא בוצע מתבטל בסוף היום. האישור תקף עד ${POLICY.approvalMaxDays} ימים.</li><li>פקודת המכירה נכנסת רק אחרי שהקנייה בוצעה, ועל הכמות שנקנתה בפועל.</li></ul>` : ''}
<h2>ממתינות למחיר (${by('wait').length})</h2>${table(by('wait'), 'מצב')}
<h2>עברו את הסינון, עוד לא אומתו (${by('verify').length})</h2><p>הנתונים אוטומטיים. הדוח המקורי לא נקרא.</p>${table(by('verify'), 'לשים לב')}
<h2>שתי השיטות על אותן חברות</h2><div class="scroll"><table><tr><th>שלב</th><th>כמה</th></tr>${[['נבדקו', F.checked], ['שווי מאומת מתחת ל-$200M', F.universe], ['תזרים מנוטרל גדול משווי השוק', F.fcf], ['מכפיל בין 0 ל-10', F.pe], ['שווי מתחת ל-NCAV', F.ncav], ['שווי + מכפיל + NCAV, בלי מבחן התזרים', F.three], ['הסינון המחמיר: כל ארבעת הכללים', F.strict.length], ['גרהם: עד ⅔ NCAV', F.classic], ['גרהם אחרי מסנני מלכודות', F.graham]].map(([k, v]) => `<tr><td>${k}</td><td>${b(n(v, 0))}</td></tr>`).join('')}</table></div>
<p>${F.strict.length ? `עברו את ארבעת הכללים: ${F.strict.map(t => b(e(t))).join(', ')}. לבדוק ידנית לפני הכול.` : 'אף חברה לא עברה את ארבעת הכללים.'}</p>
<details><summary>למה נפסלו חברות שנסחרות מתחת ל-⅔ NCAV</summary><table>${Object.entries(F.why).sort((x, y) => y[1] - x[1]).map(([k, v]) => `<tr><td>${e(k)}</td><td>${b(v)}</td></tr>`).join('')}</table></details>
<h2>כיסוי</h2><table><tr><th>שוק</th><th>נבדקו</th><th>עם שווי מאומת</th></tr>${D.coverage.map(c => `<tr><td>${G[c.g]}</td>${c.failed ? '<td colspan="2"><b>הסריקה נכשלה</b></td>' : `<td>${b(n(c.checked, 0))}</td><td>${b(n(c.priced, 0))}${c.rateLimited ? ' (נעצר בגלל מגבלת קצב)' : c.priced < 0.25 * c.checked ? ' (חסרים נתונים לרוב החברות)' : ''}</td>`}</tr>`).join('')}</table>
<p class="mut">ארה"ב: דוחות SEC. אירופה וישראל: נתוני Yahoo, מקור משני. חברות שנסחרות מעל 1.5 מההון העצמי לא נבדקו, כי הן לא יכולות להיות net-net.</p></html>`;
}
export function csv(D) {
  const H = ['status', 'order', 'blocked_reasons', 'ticker', 'name', 'market', 'currency', 'last', 'price_date', 'research_max_price', 'research_value', 'research_alert', 'p_ncav', 'strict_pass', 'avg_day_usd', 'buy_type', 'buy_tif', 'buy_limit', 'buy_qty', 'sell_type', 'sell_tif', 'sell_limit'];
  const q = v => { const s = typeof v === 'number' ? String(Number(v.toFixed(4))) : String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : /^[=+@-]/.test(s) && typeof v !== 'number' ? `'${s}` : s; };
  return '\uFEFF' + [H, ...D.items.map(t => [t.status, t.buy ? 'approved' : 'blocked', (t.blocked || []).join('; '), t.ticker, t.name, t.market, t.cur, t.last, t.date, t.ceiling, t.target, t.alert, t.pNcav, t.strict?.pass === true, t.avgDayUSD, t.buy?.type, t.buy?.tif, t.buy?.price, t.buy?.qty, t.sell?.type, t.sell?.tif, t.sell?.price])].map(r => r.map(q).join(',')).join('\n') + '\n';
}
