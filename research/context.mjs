// החלק המקומי של השער: קורא את התיק ואת האישורים מהמחשב (שניהם מוחרגים מ-Git). קובץ חסר או לא קריא = אין תיק, אין אישור, ואין פקודה.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataGaps } from './transition.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), readJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
export function context(today, file = path.join(here, '..', 'portfolio.json')) {
  let p = null; try { p = process.env.PORTFOLIO_JSON ? JSON.parse(process.env.PORTFOLIO_JSON) : readJ(file); } catch { /* תיק לא קריא = אין תיק */ }
  return { today, approvals: readJ(path.join(here, 'approvals.local.json')) || [], gaps: dataGaps(p, { today }) };
}
