// FB10400 (t150): an order saved through "New Orders" after a blanket one is not blanket and carries nothing over. Made-up data only.
// node test.mjs <built app tree with node_modules> [port]. Drives the real screens in a headless browser and signs in as a made-up user; cloud stores off.
import { sideTab } from '../side-menu.mjs';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import os from 'node:os';
// playwright is taken from $PW_DIR (a folder that holds node_modules/playwright), else from the tree under test.
let chromium;
const PASS = 'made-up-pass';
async function start(tree, outDir, port = 5497) {
    ({ chromium } = createRequire(path.resolve(process.env.PW_DIR || tree) + '/')('playwright'));
    fs.mkdirSync(outDir, { recursive: true });
    const CURRENT = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(tree, 'server.js'), 'utf8'))[1]);
    const file = path.join(outDir, 'db.json');
    fs.writeFileSync(file, JSON.stringify({ settings: [{ id: 's', dbSchemaVersion: CURRENT, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }],
        modules: [], userGroups: [], notifications: [], contracts: [], apiKeys: [], ledger: [], inventory: [], suppliers: [], customers: [{ id: 'c1', name: 'Customer One' }, { id: 'c2', name: 'Customer Two' }], supplierPayments: [],
        users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }], orders: [] }));
    const srv = spawn(process.execPath, ['server.js'], { cwd: tree, env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/TURSO|DROPBOX|RENDER|S3_|MINIO|AWS|API_KEY|TOKEN|SMTP/i.test(k))), PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(outDir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
    const log = fs.createWriteStream(path.join(outDir, 'server.log'));
    srv.stdout.pipe(log); srv.stderr.pipe(log);
    const BASE = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 100; i++) { try { await fetch(BASE + '/'); break; } catch { await new Promise(r => setTimeout(r, 200)); } }
    const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
    page.setDefaultTimeout(8000);
    const stop = async () => { await browser.close(); srv.kill(); };
    const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    return { page, BASE, stop, read, file };
}
async function login(page, BASE) {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.locator('input[type=password]').first().waitFor();
    await page.locator('form input:not([type=password]):not([type=checkbox])').first().fill('adm1');
    await page.locator('input[type=password]').first().fill(PASS);
    await page.locator('button[type=submit]').first().click();
    await page.locator('input[type=password]').first().waitFor({ state: 'detached' });
    await page.waitForTimeout(1200);
}

