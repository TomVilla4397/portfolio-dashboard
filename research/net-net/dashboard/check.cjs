// Loads the built research page in headless Chromium at phone and desktop widths, fails on any page or console error,
// checks that the table, cards, coverage strip and detail panel render, and saves screenshots. Usage: node check.cjs PAGE.html OUT_DIR [REPO_ROOT]
// With REPO_ROOT it also serves the repo on 127.0.0.1 and checks the dashboard's Research tab. All requests that leave 127.0.0.1 are blocked,
// and screenshots are taken only while the Research tab is showing, so the portfolio panel is never captured.
const path = require('node:path');
const { chromium } = require(process.env.PW || 'playwright');
const { spawn } = require('node:child_process');
(async () => {
  const [page, out, root] = process.argv.slice(2), url = 'file://' + path.resolve(page), errs = [], log = [];
  const b = await chromium.launch();
  for (const [name, w, h, mobile] of [['phone', 390, 844, true], ['desktop', 1280, 900, false]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, locale: 'he-IL' });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(`${name}: ${e.message}`));
    p.on('console', m => m.type() === 'error' && errs.push(`${name}: console ${m.text()}`));
    p.on('requestfailed', r => errs.push(`${name}: request failed ${r.url()}`));
    await p.goto(url); await p.waitForTimeout(300);
    const q = await p.evaluate(() => ({ dir: document.documentElement.dir, rows: document.querySelectorAll('#tb tr.row').length, cards: document.querySelectorAll('#cards .card').length,
      cov: document.querySelectorAll('#cov .cv').length, tableShown: getComputedStyle(document.querySelector('.tbl')).display !== 'none',
      cardsShown: getComputedStyle(document.querySelector('#cards')).display !== 'none', overflowX: document.documentElement.scrollWidth > innerWidth + 1 }));
    log.push(`${name} ${w}px: ${JSON.stringify(q)}`);
    if (q.dir !== 'rtl') errs.push(`${name}: page is not RTL`);
    if (!q.rows || !q.cards || q.cov !== 4) errs.push(`${name}: missing rows, cards or coverage`);
    if (mobile ? !q.cardsShown || q.tableShown : !q.tableShown) errs.push(`${name}: wrong layout for width`);
    if (q.overflowX) errs.push(`${name}: page scrolls sideways`);
    await p.screenshot({ path: path.join(out, `${name}.png`) });
    await p.click(mobile ? '#cards .card' : '#tb tr.row');
    const open = await p.evaluate(() => !document.getElementById('dr').hidden && document.querySelectorAll('#dr .rule').length);
    const nnb = await p.evaluate(() => /NCAV = נכסים שוטפים|NCAV לא רלוונטי|אי אפשר לחשב NCAV/.test(document.getElementById('dr').textContent) && /מה עוד לא אומת/.test(document.getElementById('dr').textContent));
    log.push(`${name}: detail panel rules shown = ${open}, Net-Net block and unverified list = ${nnb}`);
    if (open !== 4 || !nnb) errs.push(`${name}: detail panel did not open with 4 rules, the Net-Net block and the unverified list`);
    await p.screenshot({ path: path.join(out, `${name}-detail.png`) });
    await p.keyboard.press('Escape'); await p.evaluate(() => scrollTo(0, 0));
    await p.click('#fStatus button[data-v="ver"]');
    const ver = await p.evaluate(() => { const els = [...document.querySelectorAll(innerWidth < 760 ? '#cards .card' : '#tb tr.row')]; return { n: els.length, allVer: els.every(e => /אומתה מול המקור/.test(e.textContent)) }; });
    log.push(`${name}: status filter "verified" = ${JSON.stringify(ver)}`);
    if (!ver.n || !ver.allVer) errs.push(`${name}: status filter did not work`);
    await p.screenshot({ path: path.join(out, `${name}-verified.png`) });
    await p.click('#fStatus button[data-v="all"]');
    await p.keyboard.press('Escape'); await p.evaluate(() => scrollTo(0, 0));
    await p.click('#fRegion button[data-v="il"]');
    const il = await p.evaluate(() => [...document.querySelectorAll(innerWidth < 760 ? '#cards .card' : '#tb tr.row')].length);
    log.push(`${name}: Israel filter rows = ${il}`);
    await p.screenshot({ path: path.join(out, `${name}-israel.png`), fullPage: !mobile });
    await ctx.close();
  }
  if (root) await dashboard(b, root, out, log, errs);
  await b.close();
  console.log(log.join('\n'));
  if (errs.length) { console.error('FAILED\n' + errs.join('\n')); process.exit(1); }
  console.log('page check passed');
})().catch(e => { console.error(e); process.exit(1); });

