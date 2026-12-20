// Procurement Dashboard: browser tests (one full round). Each test id matches a sheet in PD-TEST-SHEETS.md.
//
// Prerequisites (nothing here is added to package.json):
//   npm i --no-save playwright-core        and Microsoft Edge or Google Chrome installed
//   npm run build                          (the server serves dist/)
// Run (PowerShell or bash), from the repository root:
//   node test-sheets/procurement-dashboard/seed.cjs <tmp>/db.json
//   PORT=5195 DB_PATH=<tmp>/db.json UPLOADS_PATH=<tmp>/uploads node server.js        (a private copy, never the live db.json)
//   BASE_URL=http://localhost:5195 node test-sheets/procurement-dashboard/ui.test.cjs
// The browser clock is fixed at the seed's reference time T0, so every SLA colour is the same on every run.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const { T0, PASSWORD } = require('./seed.cjs');

const BASE = process.env.BASE_URL || 'http://localhost:5195';
const OUT = process.env.PD_OUT || path.join(__dirname, 'results');
const EXE = process.env.BROWSER_PATH || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].find((p) => fs.existsSync(p));
const COLORS = { ok: 'rgb(5, 150, 105)', risk: 'rgb(217, 119, 6)', overdue: 'rgb(220, 38, 38)', none: 'rgb(100, 116, 139)' };

const results = [];
const consoleErrors = [];
let browser;

