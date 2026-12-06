import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarDeadline, isTradingDay, lastTradingDayOnOrBefore, holidays, sessionClosed } from '../lib/calendar.js';
import { evaluateLot } from '../lib/rules.js';

test('calendar deadline: any 2026 purchase -> Dec 31 2028, a Sunday -> last session Fri Dec 29 2028', () => {
  for (const d of ['2026-01-02', '2026-03-15', '2026-12-31']) {
    const dl = calendarDeadline(d);
    assert.equal(dl.nominal, '2028-12-31');
    assert.equal(dl.session, '2028-12-29');
  }
});

test('calendar deadline differs from a 24-month holding period', () => {
  const dl = calendarDeadline('2026-03-15');
  const twentyFourMonths = '2028-03-15';
  assert.notEqual(dl.session, twentyFourMonths);
  const lot = { id: 'x', date: '2026-03-15', price: 10, qty: 1 };
  assert.equal(evaluateLot(lot, { price: 10 }, null, '2028-03-15').signals.some(s => s.rule === 'CALENDAR_DEADLINE'), false);
  assert.equal(evaluateLot(lot, { price: 10 }, null, '2028-12-28').signals.some(s => s.rule === 'CALENDAR_DEADLINE'), false);
  assert.equal(evaluateLot(lot, { price: 10 }, null, '2028-12-29').signals.some(s => s.rule === 'CALENDAR_DEADLINE'), true);
});

test('exchange holidays and observance rules', () => {
  const h26 = holidays(2026);
  for (const d of ['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25'])
    assert.ok(h26.has(d), d);
  assert.equal(isTradingDay('2021-12-31'), true);   // New Year 2022 fell on Saturday: not observed on the Friday
  assert.equal(isTradingDay('2027-12-24'), false);  // Christmas 2027 is a Saturday -> observed Friday
  assert.equal(isTradingDay('2025-01-09'), false);  // national day of mourning
  assert.equal(lastTradingDayOnOrBefore('2026-04-05'), '2026-04-02'); // Easter weekend + Good Friday
  // A deadline year ending on a weekday holiday-free date stays put.
  assert.equal(calendarDeadline('2027-06-01').session, '2029-12-31');
});

test('session close respects New York daylight saving time', () => {
  // 20:30 UTC is 16:30 EDT in July (closed) but 15:30 EST in December (open).
  assert.equal(sessionClosed(new Date('2026-07-15T20:30:00Z')).closed, true);
  assert.equal(sessionClosed(new Date('2026-12-15T20:30:00Z')).closed, false);
  assert.equal(sessionClosed(new Date('2026-12-15T21:05:00Z')).closed, true);
});
