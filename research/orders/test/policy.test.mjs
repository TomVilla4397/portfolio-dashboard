// הקוד עצמו חוסם פקודות כשכלל מדיניות לא מתקיים. כל הבדיקות בלי רשת: ריצות מלאות מקבלות נתונים בדויים.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { POLICY, gate, approvalFor } from '../../policy.mjs';
import { full } from './fixtures.mjs';
import { ticket } from '../decide.mjs';
import { html, csv } from '../report.mjs';
import { fillMissing, split } from '../../portfolio-check.mjs';

const today = '2026-12-24', R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), usdPer = () => 1;
const okA = (ticker, x = {}) => ({ ticker, side: 'buy', maxQty: 100, maxLimit: 10, approvedOn: today, expires: '2026-12-28', ...x });
const OPEN = { ...POLICY, newNetNet: true, newSingleStocks: true }, buy = (kind, ticker, x = {}) => ({ side: 'buy', kind, ticker, qty: 10, limit: 5, ...x });
const ctx = (ticker, x = {}) => ({ today, quoteDate: '2026-12-23', gaps: [], strictPass: true, approvals: [okA(ticker)], ...x });
const sell = (t, x = {}) => ({ side: 'sell', ticker: t, qty: 10, limit: 50, ...x }), okS = (ticker, x = {}) => ({ ticker, side: 'sell', maxQty: 10, minLimit: 50, approvedOn: today, expires: '2026-12-28', ...x });
const L = { ticker: 'AAA', name: 'A', date: '2026-12-23', price: 5, ncavPs: 10, levels: { maxEntry: 7, stop: 3, target: 7.5 }, avgValue: 1e6, cur: 'USD' };

