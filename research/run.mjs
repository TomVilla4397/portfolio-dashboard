#!/usr/bin/env node
// נקודת הכניסה למתזמן חיצוני: בדיקה יומית וסריקה שבועית. הקובץ לא מתזמן דבר בעצמו, לא שולח התראות ולא מתחבר לברוקר.
// שימוש: node research/run.mjs daily|weekly|files [--data DIR] [--portfolio FILE] [--cik-map FILE] [--force]
//   daily   ריצה אחת ביום לפי שעון ישראל, מ-08:25. weekly  ביום ראשון בלבד. files  מה לשמור בין הריצות.
// מתזמן שעובד ב-UTC: להפעיל ב-05:30 וב-06:30. ההפעלה המוקדמת מדי והכפולה מדלגות לבד, גם במעבר לשעון קיץ.
// קודי יציאה: כמו daily.mjs ו-netnet.mjs, ו-5 אם ריצה אחרת עדיין פעילה. דילוג מחזיר 0 ומדפיס "דילוג".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { options, exitOn, EXIT, UsageError } from './args.mjs';
import { scanStatus } from './daily.mjs';
import { israelDay } from './policy.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), readJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
export const START = '08:25', LOCK_HOURS = 3;
export function clock(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value]));
  return { day: israelDay(now), time: `${p.hour}:${p.minute}`, sunday: p.weekday === 'Sun' };
}
/** האם לרוץ עכשיו. done = הסימון של אותו יום. יומית חלקית נחשבת בוצעה, כישלון לא. שבועית נחשבת בוצעה רק כשהיא מלאה. */
export function due(kind, c, done) {
  if (c.time < START) return `השעה ${c.time} בישראל, לפני ${START}`;
  if (kind === 'weekly' && !c.sunday) return 'הסריקה השבועית רצה ביום ראשון בלבד';
  if (done && (kind === 'daily' ? [EXIT.ok, EXIT.partial, EXIT.scanDue] : [EXIT.ok]).includes(done.code)) return `כבר בוצעה היום, ב-${done.finishedAt}`;
  return null;
}
/** מנעול אחד לשתי הריצות. נעילה של תהליך שמת או ישנה מ-3 שעות מוחלפת. */
export function lock(f, now = Date.now()) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  for (let i = 0; i < 2; i++) {
    try { fs.writeFileSync(f, JSON.stringify({ pid: process.pid, host: os.hostname(), at: now }), { flag: 'wx' }); return true; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    const l = readJ(f), alive = l && (l.host !== os.hostname() || (() => { try { process.kill(l.pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } })());
    if (l && alive && now - l.at < LOCK_HOURS * 36e5) return false;
    fs.rmSync(f, { force: true });
  }
  return false;
}
/** השוואת שתי סריקות מלאות */
export function scanDiff(prev, last) {
  const I = s => new Map(s.j.items.map(i => [i.ticker, i])), a = I(prev), b = I(last), x = [], S = new Set(prev.j.funnel.strict), T = new Set(last.j.funnel.strict);
  for (const t of T) if (!S.has(t)) x.push(`${t}: עברה את הסינון המחמיר. לקרוא את הדוח המקורי. מועמדת למחקר, לא פעולה מאושרת`);
  for (const t of S) if (!T.has(t)) x.push(`${t}: כבר לא עוברת את הסינון המחמיר`);
  for (const t of b.keys()) if (!a.has(t)) x.push(`${t}: חדשה`); for (const t of a.keys()) if (!b.has(t)) x.push(`${t}: יצאה`);
  for (const [t, i] of b) if (a.has(t) && a.get(t).status !== i.status) x.push(`${t}: המצב היה ${a.get(t).status}, עכשיו ${i.status}`);
  return x;
}
/** מה לשמור בין הריצות. need: must = בלעדיו ההשוואה או הסריקה מתחילות מחדש. speed = רק חוסך זמן. private = אישי */
export const KEEP = [
  ['out/daily/state.json', 'must', 'הריצה הקודמת: תאריך ו-commit. בסיס ההשוואה'], ['out/runs', 'must', 'סימון שהריצה של היום בוצעה. מונע כפילות'],
  ['out/<תאריך>', 'must', 'שתי הסריקות המלאות האחרונות: decisions.json ו-levels-input.json'], ['out/daily', 'must', 'הדוחות היומיים והסיכומים'], ['out/weekly', 'must', 'ההשוואות השבועיות'],
  ['.cache', 'speed', 'נתוני SEC ומחירים. בלעדיו הסריקה השבועית ארוכה יותר'], ['positions.local.json', 'private', 'פוזיציות Net-Net קיימות, אם יש'], ['.sec-contact.local.txt', 'private', 'פרטי הקשר ל-SEC, אם לא הוגדר SEC_USER_AGENT']];
const save = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.tmp`, s); fs.renameSync(`${f}.tmp`, f); };

function main() {
  const o = options({ data: 'text', portfolio: 'text', 'cik-map': 'text', force: 'flag' }, { positionals: true }), kind = o._[0], DATA = o.data ? path.resolve(o.data) : path.join(here, 'net-net'), OUT = path.join(DATA, 'out');
  if (o._.length !== 1 || !['daily', 'weekly', 'files'].includes(kind)) throw new UsageError('שימוש: node research/run.mjs daily|weekly|files [--data DIR] [--force]');
  if (kind === 'files') { for (const [f, need, why] of KEEP) { const p = path.join(DATA, f), has = f.includes('<') ? (fs.existsSync(OUT) ? fs.readdirSync(OUT).filter(d => /^\d{4}-/.test(d)).sort().slice(-2).join(', ') || 'אין' : 'אין') : fs.existsSync(p) ? 'קיים' : 'אין'; console.log(`${p}\n  ${{ must: 'חובה', speed: 'חוסך זמן', private: 'פרטי, לא להעלות' }[need]}. ${why}. כרגע: ${has}`); } return; }
  const c = clock(), mark = path.join(OUT, 'runs', `${kind}-${c.day}.json`), skip = o.force ? null : due(kind, c, readJ(mark));
  if (skip) return console.log(`[run] דילוג על ${kind}: ${skip}. לריצה בכל זאת: --force`);
  const L = path.join(OUT, '.run.lock'); if (!lock(L)) { console.error('[run] ריצה אחרת פעילה. לא מפעילים שתיים במקביל'); process.exitCode = EXIT.busy; return; }
  try {
    const startedAt = new Date().toISOString(), pass = k => (o[k] ? [`--${k}`, k === 'data' ? DATA : o[k]] : []);
    const r = spawnSync(process.execPath, [path.join(here, kind === 'daily' ? 'daily.mjs' : 'netnet.mjs'), ...pass('data'), ...pass(kind === 'daily' ? 'portfolio' : 'cik-map')], { stdio: 'inherit' }), code = r.status ?? EXIT.failed;
    if (kind === 'weekly') {
      const s = scanStatus(OUT, '9999-12-31'), d = s.last && s.prev ? scanDiff(s.prev, s.last) : null;
      const md = `# סריקה שבועית ${c.day}\n\n${code === EXIT.ok ? `סריקה מלאה, מחירי ${s.last.d}` : code === EXIT.partial ? `**סריקה חלקית.** ${s.attempt?.missing ? `חסרו: ${s.attempt.missing.join(', ')}` : 'ראה את הפלט'}. הסריקה המלאה האחרונה: ${s.last?.d || 'אין'}` : '**הסריקה נכשלה.** אין תוצאה חדשה'}.\n\n**אין פקודות קנייה.** התוצאות הן מועמדות למחקר בלבד.\n\n## ${d ? `שינויים בין ${s.prev.d} ל-${s.last.d}` : 'שינויים'}\n\n${d ? d.map(x => `- ${x}`).join('\n') || '- אין' : '- אין עדיין שתי סריקות מלאות להשוואה'}\n`;
      save(path.join(OUT, 'weekly', `${c.day}.md`), md); console.log(md);
    }
    save(mark, JSON.stringify({ kind, day: c.day, startedAt, finishedAt: new Date().toISOString(), code }, null, 1));
    console.log(`[run] ${kind} הסתיימה, קוד ${code}`); process.exitCode = code;
  } finally { fs.rmSync(L, { force: true }); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { try { main(); } catch (e) { exitOn('run')(e); } }
