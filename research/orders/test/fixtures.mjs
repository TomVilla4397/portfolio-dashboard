// נתונים בדויים משותפים לבדיקות. אין כאן שום נתון אמיתי.
export const today = '2026-12-24';
export const account = (x = {}, tax = {}) => ({ verifiedOn: today, settledCashILS: 12000, emergencyILS: 1500, nearTermILS: 500, tax: { year: 2026, ratePct: 25, realizedGainsILS: 0, realizedLossesILS: 0, carriedLossesILS: 0, withheldILS: 0, ...tax }, ...x });
const stock = { sym: 'KO', name: 'KO', qty: 10, volatile: false, tech: false, stop: 80, initialStop: 80, ref: 100, R: 20, t1: 140, t2: 160, reentry: 120, costILS: 3000, lots: [{ date: '2025-01-10', qty: 6, cost: 480, fx: 3.75 }, { date: '2025-06-10', qty: 4, cost: 400, fx: 3 }] };
export const full = (s = {}) => structuredClone({ version: 2, cashILS: 12000, account: account(), settings: {}, stocks: [{ ...stock, ...s }], etfs: [{ sym: 'SPY', name: 'SPY', qty: 5, costILS: 10000 }], funds: [], journal: [] });
export const quote = (price, currency = 'USD', x = {}) => { const done = Array.from({ length: 30 }, (_, i) => ({ date: new Date(Date.parse('2026-11-24') + i * 864e5).toISOString().slice(0, 10), o: price, h: price * 1.01, l: price * 0.99, c: price })); return { price, prev: price, currency, time: Date.parse('2026-12-23T20:00:00Z') / 1000, bars: done, done, ...x }; };
export const quotes = (ko = 100, x = {}) => ({ KO: quote(ko), SPY: quote(700), 'ILS=X': quote(3.3, 'ILS'), '^VIX': quote(16), _slow: { summary: {} }, ...x });
