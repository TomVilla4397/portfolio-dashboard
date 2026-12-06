// HTTP with per-host rate limiting, retry with exponential backoff (honours Retry-After), and failure records.
const hosts = new Map();
export const failures = [];

export function setRate(host, perSecond, concurrency = 4) { hosts.set(host, { gap: 1000 / perSecond, next: 0, active: 0, concurrency, queue: [] }); }
function slot(host) {
  const h = hosts.get(host) || (setRate(host, 4, 4), hosts.get(host));
  return new Promise(resolve => {
    const tryRun = () => {
      const now = Date.now();
      if (h.active < h.concurrency && now >= h.next) {
        h.active++; h.next = now + h.gap;
        resolve(() => { h.active--; drain(); });
      } else { h.queue.push(tryRun); setTimeout(drain, Math.max(5, h.next - now)); }
    };
    const drain = () => { const q = h.queue.splice(0); q.forEach(f => f()); };
    tryRun();
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function request(url, { headers = {}, retries = 4, timeoutMs = 30000, okStatuses = [200], label = '', allow404 = false } = {}) {
  const host = new URL(url).host;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const release = await slot(host);
    let res;
    try {
      res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
    } catch (e) { lastErr = `${e.name}: ${e.message}`; release(); await sleep(backoff(attempt)); continue; }
    release();
    if (okStatuses.includes(res.status)) return res;
    if (allow404 && res.status === 404) return null;
    lastErr = `HTTP ${res.status}`;
    if (res.status === 429 || res.status >= 500 || res.status === 403) {
      const ra = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : backoff(attempt) * (res.status === 403 ? 2 : 1));
      continue;
    }
    break; // other 4xx: not retryable
  }
  failures.push({ url: redact(url), label, error: lastErr, at: new Date().toISOString() });
  throw new Error(`${label || host}: ${lastErr}`);
}
const backoff = a => Math.min(30000, 750 * 2 ** a + Math.random() * 250);
const redact = u => u.replace(/crumb=[^&]+/, 'crumb=***');

export async function getText(url, opt) { const r = await request(url, opt); return r ? r.text() : null; }
export async function getJSON(url, opt) { const r = await request(url, opt); return r ? r.json() : null; }

// Bounded-parallel map that never throws: each item resolves to { ok, value } or { ok: false, error }.
export async function settleMap(items, fn, parallel = 8) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(parallel, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try { out[k] = { ok: true, value: await fn(items[k], k) }; } catch (e) { out[k] = { ok: false, error: String(e.message || e) }; }
    }
  }));
  return out;
}
