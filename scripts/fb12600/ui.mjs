// FB12600-FB12605 (t200): an opened order keeps its blanket mark and its two links when it is saved on the order form.
// node ui.mjs <built tree> <port> [section]. Real server and screens, headless browser, made-up data. Use run.sh (no network).
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const [, , tree, port, only] = process.argv;
const { chromium } = createRequire(path.resolve(process.env.PW_DIR || tree) + '/')('playwright');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'fb12600-')), file = path.join(out, 'db.json'), B = `http://127.0.0.1:${port}`;
const V = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(tree, 'server.js'), 'utf8'))[1]);
const PASS = 'made-up-pass', REF = 'input[placeholder="e.g. PO-1029"]';
const today = new Date().toISOString().slice(0, 10), now = new Date(Date.now() - 6e4).toISOString();
const line = id => ({ id, description: 'widget ' + id, quantity: 10, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType: 'TRADING', isAccepted: false, components: [], logs: [] });
const O = (k, x = {}) => ({ id: 'o' + k, internalOrderNumber: 'ORD-' + k.toUpperCase(), customerName: 'Customer One', customerReferenceNumber: 'REF-' + k, status: 'LOGGED', orderDate: today, dataEntryTimestamp: now, currency: 'L.E.', conversionRate: 1, paymentSlaDays: 30, targetDeliveryDays: 20, projectName: 'P-' + k, appliesWithholdingTax: false, logs: [], payments: [], items: [line('i' + k)], ...x });
const CT = { contractId: 'CT-1' }, LINK = { blanketContractId: 'ORD-ROOT' };
const orders = [
    O('root', { blanketOrder: true }),
    O('a1', { ...CT, blanketOrder: false }), O('a2', { ...CT }), O('a3', { ...CT, blanketOrder: true }), O('a4', { ...CT, blanketOrder: true, blanketContractId: null }), O('a5', { ...CT, blanketOrder: false, appliesWithholdingTax: true }),
    O('b1', { ...LINK }), O('b2', { ...LINK, blanketOrder: false }), O('b3', { ...LINK, ...CT }), O('b4', { ...LINK, ...CT, blanketOrder: false }),
    O('c1', { ...CT, blanketOrder: true, status: 'TECHNICAL_REVIEW' }), O('c2', { ...CT, blanketOrder: true, status: 'TECHNICAL_REVIEW' }),
    O('d1', { ...CT, blanketOrder: false }), O('d2', { ...LINK }), O('d3', { ...CT, blanketOrder: true }),
    O('e1', { contractId: 'see email' }), O('e2', { contractId: 'see email', blanketOrder: false }), O('e3', { contractId: 'CT-GONE', blanketOrder: true }),
    O('f1', { ...CT, blanketOrder: false }), O('f2', { ...CT, ...LINK }), O('f3', { blanketOrder: false }), O('f4', { customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-F4', projectName: '' }),
];
const C = id => ({ id, customerName: 'Customer One', projectName: 'CP', totalValue: 100000, currency: 'L.E.', startDate: '2026-01-01', endDate: '2030-01-01', status: 'ACTIVE', items: [] });
fs.writeFileSync(file, JSON.stringify({
    settings: [{ id: 's', dbSchemaVersion: V, minimumMarginPct: 15, enableNewOrderAlerts: false, storageBackend: 'local', useTurso: false, companyName: 'Made-up' }],
    modules: [], userGroups: [], notifications: [], contracts: [C('CT-1'), C('CT-2')], apiKeys: [], ledger: [], inventory: [], suppliers: [], supplierPayments: [], moneyAccounts: [], customers: [{ id: 'c1', name: 'Customer One' }],
    users: [{ id: 'u1', username: 'adm1', name: 'Adm', roles: ['admin', 'management'], password: crypto.createHash('sha256').update(PASS).digest('hex'), liveAccess: true }], orders,
}));
const log = fs.createWriteStream(path.join(out, 'server.log'));
const srv = spawn(process.execPath, ['server.js'], { cwd: tree, env: { PATH: process.env.PATH, HOME: out, TMPDIR: out, PORT: port, DB_PATH: file, UPLOADS_PATH: path.join(out, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0' } });
process.on('exit', () => srv.kill()); // also when a step throws
srv.stdout.pipe(log); srv.stderr.pipe(log);
for (let i = 0; i < 400; i++) { try { if ((await fetch(B + '/api/health')).ok) break; } catch { /* not up yet */ } await new Promise(r => setTimeout(r, 300)); }
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
const p = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
p.setDefaultTimeout(60000);
let sent = [];
p.on('response', async r => { const q = r.request(); if (['PUT', 'POST'].includes(q.method()) && /\/orders(\/[^/]+)?$/.test(r.url())) sent.push({ st: r.status(), body: q.postDataJSON() }); });
await p.goto(B, { waitUntil: 'domcontentloaded' });
await p.locator('input[type=password]').first().waitFor();
await p.locator('form input:not([type=password]):not([type=checkbox])').first().fill('adm1');
await p.locator('input[type=password]').first().fill(PASS);
await p.locator('button[type=submit]').first().dispatchEvent('click');
await p.locator('input[type=password]').first().waitFor({ state: 'detached' });

const api = (m, u, b) => p.evaluate(async ([m, u, b]) => { const r = await fetch('/api/v1' + u, { method: m, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { st: r.status, j: await r.json().catch(() => null) }; }, [m, u, b]);
const order = async id => (await api('GET', '/orders')).j.find(o => o.id === id);
const owed = async () => (await api('GET', '/finance/position')).j.summary.receivables;
const open = async () => { await p.goto(B, { waitUntil: 'domcontentloaded' }); await p.locator('i.fa-clipboard-list').first().dispatchEvent('click'); await p.locator(REF).first().waitFor(); await p.waitForTimeout(1500); };
const form = () => p.locator('form').filter({ has: p.locator(REF) }).first();
const byRef = async ref => { const f = form().locator(REF); await f.fill(ref); await f.press('Tab'); await p.waitForTimeout(1500); };
const byList = async ref => { await p.getByRole('button', { name: /logged orders/i }).first().dispatchEvent('click'); await p.locator('tr').filter({ hasText: ref }).getByRole('button', { name: /resume record/i }).first().dispatchEvent('click'); await p.waitForTimeout(1200); };
const pick = v => form().locator('select').filter({ has: p.locator('option[value="CT-1"]') }).selectOption(v);
// The project is shown on the blanket tab only; under New Orders the order is saved as opened.
const project = async v => { const f = form().locator('input[placeholder="e.g. Project Alpha"]'); if (!await f.count()) return false; await f.fill(v); return true; };
const onBlanketTab = () => p.evaluate(() => /Linked Contract Reference/i.test(document.body.innerText));
const save = async () => { sent = []; await form().locator('button[type=submit]').first().dispatchEvent('click'); for (let i = 0; i < 60 && !sent.length; i++) await p.waitForTimeout(200); await p.waitForTimeout(900); return sent[0]; };
let ok = 0, all = 0;
const T = async (sec, name, fn) => {
    if (only && sec !== only[0].toUpperCase()) return;
    all++;
    let bad;
    try { bad = await fn(); } catch (e) { bad = [e.message.split('\n').slice(0, 2).join(' ')]; }
    if (!bad.length) ok++; else console.log(`WRONG ${sec} ${name}: ${bad.join('; ')}`);
};
const marks = o => ({ mark: o.blanketOrder === true, contract: o.contractId || '', link: o.blanketContractId || '' });
// Opens the order, changes the project and saves; every field but the ones in `want` must stay, and so must the receivables.
const keeps = (k, { how = byRef, act, want = {}, tab } = {}) => async () => {
    const id = 'o' + k, b = await order(id), r0 = await owed(), bad = [];
    await open(); await how(b.customerReferenceNumber);
    if (tab !== undefined && await onBlanketTab() !== tab) bad.push(`blanket tab ${!tab}`);
    if (act) await act(b);
    const edited = await project('Edited ' + k);
    const s = await save();
    if (s?.st !== 200) return [...bad, `save ${s?.st}`];
    const a = await order(id), r1 = await owed(), exp = JSON.stringify({ ...marks(b), ...want });
    if (JSON.stringify(marks(a)) !== exp) bad.push(`stored ${JSON.stringify(marks(a))}, expected ${exp}`);
    if (JSON.stringify(marks(s.body)) !== exp) bad.push(`sent ${JSON.stringify(marks(s.body))}`);
    if (a.projectName !== (edited ? 'Edited ' + k : b.projectName)) bad.push('project not saved');
    if (Math.abs(r1 - r0) > 0.005) bad.push(`receivables ${r0} -> ${r1}`);
    return bad;
};
await T('A', 'contract, mark false', keeps('a1', { tab: true }));
await T('A', 'contract, mark false, second time from the list', keeps('a1', { how: byList }));
await T('A', 'contract, no mark', keeps('a2'));
await T('A', 'contract, mark true', keeps('a3', { tab: true }));
await T('A', 'contract, mark true, link null, from the list', keeps('a4', { how: byList }));
await T('A', 'contract, mark false, withholding tax', keeps('a5'));
await T('B', 'call-off, no mark', keeps('b1', { tab: true }));
await T('B', 'call-off, mark false, from the list', keeps('b2', { how: byList }));
await T('B', 'call-off with a contract, no mark', keeps('b3'));
await T('B', 'call-off with a contract, mark false', keeps('b4'));
for (const [k, isBlanket] of [['c1', false], ['c2', true]]) await T('C', `rolled back as ${isBlanket ? 'Blanket' : 'Standard'} Order, then edited`, async () => {
    const r = await api('POST', `/orders/o${k}/dispatch-action`, { action: 'rollback-to-logged', payload: { reason: 'made up', isBlanket } });
    if (r.st !== 200) return [`rollback ${r.st}`];
    if (Boolean((await order('o' + k)).blanketOrder) !== isBlanket) return ['mark after the rollback'];
    return keeps(k)();
});
// Stock Orders pressed by mistake; the order's own number brings its tab back, then customer and reference are typed again.
const stockAndBack = async b => {
    await p.getByRole('button', { name: /stock orders/i }).first().dispatchEvent('click'); await p.waitForTimeout(800);
    await byRef(b.internalOrderNumber);
    const c = form().locator('input[placeholder^="Enter Legal Entity"]').first();
    await c.fill('Customer One'); await c.press('Tab'); await p.waitForTimeout(600);
    await byRef(b.customerReferenceNumber);
};
await T('D', 'contract, mark false', keeps('d1', { act: stockAndBack }));
await T('D', 'call-off, no mark', keeps('d2', { act: stockAndBack }));
await T('D', 'contract, mark true', keeps('d3', { act: stockAndBack }));
await T('E', 'free text as contract, no mark', keeps('e1', { tab: false }));
await T('E', 'free text as contract, mark false, from the list', keeps('e2', { how: byList, tab: false }));
await T('E', 'deleted contract, mark true', keeps('e3', { tab: true }));
await T('F', 'another contract chosen', keeps('f1', { act: () => pick('CT-2'), want: { contract: 'CT-2' } }));
await T('F', 'contract cleared on a call-off', keeps('f2', { act: () => pick(''), want: { contract: '' } }));
await T('F', 'plain order after a blanket one was open', async () => { await open(); await byRef('REF-root'); return keeps('f3', { tab: false })(); });
await T('F', 'stock order', async () => {
    await open(); await byList('STOCK-F4');
    const s = await save(), a = marks(await order('of4'));
    return s?.st === 200 && !a.mark && !a.contract && !a.link ? [] : [`save ${s?.st} ${JSON.stringify(a)}`];
});
console.log(`${ok} of ${all} checks passed`);
await browser.close();
srv.kill();
fs.rmSync(out, { recursive: true, force: true });
process.exit(ok === all ? 0 : 1);
