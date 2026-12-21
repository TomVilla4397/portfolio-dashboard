import test from 'node:test';
import assert from 'node:assert/strict';
import { levels, netnetValue, netnetLevels, maxEntry, hitProb, annualVol, atrWilder, PARAMS } from '../levels.mjs';
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const base = { price: 100, vol1y: 0.25, vol3y: 0.22, atr: 2, lo52: 60, revG3: 0.08, niG3: 0.10, shares: 1, niNorm: 5, fcf: 5, peHist: { med: 22 }, pfcfHist: { med: 22 } };

test('הסטופ נמצא במרחק שנותן כ-30% סיכוי לפגיעה מרעש בשנה', () => { const l = levels(base, []); near(l.hit1y, 0.30, 1e-3); assert.ok(l.stopPct > 0.15 && l.stopPct < 0.40); });
test('גבולות 15% ו-40%', () => { near(levels({ ...base, vol1y: 0.05, vol3y: 0.05, atr: 0.5 }, []).stopPct, 0.15); near(levels({ ...base, vol1y: 0.9 }, []).stopPct, 0.40); });
test('הסטופ יורד מתחת לשפל שנתי קרוב', () => { const a = levels(base, []), l = levels({ ...base, lo52: a.stop * 0.97 }, []); assert.ok(l.stop < a.stop * 0.97); assert.ok(l.stopPct <= 0.40); });
test('יעד: מכפיל לא עולה ביותר מ-25% וצמיחה היא 75% מהקצב הנמוך', () => { const l = levels({ ...base, peHist: { med: 60 }, pfcfHist: { med: 60 } }, []); near(l.valuations[0].mult, 25); near(l.growth, 0.06); near(l.target, 125 * 1.06 ** 2, 1e-6); });
test('בלי נתוני דוחות אין יעד ואין מחיר כניסה', () => { const l = levels({ ...base, niNorm: null, fcf: null, revenue: null }, []); assert.equal(l.target, null); assert.equal(l.maxEntry, null); });
test('במחיר הכניסה המרבי יחס הסיכוי-סיכון שווה בדיוק לסף', () => { const e = maxEntry(130, 0.25); near((130 / e - 1) / 0.25, PARAMS.minRewardRisk); });
test('משקל מרבי: 3%, ופחות כשהסטופ רחוק', () => { near(levels({ ...base, vol1y: 0.05, vol3y: 0.05, atr: 0.5 }, []).maxWeightPct, 3); near(levels({ ...base, vol1y: 0.9 }, []).maxWeightPct, 0.75 / 0.40); });
test('NCAV מוריד התחייבויות, בכורה ומיעוט; NNWC לפי המקדמים', () => {
  const v = netnetValue({ cash: 50, receivables: 40, inventory: 20, currentAssets: 120, liabilities: 30, preferred: 5, minority: 5 }, 10);
  near(v.ncav, 80); near(v.nnwc, 50 + 30 + 10 - 40); near(v.ncavPs, 8);
});
test('Net-Net: היעד הוא NCAV מלא ולא יותר מ-50% רווח', () => {
  const r = { price: 10, vol1y: 0.3, vol3y: 0.3, atr: 0.2 };
  near(netnetLevels({ ...r, ncavPs: 12 }).target, 12); near(netnetLevels({ ...r, ncavPs: 40 }).target, 15);
});
test('ATR ותנודתיות על סדרה קבועה', () => { const b = Array.from({ length: 30 }, () => ({ h: 11, l: 9, c: 10 })); near(atrWilder(b), 2); near(annualVol(b.map(x => x.c)), 0); assert.ok(hitProb(0.3, 0.25) < hitProb(0.2, 0.25)); });
