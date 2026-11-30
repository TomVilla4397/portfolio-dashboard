// ריצת ענן (GitHub Actions): מושך נתונים, מריץ את הכללים, שולח התראות ntfy ובונה את אתר ה־Pages.
// ההחזקות מגיעות מהסוד PORTFOLIO_JSON בלבד ולא נכתבות לאתר: האתר מקבל רק נתוני שוק.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configure, normalize, fetchAll, evaluate, persistDiscoveries } from '../core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache');
const SITE = path.join(ROOT, 'build-site')  // לא '_site': Chrome מסרב לטעון תוסף עם תיקייה שמתחילה ב־_;
const DRY = process.env.DRY_RUN === '1';
const SITE_URL = process.env.SITE_URL || '';
const SITE_FILES = ['dashboard.html', 'dashboard.css', 'dashboard.js', 'core.js', 'config.js', 'boot.js'];

const store = {
  get: async k => { try { return JSON.parse(await fs.readFile(path.join(CACHE, `${k}.json`), 'utf8')); } catch { return null; } },
  set: async (k, v) => fs.writeFile(path.join(CACHE, `${k}.json`), JSON.stringify(v))
};

async function main() {
  await fs.mkdir(CACHE, { recursive: true });
  configure({ storage: store });

  const raw = process.env.PORTFOLIO_JSON || await fs.readFile(path.join(ROOT, 'portfolio.json'), 'utf8').catch(() => null);
  if (!raw) throw new Error('חסר PORTFOLIO_JSON');
  const state = normalize(JSON.parse(raw));

  // גילויים מריצות קודמות (תאריך הפעלת סטופ נגרר, נקודת התחלה של מסלול הירידה)
  const disc = (await store.get('discoveries')) || { trail: {}, glideStartPct: null };
  for (const x of state.stocks) if (!x.trailDate && disc.trail[x.sym]) x.trailDate = disc.trail[x.sym];
  if (state.settings.glideStartPct == null && disc.glideStartPct != null) state.settings.glideStartPct = disc.glideStartPct;

  const data = await fetchAll(state);
  const ev = evaluate(state, data);
  if (persistDiscoveries(state, ev)) {
    for (const x of state.stocks) if (x.trailDate) disc.trail[x.sym] = x.trailDate;
    disc.glideStartPct = state.settings.glideStartPct;
    await store.set('discoveries', disc);
  }

  const failedCount = Object.values(data).filter(d => d && d.error).length;
  console.log(`בדיקת כללים הסתיימה · ציטוטים חסרים: ${failedCount}`);

  // --- התראות: רק אירועים חדשים מאז הריצה הקודמת ---
  const seen = (await store.get('seen')) || [];
  const act = ev.alerts.filter(a => a.notify);
  const fresh = act.filter(a => !seen.includes(a.key));
  for (const a of fresh) await notify(a);
  await store.set('seen', act.map(a => a.key));
  console.log(`התראות חדשות: ${fresh.length}`);

  // --- אתר: קבצי הדשבורד + נתוני שוק בלבד ---
  await fs.rm(SITE, { recursive: true, force: true });
  await fs.mkdir(path.join(SITE, 'data'), { recursive: true });
  for (const f of SITE_FILES) await fs.copyFile(path.join(ROOT, f), path.join(SITE, f));
  await fs.cp(path.join(ROOT, 'icons'), path.join(SITE, 'icons'), { recursive: true });
  await fs.writeFile(path.join(SITE, 'index.html'), '<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=dashboard.html"><title>תיק</title>');
  await fs.writeFile(path.join(SITE, '.nojekyll'), '');
  await fs.writeFile(path.join(SITE, 'data', 'market.json'), JSON.stringify({ generatedAt: new Date().toISOString(), data }));
}

const PRIORITY = { danger: 5, warn: 4, success: 4, info: 3 };
const TAGS = { danger: ['rotating_light'], warn: ['warning'], success: ['moneybag'], info: ['eyes'] };
async function notify(a) {
  const topic = process.env.NTFY_TOPIC;
  if (DRY || !topic) { console.log('שליחת התראה דולגה (בדיקה או ערוץ חסר).'); return; }
  // On the hosted notification channel, keep proximity warnings free of holding data.
  const nearStop = a.key.startsWith('near-stop:');
  const nearTarget = a.key.startsWith('near:');
  const title = nearStop ? 'עד 3% מהסטופ הפעיל' : nearTarget ? 'עד 3% מיעד המימוש' : a.title;
  const message = nearStop || nearTarget ? 'פתח את הדשבורד לפרטים. זו התראה בלבד.' : a.text;
  const r = await fetch('https://ntfy.sh/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic, title, message, priority: PRIORITY[a.level] || 3, tags: TAGS[a.level] || [],
                           ...(SITE_URL ? { click: SITE_URL } : {}) })
  });
  if (!r.ok) console.error('ntfy נכשל', r.status, await r.text());
}

main().catch(e => { console.error(e); process.exit(1); });