async function dashboard(b, root, out, log, errs) {
  const port = 8799, srv = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: path.resolve(root), stdio: 'ignore' });
  try {
    await new Promise(r => setTimeout(r, 1200));
    for (const [name, w, h, mobile] of [['dash-phone', 390, 844, true], ['dash-desktop', 1280, 900, false]]) {
      const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, locale: 'he-IL' });
      await ctx.route(u => !u.href.startsWith(`http://127.0.0.1:${port}/`), r => r.abort());
      const p = await ctx.newPage(), own = [];
      p.on('pageerror', e => own.push(e.message + ' ' + (e.stack || '')));
      p.on('console', m => m.type() === 'error' && own.push('console ' + m.text() + ' ' + (m.location()?.url || '')));
      await p.goto(`http://127.0.0.1:${port}/dashboard.html#research`);
      const f = await (await p.waitForSelector('#research-frame[src]', { timeout: 10000 })).contentFrame();
      await f.waitForSelector(mobile ? '#cards .card' : '#tb tr.row', { timeout: 15000 });
      await p.waitForTimeout(600);
      const top = await p.evaluate(() => ({ tab: document.body.dataset.tab, sel: document.getElementById('tab-research').getAttribute('aria-selected'),
        portfolioShown: getComputedStyle(document.getElementById('main')).display !== 'none', frameH: document.getElementById('research-frame').offsetHeight,
        overflowX: document.documentElement.scrollWidth > innerWidth + 1, dashScript: !!window.__dashReady }));
      await f.click('#fRegion button[data-v="il"]'); await p.waitForTimeout(200);
      const q = await f.evaluate(() => ({ embed: document.documentElement.classList.contains('embed'), rows: document.querySelectorAll('#tb tr.row').length,
        cards: document.querySelectorAll('#cards .card').length, cov: document.querySelectorAll('#cov .cv').length, partialIL: /כיסוי חלקי, 397 מתוך 530/.test(document.body.textContent),
        initialSCC: [...document.querySelectorAll('[data-k="TASE|SCC.TA"] .syn')].some(x => /עברה סינון ראשוני/.test(x.textContent)),
        initialNSTR: [...document.querySelectorAll('[data-k="TASE|NSTR.TA"] .bad')].some(x => /לא עברה/.test(x.textContent)) }));
      log.push(`${name} ${w}px: ${JSON.stringify({ ...top, ...q })}`);
      if (top.tab !== 'research' || top.sel !== 'true' || top.portfolioShown) errs.push(`${name}: Research tab did not take over the page`);
      if (!q.embed || !q.rows || q.cov !== 4) errs.push(`${name}: research page did not render inside the tab`);
      if (!q.partialIL || !q.initialSCC || !q.initialNSTR) errs.push(`${name}: Israel partial coverage or SCC/NSTR status labels missing`);
      await f.click('#fRegion button[data-v="all"]'); await p.waitForTimeout(400);
      const fit = await p.evaluate(() => { const fr = document.getElementById('research-frame'); return { frameH: fr.offsetHeight, contentH: fr.contentDocument.documentElement.scrollHeight, more: !fr.contentDocument.getElementById('more').hidden }; });
      log.push(`${name}: frame fits content ${JSON.stringify(fit)}`);
      if (top.frameH < 600 || fit.frameH < fit.contentH - 2 || !fit.more) errs.push(`${name}: research frame did not size to its content or the show-more button is missing`);
      if (top.overflowX) errs.push(`${name}: dashboard scrolls sideways`);
      await p.screenshot({ path: path.join(out, `${name}.png`) });
      await f.click(mobile ? '#cards .card' : '#tb tr.row');
      const open = await f.evaluate(() => !document.getElementById('dr').hidden && document.querySelectorAll('#dr .rule').length);
      const drw = await f.evaluate(() => ({ dr: document.getElementById('dr').offsetWidth, w: innerWidth }));
      log.push(`${name}: detail panel rules shown = ${open}, panel width ${drw.dr} of ${drw.w}`);
      if (open !== 4) errs.push(`${name}: detail panel did not open inside the tab`);
      if (mobile && drw.dr < drw.w * 0.8) errs.push(`${name}: detail panel is squeezed on the phone`);
      await p.screenshot({ path: path.join(out, `${name}-detail.png`) });
      await p.click('#tab-portfolio');
      const back = await p.evaluate(() => ({ tab: document.body.dataset.tab, researchHidden: document.getElementById('research-panel').hidden, hash: location.hash }));
      await p.click('#tab-research');
      const again = await p.evaluate(() => document.body.dataset.tab === 'research' && !document.getElementById('research-panel').hidden && location.hash === '#research');
      log.push(`${name}: switch to portfolio ${JSON.stringify(back)}, back to research ${again}`);
      if (back.tab !== 'portfolio' || !back.researchHidden || !again) errs.push(`${name}: tab switching failed`);
      const mine = own.filter(x => /research|netnet|NETNET/.test(x));
      log.push(`${name}: research errors ${mine.length}, other page messages ${own.length - mine.length} (outside requests are blocked in this check)`);
      errs.push(...mine.map(x => `${name}: ${x.slice(0, 300)}`));
      await ctx.close();
    }
  } finally { srv.kill(); }
}
