// תזמון חיצוני: פעם ביום, ביום ראשון בלבד, בלי ריצות מקבילות, עם שעון קיץ.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clock, due, lock, scanDiff, KEEP } from '../../run.mjs';
import { scanStatus, exitCode, pickFilings, closeAt } from '../../daily.mjs';
import { incomplete } from '../../netnet.mjs';
import { options, UsageError, EXIT } from '../../args.mjs';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'run-')); test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const at = s => clock(new Date(s));
test('two UTC triggers give exactly one run at 08:30 in Israel, in winter and in summer', () => {
  for (const [d, first] of [['2026-12-24', false], ['2027-07-01', true]]) { const a = due('daily', at(`${d}T05:30:00Z`)), b = due('daily', at(`${d}T06:30:00Z`), first ? { code: 0, finishedAt: 'x' } : null); assert.equal(a === null, first, d); assert.equal(b === null, !first, d); }
  assert.equal(at('2026-12-24T06:30:00Z').time, '08:30'); assert.equal(at('2027-07-01T05:30:00Z').time, '08:30'); assert.equal(at('2026-12-24T22:30:00Z').day, '2026-12-25');
});
test('weekly runs on Sunday only, and a partial or failed run can be repeated', () => {
  const sun = at('2026-12-27T07:00:00Z'); assert.equal(sun.sunday, true); assert.equal(due('weekly', sun), null); assert.match(due('weekly', at('2026-12-28T07:00:00Z')), /ראשון/);
  assert.equal(due('weekly', sun, { code: 1 }), null); assert.match(due('weekly', sun, { code: 0 }), /כבר/); assert.equal(due('daily', sun, { code: 2 }), null); for (const code of [0, 1, 3]) assert.match(due('daily', sun, { code }), /כבר/);
});
test('one lock for both runs, and a dead or old lock is replaced', () => {
  const f = path.join(tmp, 'a', '.run.lock'); assert.equal(lock(f), true); assert.equal(lock(f), false); assert.equal(lock(f, Date.now() + 4 * 36e5), true);
  fs.writeFileSync(f, JSON.stringify({ pid: 2 ** 30, host: os.hostname(), at: Date.now() })); assert.equal(lock(f), true); fs.writeFileSync(f, '{'); assert.equal(lock(f), true);
});
const scan = (d, items, cov = [{ g: 'us' }], strict = []) => { const p = path.join(tmp, 'out', d); fs.mkdirSync(p, { recursive: true }); fs.writeFileSync(path.join(p, 'decisions.json'), JSON.stringify({ coverage: cov, items, funnel: { strict } })); };
test('the full scan is reported on its own: never, ok, overdue, partial', () => {
  const o = path.join(tmp, 'out'); assert.equal(scanStatus(o, '2026-12-24').state, 'never'); scan('2026-12-11', [{ ticker: 'A', status: 'wait' }, { ticker: 'B', status: 'wait' }]); scan('2026-12-18', [{ ticker: 'A', status: 'ready' }, { ticker: 'C', status: 'verify' }], undefined, ['C']);
  const s = scanStatus(o, '2026-12-24'); assert.equal(s.state, 'ok'); assert.equal(s.age, 6); assert.equal(s.prev.d, '2026-12-11'); assert.equal(scanStatus(o, '2026-12-26').state, 'ok'); assert.equal(scanStatus(o, '2026-12-27').state, 'overdue');
  scan('2026-12-23', [], [{ g: 'us' }, { g: 'uk', rateLimited: 3 }, { g: 'east', failed: true }]); const p = scanStatus(o, '2026-12-24'); assert.equal(p.last.d, '2026-12-18'); assert.deepEqual(p.attempt, { d: '2026-12-23', missing: ['uk', 'east'] }); assert.equal(scanStatus(o, '2026-12-17').last.d, '2026-12-11');
  const d = scanDiff(s.prev, s.last).join('\n'); for (const re of [/C: עברה את הסינון המחמיר.*לא פעולה מאושרת/, /C: חדשה/, /B: יצאה/, /A: המצב היה wait, עכשיו ready/]) assert.match(d, re); assert.equal(incomplete({ checked: 2172, priced: 864 }), false);
  for (const c of [{ checked: 2177, priced: 0 }, { checked: 0, priced: 0 }, { checked: 100, priced: 20 }]) assert.equal(incomplete(c), true);
});
test('exit codes separate a missing check from a missing full scan', () => { assert.equal(exitCode([], { state: 'ok' }), 0); assert.equal(exitCode([], { state: 'overdue' }), 3); assert.equal(exitCode([], { state: 'never' }), 3); assert.equal(exitCode(['x'], { state: 'never' }), 1); assert.equal(new Set(Object.values(EXIT)).size, 6); });
test('SEC filings and prices after the as-of date are never used', () => {
  const r = { form: ['10-Q', '8-K', '4', '10-K', '8-K'], filingDate: ['2026-12-24', '2026-12-23', '2026-12-23', '2026-12-22', '2026-12-01'], accessionNumber: ['1-1', '2-2', '3-3', '4-4', '5-5'], primaryDocument: ['a', 'b', 'c', 'd', 'e'] };
  assert.deepEqual(pickFilings(r, 9, '2026-12-21', '2026-12-23').map(f => `${f.form} ${f.date}`), ['8-K 2026-12-23', '10-K 2026-12-22']); assert.deepEqual(pickFilings(r, 9, '2026-12-22', '2026-12-22'), []);
  const b = [{ d: '2026-12-22', c: 1 }, { d: '2026-12-23', c: null }, { d: '2026-12-24', c: 3 }]; assert.deepEqual(closeAt(b, '2026-12-23'), { price: 1, date: '2026-12-22' }); assert.deepEqual(closeAt(b, '2026-12-01'), { price: null, date: null });
});
test('an unknown, invalid or refused option stops the run', () => {
  const S = { asof: 'day', budget: 'num', force: 'flag' }, o = (argv, x = {}) => options(S, { argv, ...x }); assert.deepEqual(o(['--asof', '2026-12-23', '--budget=5', '--force']), { asof: '2026-12-23', budget: 5, force: true });
  for (const a of [['--asof'], ['--asof', '2026-13-01'], ['--asof', '2026-02-30'], ['--budget', 'x'], ['--budget', ''], ['--budget=-1'], ['--nope'], ['stray']]) assert.throws(() => o(a), UsageError, a.join(' '));
  for (const a of [['--us-fee', '5'], ['--us-fee=5']]) assert.throws(() => o(a, { refuse: { 'us-fee': 'לא רלוונטי' } }), /us-fee: לא רלוונטי/);
});
test('the list of files to keep covers state, scans, cache and private files', () => { const k = KEEP.map(x => x[0]).join(); for (const f of ['state.json', 'runs', '.cache', 'positions.local.json', '.sec-contact.local.txt', '<תאריך>']) assert.ok(k.includes(f), f); });
