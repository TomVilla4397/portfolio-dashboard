// Small shared helpers (no dependencies).
export const isNum = v => typeof v === 'number' && Number.isFinite(v);
const pad = n => String(n).padStart(2, '0');
const utc = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const addDays = (s, n) => { const d = utc(s); d.setUTCDate(d.getUTCDate() + n); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
export const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export const nyDate = sec => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(sec * 1000));
export const accnUrl = (cik, accn) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${String(accn).replace(/-/g, '')}/${accn}-index.htm`;
export const m = x => (isNum(x) ? (x / 1e6).toFixed(3) + 'M' : 'n/a');
export const MAX_PRICE_AGE_DAYS = 7;   // a thin stock may not trade on the price date; an older close is not a price
