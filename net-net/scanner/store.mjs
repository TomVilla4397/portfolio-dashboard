// Snapshot store (the netnet-data branch, or any directory).
//   status.json                 last attempt + last success (a failed attempt never overwrites latest/)
//   history.json                one entry per attempt; counts and status transitions per successful run
//   latest/{meta,rows,details}.json, latest/scan.csv, latest/universe-log.csv
//   snapshots/<id>/scan.json.gz full snapshot, kept for history
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

export const SANITY = { minIncluded: 1000, minIncludedVsPrevious: 0.8, minQuoteCoverage: 0.7, maxSecFailureRate: 0.2 };

const readJSON = async f => { try { return JSON.parse(await fs.readFile(f, 'utf8')); } catch { return null; } };
async function writeAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, file);
}

// Returns null when the scan may be published, else a reason. A partial outage must not replace a good snapshot.
export function sanityCheck(meta, previousMeta, limits = SANITY) {
  const c = meta.counts;
  if (c.includedSecurities < limits.minIncluded) return `universe too small (${c.includedSecurities} < ${limits.minIncluded})`;
  const prev = previousMeta?.counts?.includedSecurities;
  if (prev && c.includedSecurities < prev * limits.minIncludedVsPrevious) return `universe shrank from ${prev} to ${c.includedSecurities}`;
  if (c.quoteCoverage < limits.minQuoteCoverage) return `quote coverage ${(100 * c.quoteCoverage).toFixed(1)}% below ${100 * limits.minQuoteCoverage}%`;
  if (c.secFetchFailureRate > limits.maxSecFailureRate) return `SEC fetch failure rate ${(100 * c.secFetchFailureRate).toFixed(1)}%`;
  return null;
}

export function transitions(prevRows, rows) {
  const before = new Map((prevRows || []).map(r => [r.symbol, r.status]));
  const after = new Map(rows.map(r => [r.symbol, r.status]));
  const t = [];
  for (const [s, st] of after) { const b = before.get(s); if (b !== st) t.push({ symbol: s, from: b ?? null, to: st }); }
  for (const [s, b] of before) if (!after.has(s)) t.push({ symbol: s, from: b, to: null }); // left the directory
  return t;
}

export async function publish(dir, { meta, rows, details, csv, universeCsv }, { limits = SANITY } = {}) {
  const status = (await readJSON(path.join(dir, 'status.json'))) || { lastSuccess: null, lastAttempt: null };
  const prevMeta = await readJSON(path.join(dir, 'latest', 'meta.json'));
  const problem = sanityCheck(meta, prevMeta, limits);
  if (problem) { await recordFailure(dir, new Error(`sanity check failed: ${problem}`), { meta }); return { published: false, reason: problem }; }
  const prevRows = await readJSON(path.join(dir, 'latest', 'rows.json'));
  const trans = transitions(prevRows?.rows, rows);
  const snap = { meta, rows, details };
  await writeAtomic(path.join(dir, 'snapshots', meta.snapshotId, 'scan.json.gz'), zlib.gzipSync(JSON.stringify(snap)));
  // Write the new latest/ to a staging folder and swap it in, so a crash never leaves a half-written latest/.
  const stage = path.join(dir, `.latest-${process.pid}`);
  await fs.rm(stage, { recursive: true, force: true });
  await fs.mkdir(stage, { recursive: true });
  await fs.writeFile(path.join(stage, 'meta.json'), JSON.stringify(meta, null, 1));
  await fs.writeFile(path.join(stage, 'rows.json'), JSON.stringify({ snapshotId: meta.snapshotId, rows }));
  await fs.writeFile(path.join(stage, 'details.json'), JSON.stringify({ snapshotId: meta.snapshotId, details }));
  await fs.writeFile(path.join(stage, 'scan.csv'), csv);
  await fs.writeFile(path.join(stage, 'universe-log.csv'), universeCsv);
  const latest = path.join(dir, 'latest');
  const old = path.join(dir, `.latest-old-${process.pid}`);
  await fs.rm(old, { recursive: true, force: true });
  await fs.rename(latest, old).catch(() => {});
  await fs.rename(stage, latest);
  await fs.rm(old, { recursive: true, force: true });

  const at = new Date().toISOString();
  status.lastAttempt = { at, ok: true, snapshotId: meta.snapshotId, mode: meta.mode };
  status.lastSuccess = { at, snapshotId: meta.snapshotId, generatedAt: meta.generatedAt, quoteSession: meta.quoteSession, mode: meta.mode };
  await writeAtomic(path.join(dir, 'status.json'), JSON.stringify(status, null, 1));
  await appendHistory(dir, { at, ok: true, snapshotId: meta.snapshotId, mode: meta.mode, counts: meta.counts, transitions: trans });
  return { published: true, transitions: trans };
}

export async function recordFailure(dir, err, { meta = null } = {}) {
  const status = (await readJSON(path.join(dir, 'status.json'))) || { lastSuccess: null, lastAttempt: null };
  const at = new Date().toISOString();
  status.lastAttempt = { at, ok: false, error: String(err?.message || err).slice(0, 500), mode: meta?.mode ?? null };
  await writeAtomic(path.join(dir, 'status.json'), JSON.stringify(status, null, 1));
  await appendHistory(dir, { at, ok: false, error: status.lastAttempt.error, mode: meta?.mode ?? null, counts: meta?.counts ?? null });
}

export async function recordSkip(dir, why) {
  const status = (await readJSON(path.join(dir, 'status.json'))) || { lastSuccess: null, lastAttempt: null };
  status.lastAttempt = { at: new Date().toISOString(), ok: true, skipped: why };
  await writeAtomic(path.join(dir, 'status.json'), JSON.stringify(status, null, 1));
}

async function appendHistory(dir, entry) {
  const f = path.join(dir, 'history.json');
  const h = (await readJSON(f)) || { runs: [] };
  h.runs.push(entry);
  await writeAtomic(f, JSON.stringify(h));
}

export const csvCell = v => { if (v == null) return ''; const s = String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCSV = (cols, rows) => [cols.map(c => c.h).join(','), ...rows.map(r => cols.map(c => csvCell(c.v(r))).join(','))].join('\n') + '\n';
