import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { paramDiff, shortlistDiff, statusOf, positionAlerts, vixRule, RULE_FILES, FULL_SCAN_DAYS } from '../../daily.mjs';
import { LIMITS, FEES } from '../decide.mjs';
import { PARAMS } from '../../core/levels.mjs';
import { DEFAULT_STATE } from '../../../config.js';
const root = new URL('../../../', import.meta.url);
test('a changed, added or removed threshold is named with both values', () => {
  assert.deepEqual(paramDiff({ a: 1, b: { c: 2 }, x: 9 }, { a: 1, b: { c: 3 }, d: 4 }), ['b.c: היה 2, עכשיו 3', 'x: היה 9, עכשיו (הוסר)', 'd: היה (לא קיים), עכשיו 4']);
  assert.deepEqual(paramDiff(LIMITS, LIMITS), []);
});
test('shortlist changes: added, removed, status and balance sheet', () => {
  const a = { companies: [{ ticker: 'A', status: 'watch', bs: { cash: 1 } }, { ticker: 'B', status: 'candidate' }] }, b = { companies: [{ ticker: 'A', status: 'candidate', bs: { cash: 2 } }, { ticker: 'C', status: 'watch' }] };
  const d = shortlistDiff(a, b).join('\n'); for (const re of [/A: הסטטוס היה watch, עכשיו candidate/, /A: נתוני המאזן עודכנו/, /C: נוספה/, /B: הוסרה/]) assert.match(d, re);
  assert.deepEqual(shortlistDiff(a, a), []);
});
test('only a verified name with a fresh balance sheet can be ready', () => {
  const t = { status: 'ready', last: 1, ceiling: 2 };
  assert.equal(statusOf(t, '2026-09-30', '2026-12-23', 'candidate'), 'ready'); assert.equal(statusOf(t, '2026-03-31', '2026-12-23', 'candidate'), 'stale');
  assert.equal(statusOf(t, '2026-09-30', '2026-12-23', 'verify'), 'verify'); assert.equal(statusOf(t, '2026-09-30', '2026-12-23', 'watch'), 'verify'); assert.equal(statusOf(null, '2026-09-30', '2026-12-23', 'candidate'), 'none');
});
test('a bought position keeps its own target and alert', () => {
  const p = { ticker: 'X', target: 10, alert: 5, ncavPsAtBuy: 12, buyDate: '2026-12-24' }, on = '2027-01-10';
  assert.deepEqual(positionAlerts(p, 7, 12, on), []); assert.match(positionAlerts(p, 10, 12, on)[0], /ליעד/); assert.match(positionAlerts(p, 9.9, 12, on)[0], /2%/); assert.match(positionAlerts(p, 4.9, 12, on)[0], /להתראה/);
  assert.match(positionAlerts(p, 7, 10, on)[0], /15%/); assert.match(positionAlerts(p, 7, 12, '2030-01-10')[0], /3 שנים/); assert.match(positionAlerts(p, null, 12, on)[0], /אין מחיר/);
});
test('VIX bands match ALGORITHM.md section 7', () => { assert.equal(vixRule(29.9), 'תקציב מלא'); assert.match(vixRule(30), /50%/); assert.match(vixRule(40), /אין כניסה/); assert.match(vixRule(undefined), /אין נתון/); });
test('every tracked rule file exists, and the guide states the live thresholds', () => {
  for (const f of RULE_FILES) assert.ok(fs.existsSync(new URL(f, root)), f);
  const g = fs.readFileSync(new URL('research/DAILY-AGENT.he.md', root), 'utf8'), S = DEFAULT_STATE.settings, has = (k, v) => assert.ok(g.includes(`\`${k}\` = ${v}`), `${k} = ${v}`);
  for (const [k, v] of Object.entries(LIMITS)) has(k, k === 'capToNcavMax' ? '2/3' : v);
  for (const [k, v] of Object.entries(PARAMS)) has(k, v);
  for (const k of ['fee', 'taxRate', 'sleeveCap', 'glideEnd', 'cashFloorPct', 'riskCapTotal', 'riskCapTech', 'riskCapStock', 'riskCapStockVol', 'weightCapStock', 'weightCapStockVol', 'firstEntryCap', 'splitMinUSD', 'gapPct', 'gapPctVol', 'gapRiskCap', 'earnWarnDays', 'nearTargetPct', 'divTargetPct', 'reviewDate', 'killLagPct']) has(k, S[k]);
  assert.ok(g.includes(`$${FEES.us.min}`) && g.includes(`€${FEES.europe.min}`)); assert.equal(FULL_SCAN_DAYS, 7);
});
