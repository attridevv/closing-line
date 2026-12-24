// node test/e2e.mjs <outdir> [baseUrl]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/Users/devattri/max-workspace/package.json');
const { chromium } = require('/Users/devattri/max-workspace/app/node_modules/playwright/index.js');
const out = process.argv[2] || '/tmp/cl-shots', base = process.argv[3] || 'http://localhost:4900/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
for (const [name, vp] of [['desktop', { width: 1400, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2 });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  page.on('dialog', d => d.accept());
  await page.goto(base); await page.waitForFunction(() => window.__cl?.ready);
  ok(await page.locator('.sp').count() === 5, `${name} spotlight 5`);
  const picks = await page.locator('.pick').count(); ok(picks >= 4, `${name} picks ${picks}`);
  const parl = await page.locator('.parlay').count(); ok(parl >= 3, `${name} parlays ${parl}`);
  const mcs = await page.locator('.mc').count(); ok(mcs > 10, `${name} match cards ${mcs}`);
  await page.screenshot({ path: `${out}/${name}-brief.png`, fullPage: true });
  // competition filter
  await page.click('[data-comp="UCL"]'); await page.waitForTimeout(150);
  const ucl = await page.locator('.mc').count(); ok(ucl > 0 && ucl < mcs, `${name} UCL filter ${ucl}`);
  await page.click('[data-comp="all"]');
  // match page
  await page.locator('.mc').first().click(); await page.waitForSelector('.mhero');
  ok(await page.locator('.prow').count() >= 8, `${name} probable rows`);
  for (const c of ['Corners', 'Cards', 'Goals']) { await page.click(`[data-cat="${c}"]`); ok(await page.locator('.prow').count() >= 4, `${name} cat ${c}`); }
  await page.click('[data-cat="Top"]');
  ok(await page.locator('.hist .hb').count() > 20, `${name} histograms`);
  ok(await page.locator('.cmp').count() >= 8, `${name} side-by-side rows`);
  await page.screenshot({ path: `${out}/${name}-match.png`, fullPage: true });
  // sharp recalibration
  await page.locator('details.sharp summary').click();
  await page.fill('#s0', '1.80'); await page.fill('#s1', '3.80'); await page.fill('#s2', '4.50'); await page.click('#sharpGo'); await page.waitForTimeout(200);
  ok((await page.locator('.board .tag').textContent()).includes('sharp'), `${name} sharp line applied`);
  // add legs
  await page.locator('.prow .addleg').nth(0).click(); await page.waitForTimeout(100);
  await page.locator('.prow .addleg').nth(1).click(); await page.waitForTimeout(100);
  await page.goto(base + '#/'); await page.waitForSelector('.parlay');
  await page.locator('.addparlay').first().click(); await page.waitForSelector('.slipsum');
  const legs = await page.locator('.sl').count(); ok(legs >= 2, `${name} parlay into slip ${legs}`);
  await page.fill('#slipOdds', '9'); await page.locator('#slipOdds').dispatchEvent('change'); await page.waitForTimeout(200);
  ok(await page.locator('.vs-box').count() === 1, `${name} verdict shown`);
  await page.click('#logBet'); await page.waitForSelector('dialog[open]'); await page.fill('#dS', '10'); await page.click('#dOk'); await page.waitForTimeout(200);
  ok(await page.locator('.bet').count() >= 1, `${name} bet logged`);
  await page.locator('.bet .sb[data-res="won"]').first().click(); await page.waitForTimeout(100);
  await page.screenshot({ path: `${out}/${name}-slip.png`, fullPage: true });
  await page.goto(base + '#/tables?c=UCL'); await page.waitForSelector('.tbl tbody tr');
  ok(await page.locator('.tbl tbody tr').count() === 36, `${name} UCL table 36`);
  await page.screenshot({ path: `${out}/${name}-tables.png`, fullPage: true });
  await page.goto(base + '#/record'); await page.waitForSelector('.cal circle');
  await page.screenshot({ path: `${out}/${name}-record.png`, fullPage: true });
  ok(errs.length === 0, `${name} console errors: ${JSON.stringify(errs)}`);
  await ctx.close();
}
await browser.close();
console.log(fail ? `${fail} FAILED` : 'ALL PASSED'); process.exit(fail ? 1 : 0);
