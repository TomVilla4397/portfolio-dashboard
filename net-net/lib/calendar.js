// US equity market calendar (Nasdaq regular sessions), shared by the scanner (Node) and the browser.
// Dates are ISO 'YYYY-MM-DD' strings in America/New_York. No external dependency.

// Unscheduled full-day closures (national days of mourning etc.). Extend when Nasdaq announces one.
export const SPECIAL_CLOSURES = ['2012-10-29', '2012-10-30', '2018-12-05', '2025-01-09'];

const pad = n => String(n).padStart(2, '0');
export const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const utc = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fmt = dt => iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
export const addDays = (s, n) => { const d = utc(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
export const weekday = s => utc(s).getUTCDay(); // 0 = Sunday

function nthWeekday(y, m, wd, n) { // n-th weekday (1-based) of month m
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return iso(y, m, 1 + ((wd - first + 7) % 7) + (n - 1) * 7);
}
function lastWeekday(y, m, wd) {
  const last = new Date(Date.UTC(y, m, 0));
  return iso(y, m, last.getUTCDate() - ((last.getUTCDay() - wd + 7) % 7));
}
function easter(y) { // Anonymous Gregorian algorithm
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}
// Fixed-date holiday observance: Saturday -> Friday, Sunday -> Monday.
function observed(s) { const w = weekday(s); return w === 6 ? addDays(s, -1) : w === 0 ? addDays(s, 1) : s; }

const cache = new Map();
export function holidays(y) {
  if (cache.has(y)) return cache.get(y);
  const h = new Set();
  // New Year's Day: a Saturday Jan 1 is NOT observed on the prior Friday (exchange rule).
  const ny = iso(y, 1, 1); if (weekday(ny) !== 6) h.add(observed(ny));
  h.add(nthWeekday(y, 1, 1, 3));            // Martin Luther King Jr. Day
  h.add(nthWeekday(y, 2, 1, 3));            // Washington's Birthday
  h.add(addDays(easter(y), -2));            // Good Friday
  h.add(lastWeekday(y, 5, 1));              // Memorial Day
  if (y >= 2022) h.add(observed(iso(y, 6, 19))); // Juneteenth
  h.add(observed(iso(y, 7, 4)));            // Independence Day
  h.add(nthWeekday(y, 9, 1, 1));            // Labor Day
  h.add(nthWeekday(y, 11, 4, 4));           // Thanksgiving
  h.add(observed(iso(y, 12, 25)));          // Christmas
  for (const s of SPECIAL_CLOSURES) if (s.startsWith(String(y))) h.add(s);
  cache.set(y, h);
  return h;
}

export function isTradingDay(s) {
  const w = weekday(s);
  if (w === 0 || w === 6) return false;
  return !holidays(Number(s.slice(0, 4))).has(s);
}
export function lastTradingDayOnOrBefore(s) { let d = s; while (!isTradingDay(d)) d = addDays(d, -1); return d; }
export function previousTradingDay(s) { return lastTradingDayOnOrBefore(addDays(s, -1)); }

// Exit rule 3: end of the second calendar year AFTER the purchase year (not a 24-month period).
export function calendarDeadline(purchaseDate) {
  const y = Number(String(purchaseDate).slice(0, 4));
  if (!Number.isInteger(y)) return null;
  const nominal = iso(y + 2, 12, 31);
  return { nominal, session: lastTradingDayOnOrBefore(nominal) };
}

// Wall-clock helpers. `Intl` handles daylight saving for both zones.
export function zonedParts(date, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export const nyDate = (date = new Date()) => zonedParts(date, 'America/New_York').date;

// Has today's regular session (16:00 New York) closed? Early-close days close at 13:00; the scanner runs later anyway.
export function sessionClosed(now = new Date()) {
  const { date, time } = zonedParts(now, 'America/New_York');
  return { date, trading: isTradingDay(date), closed: time >= '16:00' };
}
