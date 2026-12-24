// הדשבורד והתראות הענן משתמשים באותו מנוע: התראות הגנה תמיד פעילות, סטופ לא משתנה, ואין קנייה.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalize, evaluate } from '../../../core.js';
import { DEFAULT_STATE } from '../../../config.js';
import { POLICY } from '../../policy.mjs';
import { full, quotes, quote, today } from './fixtures.mjs';
const root = new URL('../../../', import.meta.url), rd = f => fs.readFileSync(new URL(f, root), 'utf8');
const run = (p, q, day = today) => evaluate(normalize(structuredClone(p)), q, { today: day }), blind = s => { const p = full(s); p.account = null; return p; }, al = (ev, k) => ev.alerts.find(a => a.key.startsWith(k));
const CASES = [['stop:', 75, {}], ['t1:', 141, {}], ['near:', 138.5, {}], ['t2:', 161, { partialDate: '2026-12-01' }]];
test('protection and target alerts fire with or without verified data, under the same keys, and are sent', () => {
  for (const [k, px, s] of CASES) for (const p of [full(s), blind(s)]) { const a = al(run(p, quotes(px)), k); assert.ok(a, `${k} missing`); assert.equal(a.notify, true); assert.equal(a.sym, 'KO'); }
  assert.deepEqual(CASES.map(([k, px, s]) => al(run(full(s), quotes(px)), k).key), CASES.map(([k, px, s]) => al(run(blind(s), quotes(px)), k).key));
});
test('quantities appear only with verified data', () => {
  for (const [k, px, s] of CASES) { const text = p => { const a = al(run(p, quotes(px)), k); return `${a.title} ${a.text}`; }, q = /(\d+ (ה)?מניות|(מכור|הכמות ביעד:?|מכירת( כל)?) \d+)/; assert.match(text(full({ ...s, qty: 10 })), q, k); assert.doesNotMatch(text(blind(s)), q, k); }
});
test('an existing stop is never changed, only reviewed', () => {
  const up = quotes(135), p = full({ trailDate: '2026-11-25' }), st = normalize(structuredClone(p)), ev = evaluate(st, up, { today }), r = ev.rows[0];
  assert.equal(st.stocks[0].stop, 80); assert.equal(r.stop, 80); assert.ok(r.suggested > 80); assert.equal(r.orders[0].trigger, 80); assert.equal(r.orders[0].review, r.suggested); assert.match(al(ev, 'raise:').text, /לא שונה/);
});
test('no buy, no re-entry and no buy budget anywhere in the engine output', () => {
  const p = full(); p.stocks.push({ ...p.stocks[0], sym: 'SOLD', qty: 0, soldDate: '2026-12-01', lots: [] }); p.settings = { sleeveCap: 20, glideEnd: '2027-05-31', cashFloorPct: 3, firstEntryCap: 1, taxRate: 25, divTargetPct: 10 };
  for (const x of [p, { ...p, account: null }]) for (const px of [50, 100, 121, 200]) {
    const ev = run(x, quotes(px, { SOLD: quote(px) })); assert.doesNotMatch(JSON.stringify([ev.alerts, ev.rows.map(r => r.flags)]), /קנייה (חוזרת|מחודשת)|כניסה מחודשת|לקנות|תקציב/); assert.ok(!ev.alerts.some(a => /^(re|glide|vix)/.test(a.key)));
    for (const k of ['glide', 'div', 'budget']) assert.ok(!(k in ev), k); assert.ok(ev.rows.every(r => (r.orders || []).every(o => o.kind !== 'buy')));
  }
});
test('settings saved before this version change nothing', () => {
  const a = run(full(), quotes()), p = full(); p.settings = { sleeveCap: 20, glideStart: '2026-11-27', glideStartPct: 40, glideEnd: '2027-05-31', taxRate: 99, killLagPct: 2, reviewDate: '2020-01-01' }; const b = run(p, quotes());
  assert.deepEqual(b.alerts, a.alerts); assert.deepEqual(b.transition, a.transition); for (const k of Object.keys(p.settings)) assert.ok(!(k in DEFAULT_STATE.settings), k);
});
test('missing cash is a gap and never zero', () => { const p = full(); delete p.cashILS; const ev = run(p, quotes()); assert.equal(ev.transition.checkOnly, true); assert.match(ev.transition.gaps.join(), /cashILS/); assert.equal(normalize({ stocks: [], etfs: [], funds: [] }).cashILS, null); });
test('December harvesting is a note for review and is not sent', () => { const a = al(run(full(), quotes(60)), 'harvest'); assert.equal(a.notify, false); assert.equal(al(run(full(), quotes(60), '2026-11-24'), 'harvest'), undefined); });
test('every file the public site needs is published, including nested imports', () => {
  const list = rd('cloud/run.mjs').match(/SITE_FILES = \[([\s\S]*?)\]/)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1)), seen = new Set(), walk = f => { if (seen.has(f)) return; seen.add(f); for (const [, i] of rd(f).matchAll(/(?:from|import)\s*\(?'(\.[^']+)'/g)) walk(path.posix.join(path.posix.dirname(f), i)); };
  for (const f of ['boot.js', 'dashboard.js']) walk(f); for (const f of seen) assert.ok(list.includes(f), `${f} is not published`); assert.ok(seen.has('research/policy.mjs') && seen.has('research/transition.mjs'));
  for (const f of ['research/policy.mjs', 'research/transition.mjs']) assert.doesNotMatch(rd(f), /from 'node:|process\./);
});
test('the dashboard, the cloud and the analyst read one policy, and none keeps its own copy', () => {
  for (const f of ['core.js', 'dashboard.js', 'research/daily.mjs', 'research/orders/decide.mjs', 'research/context.mjs', 'research/transition.mjs']) assert.match(rd(f), /policy\.mjs|transition\.mjs/, f);
  for (const f of ['core.js', 'dashboard.js', 'dashboard.html', 'config.js', 'cloud/run.mjs']) assert.doesNotMatch(rd(f), /2027-06-30|sleeveCap|glideEnd|divTargetPct|killLagPct|firstEntryCap/, f);
  assert.ok(Object.isFrozen(POLICY)); assert.match(rd('cloud/run.mjs'), /evaluate\(/);
});