const tree = path.resolve(process.argv[2]), out = fs.mkdtempSync(path.join(os.tmpdir(), 'fb10400-'));
const s = await start(tree, out, Number(process.argv[3] || 5497));
const p = s.page;
const dbf = s.read();
dbf.contracts = [{ id: 'CT-MADEUP-1', customerName: 'Customer One', projectName: 'Contract Project', totalValue: 100000, currency: 'L.E.', startDate: '2026-01-01', endDate: '2027-01-01', status: 'ACTIVE', items: [] }];
fs.writeFileSync(s.file, JSON.stringify(dbf));
let posted = [], bad = 0, total = 0;
p.on('request', r => { if (r.method() === 'POST' && /\/api\/v1\/orders$/.test(r.url())) posted.push(r.postDataJSON()); });
const detail = [];
const check = (name, ok, got) => { total++; if (!ok) bad++; detail.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' got ' + JSON.stringify(got)}`); };
const btn = (re) => p.getByRole('button', { name: re }).first();
// A tab of Order Management is picked in the side menu, a sub tab (New Blanket Order) is a button on the page.
const tab = async (which) => { if (typeof which === 'string') await sideTab(p, 'orders', which); else await btn(which).click(); await p.waitForTimeout(350); };
const NEW = 'new', BLK = 'blanket', NEWBLK = /new blanket order/i, STOCK = 'stock', LOGGED = 'logged';
const open = async () => {
    await p.goto(s.BASE, { waitUntil: 'domcontentloaded' });
    await p.locator('i.fa-clipboard-list').first().dispatchEvent('click');
    await form().waitFor();
    await p.waitForTimeout(700);
};
const form = () => p.locator('form').filter({ has: p.locator('input[placeholder="e.g. PO-1029"]') }).first();
const snapshot = () => form().evaluate(f => [...f.querySelectorAll('input,select,textarea')].filter(e => e.type !== 'file').map(e => e.type === 'checkbox' ? `checkbox=${e.checked}` : `${e.type}=${e.value}`));
const num = (i) => form().locator('input[type=number]').nth(i);
const byLabel = (start) => form().locator(`xpath=.//label[starts-with(normalize-space(.), "${start}")]/following-sibling::input`);
const lineRow = async (description, qty, price, i = 0) => {
    await byLabel('Part/Service Description').nth(i).fill(description);
    await byLabel('Quantity').nth(i).fill(String(qty));
    await byLabel('Unit price').nth(i).fill(String(price));
};
const header = async (customer, ref) => {
    await form().locator('input[placeholder="e.g. PO-1029"]').fill(ref);
    const c = form().locator('input[placeholder^="Enter Legal Entity"]');
    await c.fill(customer); await c.press('Tab');
};
const stored = (ref) => s.read().orders.find(o => o.customerReferenceNumber === ref);
const commit = async (ref) => {
    posted = [];
    await btn(/commit acquisition/i).click();
    for (let i = 0; i < 40 && !stored(ref); i++) await p.waitForTimeout(200);
    await p.waitForTimeout(600);
    return stored(ref);
};
const fillPlain = async (ref) => { await header('Customer One', ref); await lineRow('plain part', 2, 100); };
const fillDirty = async (ref) => {
    await header('Customer One', ref);
    await form().locator('input[type=date]').first().fill('2026-01-05');
    await num(0).fill('99'); await num(1).fill('77'); await num(2).fill('7');
    await form().locator('select').first().selectOption('USD');
    await p.waitForTimeout(200);
    const rate = form().locator('xpath=.//label[contains(., "Rate") or contains(., "rate")]/following::input[1]');
    if (await rate.count()) await rate.first().fill('50');
    await form().locator('input[placeholder="e.g. Project Alpha"]').fill('Dirty Project');
    await form().locator('select').filter({ has: p.locator('option[value="CT-MADEUP-1"]') }).selectOption('CT-MADEUP-1');
    await form().locator('input[type=checkbox]').first().check();
    await lineRow('dirty part', 9, 999);
    await btn(/append line item/i).click();
    await lineRow('second dirty part', 3, 333, 1);
};
const flat = (o, pre = '', acc = {}) => {
    if (o && typeof o === 'object') { if (!Object.keys(o).length) acc[pre] = Array.isArray(o) ? '[]' : '{}'; for (const [k, v] of Object.entries(o)) flat(v, pre ? pre + '.' + k : k, acc); }
    else acc[pre] = o;
    return acc;
};
const OWN = /(^|\.)(id|internalOrderNumber|customerReferenceNumber|orderNumber|componentNumber|timestamp|dataEntryTimestamp|createdAt|updatedAt|recordRev|at|time)$|Timestamp$|(At|Link|FileId|FileName|Path|Url)$|[Ll]ogs\.|(^|\.)logs|[Ff]ile|[Aa]rchive|[Ss]ubmission/;
const diff = (a, b) => { const A = flat(a || {}), B = flat(b || {}); return [...new Set([...Object.keys(A), ...Object.keys(B)])].filter(k => !OWN.test(k) && JSON.stringify(A[k]) !== JSON.stringify(B[k])).map(k => `${k}: ${JSON.stringify(A[k])} -> ${JSON.stringify(B[k])}`); };
const carried = (o) => o && { blanketOrder: o.blanketOrder, contractId: o.contractId, blanketContractId: o.blanketContractId, projectName: o.projectName };
const NOTHING = { blanketOrder: false, contractId: '', blanketContractId: '', projectName: '' };
const run = async (name, fn) => { try { await open(); await fn(); } catch (e) { check(name + ' ran', false, e.message.split('\n').slice(0, 4).join(' / ')); await p.screenshot({ path: path.join(out, name + '.png'), fullPage: true }).catch(() => {}); } };