// The sidebar starts collapsed (icons only), so the Procurement menu item is found by its icon (fa-diagram-project).
async function open(user, { lang = 'en', mutateOrders = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  // Sign in through the context, so the server's session cookie (nexus_sid) is kept; every API request needs it.
  const resp = await ctx.request.post(BASE + '/api/v1/login', { data: { username: user, password: PASSWORD } });
  if (!resp.ok()) throw new Error(`login ${user}: ${resp.status()}`);
  const userJson = await resp.text();
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date(T0) });
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[${user}] ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => consoleErrors.push(`[${user}] pageerror: ${String(e).slice(0, 300)}`));
  await page.addInitScript(([u, l]) => { localStorage.setItem('nexus_user', u); localStorage.setItem('nexus_lang_procurement', l); localStorage.setItem('nexus_lang_global', l); }, [userJson, lang]);
  if (mutateOrders) {
    // Answer the orders request with a changed copy of the real answer (to test an empty system, or one with only at-risk lines).
    await page.route(/\/api\/v1\/orders(\?.*)?$/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const resp = await route.fetch();
      const j = await resp.json();
      await route.fulfill({ response: resp, json: Array.isArray(j) ? mutateOrders(j) : j });
    });
  }
  await page.goto(BASE + '/');
  const nav = page.locator('nav button:has(i.fa-diagram-project)');
  return { ctx, page, nav };
}
async function openProcurement(user, opts) {
  const s = await open(user, opts);
  await s.nav.first().waitFor({ timeout: 20000 });
  await s.nav.first().click();
  return s;
}
const dash = (page) => page.getByTestId('procurement-dashboard');
async function waitDash(page) { await dash(page).waitFor({ timeout: 20000 }); await page.getByTestId('pd-kpi-overdue').waitFor(); }
const num = async (loc) => parseInt((await loc.innerText()).replace(/[^0-9]/g, ''), 10);
const orderNumbers = async (page) => {
  const txt = await page.locator('body').innerText();
  return [...new Set(txt.match(/INT-\d{4}/g) || [])].sort();
};
async function expandAll(page) {
  const b = page.getByRole('button', { name: /Expand All/i });
  if (await b.count()) await b.first().click();
  await page.waitForTimeout(250);
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const eq = (a, b, msg) => expect(JSON.stringify(a) === JSON.stringify(b), `${msg}: expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`);

async function test(id, title, fn) {
  const t0 = Date.now();
  try { await fn(); results.push({ id, title, ok: true, ms: Date.now() - t0 }); console.log(`PASS ${id} ${title}`); }
  catch (e) { results.push({ id, title, ok: false, ms: Date.now() - t0, err: String(e.message || e) }); console.log(`FAIL ${id} ${title}\n     ${String(e.message || e).split('\n')[0]}`); }
}

(async () => {
  if (!EXE) { console.error('No Edge/Chrome found: set BROWSER_PATH'); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  browser = await chromium.launch({ executablePath: EXE, headless: true });

  // ---------- Access ----------
  await test('PD-E01', 'Procurement user: Dashboard is the first tab and the landing view; tab order Dashboard, Trade, Outsourcing, History', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    const labels = (await page.locator('[data-testid^="proc-tab-"]').allInnerTexts()).map((s) => s.trim().toLowerCase());
    eq(labels.length, 4, 'tab count');
    expect(/dashboard/.test(labels[0]) && /trade/.test(labels[1]) && /outsourcing/.test(labels[2]) && /history/.test(labels[3]), 'tab order ' + labels.join('|'));
    expect(await page.getByTestId('proc-tab-dashboard').evaluate((el) => el.className.includes('bg-slate-900')), 'dashboard tab is the active one');
    await ctx.close();
  });
  for (const [id, user, why] of [['PD-E02', 'admin1', 'admin role'], ['PD-E03', 'super1', 'Superusers group (role comes from the group)']]) {
    await test(id, `Super user (${why}) sees the dashboard`, async () => {
      const { ctx, page } = await openProcurement(user);
      await waitDash(page);
      expect(await page.getByTestId('proc-tab-dashboard').count() === 1, 'dashboard tab present');
      await ctx.close();
    });
  }
  await test('PD-E04', 'Finance, management users: no Procurement menu item and so no dashboard', async () => {
    for (const user of ['fin1', 'mgr1']) {
      const { ctx, page, nav } = await open(user);
      await page.locator('nav button').first().waitFor({ timeout: 20000 });
      eq(await nav.count(), 0, `${user} Procurement menu item`);
      eq(await page.getByTestId('procurement-dashboard').count(), 0, `${user} dashboard`);
      await ctx.close();
    }
  });
  await test('PD-E05', 'Sourcing role (mapped into the Procurement menu by Settings): module opens, dashboard tab does not exist, lands on the Trade tab', async () => {
    const { ctx, page } = await openProcurement('src1');
    await page.getByTestId('proc-tab-purchases').waitFor({ timeout: 20000 });
    eq(await page.getByTestId('proc-tab-dashboard').count(), 0, 'dashboard tab');
    eq(await page.getByTestId('procurement-dashboard').count(), 0, 'dashboard body');
    expect(await page.getByTestId('proc-tab-purchases').evaluate((el) => el.className.includes('bg-slate-900')), 'Trade tab active');
    await ctx.close();
  });

  // ---------- Numbers ----------
  await test('PD-E06', 'KPI tiles show the seeded counts, split by tab', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    const want = { overdue: [4, 1], risk: [3, 0], pending: [3, 1], awarded: [3, 0], ordered: [2, 0] };
    for (const [k, [p, o]] of Object.entries(want)) {
      eq(await num(page.getByTestId(`pd-kpi-${k}-main`).locator('p').nth(1)), p + o, `${k} total`);
      eq(await num(page.getByTestId(`pd-kpi-${k}-purchases`)), p, `${k} trade`);
      eq(await num(page.getByTestId(`pd-kpi-${k}-outsourcing`)), o, `${k} outsourcing`);
    }
    eq(await num(page.getByTestId('pd-kpi-expiring-main').locator('p').nth(1)), 1, 'expiring');
    eq(await num(page.getByTestId('pd-kpi-expiring-outsourcing')), 1, 'expiring outsourcing');
    await ctx.close();
  });
  await test('PD-E07', 'Alert banner: red with the overdue count and a Review button', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    const b = page.getByTestId('pd-banner-overdue');
    expect(/5/.test(await b.innerText()), 'banner text has 5');
    await page.getByTestId('pd-banner-review').click();
    await page.getByTestId('proc-filter-bar').waitFor();
    expect(await page.getByTestId('proc-tab-purchases').evaluate((el) => el.className.includes('bg-slate-900')), 'goes to the tab with most overdue (Trade)');
    await ctx.close();
  });
  await test('PD-E08', 'Stage charts: totals and SLA segments per stage match the seeded lines, in the SLA colours', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    const totals = { purchases: { PENDING_OFFER: 3, RFP_SENT: 3, AWARDED: 3, ORDERED: 2, RECEIVED: 1 }, outsourcing: { PENDING_OFFER: 1, RFP_SENT: 1, WAITING_CONTRACT_START: 1, RUNNING_CONTRACT: 2 } };
    for (const [track, stages] of Object.entries(totals)) for (const [k, n] of Object.entries(stages)) eq(await num(page.getByTestId(`pd-stage-total-${track}-${k}`)), n, `${track} ${k}`);
    eq(await num(page.getByTestId('pd-seg-purchases-AWARDED-overdue')), 1, 'awarded overdue segment');
    eq(await num(page.getByTestId('pd-seg-purchases-AWARDED-risk')), 1, 'awarded risk segment');
    eq(await num(page.getByTestId('pd-seg-purchases-AWARDED-ok')), 1, 'awarded ok segment');
    eq(await page.getByTestId('pd-seg-purchases-ORDERED-risk').count(), 0, 'no empty risk segment on Ordered');
    for (const [seg, col] of [['pd-seg-purchases-AWARDED-overdue', COLORS.overdue], ['pd-seg-purchases-AWARDED-risk', COLORS.risk], ['pd-seg-purchases-AWARDED-ok', COLORS.ok], ['pd-seg-purchases-RECEIVED-none', COLORS.none]]) {
      eq(await page.getByTestId(seg).evaluate((el) => getComputedStyle(el).backgroundColor), col, seg + ' colour');
    }
    await ctx.close();
  });
  await test('PD-E09', 'SLA donuts: slices and legend counts per tab (overdue/risk/within SLA)', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    const want = { purchases: { overdue: 4, risk: 3, ok: 4 }, outsourcing: { overdue: 1, risk: 0, ok: 1 } };
    for (const [track, m] of Object.entries(want)) for (const [s, n] of Object.entries(m)) {
      eq(await num(page.getByTestId(`pd-legend-${track}-${s}`).locator('span').last()), n, `${track} legend ${s}`);
      eq(await page.getByTestId(`pd-slice-${track}-${s}`).count(), n ? 1 : 0, `${track} slice ${s}`);
    }
    await ctx.close();
  });
  await test('PD-E10', 'Supplier chart ranks open commitments (awarded + on order): Supplier One 1900, Supplier Two 1000', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    const rows = await page.locator('[data-testid^="pd-supplier-purchases-"]').allInnerTexts();
    eq(rows.length, 2, 'rows');
    expect(/Supplier One[\s\S]*1,?900/.test(rows[0]) && /Supplier Two[\s\S]*1,?000/.test(rows[1]), 'ranking ' + rows.join(' | ').replace(/\n/g, ' '));
    eq(await page.locator('[data-testid^="pd-supplier-outsourcing-"]').count(), 0, 'no outsourcing commitments');
    await ctx.close();
  });
  await test('PD-E11', 'Action queue: most urgent first, 8 of 9 shown, each row says what to do and how late it is', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    const panel = page.getByTestId('pd-panel-queue');
    expect(/8[\s\S]*9/.test(await panel.locator('p').nth(0).innerText().catch(() => '') + await panel.innerText()), 'subtitle shows 8 of 9');
    const rows = await page.locator('[data-testid^="pd-queue-row-"]').allInnerTexts();
    eq(rows.length, 8, 'rows');
    expect(/INT-1004/.test(rows[0]) && /Follow up delivery/i.test(rows[0]) && /overdue 8h 0m/i.test(rows[0]), 'row 0 ' + rows[0].replace(/\n/g, ' '));
    expect(/INT-1002/.test(rows[1]) && /overdue 6h 0m/i.test(rows[1]), 'row 1');
    expect(/INT-2001/.test(rows[2]) && /Collect offers/i.test(rows[2]) && /overdue 3h 0m/i.test(rows[2]), 'row 2 ' + rows[2].replace(/\n/g, ' '));
    expect(/INT-1003/.test(rows[3]) && /Issue PO/i.test(rows[3]), 'row 3 ' + rows[3].replace(/\n/g, ' '));
    expect(/12m left/i.test(rows[5]) && /INT-1003/.test(rows[5]), 'row 5 is the 12 minute risk line ' + rows[5].replace(/\n/g, ' '));
    await ctx.close();
  });
  await test('PD-E12', 'SLA limits panel shows the configured hours (2h / 24h / 1h / 72h)', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    const t = (await page.getByTestId('pd-limits').innerText()).replace(/\s+/g, ' ');
    expect(/2h/i.test(t) && /24h/i.test(t) && /1h/i.test(t) && /72h/i.test(t), t);
    await ctx.close();
  });

  // ---------- Links ----------
  await test('PD-E13', 'Click a bar segment (Trade, Awarded, Overdue): Trade tab, filter chips, only that order and that line', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    await page.getByTestId('pd-seg-purchases-AWARDED-overdue').click();
    await page.getByTestId('proc-filter-bar').waitFor();
    const chips = (await page.getByTestId('proc-filter-chip').allInnerTexts()).map((s) => s.trim().toLowerCase());
    eq(chips, ['awarded, po due', 'overdue'], 'chips');
    eq(await orderNumbers(page), ['INT-1003'], 'orders listed');
    await expandAll(page);
    const txt = await page.locator('body').innerText();
    expect(/C3 awarded overdue/.test(txt), 'C3 shown');
    expect(!/C1 awarded ok|C2 awarded risk/.test(txt), 'C1 and C2 hidden');
    expect(/1 of 4/i.test(txt), 'subtitle shows 1 of 4 orders');
    await page.screenshot({ path: path.join(OUT, 'filtered-trade-awarded-overdue.png') });
    await ctx.close();
  });
  await test('PD-E14', 'Click a donut slice (Trade, Overdue): Trade tab filtered to the 4 orders with an overdue line', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    await page.getByTestId('pd-slice-purchases-overdue').dispatchEvent('click');
    await page.getByTestId('proc-filter-bar').waitFor();
    eq(await orderNumbers(page), ['INT-1001', 'INT-1002', 'INT-1003', 'INT-1004'], 'orders listed');
    await ctx.close();
  });
  await test('PD-E15', 'Click a stage total (Trade, On order): Trade tab, status filter only, order INT-1004 with both ordered lines, not the received one', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    await page.getByTestId('pd-stage-total-purchases-ORDERED').click();
    await page.getByTestId('proc-filter-bar').waitFor();
    eq((await page.getByTestId('proc-filter-chip').allInnerTexts()).map((s) => s.trim().toLowerCase()), ['on order'], 'chips');
    await expandAll(page);
    const txt = await page.locator('body').innerText();
    eq(await orderNumbers(page), ['INT-1004'], 'orders');
    expect(/D1 ordered ok/.test(txt) && /D2 ordered overdue/.test(txt) && !/D3 received/.test(txt), 'lines');
    await ctx.close();
  });
  await test('PD-E16', 'Click a supplier bar (Supplier Two): Trade tab filtered to that supplier', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    await page.getByTestId('pd-supplier-purchases-1').click();
    await page.getByTestId('proc-filter-bar').waitFor();
    eq((await page.getByTestId('proc-filter-chip').allInnerTexts()).map((s) => s.trim().toLowerCase()), ['supplier: supplier two'], 'chips');
    eq(await orderNumbers(page), ['INT-1004'], 'orders');
    await ctx.close();
  });
  await test('PD-E17', 'KPI tile sub-link (Expiring contracts, Outsourcing): Outsourcing tab filtered to the expiring contract only', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    await page.getByTestId('pd-kpi-expiring-outsourcing').click();
    await page.getByTestId('proc-filter-bar').waitFor();
    expect(await page.getByTestId('proc-tab-outsourcing').evaluate((el) => el.className.includes('bg-slate-900')), 'Outsourcing tab active');
    await expandAll(page);
    const txt = await page.locator('body').innerText();
    expect(/E3 contract expiring/.test(txt) && !/E5 contract running ok|E1 out pending ok/.test(txt), 'only E3 listed');
    await ctx.close();
  });
  await test('PD-E18', 'KPI tile sub-link (Awaiting RFP, Outsourcing) and the main number go to the tab with more lines', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    await page.getByTestId('pd-kpi-pending-outsourcing').click();
    await page.getByTestId('proc-filter-bar').waitFor();
    eq(await orderNumbers(page), ['INT-2001'], 'outsourcing orders');
    await page.getByTestId('proc-filter-back').click();
    await waitDash(page);
    await page.getByTestId('pd-kpi-pending-main').click();   // 3 Trade vs 1 Outsourcing
    await page.getByTestId('proc-filter-bar').waitFor();
    expect(await page.getByTestId('proc-tab-purchases').evaluate((el) => el.className.includes('bg-slate-900')), 'Trade tab active');
    eq(await orderNumbers(page), ['INT-1001'], 'orders with a pending line');
    await ctx.close();
  });
  await test('PD-E19', 'Click a queue row: opens its tab with the order number in the search box and the status filter set', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    await page.getByTestId('pd-queue-row-0').click();
    await page.getByTestId('proc-filter-bar').waitFor();
    eq(await page.locator('input[placeholder^="Search PO"]').inputValue(), 'INT-1004', 'search box');
    eq((await page.getByTestId('proc-filter-chip').allInnerTexts()).map((s) => s.trim().toLowerCase()), ['on order'], 'chips');
    eq(await orderNumbers(page), ['INT-1004'], 'orders');
    await ctx.close();
  });
  await test('PD-E20', 'Clear filter restores the full tab; Back to dashboard returns; a manual tab click drops a stale filter', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    await page.getByTestId('pd-slice-purchases-risk').dispatchEvent('click');
    await page.getByTestId('proc-filter-bar').waitFor();
    eq(await orderNumbers(page), ['INT-1001', 'INT-1002', 'INT-1003'], 'risk orders');
    await page.getByTestId('proc-filter-clear').click();
    await page.waitForTimeout(200);
    eq(await page.getByTestId('proc-filter-bar').count(), 0, 'chip bar gone');
    eq(await orderNumbers(page), ['INT-1001', 'INT-1002', 'INT-1003', 'INT-1004'], 'full Trade tab (rejected and logged orders never listed)');
    await page.getByTestId('pd-open-purchases').count();
    await page.getByTestId('proc-tab-dashboard').click(); await waitDash(page);
    await page.getByTestId('pd-slice-outsourcing-overdue').dispatchEvent('click');
    await page.getByTestId('proc-filter-bar').waitFor();
    await page.getByTestId('proc-tab-purchases').click();
    await page.waitForTimeout(200);
    eq(await page.getByTestId('proc-filter-bar').count(), 0, 'filter dropped by a manual tab click');
    await page.getByTestId('proc-tab-dashboard').click(); await waitDash(page);
    await page.getByTestId('pd-open-outsourcing').click();
    await page.waitForTimeout(200);
    eq(await orderNumbers(page), ['INT-2001'], 'Open tab button: Outsourcing, unfiltered');
    eq(await page.getByTestId('proc-filter-bar').count(), 0, 'unfiltered');
    await ctx.close();
  });
  await test('PD-E21', 'History link tile opens the History tab', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    await page.getByTestId('pd-open-history').click();
    await page.waitForTimeout(400);
    expect(await page.getByTestId('proc-tab-history').evaluate((el) => el.className.includes('bg-slate-900')), 'History active');
    eq(await page.getByTestId('procurement-dashboard').count(), 0, 'dashboard gone');
    await ctx.close();
  });

  // ---------- Time, language, existing behaviour ----------
  await test('PD-E22', 'SLA colours follow the clock: 3 hours later the counts move (overdue 10, one at risk) without a reload', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    eq(await num(page.getByTestId('pd-kpi-overdue-main').locator('p').nth(1)), 5, 'before');
    await page.clock.fastForward('03:00:30');
    await page.waitForFunction(() => document.querySelector('[data-testid="pd-kpi-overdue-main"] p:nth-of-type(2)')?.textContent?.trim() === '10', null, { timeout: 15000 });
    eq(await num(page.getByTestId('pd-kpi-risk-main').locator('p').nth(1)), 1, 'risk after');
    await ctx.close();
  });
  await test('PD-E23', 'Arabic: the dashboard is translated, right-to-left, and its links still filter', async () => {
    const { ctx, page } = await openProcurement('proc1', { lang: 'ar' });
    await waitDash(page);
    expect(/لوحة متابعة المشتريات/.test(await dash(page).innerText()), 'Arabic title');
    eq(await page.locator('div[dir="rtl"]').count() > 0, true, 'rtl container');
    expect(!/procurement\.dashboard\./.test(await page.locator('body').innerText()), 'no missing translation keys shown');
    await page.screenshot({ path: path.join(OUT, 'dashboard-ar.png'), fullPage: true });
    await page.getByTestId('pd-seg-purchases-AWARDED-overdue').click();
    await page.getByTestId('proc-filter-bar').waitFor();
    expect(/عرض مفلتر/.test(await page.getByTestId('proc-filter-bar').innerText()), 'Arabic filter bar');
    eq(await orderNumbers(page), ['INT-1003'], 'orders');
    await ctx.close();
  });
  await test('PD-E24', 'Existing tabs are unchanged without a filter: Trade lists 4 orders, Outsourcing 1; search still works', async () => {
    const { ctx, page } = await openProcurement('proc1');
    await waitDash(page);
    await page.getByTestId('proc-tab-purchases').click();
    await page.waitForTimeout(300);
    eq(await orderNumbers(page), ['INT-1001', 'INT-1002', 'INT-1003', 'INT-1004'], 'Trade');
    await page.locator('input[placeholder^="Search PO"]').fill('Gamma');
    await page.waitForTimeout(300);
    eq(await orderNumbers(page), ['INT-1004'], 'search by customer');
    await page.locator('input[placeholder^="Search PO"]').fill('');
    await page.getByTestId('proc-tab-outsourcing').click();
    await page.waitForTimeout(300);
    eq(await orderNumbers(page), ['INT-2001'], 'Outsourcing');
    await ctx.close();
  });
  await test('PD-E25', 'Real sign-in form: procurement user signs in and lands on the dashboard', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date(T0) });
    page.on('pageerror', (e) => consoleErrors.push(`[form] pageerror: ${String(e).slice(0, 300)}`));
    await page.goto(BASE + '/');
    await page.locator('input[type="text"]').first().fill('proc1');
    await page.locator('input[type="password"]').first().fill(PASSWORD);
    await page.locator('button[type="submit"]').click();
    const nav = page.locator('nav button:has(i.fa-diagram-project)');
    await nav.first().waitFor({ timeout: 20000 });
    await nav.first().click();
    await waitDash(page);
    await page.screenshot({ path: path.join(OUT, 'dashboard-en.png'), fullPage: true });
    await ctx.close();
  });

  await test('PD-E27', 'Empty system: green all-clear banner, zero tiles, empty panels, no errors', async () => {
    const { ctx, page } = await openProcurement('proc1', { mutateOrders: () => [] });
    await waitDash(page);
    eq(await page.getByTestId('pd-banner-ok').count(), 1, 'green banner');
    eq(await num(page.getByTestId('pd-kpi-overdue-main').locator('p').nth(1)), 0, 'overdue 0');
    eq(await page.getByTestId('pd-queue-empty').count(), 1, 'queue empty text');
    const t = await page.getByTestId('pd-panel-purchases').innerText();
    expect(/no open lines/i.test(t), 'Trade panel empty text');
    eq(await page.locator('[data-testid^="pd-supplier-"]').count(), 0, 'no supplier bars');
    await ctx.close();
  });
  await test('PD-E28', 'Only at-risk lines: amber banner, Review goes to the Trade tab filtered to At risk', async () => {
    const keepRisk = (orders) => orders.filter((o) => o.id === 'o1').map((o) => ({ ...o, items: o.items.map((i) => ({ ...i, components: i.components.filter((c) => /A3 pending risk/.test(c.description)) })) }));
    const { ctx, page } = await openProcurement('proc1', { mutateOrders: keepRisk });
    await waitDash(page);
    eq(await page.getByTestId('pd-banner-risk').count(), 1, 'amber banner');
    eq(await page.getByTestId('pd-banner-overdue').count(), 0, 'no red banner');
    await page.getByTestId('pd-banner-review').click();
    await page.getByTestId('proc-filter-bar').waitFor();
    eq((await page.getByTestId('proc-filter-chip').allInnerTexts()).map((x) => x.trim().toLowerCase()), ['at risk'], 'chips');
    eq(await orderNumbers(page), ['INT-1001'], 'orders');
    await ctx.close();
  });

  await test('PD-E26', 'No browser errors (console errors or uncaught exceptions) came from the Procurement screens in this round', async () => {
    const mine = consoleErrors.filter((m) => !/favicon|ERR_BLOCKED|Failed to load resource: the server responded with a status of (401|403)/.test(m));
    expect(mine.length === 0, mine.slice(0, 5).join(' || '));
  });

  await browser.close();
  const pass = results.filter((r) => r.ok).length;
  const md = ['# Procurement Dashboard: browser test results', '', `Run at ${new Date().toISOString()} against ${BASE}. Browser clock fixed at ${T0}.`, '', `**${pass} of ${results.length} passed.**`, '', '| Test | Result | Title |', '|---|---|---|',
    ...results.map((r) => `| ${r.id} | ${r.ok ? 'PASS' : 'FAIL'} | ${r.title}${r.ok ? '' : ' <br> ' + String(r.err).replace(/\|/g, '/').split('\n')[0]} |`)].join('\n');
  fs.writeFileSync(path.join(OUT, 'ui-results.md'), md + '\n');
  fs.writeFileSync(path.join(OUT, 'ui-results.json'), JSON.stringify(results, null, 1));
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
})();
