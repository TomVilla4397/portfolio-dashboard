#!/usr/bin/env node
// Real-browser checks of the built /net-net/ site (desktop and phone). Usage:
//   node net-net/test/browser-check.mjs <site-root-dir> [<screenshot-dir>]
// Serves the directory locally, drives Chromium with Playwright, and fails on any console error or broken control.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
// Playwright is resolved like `require` so a globally installed copy works without adding a dependency to the repo.
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const root = path.resolve(process.argv[2] || 'build-site');
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv' };
let failStatus = false;
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (failStatus && u.pathname.endsWith('/latest/meta.json')) { res.writeHead(503); res.end(); return; }
  const f = path.join(root, decodeURIComponent(u.pathname));
  try { const b = await fs.readFile(f); res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end('nf'); }
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/net-net/index.html`;
const results = [];
const ok = (name, cond, extra = '') => { results.push({ name, pass: !!cond, extra }); if (!cond) console.error('FAIL', name, extra); };

const browser = await chromium.launch();
for (const [label, ctxOpt] of [['desktop', { viewport: { width: 1366, height: 900 } }], ['phone', { ...devices['iPhone 13'] }]]) {
  const ctx = await browser.newContext({ ...ctxOpt, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(base);
  await page.waitForSelector('.kpi');
  ok(`${label}: RTL document`, await page.evaluate(() => document.documentElement.dir === 'rtl' && getComputedStyle(document.body).direction === 'rtl'));
  ok(`${label}: exactly one view visible`, await page.evaluate(() => [...document.querySelectorAll('.view')].filter(v => v.offsetParent !== null).length === 1));
  ok(`${label}: overview KPIs`, (await page.locator('.kpi').count()) >= 10);
  ok(`${label}: synthetic data banner shown`, (await page.locator('#banner').innerText()).includes('נתוני דמה'));
  ok(`${label}: no horizontal page overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), await page.evaluate(() => `${document.documentElement.scrollWidth} vs ${innerWidth}`));
  if (shots) await page.screenshot({ path: path.join(shots, `${label}-overview.png`), fullPage: true });

  // Run Full Scan opens the authorised workflow-dispatch page, not a fake scanner.
  ok(`${label}: run-scan link`, (await page.getAttribute('#run-scan', 'href')).endsWith('/actions/workflows/netnet.yml'));

  // Confirmed view: honest empty state for the synthetic set (no review records).
  await page.click('.tabs a[data-view="confirmed"]');
  await page.waitForSelector('#view-confirmed .card');
  ok(`${label}: confirmed empty state`, (await page.locator('#view-confirmed .empty').innerText()).includes('אין כרגע מועמדים מאושרים'));

  // Queue view: provisional + unresolved with next step.
  await page.click('.tabs a[data-view="queue"]');
  await page.waitForSelector('#view-queue .qitem');
  const q = page.locator('#view-queue .qitem');
  ok(`${label}: queue items`, (await q.count()) > 0);
  ok(`${label}: queue next step`, (await q.first().innerText()).includes('הצעד הבא'));
  await page.selectOption('#q-status', 'PROVISIONAL');
  ok(`${label}: queue filter`, (await page.locator('#view-queue .qitem').count()) >= 1 && (await page.locator('#view-queue .qitem .badge.tone-serious').count()) === 0);

  // Universe: search, sort, filter, paginate, export, detail.
  await page.click('.tabs a[data-view="universe"]');
  await page.waitForSelector('#view-universe tbody tr');
  const total = await page.locator('#view-universe .pager .muted').innerText();
  await page.selectOption('#u-status', 'FAIL');
  const failOnly = await page.locator('#view-universe tbody tr td:nth-child(4) .badge').allInnerTexts();
  ok(`${label}: status filter`, failOnly.length > 0 && failOnly.every(t => t.includes('נכשל')));
  await page.selectOption('#u-status', 'all');
  await page.selectOption('#u-ck', 'fcf'); await page.selectOption('#u-cs', 'NOT_EVALUATED');
  ok(`${label}: condition filter`, (await page.locator('#view-universe tbody tr').count()) > 0);
  await page.selectOption('#u-ck', 'all');
  await page.fill('#u-q', 'ZAAB');
  await page.waitForTimeout(350);
  ok(`${label}: search`, (await page.locator('#view-universe tbody tr').count()) === 1);
  await page.fill('#u-q', '');
  await page.waitForTimeout(350);
  await page.click('[data-sort="cap"]');
  const caps1 = await page.locator('#view-universe tbody tr td:nth-child(6)').first().innerText();
  await page.click('[data-sort="cap"]');
  const caps2 = await page.locator('#view-universe tbody tr td:nth-child(6)').first().innerText();
  ok(`${label}: sort toggles`, caps1 !== caps2, `${caps1} / ${caps2}`);
  const pagerBefore = await page.locator('#view-universe .pager .muted').innerText();
  await page.click('#view-universe [data-page="1"]');
  ok(`${label}: pagination`, (await page.locator('#view-universe .pager .muted').innerText()) !== pagerBefore);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#u-export')]);
  const csv = await fs.readFile(await dl.path(), 'utf8');
  ok(`${label}: filtered CSV export`, csv.split('\n')[0].includes('symbol,name,type,status') && csv.split('\n').length > 10, total);
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#view-universe a[download]')]);
  ok(`${label}: full CSV link`, (await fs.readFile(await dl2.path(), 'utf8')).startsWith('symbol,'));

  // Detail view from a provisional row: formula, bounds labelled, source links.
  await page.goto(base + '#universe');
  await page.selectOption('#u-status', 'PROVISIONAL');
  await page.locator('#view-universe tbody tr').first().click();
  await page.waitForSelector('#detail[open] .formula');
  const det = await page.locator('#detail-body').innerText();
  ok(`${label}: detail formula`, det.includes('75%') && det.includes('50%') && det.includes('כל ההתחייבויות'));
  ok(`${label}: bound labelled`, det.includes('חסם תחתון'));
  ok(`${label}: source links`, (await page.locator('#detail-body a[href*="sec.gov"]').count()) >= 2);
  ok(`${label}: detail fits viewport`, await page.evaluate(() => { const d = document.querySelector('#detail'); return d.getBoundingClientRect().width <= innerWidth + 1; }));
  if (shots) await page.screenshot({ path: path.join(shots, `${label}-detail.png`) });
  // Add-lot from detail, then the positions tracker.
  await page.click('#detail-body [data-add-lot]');
  await page.waitForSelector('#p-form');
  await page.waitForTimeout(200);
  const preSym = await page.inputValue('#p-form [name=symbol]');
  ok(`${label}: add-lot prefill`, preSym.length > 0, preSym);
  await page.fill('#p-form [name=date]', '2026-03-15');
  await page.fill('#p-form [name=price]', '1');
  await page.fill('#p-form [name=qty]', '100');
  await page.click('#p-form button[type=submit]');
  await page.waitForSelector('#view-positions tbody tr');
  const pos = await page.locator('#view-positions').innerText();
  ok(`${label}: calendar deadline shown`, pos.includes('31.12.2028') && pos.includes('29.12.2028'));
  ok(`${label}: no stop loss statement`, pos.includes('אין סטופ לוס'));
  ok(`${label}: gain signal for cheap lot`, pos.includes('יעד רווח 50%'));
  const [dl3] = await Promise.all([page.waitForEvent('download'), page.click('#p-export')]);
  const exp = JSON.parse(await fs.readFile(await dl3.path(), 'utf8'));
  ok(`${label}: positions export`, exp.lots.length === 1 && exp.lots[0].date === '2026-03-15');
  page.once('dialog', d => d.accept());
  await page.click('#p-clear');
  await page.waitForSelector('#view-positions .empty');
  const tmp = path.join(path.dirname(await dl3.path()), 'import.json');
  await fs.writeFile(tmp, JSON.stringify(exp));
  await page.setInputFiles('#p-import', tmp);
  await page.waitForSelector('#view-positions tbody tr');
  ok(`${label}: positions import`, (await page.locator('#view-positions tbody tr').count()) >= 1);
  if (shots) await page.screenshot({ path: path.join(shots, `${label}-positions.png`), fullPage: true });

  // Methodology + history.
  await page.click('.tabs a[data-view="methodology"]');
  await page.waitForSelector('#view-methodology .prose');
  const meth = await page.locator('#view-methodology').innerText();
  ok(`${label}: methodology attribution`, meth.includes('אינו נוסחה היסטורית') && meth.includes('אין סטופ לוס') && meth.includes('100%'));
  await page.click('.tabs a[data-view="history"]');
  await page.waitForSelector('#view-history table');
  ok(`${label}: only history visible`, await page.evaluate(() => [...document.querySelectorAll('.view')].filter(v => v.offsetParent !== null).map(v => v.id).join() === 'view-history'));
  ok(`${label}: history table`, (await page.locator('#view-history tbody tr').count()) >= 1);

  // Theme toggle (light/dark) changes surface colour.
  const bg1 = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.click('#theme');
  const bg2 = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok(`${label}: theme toggle`, bg1 !== bg2, `${bg1} -> ${bg2}`);
  await page.click('.tabs a[data-view="overview"]');
  if (shots) await page.screenshot({ path: path.join(shots, `${label}-overview-theme2.png`), fullPage: true });

  // Reload Snapshot during an outage of the latest snapshot: error shown, nothing relabelled as fresh.
  failStatus = true;
  await page.click('#reload');
  await page.waitForTimeout(600);
  const ban = await page.locator('#banner').innerText();
  ok(`${label}: outage shown on reload`, ban.includes('טעינה מחדש נכשלה'), ban.slice(0, 160));
  ok(`${label}: previous snapshot kept during outage`, (await page.locator('.kpi').count()) >= 10);
  failStatus = false;
  await page.click('#reload');
  await page.waitForSelector('.kpi');
  ok(`${label}: reload recovers`, (await page.locator('.kpi').count()) >= 10);
  ok(`${label}: no console errors`, errors.filter(e => !/503|Failed to load resource/.test(e)).length === 0, errors.join(' | '));
  await ctx.close();
}
await browser.close();
server.close();
const failed = results.filter(r => !r.pass);
console.log(`${results.length - failed.length}/${results.length} browser checks passed`);
if (failed.length) process.exit(1);
