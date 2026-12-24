// קריאת אפשרויות קפדנית: אפשרות לא מוכרת, ערך חסר או ערך לא תקין עוצרים את הריצה (קוד יציאה 4), ולא נבלעים בשקט.
import { parseArgs } from 'node:util';
export const EXIT = Object.freeze({ ok: 0, partial: 1, failed: 2, scanDue: 3, usage: 4, busy: 5 });
export class UsageError extends Error {}
const TYPES = { day: v => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), num: v => v.trim() !== '' && Number(v) >= 0 && Number.isFinite(Number(v)), text: v => v.length > 0, flag: null };
/** spec = { asof: 'day', budget: 'num', out: 'text', force: 'flag' }. refuse = { 'us-fee': 'למה האפשרות לא שייכת לכאן' } */
export function options(spec, { argv = process.argv.slice(2), refuse = {}, positionals = false } = {}) {
  for (const k of Object.keys(refuse)) if (argv.some(x => x === `--${k}` || x.startsWith(`--${k}=`))) throw new UsageError(`--${k}: ${refuse[k]}`);
  let r; try { r = parseArgs({ args: argv, strict: true, allowPositionals: positionals, options: Object.fromEntries(Object.entries(spec).map(([k, t]) => [k, { type: t === 'flag' ? 'boolean' : 'string' }])) }); }
  catch (e) { throw new UsageError(`אפשרות לא תקינה: ${e.message.split('\n')[0]}. מותר: ${Object.keys(spec).map(k => `--${k}`).join(' ')}`); }
  const v = {}; for (const [k, t] of Object.entries(spec)) { const x = r.values[k]; if (x === undefined) continue; if (t !== 'flag' && !TYPES[t](x)) throw new UsageError(`--${k}: ערך לא תקין "${x}"`); v[k] = t === 'num' ? Number(x) : x; }
  return positionals ? { ...v, _: r.positionals } : v;
}
export const exitOn = (tag, code = EXIT.failed) => e => { console.error(`[${tag}]`, e.message); process.exit(e instanceof UsageError ? EXIT.usage : code); };
