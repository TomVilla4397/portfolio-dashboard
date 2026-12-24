// הקוד עצמו חוסם פקודות כשכלל מדיניות לא מתקיים. כל הבדיקות בלי רשת: ריצות מלאות מקבלות נתונים בדויים.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { POLICY, gate, approvalFor, dataGaps, transition } from '../../policy.mjs';
import { ticket } from '../decide.mjs';
import { html, csv } from '../report.mjs';
import { fillMissing, advice, transitionLines } from '../../portfolio-check.mjs';

const today = '2026-12-24', R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), usdPer = () => 1;
const okA = (ticker, x = {}) => ({ ticker, side: 'buy', maxQty: 100, maxLimit: 10, approvedOn: today, expires: '2026-12-28', ...x });
const OPEN = { ...POLICY, newNetNet: true, newSingleStocks: true }, buy = (kind, ticker, x = {}) => ({ side: 'buy', kind, ticker, qty: 10, limit: 5, ...x });
const ctx = (ticker, x = {}) => ({ today, gaps: [], strictPass: true, approvals: [okA(ticker)], ...x });
const L = { ticker: 'AAA', name: 'A', price: 5, ncavPs: 10, levels: { maxEntry: 7, stop: 3, target: 7.5 }, avgValue: 1e6, cur: 'USD' };
const full = () => ({ cashILS: 12000, settings: { taxRate: 25, shortTermILS: 2000 }, stocks: [{ sym: 'KO', name: 'KO', qty: 10, costILS: 2400, volatile: false, tech: false, stop: 1, initialStop: 1, t1: 900, t2: 950 }], etfs: [{ sym: 'SPY', name: 'SPY', qty: 5, costILS: 10000 }], funds: [] });

