// Loads the built research page in headless Chromium at phone and desktop widths, fails on any page or console error,
// checks that the table, cards, coverage strip and detail panel render, and saves screenshots. Usage: node check.cjs PAGE.html OUT_DIR
const path = require('node:path');
const { chromium } = require(process.env.PW || 'playwright');
(async () => {
  const [page, out] = process.argv.slice(2), url = 'file://' + path.resolve(page), errs = [], log = [];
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
    log.push(`${name}: detail panel rules shown = ${open}`);
    if (open !== 4) errs.push(`${name}: detail panel did not open with 4 rules`);
    await p.screenshot({ path: path.join(out, `${name}-detail.png`) });
    await p.keyboard.press('Escape'); await p.evaluate(() => scrollTo(0, 0));
    await p.click('#fRegion button[data-v="il"]');
    const il = await p.evaluate(() => [...document.querySelectorAll(innerWidth < 760 ? '#cards .card' : '#tb tr.row')].length);
    log.push(`${name}: Israel filter rows = ${il}`);
    await p.screenshot({ path: path.join(out, `${name}-israel.png`), fullPage: !mobile });
    await ctx.close();
  }
  await b.close();
  console.log(log.join('\n'));
  if (errs.length) { console.error('FAILED\n' + errs.join('\n')); process.exit(1); }
  console.log('page check passed');
})().catch(e => { console.error(e); process.exit(1); });