let base, baseBody, fresh;
try {
    await login(p, s.BASE);
    await run('S1', async () => {
        fresh = await snapshot();
        await fillPlain('REF-S0');
        const first = await commit('REF-S0');
        await open();
        await tab(NEW); // baseline: the same button, with no blanket form before it
        await fillPlain('REF-S1');
        base = await commit('REF-S1'); baseBody = posted[0];
        detail.push('     first-load form against New Orders with no blanket before: ' + JSON.stringify(diff(first, base)));
        check('S1 fresh New Orders: saved', !!base, null);
        check('S1 fresh New Orders: stored as not blanket', JSON.stringify(carried(base)) === JSON.stringify(NOTHING), carried(base));
    });
    await run('S2', async () => {
        await tab(BLK); await tab(NEWBLK);
        await fillDirty('REF-DIRTY');
        const f = p.locator('input[type=file]').first();
        await f.setInputFiles({ name: 'made-up-dirty.txt', mimeType: 'text/plain', buffer: Buffer.from('MADEUP-DIRTY-FILE') });
        await p.waitForTimeout(1500);
        const dirty = await snapshot();
        detail.push('     S2 dirty blanket form: ' + dirty.join(' '));
        await tab(NEW);
        const after = await snapshot();
        check('S2 after New Orders the form equals a fresh one', JSON.stringify(after) === JSON.stringify(fresh), after);
        await fillPlain('REF-S2');
        const o = await commit('REF-S2');
        check('S2 saved', !!o, null);
        check('S2 stored: not blanket, no contract, no project', JSON.stringify(carried(o)) === JSON.stringify(NOTHING), carried(o));
        check('S2 stored order equals the fresh baseline field by field', diff(base, o).length === 0, diff(base, o));
        check('S2 sent request equals the fresh baseline request', diff(baseBody, posted[0]).length === 0, diff(baseBody, posted[0]));
        check('S2 nothing dirty anywhere in the stored order', !/dirty|CT-MADEUP|USD|2026-01-05/i.test(JSON.stringify(o)), JSON.stringify(o).match(/.{20}(dirty|CT-MADEUP|USD|2026-01-05).{20}/i)?.[0]);
    });
    const via = async (id, what, steps) => run(id, async () => {
        await steps();
        await tab(NEW);
        const after = await snapshot();
        check(`${id} ${what}: the form equals a fresh one`, JSON.stringify(after) === JSON.stringify(fresh), after);
        await fillPlain('REF-' + id);
        const o = await commit('REF-' + id);
        check(`${id} ${what}: stored as not blanket, equal to the baseline`, !!o && diff(base, o).length === 0, o ? diff(base, o) : 'not saved');
    });
    await via('S3', 'Blanket Orders tab only, then New Orders', async () => { await tab(BLK); });
    await via('S4', 'New Blanket Order, Logged Orders, New Orders', async () => { await tab(BLK); await tab(NEWBLK); await tab(LOGGED); });
    await via('S5', 'Blanket, Stock Orders, New Orders', async () => { await tab(BLK); await tab(STOCK); });
    await via('S6', 'Blanket, contract sub tab, New Orders', async () => { await tab(BLK); await btn(/contract/i).click(); await p.waitForTimeout(350); });
    await via('S7', 'New Orders pressed twice after blanket', async () => { await tab(BLK); await tab(NEW); });
    let blk;
    await run('S8', async () => {
        await tab(BLK); await tab(NEWBLK);
        await fillDirty('REF-S8');
        blk = await commit('REF-S8');
        check('S8 regression: a New Blanket Order is still stored as blanket with its own fields', !!blk && blk.blanketOrder === true && blk.contractId === 'CT-MADEUP-1' && blk.projectName === 'Dirty Project', carried(blk));
    });
    await run('S9', async () => {
        const d = s.read(); // give the stored blanket order the two values only an opened order can bring into the form
        Object.assign(d.orders.find(o => o.customerReferenceNumber === 'REF-S8'), { blanketContractId: 'BC-MADEUP', conversionRate: 50, targetDeliveryDate: '2027-03-03' });
        fs.writeFileSync(s.file, JSON.stringify(d));
        await open();
        const before = JSON.stringify(stored('REF-S8'));
        await tab(LOGGED);
        await p.locator('tr').filter({ hasText: 'REF-S8' }).getByRole('button', { name: /resume record/i }).first().click();
        await p.waitForTimeout(700);
        const opened = await snapshot();
        check('S9 the stored blanket order is open', opened.includes('text=REF-S8'), opened);
        await tab(NEW);
        const after = await snapshot();
        check('S9 open stored blanket order, New Orders: the form equals a fresh one', JSON.stringify(after) === JSON.stringify(fresh), after);
        await fillPlain('REF-S9');
        const o = await commit('REF-S9');
        check('S9 stored as not blanket, equal to the baseline', !!o && diff(base, o).length === 0, o ? diff(base, o) : 'not saved');
        check('S9 the stored blanket order did not change', JSON.stringify(stored('REF-S8')) === before, diff(JSON.parse(before), stored('REF-S8')));
    });
    await run('S10', async () => {
        await tab(BLK); await tab(NEWBLK); await tab(NEW);
        await fillPlain('REF-S10a');
        const a = await commit('REF-S10a');
        await p.waitForTimeout(500);
        await fillPlain('REF-S10b');
        const b = await commit('REF-S10b');
        check('S10 two saves in a row on New Orders after blanket: both not blanket', a?.blanketOrder === false && b?.blanketOrder === false, [carried(a), carried(b)]);
    });
    await run('S11', async () => {
        await tab(BLK); await tab(NEWBLK);
        await fillDirty('REF-DIRTY2');
        await btn(/^date$/i).click();
        await form().locator('input[type=date]').nth(1).fill('2027-03-03');
        await tab(NEW);
        await fillPlain('REF-S11');
        const o = await commit('REF-S11');
        check('S11 delivery date typed on the blanket form is not carried, order equals the baseline', !!o && diff(base, o).length === 0, o ? diff(base, o) : 'not saved');
    });
} catch (e) { check('run', false, e.message.slice(0, 300)); }
fs.writeFileSync(path.join(out, 'detail.log'), detail.join('\n') + '\n');
console.log(`${total - bad} of ${total} steps passed, detail in ${out}/detail.log`);
for (const l of detail) if (l.startsWith('FAIL')) console.log(l.slice(0, 220));
await s.stop();
if (!bad) console.log('ALL OK');
process.exit(bad ? 1 : 0);
