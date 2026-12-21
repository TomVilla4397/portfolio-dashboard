// בודק את לשונית Research בטלפון ובמחשב: node research/net-net/dashboard/check-shortlist.cjs [OUT_DIR לצילומי מסך]
// מגיש את המאגר מקומית וחוסם כל בקשה החוצה. נכשל על שגיאת דף, גלילה לצד, חברה חסרה או נתון Yahoo בעמוד.
const path = require('node:path'), fs = require('node:fs'), http = require('node:http');
const { chromium } = require(process.env.PW || 'playwright');
const root = path.resolve(__dirname, '../../..'), out = process.argv[2];
const D = JSON.parse(fs.readFileSync(path.join(root, 'research/net-net/shortlist.json')));
const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  const f = path.join(root, path.normalize(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': type[path.extname(f)] || 'text/plain' }); fs.createReadStream(f).pipe(r);
});
(async () => {
  const errs = []; await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}/`, b = await chromium.launch();
  if (/yahoo/i.test(fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'))) errs.push('Yahoo data or link on the page');
  const fits = p => p.evaluate(() => { const fr = document.getElementById('research-frame'); return fr.offsetHeight >= fr.contentDocument.getElementById('app').offsetHeight; });
  for (const [name, w, h, mobile] of [['phone', 390, 844, true], ['desktop', 1280, 900, false]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: mobile, locale: 'he-IL' });
    await ctx.route(u => !u.href.startsWith(base), r => r.abort());
    const p = await ctx.newPage(); p.on('pageerror', e => /research|netnet/i.test(e.stack || '') && errs.push(`${name}: ${e.message}`));
    await p.goto(base + 'dashboard.html#research');
    const f = await (await p.waitForSelector('#research-frame[src]')).contentFrame(); await f.waitForSelector('#best .co'); await p.waitForTimeout(400);
    const wideF = () => f.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    const q = await f.evaluate(() => ({ co: document.querySelectorAll('.co').length, rej: document.querySelectorAll('#rej tbody tr').length }));
    const t = await p.evaluate(() => ({ tab: document.body.dataset.tab, wide: document.documentElement.scrollWidth > innerWidth + 1 }));
    console.log(name, JSON.stringify({ ...q, ...t }));
    if (q.co !== D.companies.filter(c => c.bs).length || q.rej !== D.companies.filter(c => c.status === 'rejected').length) errs.push(`${name}: companies missing`);
    if (t.wide || await wideF()) errs.push(`${name}: scrolls sideways`);
    if (t.tab !== 'research' || !await fits(p)) errs.push(`${name}: tab did not open or frame too short`);
    if (out) await p.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
    for (const s of await f.$$('details > summary')) await s.click();
    await p.waitForTimeout(400);
    if (await wideF()) errs.push(`${name}: scrolls sideways when open`);
    if (!await fits(p)) errs.push(`${name}: frame did not grow`);
    if (out) await p.screenshot({ path: path.join(out, `${name}-open.png`), fullPage: true });
    await p.click('#tab-portfolio'); if (await p.evaluate(() => document.body.dataset.tab) !== 'portfolio') errs.push(`${name}: cannot go back to the portfolio`);
    await ctx.close();
  }
  await b.close(); srv.close();
  if (errs.length) { console.error('FAILED\n' + errs.join('\n')); process.exit(1); }
  console.log('page check passed');
})().catch(e => { console.error(e); process.exit(1); });
