// FB13709 and FB13710 (t224 follow-ups, screens): the printed invoice by pages, the tax page, the invoices window of an older order, in English and Arabic.
// Env: BASE, OUT, TREE, PW_DIR, CHROME. Made-up data only (ui-seed.mjs). The PDF files and their pages as pictures go to OUT.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(path.resolve(process.env.PW_DIR || '.') + '/')('playwright');
const B = process.env.BASE, OUT = process.env.OUT, TREE = process.env.TREE, { printPages } = await import(TREE + '/shared/printPages.js');
for (let i = 0; i < 300; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch { /* not up yet */ } await new Promise(r => setTimeout(r, 300)); }
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
const check = async (p, id, title, fn) => { const e = []; const ok = (c, m) => { if (!c) e.push(m); }; try { await fn(ok); } catch (x) { e.push('error ' + String(x.message || x).slice(0, 300)); } await p.screenshot({ path: `${OUT}/${id.replace(/\W/g, '-')}.png` }).catch(() => {}); console.log(e.length ? `FAIL ${id} ${title}: ${e.join(' | ').slice(0, 700)}` : `PASS ${id} ${title}`); };
for (const lang of ['en', 'ar']) {
  const c = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  await c.addInitScript(l => { for (const k of ['global', 'finance', 'sourcing']) localStorage.setItem('nexus_lang_' + k, l); }, lang);
  const p = await c.newPage(); p.setDefaultTimeout(30000); const bad = []; p.on('pageerror', x => bad.push(String(x.message).slice(0, 150)));
  const t = (id) => p.locator(`[data-testid="${id}"]`), click = (id) => t(id).first().dispatchEvent('click');
  const tab = async (name) => { await t('finance-tab-' + name).first().waitFor({ state: 'attached' }); await click('finance-tab-' + name); };
  await p.goto(B, { waitUntil: 'domcontentloaded' });
  await p.locator('input[type=password]').first().waitFor();
  await p.locator('form input:not([type=password]):not([type=checkbox])').first().fill('fin1');
  await p.locator('input[type=password]').first().fill('FB12980made-fin1');
  await p.locator('button[type=submit]').first().dispatchEvent('click');
  await p.locator('input[type=password]').first().waitFor({ state: 'detached' });
  await p.locator('i.fa-hand-holding-dollar').first().waitFor({ state: 'attached' });
  if (!await p.locator('[data-testid^="finance-tab-"]').count()) await p.locator('button:has(i.fa-hand-holding-dollar)').first().dispatchEvent('click');
  await p.locator('[data-testid^="finance-tab-"]').first().waitFor({ state: 'attached' });
  const tabs = await p.locator('[data-testid^="finance-tab-"]').evaluateAll(l => l.map(x => x.dataset.testid.slice(12))); console.log('  tabs ' + tabs.join(' '));
  const orders = tabs.find(x => /order/i.test(x)) || tabs.find(x => /billing|invoice/i.test(x)), taxes = tabs.find(x => /tax/i.test(x));
  const open = async (k) => { await tab(orders); await t('order-invoices-' + k).first().waitFor({ state: 'attached' }); await click('order-invoices-' + k); await t('ip-dialog').waitFor(); };
  const shut = async () => { await p.keyboard.press('Escape'); await t('ip-dialog').waitFor({ state: 'detached' }); };

  await check(p, `FB13709 ${lang}`, 'the printed invoice: margins, headings, whole lines, a last page with the totals only', async ok => {
    let alone = 0;
    for (const k of fs.readFileSync(OUT + '/prints.txt', 'utf8').trim().split(' ')) {
      await open(k); if (await t('ip-issue').count()) { await t('ip-issue').click(); } await t('ip-list').waitFor();
      const id = await p.evaluate(() => document.querySelector('[data-testid^="ip-print-"]').dataset.testid.slice(9));
      const dl = p.waitForEvent('download', { timeout: 60000 }); await click('ip-print-' + id); await p.waitForTimeout(350);
      // the same figures the print works with, taken from the sheet on the screen
      const m = await p.evaluate(() => { const sheet = document.querySelector('[data-print-table]')?.closest('.p-12'); if (!sheet) return null; const b = sheet.getBoundingClientRect(), mm = y => (y - b.top) * 210 / b.width, r = n => [...sheet.querySelectorAll(`[${n}]`)].map(x => x.getBoundingClientRect());
        return { rows: r('data-print-row').map(x => mm(x.bottom)), table: mm(r('data-print-table')[0].bottom), head: { from: mm(r('data-print-table')[0].top), to: mm(r('data-print-head')[0].bottom) }, end: mm(r('data-print-end')[0].bottom), wide: [...sheet.querySelectorAll('div')].filter(d => d.scrollWidth > d.clientWidth + 1).length }; });
      const f = await dl, file = `${OUT}/${lang}-${k}.pdf`; await f.saveAs(file); await shut();
      if (!m) { ok(false, k + ': no sheet seen'); continue; }
      const rows = m.rows.slice(); rows[rows.length - 1] = m.table + 0.3;
      const want = printPages({ rows, end: m.end, head: m.head, page: 297, top: 12, bottom: 8 }), pages = (fs.readFileSync(file, 'latin1').match(/\/Type \/Page\b(?!s)/g) || []).length;
      const only = want.length > 1 && want.at(-1).length === 1; if (only) alone++;
      ok(pages === want.length, `${k}: ${pages} pages, not ${want.length}`); ok(m.wide === 0, `${k}: ${m.wide} cells too wide`); ok(want.slice(1).every((x, i) => x.length === 2 || i === want.length - 2), k + ': a page without headings');
      console.log(`  ${lang} ${k}: ${m.rows.length} lines, ${pages} pages${only ? ', totals alone on the last' : ''}`);
    }
    ok(alone > 0, 'no invoice had its totals alone on the last page'); ok(!bad.length, 'page errors ' + bad.join('; '));
  });
  await check(p, `FB13710 ${lang}`, 'tax page by the year of the invoice; an older order without a percent shows 14% while typing', async ok => {
    await tab(taxes); const sel = p.locator('select:has(option[value="this_year"])').first(); await sel.waitFor({ state: 'attached' });
    const has = async (v) => { await sel.selectOption(v); await p.waitForTimeout(700); return (await p.locator('#root').innerText()).includes('NEW-P26'); };
    ok(await has('this_year'), 'not under this year'); await p.screenshot({ path: `${OUT}/tax-${lang}.png`, fullPage: true }); ok(!await has('last_year'), 'still under last year'); ok(await has('all_time'), 'not under all');
    await open('onttype'); await t('ip-qty-inttype').fill('3'); await p.waitForTimeout(200); const text = await t('ip-new').innerText(); ok(/342\.00/.test(text) && /42\.00/.test(text), 'figures: ' + text.replace(/\s+/g, ' ').slice(0, 300)); await p.screenshot({ path: `${OUT}/window-${lang}.png` }); await shut(); ok(!bad.length, 'page errors ' + bad.join('; '));
  });
  await c.close();
}
// the pages as pictures, to look at
const p = await browser.newPage(); await p.goto(B + '/api/health'); const lib = TREE + '/node_modules/pdfjs-dist/build/';
await p.route('**/pdf-view/**', r => { const n = r.request().url().split('/pdf-view/')[1], f = n.startsWith('lib/') ? lib + n.slice(4) : OUT + '/' + n; return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: /js$/.test(n) ? 'text/javascript' : 'application/pdf' }) : r.fulfill({ status: 404 }); });
await p.route('**/blank', r => r.fulfill({ body: '<body></body>', contentType: 'text/html' })); await p.goto(B + '/blank');
for (const n of fs.existsSync(lib) ? fs.readdirSync(OUT).filter(x => x.endsWith('.pdf')) : []) {
  const pics = await p.evaluate(async n => { const L = await import('/pdf-view/lib/pdf.min.mjs'); L.GlobalWorkerOptions.workerSrc = '/pdf-view/lib/pdf.worker.min.mjs'; const d = await L.getDocument({ url: '/pdf-view/' + n }).promise, out = []; for (let i = 1; i <= d.numPages; i++) { const g = await d.getPage(i), v = g.getViewport({ scale: 1.1 }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height; await g.render({ canvasContext: c.getContext('2d'), canvas: c, viewport: v }).promise; out.push(c.toDataURL('image/png')); } return out; }, n).catch(e => { console.log('  no pictures: ' + String(e.message).slice(0, 200)); return []; });
  pics.forEach((x, i) => fs.writeFileSync(`${OUT}/${n.slice(0, -4)}-p${i + 1}.png`, Buffer.from(x.split(',')[1], 'base64')));
}
await browser.close();