test('the agreed policy is the one in the code, and it cannot be edited at run time', () => {
  assert.deepEqual({ ...POLICY, keep: [...POLICY.keep] }, { targetDate: '2027-06-30', sp500Pct: 100, keep: ['SPY'], newMoney: 'CSPX', newSingleStocks: false, newNetNet: false, autoStops: false, approvalMaxDays: 7 });
  assert.throws(() => { POLICY.newNetNet = true; }, TypeError); assert.throws(() => { POLICY.keep.push('X'); }, TypeError);
});
test('net-net and single-stock buys are blocked today even with an approval, full data and a strict pass', () => {
  for (const k of ['netnet', 'stock']) { const g = gate(buy(k, 'AAA'), ctx('AAA')); assert.equal(g.ok, false); assert.match(g.reasons.join(), /אין קניות/); assert.equal(g.reasons.length, 1); }
});
test('each rule blocks on its own, and an order passes only when all hold', () => {
  assert.deepEqual(gate(buy('netnet', 'AAA'), ctx('AAA'), OPEN), { ok: true, reasons: [] });
  for (const [x, re] of [[{ strictPass: false }, /הסינון המחמיר/], [{ strictPass: null }, /הסינון המחמיר/], [{ strictPass: 'yes' }, /הסינון המחמיר/], [{ approvals: [] }, /אישור/], [{ approvals: null }, /אישור/], [{ gaps: ['cash'] }, /יתרות/], [{ gaps: undefined }, /יתרות/]]) {
    const g = gate(buy('netnet', 'AAA'), ctx('AAA', x), OPEN); assert.equal(g.ok, false); assert.equal(g.reasons.length, 1); assert.match(g.reasons[0], re);
  }
  for (const c of [undefined, null, {}]) assert.equal(gate(buy('netnet', 'AAA'), c, OPEN).ok, false);
  for (const o of [{ side: 'buy' }, { side: 'short', kind: 'stock' }, buy('crypto', 'AAA'), buy('netnet', 'AAA', { qty: 0 }), buy('netnet', 'AAA', { limit: null }), null]) assert.equal(gate(o, ctx('AAA'), OPEN).ok, false);
});
test('an approval must be exact, current and short', () => {
  assert.ok(approvalFor('AAA', [okA('AAA')], today));
  for (const x of [{ ticker: 'BBB' }, { side: 'sell' }, { maxQty: null }, { maxLimit: '10' }, { expires: '2026-12-23' }, { approvedOn: '2026-12-25' }, { expires: '2027-06-30' }, { expires: null }, { approvedOn: undefined }]) assert.equal(approvalFor('AAA', [okA('AAA', x)], today), null, JSON.stringify(x));
  assert.match(gate(buy('netnet', 'AAA', { qty: 101 }), ctx('AAA'), OPEN).reasons[0], /מעל מה שאושר/); assert.match(gate(buy('netnet', 'AAA', { limit: 10.01 }), ctx('AAA'), OPEN).reasons[0], /מעל מה שאושר/);
});
test('new money goes only to CSPX, and SPY stays', () => {
  assert.equal(gate(buy('index', 'CSPX.L'), ctx('CSPX.L')).ok, true); assert.equal(gate(buy('index', 'CSPX.L'), ctx('CSPX.L', { approvals: [] })).ok, false); assert.equal(gate(buy('index', 'CSPX.L'), ctx('CSPX.L', { gaps: ['tax'] })).ok, false);
  for (const t of ['SPY', 'SCHD', 'VOO', 'TA125']) assert.match(gate(buy('index', t), ctx(t)).reasons.join(), /רק ל-CSPX/);
  assert.match(gate({ side: 'sell', ticker: 'SPY' }, ctx('SPY')).reasons.join(), /SPY נשאר/); assert.equal(gate({ side: 'sell', ticker: 'KO' }, ctx('KO', { gaps: ['tax'] })).ok, false); assert.equal(gate({ side: 'sell', ticker: 'KO' }, ctx('KO')).ok, true);
});
test('missing balances or tax data are named', () => {
  assert.deepEqual(dataGaps(full()), []); assert.equal(dataGaps(null).length, 1);
  for (const [f, re] of [[p => delete p.cashILS, /cashILS/], [p => delete p.settings, /taxRate/], [p => delete p.settings.shortTermILS, /shortTermILS/], [p => { p.stocks[0].costILS = null; }, /KO: חסרה עלות/], [p => { p.etfs[0].qty = null; }, /SPY: חסרה כמות/], [p => p.funds.push({ name: 'F', units: 1 }), /F: חסרה יתרה/]]) { const p = full(); f(p); assert.match(dataGaps(p).join('\n'), re); }
});
test('ticket() returns research only, unless every lock is open', () => {
  const opt = { budgetUSD: 1000, usdPer, verified: true }, none = t => { for (const k of ['buy', 'sell', 'limit', 'qty', 'valueUSD', 'feeUSD']) assert.equal(t[k], null, k); assert.ok(t.blocked.length); assert.ok(t.ceiling > 0); };
  none(ticket(L, opt)); none(ticket(L, { ...opt, auth: ctx('AAA') }));
  for (const x of [{ strictPass: false }, { approvals: [] }, { gaps: ['x'] }]) none(ticket(L, { ...opt, auth: ctx('AAA', x), policy: OPEN }));
  none(ticket(L, { ...opt, verified: false, auth: ctx('AAA'), policy: OPEN })); none(ticket({ ...L, price: 9 }, { ...opt, auth: ctx('AAA'), policy: OPEN })); none(ticket(L, { ...opt, hold: 'במעקב בלבד', auth: ctx('AAA'), policy: OPEN }));
  const t = ticket(L, { ...opt, auth: ctx('AAA'), policy: OPEN }); assert.deepEqual(t.buy, { side: 'קנייה', type: 'LMT', tif: 'DAY', price: 5.05, qty: 100 }); assert.deepEqual(t.blocked, []);   // הכמות נחתכה למה שאושר
});
test('the report and the CSV print no order for a blocked name', () => {
  const items = [{ ...ticket(L, { budgetUSD: 1000, usdPer, verified: true, auth: ctx('AAA') }), pNcav: 0.5 }], D = { asOf: today, fxDate: today, items, coverage: [], funnel: { checked: 1, universe: 1, fcf: 0, pe: 0, ncav: 1, three: 0, strict: [], classic: 1, graham: 1, why: {} } };
  for (const s of [html(D), csv(D)]) assert.doesNotMatch(s, /LMT|MKT|GTC/); assert.match(html(D), /אין פקודות קנייה/); assert.match(csv(D), /ready,blocked,/);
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
test('a raised stop is only a note, and missing data removes quantities and instructions', () => {
  const A = [{ key: 'raise:KO:95', sym: 'KO', text: 'לעדכן את פקודת ה־Stop MKT' }, { key: 't1:KO', sym: 'KO', text: 'מכור 5 מניות' }, { key: 'glide', text: 'למכור' }, { key: 're:KO:1', sym: 'KO', text: 'קנייה' }];
  assert.deepEqual(advice(A, true).length, 2); assert.doesNotMatch(advice(A, true).join(), /מכור|Stop MKT|קנייה/); assert.match(advice(A, false)[0], /לא שונה/); assert.doesNotMatch(advice(A, false)[0], /Stop MKT/); assert.match(advice(A, false)[1], /מכור 5/);
});
test('transition: amounts only with full data', () => {
  const ev = { pvILS: 32000, rows: [{ sym: 'KO', qty: 10, valueILS: 4000, gainILS: 1000 }], etfRows: [{ sym: 'SPY', qty: 5, valueILS: 16000, gainILS: 6000 }], fundRows: [] }, t = transition(full(), ev, today);
  assert.equal(t.longILS, 30000); assert.equal(t.moveILS, 14000); assert.equal(t.newMoneyILS, 10000); assert.equal(t.taxILS, 250); assert.deepEqual(t.rest.map(h => h.name), ['KO']);
  const p = full(); p.stocks[0].costILS = null; const c = transition(p, ev, today); assert.equal(c.checkOnly, true); assert.doesNotMatch(transitionLines(c).join(), /₪/); assert.match(transitionLines(c)[0], /בדיקה בלבד/);
});

// ---------- ריצות מלאות עם רשת בדויה: כל המניות זולות מאוד, כדי לפתות את הקוד להמליץ ----------
const STUB = `const D=86400,now=Math.floor(Date.now()/1000);globalThis.fetch=async u=>{u=String(u);const J=o=>new Response(typeof o==='string'?o:JSON.stringify(o));
if(u.includes('ecb.europa.eu')){let x='';for(let i=0;i<12;i++){const d=new Date((now-i*D)*1000).toISOString().slice(0,10);x+='<Cube time="'+d+'"><Cube currency="USD" rate="1.1"/><Cube currency="ILS" rate="3.7"/><Cube currency="GBP" rate="0.85"/><Cube currency="DKK" rate="7.4"/><Cube currency="PLN" rate="4.3"/></Cube>';}return J(x);}
if(u.includes('data.sec.gov'))return J({filings:{recent:{form:[],filingDate:[],accessionNumber:[],primaryDocument:[]}}});
if(u.includes('/chart/')){const s=decodeURIComponent(u.split('/chart/')[1].split('?')[0]),t=[],c=[];for(let i=800;i>0;i--){t.push(now-i*D);c.push((s.endsWith('.TA')?100:s==='SPY'?700:s==='ILS=X'?3.3:1)*(1+0.02*Math.sin(i)));}
const cur=s.endsWith('.PA')?'EUR':s.endsWith('.CO')?'DKK':s.endsWith('.TA')?'ILA':'USD';return J({chart:{result:[{meta:{currency:cur,gmtoffset:0,regularMarketPrice:c.at(-1),currentTradingPeriod:{regular:{start:now-2*D,end:now-D}}},timestamp:t,indicators:{quote:[{open:c,high:c.map(v=>v*1.01),low:c.map(v=>v*0.99),close:c,volume:c.map(()=>1e6)}]}}]}});}
return new Response('',{status:404});};`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'policy-')), stub = path.join(tmp, 'stub.mjs'); fs.writeFileSync(stub, STUB); test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (file, args, env = {}) => new Promise(ok => { const p = spawn(process.execPath, [path.join(R, file), ...args], { env: { ...process.env, PORTFOLIO_JSON: '', ...env, NODE_OPTIONS: `--import ${stub}` } }); let o = ''; p.stdout.on('data', d => { o += d; }); p.stderr.on('data', d => { o += d; }); p.on('close', code => ok({ code, o })); });
test('full runs: cheap prices, still no order; existing stops keep the file byte for byte', { concurrency: true }, async () => {
  const f = path.join(tmp, 'p.json'), g = path.join(tmp, 'gap.json'), bad = full(); bad.stocks[0].costILS = null; fs.writeFileSync(f, JSON.stringify(full())); fs.writeFileSync(g, JSON.stringify(bad)); const before = fs.readFileSync(f, 'utf8');
  const [d, n, c, k] = await Promise.all([run('daily.mjs', ['--out', path.join(tmp, 'd'), '--portfolio', f]), run('netnet.mjs', ['--skip-scan', '--out', path.join(tmp, 'n')], { PORTFOLIO_JSON: before }), run('portfolio-check.mjs', [f]), run('portfolio-check.mjs', [g])]);
  assert.match(d.o, /אין פקודות קנייה/); assert.match(d.o, /זולה, מאזן מאומת/); assert.doesNotMatch(d.o, /LMT/); assert.match(d.o, /S&P 500: \d/);
  assert.match(n.o, /פקודות קנייה: 0/); const day = fs.readdirSync(path.join(tmp, 'n')).find(x => /^\d{4}/.test(x)), items = JSON.parse(fs.readFileSync(path.join(tmp, 'n', day, 'decisions.json'))).items;
  assert.ok(items.some(i => i.status === 'ready')); assert.ok(items.every(i => i.buy === null && i.sell === null && i.qty === null && i.blocked.length));
  assert.equal(c.code, 0, c.o); assert.match(c.o, /כסף חדש זמין ל-CSPX/); assert.equal(fs.readFileSync(f, 'utf8'), before);
  assert.equal(k.code, 0, k.o); assert.match(k.o, /המלצת בדיקה בלבד/); assert.doesNotMatch(k.o, /₪\d|נשאר להעביר/);
});
