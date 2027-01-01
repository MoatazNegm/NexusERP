// FB12980 section E: the invoices window and the payment schedule in the real screens (made-up data, see ui.sh).
import { createRequire } from 'node:module';
import path from 'node:path';
const { chromium } = createRequire(path.resolve(process.env.PW_DIR || '.') + '/')('playwright');
const B = process.env.BASE, OUT = process.env.OUT;
for (let i = 0; i < 300; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch { /* not up yet */ } await new Promise(r => setTimeout(r, 300)); }
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
const p = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage(); p.setDefaultTimeout(30000);
const t = (id) => p.locator(`[data-testid="${id}"]`), click = (id) => t(id).first().dispatchEvent('click');
const check = async (id, title, fn) => { const e = []; const ok = (c, m) => { if (!c) e.push(m); }; try { await fn(ok); } catch (x) { e.push('error ' + String(x.message || x).slice(0, 300)); } await p.screenshot({ path: `${OUT}/${id}.png` }).catch(() => {}); console.log(e.length ? `FAIL ${id} ${title}: ${e.join(' | ')}` : `PASS ${id} ${title}`); };
const day = (n) => new Date(Date.now() + n * 86400000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const sideways = () => p.evaluate(() => [...document.querySelectorAll('[role=dialog]')].concat([...document.querySelectorAll('[role=dialog] *')]).filter(x => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflowX !== 'visible' && x.clientWidth > 0).length + ([...document.querySelectorAll('[role=dialog]')].some(x => x.getBoundingClientRect().right > innerWidth + 1) ? 1 : 0));
await p.goto(B, { waitUntil: 'domcontentloaded' });
await p.locator('input[type=password]').first().waitFor();
await p.locator('form input:not([type=password]):not([type=checkbox])').first().fill('fin1');
await p.locator('input[type=password]').first().fill('FB12980made-fin1');
await p.locator('button[type=submit]').first().dispatchEvent('click');
await p.locator('input[type=password]').first().waitFor({ state: 'detached' });
const finance = async (tab) => { await p.locator('i.fa-file-invoice-dollar, i.fa-coins, i.fa-wallet').first().waitFor({ state: 'attached' }); if (!await p.getByRole('button', { name: tab }).count()) await p.getByText(/^finance/i).first().dispatchEvent('click'); await p.getByRole('button', { name: tab }).first().dispatchEvent('click'); };

await check('FB13025', 'issue a part with 45 days in Finance > Orders, then the payment schedule of the order', async ok => {
  await finance(/^orders|customer orders|order/i); await t('order-invoices-owait').first().waitFor(); await click('order-invoices-owait'); await t('ip-qty-iwait').waitFor();
  ok(await t('ip-qty-iwait').inputValue() === '10', 'units at first'); await t('ip-qty-iwait').fill('5'); ok(/500\.00/.test(await t('ip-net').innerText()) && /70\.00/.test(await t('ip-vat').innerText()) && /570\.00/.test(await t('ip-amount').innerText()), 'figures'); await t('ip-days').fill('45'); ok(await t('ip-date').inputValue() === day(45), 'date follows'); await t('ip-issue').click(); await t('ip-note').waitFor(); await t('ip-list').waitFor();
  const x = await t('ip-list').innerText(); ok(/570\.00/.test(x) && x.includes(day(45)), 'listed: ' + x.replace(/\s+/g, ' ')); ok(/widget wait/.test(x) && /5 pcs/.test(x) && /70\.00/.test(x), 'parts and tax listed'); ok(await t('ip-qty-iwait').inputValue() === '5', 'rest offered'); await p.screenshot({ path: `${OUT}/invoices.png` }); await t('ip-close').click(); await t('ip-dialog').waitFor({ state: 'detached' });
  await click('order-schedule-owait'); await t('ps-view').waitFor(); const y = (await t('ps-table').innerText()).replace(/\s+/g, ' '); ok(/Due in 4[45] days/.test(y) && y.includes('No due date'), 'schedule: ' + y); await p.keyboard.press('Escape'); await t('ps-dialog').waitFor({ state: 'detached' });
});
await check('FB13026', 'the payment schedule of a customer in Account Status', async ok => {
  await finance(/account status/i); const b = p.locator('[data-testid^="as-schedule-"]').first(); await b.waitFor(); await b.dispatchEvent('click'); await t('ps-view').waitFor(); ok(await t('ps-table').isVisible(), 'table'); ok(/Not invoiced yet/.test(await t('ps-table').innerText()), 'open parts');
  await p.keyboard.press('Escape'); await t('ps-dialog').waitFor({ state: 'detached' });
});
await check('FB13027', 'phone width and Arabic', async ok => {
  await p.setViewportSize({ width: 360, height: 740 }); const b = p.locator('[data-testid^="as-card-schedule-"]').first(); await b.waitFor(); await b.dispatchEvent('click'); await t('ps-view').waitFor(); ok(await t('ps-cards').isVisible() && !await t('ps-table').isVisible(), 'cards'); ok(await sideways() === 0, 'schedule scrolls sideways'); await p.screenshot({ path: `${OUT}/phone.png` }); await p.keyboard.press('Escape');
  await p.setViewportSize({ width: 1500, height: 1000 }); await p.getByText(/^(العربية|عربي|AR|ع)$/).first().dispatchEvent('click'); await p.setViewportSize({ width: 360, height: 740 }); await b.waitFor(); await b.dispatchEvent('click'); await t('ps-view').waitFor();
  ok(/جدول التحصيل/.test(await t('ps-dialog').innerText()), 'Arabic title'); ok(await p.locator('[data-testid="ps-dialog"] [dir=rtl]').count() === 1, 'rtl'); ok(await sideways() === 0, 'Arabic scrolls sideways');
});
await browser.close();
