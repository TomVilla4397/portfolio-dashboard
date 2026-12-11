#!/usr/bin/env node
// Builds the Hebrew RTL research page from scan outputs. No holdings, trades or account data: only scan results.
// Usage: node build.mjs OUT.html NEWS.json US_DIR [GROUP_DIR...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const [out, newsFile, ...dirs] = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const news = newsFile && fs.existsSync(newsFile) ? JSON.parse(fs.readFileSync(newsFile, 'utf8')) : {};
const fmt = d => (d ? d.split('-').reverse().map(x => +x).join('.') : '');
const M = x => (x == null || !Number.isFinite(+x) ? null : Math.round(x / 1e4) / 100);
const RC = { Confirmed: 'C', Failed: 'F', Unresolved: 'U' };
const RG = { canada: 'ca', europe: 'eu', israel: 'il' };
const FL = f => f.replace(/^lender$/, 'מלווה: FCF ו-NCAV לא משמעותיים כרגיל').replace(/^dilution (.*) in ~12 months$/, 'דילול $1 בשנה')
  .replace(/^one-offs or working capital are (.*) of reported FCF$/, 'חד-פעמיים או הון חוזר: $1 מה-FCF').replace(/^NCAV ≤ 0$/, 'NCAV שלילי')
  .replace(/^other non-operating income is (.*) of reported earnings: check the filing$/, 'הכנסה לא תפעולית: $1 מהרווח').replace(/^liquidity unknown$/, 'נזילות לא ידועה')
  .replace(/^reported P\/E below 2: check the filing for a one-off gain$/, 'מכפיל מתחת ל-2: לבדוק רווח חד-פעמי')
  .replace(/^reported FCF above the market cap: check the filing for a one-off inflow$/, 'FCF מעל שווי השוק: לבדוק תקבול חד-פעמי').replace(/^median daily value (.*)$/, 'מחזור יומי $1');
const OP = o => o.replace(/share count fell by more than half in a year: check for a share consolidation after the share-count date/, 'מספר המניות ירד ביותר מחצי: לבדוק איחוד מניות')
  .replace(/possible share-count, unit or currency mismatch/, 'ייתכן חוסר התאמה במניות, ביחידות או במטבע').replace(/capex not reported.*/, 'השקעות הוניות לא דווחו');