test('the agreed policy is the one in the code, and it cannot be edited at run time', () => {
  assert.deepEqual({ ...POLICY, keep: [...POLICY.keep] }, { targetDate: '2027-06-30', sp500Pct: 100, keep: ['SPY'], newMoney: 'CSPX', newSingleStocks: false, newNetNet: false, autoStops: false, approvalMaxDays: 7, dataMaxAgeDays: 7, quoteMaxAgeDays: 5 });
  assert.throws(() => { POLICY.newNetNet = true; }, TypeError); assert.throws(() => { POLICY.keep.push('X'); }, TypeError);
});
test('net-net and single-stock buys are blocked today even with an approval, full data and a strict pass', () => {
  for (const k of ['netnet', 'stock']) { const g = gate(buy(k, 'AAA'), ctx('AAA')); assert.equal(g.ok, false); assert.match(g.reasons.join(), /אין קניות/); assert.equal(g.reasons.length, 1); }
});
test('each rule blocks on its own, and an order passes only when all hold', () => {
  assert.deepEqual(gate(buy('netnet', 'AAA'), ctx('AAA'), OPEN), { ok: true, reasons: [] });
  for (const [x, re] of [[{ strictPass: false }, /הסינון המחמיר/], [{ strictPass: null }, /הסינון המחמיר/], [{ strictPass: 'yes' }, /הסינון המחמיר/], [{ approvals: [] }, /אישור/], [{ approvals: null }, /אישור/], [{ gaps: ['cash'] }, /יתרות/], [{ gaps: undefined }, /יתרות/], [{ quoteDate: null }, /המחיר ישן/], [{ quoteDate: '2026-12-18' }, /המחיר ישן/], [{ quoteDate: '2026-12-25' }, /המחיר ישן/]]) {
    const g = gate(buy('netnet', 'AAA'), ctx('AAA', x), OPEN); assert.equal(g.ok, false); assert.equal(g.reasons.length, 1); assert.match(g.reasons[0], re);
  }
  for (const c of [undefined, null, {}]) assert.equal(gate(buy('netnet', 'AAA'), c, OPEN).ok, false);
  for (const o of [{ side: 'buy' }, { side: 'short', kind: 'stock' }, buy('crypto', 'AAA'), buy('netnet', 'AAA', { qty: 0 }), buy('netnet', 'AAA', { limit: null }), null]) assert.equal(gate(o, ctx('AAA'), OPEN).ok, false);
});
test('an approval must be exact, current and short', () => {
  assert.ok(approvalFor('AAA', [okA('AAA')], today));
  for (const x of [{ ticker: 'BBB' }, { side: 'sell' }, { maxQty: null }, { maxLimit: '10' }, { expires: '2026-12-23' }, { approvedOn: '2026-12-25' }, { expires: '2027-06-30' }, { expires: null }, { approvedOn: undefined }]) assert.equal(approvalFor('AAA', [okA('AAA', x)], today), null, JSON.stringify(x));
  assert.match(gate(buy('netnet', 'AAA', { qty: 101 }), ctx('AAA'), OPEN).reasons[0], /מחוץ למה שאושר/); assert.match(gate(buy('netnet', 'AAA', { limit: 10.01 }), ctx('AAA'), OPEN).reasons[0], /מחוץ למה שאושר/);
});
test('new money goes only to CSPX, and SPY stays', () => {
  assert.equal(gate(buy('index', 'CSPX.L'), ctx('CSPX.L')).ok, true); assert.equal(gate(buy('index', 'CSPX.L'), ctx('CSPX.L', { approvals: [] })).ok, false); assert.equal(gate(buy('index', 'CSPX.L'), ctx('CSPX.L', { gaps: ['tax'] })).ok, false);
  for (const t of ['SPY', 'SCHD', 'VOO', 'TA125']) assert.match(gate(buy('index', t), ctx(t)).reasons.join(), /רק ל-CSPX/);
  
});
test('a sale, including tax-loss harvesting, needs its own approval, a floor price and verified data', () => {
  const c = x => ctx('KO', { approvals: [okS('KO')], ...x }); assert.deepEqual(gate(sell('KO'), c()), { ok: true, reasons: [] }); assert.match(gate(sell('SPY'), ctx('SPY', { approvals: [okS('SPY')] })).reasons.join(), /SPY נשאר/);
  for (const [o, x, re] of [[{}, { gaps: ['tax'] }, /יתרות/], [{}, { gaps: undefined }, /יתרות/], [{}, { approvals: [] }, /אישור/], [{}, { approvals: [okA('KO')] }, /אישור/], [{}, { approvals: [okS('KO', { minLimit: null })] }, /אישור/], [{ limit: 49.99 }, {}, /מחוץ למה שאושר/], [{ qty: 11 }, {}, /מחוץ למה שאושר/], [{ qty: 0 }, {}, /חסרים כמות/], [{}, { quoteDate: null }, /המחיר ישן/]]) { const g = gate(sell('KO', o), c(x)); assert.equal(g.ok, false); assert.match(g.reasons.join(), re); }
});
test('ticket() returns research only, unless every lock is open', () => {
  const opt = { budgetUSD: 1000, usdPer, verified: true }, none = t => { for (const k of ['buy', 'sell', 'limit', 'qty', 'valueUSD', 'feeUSD']) assert.equal(t[k], null, k); assert.ok(t.blocked.length); assert.ok(t.ceiling > 0); assert.equal(t.action, 'research'); };
  none(ticket(L, opt)); none(ticket(L, { ...opt, auth: ctx('AAA') }));
  for (const x of [{ strictPass: false }, { approvals: [] }, { gaps: ['x'] }]) none(ticket(L, { ...opt, auth: ctx('AAA', x), policy: OPEN }));
  none(ticket({ ...L, date: '2026-12-01' }, { ...opt, auth: ctx('AAA'), policy: OPEN }));
  none(ticket(L, { ...opt, verified: false, auth: ctx('AAA'), policy: OPEN })); none(ticket({ ...L, price: 9 }, { ...opt, auth: ctx('AAA'), policy: OPEN })); none(ticket(L, { ...opt, hold: 'במעקב בלבד', auth: ctx('AAA'), policy: OPEN }));
  const t = ticket(L, { ...opt, auth: ctx('AAA'), policy: OPEN }); assert.deepEqual(t.buy, { side: 'קנייה', type: 'LMT', tif: 'DAY', price: 5.05, qty: 100 }); assert.deepEqual(t.blocked, []); assert.equal(t.action, 'approved');   // הכמות נחתכה למה שאושר
});
test('the report and the CSV print no order for a blocked name', () => {
  const items = [{ ...ticket(L, { budgetUSD: 1000, usdPer, verified: true, auth: ctx('AAA') }), pNcav: 0.5 }], D = { asOf: today, fxDate: today, items, coverage: [], funnel: { checked: 1, universe: 1, fcf: 0, pe: 0, ncav: 1, three: 0, strict: [], classic: 1, graham: 1, why: {} } };
  for (const s of [html(D), csv(D)]) assert.doesNotMatch(s, /LMT|MKT|GTC/); assert.match(html(D), /אין פקודות קנייה/); assert.match(html(D), /פעולות שאושרו \(0\)[\s\S]*מועמדות למחקר/); assert.match(csv(D), /ready,blocked,/);
});
test('orders are built in one place only', () => {
  const src = fs.readdirSync(R, { recursive: true }).map(String).filter(f => f.endsWith('.mjs') && !/(^|\/)(test|out|\.cache|dashboard)\//.test(f)), maker = src.filter(f => /type:\s*'(LMT|MKT|Stop MKT)'/.test(fs.readFileSync(path.join(R, f), 'utf8')));
  assert.deepEqual(maker, [path.join('orders', 'decide.mjs')]);
  assert.doesNotMatch(fs.readFileSync(path.join(R, 'daily.mjs'), 'utf8'), /LMT|MKT|auth[:,]|--fill'/);
});
test('an existing stop or target is never overwritten', () => {
  const lv = { ref: 100, initialStop: 90, stop: 90, R: 10, t1: 120, t2: 130, reentry: 110 };
  const x = fillMissing({ sym: 'A', stop: 95, initialStop: 80 }, lv); assert.equal(x.stop, 95); assert.equal(x.initialStop, 80); assert.equal(x.t1, 140);
  assert.equal(fillMissing({ sym: 'A', stop: 95, t1: 111 }, lv).t1, 111); assert.equal(fillMissing({ sym: 'A' }, lv).stop, 90); assert.equal(fillMissing({ sym: 'A', stop: 101 }, lv), null);
  assert.equal(gate({ side: 'stop', ticker: 'KO', qty: 1, limit: 1 }, ctx('KO'), OPEN).ok, false);
});
test('alerts owned by the cloud are listed apart, so the analyst does not send them again', () => {
  const A = split([{ key: 'stop:KO', title: 'KO: סטופ', text: 'א', notify: true }, { key: 'risk:KO', title: 'סיכון', text: 'ב', notify: false }, { key: 'verify', title: 'x', text: 'y', notify: false }]);
  assert.deepEqual(A, { cloud: ['KO: סטופ. א'], check: ['סיכון. ב'] });
});

// ---------- ריצות מלאות עם רשת בדויה: כל המניות זולות מאוד, כדי לפתות את הקוד להמליץ ----------
const STUB = `const D=86400,now=Math.floor(Date.now()/1000),noon=Math.floor(now/D)*D+15*3600;globalThis.fetch=async u=>{u=String(u);const J=o=>new Response(typeof o==='string'?o:JSON.stringify(o));
if(u.includes('ecb.europa.eu')){let x='';for(let i=0;i<12;i++){const d=new Date((now-i*D)*1000).toISOString().slice(0,10);x+='<Cube time="'+d+'"><Cube currency="USD" rate="1.1"/><Cube currency="ILS" rate="3.7"/><Cube currency="GBP" rate="0.85"/><Cube currency="DKK" rate="7.4"/><Cube currency="PLN" rate="4.3"/></Cube>';}return J(x);}
if(u.includes('data.sec.gov'))return J({filings:{recent:{form:[],filingDate:[],accessionNumber:[],primaryDocument:[]}}});
if(u.includes('/chart/')){const s=decodeURIComponent(u.split('/chart/')[1].split('?')[0]),t=[],c=[];for(let i=800;i>0;i--){t.push(noon-i*D);c.push((s.endsWith('.TA')?100:s==='SPY'?700:s==='ILS=X'?3.3:1)*(1+0.02*Math.sin(i)));}
const cur=s.endsWith('.PA')?'EUR':s.endsWith('.CO')?'DKK':s.endsWith('.TA')?'ILA':s==='ILS=X'?'ILS':'USD';return J({chart:{result:[{meta:{currency:cur,gmtoffset:0,regularMarketPrice:c.at(-1),regularMarketTime:t.at(-1),currentTradingPeriod:{regular:{start:noon-D-3600,end:noon-D}}},timestamp:t,indicators:{quote:[{open:c,high:c.map(v=>v*1.01),low:c.map(v=>v*0.99),close:c,volume:c.map(()=>1e6)}]}}]}});}
return new Response('',{status:404});};`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'policy-')), stub = path.join(tmp, 'stub.mjs'); fs.writeFileSync(stub, STUB); test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (file, args, env = {}) => new Promise(ok => { const p = spawn(process.execPath, [path.join(R, file), ...args], { env: { ...process.env, PORTFOLIO_JSON: '', ...env, NODE_OPTIONS: `--import ${stub}` } }); let o = ''; p.stdout.on('data', d => { o += d; }); p.stderr.on('data', d => { o += d; }); p.on('close', code => ok({ code, o })); });
const live = () => { const p = full(), d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()); p.account.verifiedOn = d; p.account.tax.year = Number(d.slice(0, 4)); return p; };   // הריצה המלאה עובדת עם התאריך האמיתי
test('full runs: cheap prices, still no order; existing stops keep the file byte for byte', { concurrency: true }, async () => {
  const f = path.join(tmp, 'p.json'), g = path.join(tmp, 'gap.json'), bad = live(); bad.stocks[0].costILS = null; fs.writeFileSync(f, JSON.stringify(live())); fs.writeFileSync(g, JSON.stringify(bad)); const before = fs.readFileSync(f, 'utf8'), data = path.join(tmp, 'd');
  const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const [d, n, c, k, h, u, x] = await Promise.all([run('daily.mjs', ['--data', data, '--portfolio', f]), run('netnet.mjs', ['--skip-scan', '--data', path.join(tmp, 'n'), '--us-fee', '5'], { PORTFOLIO_JSON: before }), run('portfolio-check.mjs', [f]), run('portfolio-check.mjs', [g]),
    run('daily.mjs', ['--data', path.join(tmp, 'h'), '--asof', day(6), '--portfolio', f]), run('daily.mjs', ['--data', path.join(tmp, 'u'), '--us-fee', '5']), run('daily.mjs', ['--data', path.join(tmp, 'x'), '--asof', '2099-01-01'])]);
  assert.equal(d.code, 3, d.o); assert.match(d.o, /אין פקודות קנייה/); assert.match(d.o, /זולה, מאזן מאומת/); assert.doesNotMatch(d.o, /LMT/); assert.match(d.o, /S&P 500: \d/); assert.match(d.o, /לא בוצעה על המכונה הזו/);
  const D = path.join(data, 'out', 'daily'), j = JSON.parse(fs.readFileSync(path.join(D, fs.readdirSync(D).find(z => /^\d{4}.*\.json$/.test(z))))); assert.equal(j.orders, 0); assert.equal(j.exitCode, 3); assert.equal(j.scan.state, 'never'); assert.deepEqual(j.notChecked, []); assert.doesNotMatch(JSON.stringify(j), /KO|ILS|₪/); assert.ok(fs.existsSync(path.join(D, 'state.json')));
  assert.match(n.o, /פקודות קנייה: 0/); assert.match(n.o, /לא משפיעים על הדוח/); const N = path.join(tmp, 'n', 'out'), items = JSON.parse(fs.readFileSync(path.join(N, fs.readdirSync(N).find(z => /^\d{4}/.test(z)), 'decisions.json'))).items;
  assert.ok(items.some(i => i.status === 'ready')); assert.ok(items.every(i => i.action === 'research' && i.buy === null && i.sell === null && i.qty === null && i.blocked.length));
  assert.equal(c.code, 0, c.o); assert.match(c.o, /כסף חדש ל-CSPX: ₪/); assert.equal(fs.readFileSync(f, 'utf8'), before);
  assert.equal(k.code, 0, k.o); assert.match(k.o, /המלצת בדיקה בלבד/); assert.doesNotMatch(k.o, /₪\d/);
  assert.match(h.o, /הרצה היסטורית/, h.o); assert.doesNotMatch(h.o, /₪\d{4,}|S&P 500: \d/); const H = fs.readdirSync(path.join(tmp, 'h', 'out', 'daily')); assert.ok(H.includes(`${day(6)}-historical.md`), H.join()); assert.ok(!H.includes('state.json'));
  assert.equal(u.code, 4, u.o); assert.match(u.o, /us-fee: לא רלוונטי/); assert.ok(!fs.existsSync(path.join(tmp, 'u'))); assert.equal(x.code, 4, x.o);
});