const rows = [], cov = { us: { v: [], n: 0, u: 0 }, ca: { v: [], n: 0, u: 0 }, eu: { v: [], n: 0, u: 0 }, il: { v: [], n: 0, u: 0 } };
for (const c of Object.values(cov)) { c.m = 0; c.src = ''; c.iss = 0; }
let priceDate = '', fxDate = '';
for (const dir of dirs) {
  const sj = JSON.parse(fs.readFileSync(path.join(dir, 'scan.json'), 'utf8'));
  const run = JSON.parse(fs.readFileSync(path.join(dir, 'run.json'), 'utf8'));
  const us = !/non-US|Israel/.test(run.scope || sj.scope || sj.meta?.scope || '');
  const vmap = {};
  priceDate ||= sj.priceDate || run.priceDate || ''; fxDate ||= sj.fx?.date || run.fx?.date || '';
  for (const c of sj.coverage || []) {
    const rg = us ? (c.region === 'US' ? 'us' : null) : RG[c.region] || (c.venue === 'TASE' ? 'il' : null);
    if (rg) vmap[c.venue] = rg;
    if (!rg || /^Directory code M/.test(c.venue)) continue;
    const scr = [true, 'true', 'yes'].includes(c.screened);
    const vn = c.venue.replace(/ \(directory code F.*\)$/, '');
    const prev = cov[rg].v.findIndex(x => x.venue === vn);
    if (prev >= 0) { if (scr) cov[rg].v.splice(prev, 1); else continue; }
    cov[rg].v.push({ venue: c.venue.replace(/ \(directory code F.*\)$/, ''), scr, ord: c.ordinary ?? null, why: scr ? '' : (c.reason || '') });
  }
  { if (us) cov.us.iss += sj.counts?.issuers || 0; else for (const c of sj.coverage || []) if (vmap[c.venue] && [true, 'true', 'yes'].includes(c.screened)) cov[vmap[c.venue]].iss += c.ordinary || 0; }
  for (const h of sj.held || []) if (h.category === 'missing issuer') { const rg = us ? 'us' : RG[h.region] || vmap[h.venue]; if (rg) cov[rg].m++; }
  if (sj.universe?.source) cov.il.src = 'רשימת המניות: ספרייה חיצונית (6ix.com), ' + sj.universe.companies + ' חברות, לא הושוותה לרשימה של הבורסה';
  for (const r of sj.results) {
    const rg = us ? 'us' : RG[r.region] || 'il';
    cov[rg].n++; if (r.list === 'unresolved') cov[rg].u++;
    const classicPos = r.classic?.status === 'Confirmed' && ((r.fcfNormalizedUSD ?? -1) > 0 || (r.earningsNormalizedUSD ?? -1) > 0);
    const list = r.list === 'confirmed' ? 'confirmed' : r.list === 'interesting' ? 'interesting' : r.list === 'near-miss' ? 'near' : r.classic?.status === 'Confirmed' ? 'classic' : null; void classicPos;
    if (!list) continue;
    const k = `${r.venue}|${r.ticker}`, nw = news[k] || (us ? news[r.ticker] : null) || {};
    const cap = M(r.capLoUSD ?? r.capUSD), fcfN = M(r.fcfNormalizedUSD), peN = r.peNormalized;
    const rules = ['r1', 'r2', 'r3', 'r4'].map(x => RC[r.rules?.[x]] || 'U').join('');
    const fcfT = r.lender && r.lenderFcfUSD != null ? M(r.lenderFcfUSD) : fcfN; // lenders: FCF after loans bought, as in the interesting tier
    const r3N = cap == null || fcfT == null ? 'U' : fcfT > cap ? 'C' : 'F', r4N = peN == null ? (M(r.earningsNormalizedUSD) <= 0 ? 'F' : 'U') : peN > 0 && peN < 10 ? 'C' : 'F';
    const bs = r.bs || {}, ca = M(bs.assetsCurrent), lb = M(bs.liabilities), ncavHi = M(r.ncavHiUSD ?? r.ncavLoUSD);
    const ageD = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) : null);
    const bsAge = ageD(r.bsDate || r.periodEnd, r.priceDate);
    const shAge = ageD(r.sharesAsOf, r.priceDate), nnRaw = RC[r.classic?.status] || 'U';
    // Page-level fix (documented on the page): the Graham screen in lib/research.js does not check dates, while the four rules
    // require inputs within 200 days. A Net-Net pass on an older balance sheet or share count is shown as unresolved, not as a pass.
    const nnOld = nnRaw === 'C' && ((bsAge ?? 0) > 200 || (shAge ?? 0) > 200);
    const nn = nnOld ? 'U' : nnRaw, nnWhy = nnOld ? `מאזן או מספר מניות מלפני יותר מ-200 יום (${fmt(r.bsDate || r.periodEnd)})` : '';
    const nzFail = list === 'confirmed' && (rules.slice(0, 2) + r3N + r4N) !== 'CCCC';
    const st = nw.chk === 'fail' ? 'fail' : nzFail && nn !== 'C' ? 'fail' : nw.chk === 'ok' && nw.lvl === 'official' ? 'ver' : 'pass';
    const stWhy = nw.chk === 'fail' ? 'לא עמדה בבדיקה ידנית' : st === 'fail' ? 'נפלה בחוקים 3–4 על מספרים מנורמלים' : st === 'ver' ? 'הנתונים תואמים לדוח הרשמי' : nw.chk === 'ok' ? 'מחיר ומניות תאמו מקור משני; לא נבדק מול הדוח' : 'עברה סינון ראשוני; לא נבדקה מול הדוח';
    rows.push({ st, stWhy, lvl: nw.lvl || '', nn, nnRaw, nnWhy, shAge, nnR: cap != null && r.ncavLoUSD > 0 ? +(cap / M(r.ncavLoUSD)).toFixed(2) : null,
      ca, lb, cl: ca != null && lb != null && ncavHi != null ? +(ca - lb - ncavHi).toFixed(2) : null, ncavHi, ar: M(bs.ar), inv: M(bs.inventory), cashSti: M(bs.cashAndSti ?? ((bs.cash ?? 0) + (bs.sti ?? 0) || null)),
      bsAge, ocf: M(r.ocfUSD), capex: M(r.capexUSD), lender: !!r.lender, lfcf: M(r.lenderFcfUSD), liqS: r.liquidity?.sessions ?? null,
      it: (r.interesting?.tests || []).map(x => ({ id: x.id, v: x.value == null ? null : +(+x.value).toFixed(3), p: x.pass })),
      t: r.ticker, n: r.company, ex: r.venue, rg, list, sc: us ? 'SEC' : 'Yahoo',
      cur: r.currency, px: r.price == null ? null : +(+r.price).toPrecision(6), pd: r.priceDate, fx: r.fxRate == null ? null : +(+r.fxRate).toPrecision(6), fxd: r.fxDate,
      cap, capHi: M(r.capHiUSD), fcf: M(r.fcfReportedUSD), fcfN, wc: M(r.workingCapitalReleaseUSD), e: M(r.earningsReportedUSD), eN: M(r.earningsNormalizedUSD),
      pe: r.pe == null ? null : +(+r.pe).toFixed(2), peN: peN == null ? null : +(+peN).toFixed(2), ncav: M(r.ncavLoUSD), nnwc: M(r.nnwcLoUSD),
      dil: r.dilution == null ? null : Math.round(r.dilution * 1000) / 10, liq: r.liquidity?.medianDailyUSD == null ? null : Math.round(r.liquidity.medianDailyUSD),
      sh: r.shares, sha: r.sharesAsOf, per: r.ttm || r.earningsPeriod || '', bsd: r.bsDate || r.periodEnd || '', cash: M(r.bs?.cashAndSti ?? r.bs?.cash), liab: M(r.bs?.liabilities),
      debt: M((r.bs?.debtCurrent ?? 0) + (r.bs?.debtNoncurrent ?? 0) || null), rules, rulesN: rules.slice(0, 2) + r3N + r4N, classic: RC[r.classic?.status] || 'U', cw: r.classic?.why || '',
      flags: (r.interesting?.flags || []).map(FL), open: (r.open || []).map(OP), src: (r.sources || []).slice(0, 3), note: nw.note || nw.short || '', he: nw.he || '', hs: nw.src || '', chk: nw.chk || '' });
  }
}
const ORDER = { confirmed: 0, interesting: 1, near: 2, classic: 3 }, SO = { ver: 0, pass: 1, fail: 2 };
rows.sort((a, b) => SO[a.st] - SO[b.st] || (a.nn === 'C' ? 0 : 1) - (b.nn === 'C' ? 0 : 1) || ORDER[a.list] - ORDER[b.list] || (b.fcfN ?? -1e9) / (b.cap || 1) - (a.fcfN ?? -1e9) / (a.cap || 1));
const DATA = { priceDate, fxDate, built: new Date().toISOString().slice(0, 10), rows, cov };
const tpl = fs.readFileSync(path.join(here, 'template.html'), 'utf8');
fs.writeFileSync(out, tpl);
fs.writeFileSync(path.join(path.dirname(out), 'research-data.js'), '// Built by build.mjs from scan outputs. Public market data only.\nwindow.NETNET_DATA = ' + JSON.stringify(DATA).replace(/</g, '\\u003c') + ';\n');
console.log(`built ${out}: ${rows.length} rows`, Object.fromEntries(Object.entries(cov).map(([k, v]) => [k, `${v.n} scanned, ${v.u} unresolved, ${v.v.filter(x => x.scr).length}/${v.v.length} venues`])));
