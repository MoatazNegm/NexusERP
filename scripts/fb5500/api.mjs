// FB5500 checks (critical t99: ERP-ORDER-STATUS-ROLES: any role that edits orders could set any order status), identity gate ON.
// Env: BASE, DBFILE, SECTION (A..H), PHASE (1 or 2; section H only). Made-up users and data only (seed.mjs).
// Prints one 'PASS FBnnnn title' or 'FAIL FBnnnn title: why' line per check; detail lines start with '  '.
import fs from 'node:fs';
const BASE = process.env.BASE, DBF = process.env.DBFILE, SEC = process.env.SECTION || 'A', PHASE = process.env.PHASE || '1';
const db = () => JSON.parse(fs.readFileSync(DBF, 'utf8'));
const cookies = {};
async function login(u) {
  if (cookies[u] !== undefined) return cookies[u];
  const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'FB5500made-' + u, environment: 'live' }) });
  cookies[u] = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map(c => c.split(';')[0]).filter(c => c.split('=')[1]).join('; ');
  console.log(`  login ${u} -> ${r.status} cookie=${cookies[u] ? 'yes' : 'no'}`);
  return cookies[u];
}
// who: a user name (session cookie) or { key, owner } = an API key of the throwaway server
async function call(who, method, path, body) {
  const h = { 'content-type': 'application/json' };
  if (typeof who === 'object') h['x-api-key'] = who.key; else h.cookie = await login(who);
  const r = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = null; }
  console.log(`  ${typeof who === 'object' ? 'key:' + who.owner : who} ${method} ${path} -> ${r.status} ${path.includes('api-keys') ? '(key reply not printed)' : t.slice(0, 200).replace(/\s+/g, ' ')}`);
  return { s: r.status, j };
}
const put = (u, k, body) => call(u, 'PUT', `/api/v1/orders/o${k}`, body);
const act = (u, k, action, payload = {}) => call(u, 'POST', `/api/v1/orders/o${k}/dispatch-action`, { action, payload });
const stored = (id) => (db().orders || []).find(o => o && o.id === id) || {};
const st = (k) => stored('o' + k).status;
const line = (o = {}) => ({ description: 'made-up line', quantity: 2, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType: 'TRADING', components: [], ...o });
let seq = 0;
const create = (u, extra = {}) => call(u, 'POST', '/api/v1/orders', { customerName: 'Alpha Trading', customerReferenceNumber: `NEW-${PHASE}-${++seq}`, orderDate: '2026-12-18', items: [line()], ...extra });
const check = async (id, title, fn) => {
  const errs = []; const ok = (c, m) => { if (!c) errs.push(m); };
  try { await fn(ok); } catch (e) { errs.push('error ' + String(e && e.message || e)); }
  console.log(errs.length ? `FAIL ${id} ${title}: ${errs.slice(0, 5).join(' | ').slice(0, 600)}` : `PASS ${id} ${title}`);
};
// a refusal: the code, an English and (unless noAr) an Arabic text, and every stored order byte for byte as before
const no = async (ok, what, code, fn, noAr) => {
  const b = JSON.stringify(db().orders), r = await fn();
  ok(r.s === code, `${what}: http ${r.s}`); ok(r.j && typeof r.j.error === 'string', `${what}: no text`);
  if (!noAr) ok(r.j && /[\u0600-\u06FF]/.test(r.j.errorAr || ''), `${what}: no Arabic text`);
  ok(JSON.stringify(db().orders) === b, `${what}: stored orders changed`); return r;
};
const yes = (ok, what, r, status, want) => { ok(r.s === 200, `${what}: http ${r.s} ${r.j && r.j.error}`); if (want) ok(status === want, `${what}: status ${status}, not ${want}`); };
const POD = 'uploads/pod/pod-1700000000000-5500.pdf', EINV = 'uploads/einvoices/einvoice-1700000000000-5500.pdf';

if (SEC === 'A') {
  await check('FB5500', 'sales saves FULFILLED on a LOGGED order: refused (403), nothing changed', async ok => { const r = await no(ok, 'sales1', 403, () => put('sales1', 'log', { status: 'FULFILLED' })); ok(/LOGGED to FULFILLED/.test((r.j || {}).error), 'text names the change'); });
  await check('FB5501', 'order management saves FULFILLED on a LOGGED order: refused (403), nothing changed', ok => no(ok, 'om1', 403, () => put('om1', 'log', { status: 'fulfilled' })));
  await check('FB5502', 'sales moves a locked WAITING_SUPPLIERS order back to "technical review": refused (403)', ok => no(ok, 'sales1', 403, () => put('sales1', 'wait', { status: 'technical review' })));
  await check('FB5503', 'every other role saves INVOICED: refused (403)', async ok => { for (const u of ['pln1', 'proc1', 'src1', 'fin1', 'inv1', 'wh1', 'log1', 'shp1', 'fac1', 'gov1', 'crm1']) await no(ok, u, 403, () => put(u, 'wait', { status: 'INVOICED' })); });
  await check('FB5504', 'a user with no role saves INVOICED: refused (403)', ok => no(ok, 'nor1', 403, () => put('nor1', 'wait', { status: 'INVOICED' }), true));
  await check('FB5505', 'management held only through a group: the plain save is refused (403), like the older gates', ok => no(ok, 'grpm', 403, () => put('grpm', 'wait', { status: 'INVOICED' })));
  await check('FB5506', 'the older answers stay: an unknown status and REJECTED are 400', async ok => { await no(ok, 'unknown', 400, () => put('sales1', 'wait', { status: 'Cancelled' }), true); await no(ok, 'REJECTED', 400, () => put('sales1', 'wait', { status: 'REJECTED' }), true); });
}
if (SEC === 'B') {
  await check('FB5510', 'an admin corrects a status by a plain save', async ok => yes(ok, 'adm1', await put('adm1', 'wait', { status: 'IN_PRODUCT_HUB' }), st('wait'), 'IN_PRODUCT_HUB'));
  await check('FB5511', 'management corrects a status by a plain save', async ok => yes(ok, 'mgr1', await put('mgr1', 'odd', { status: 'IN_PRODUCT_HUB' }), st('odd'), 'IN_PRODUCT_HUB'));
  await check('FB5512', 'sales saves a note, with and without the unchanged status', async ok => { yes(ok, 'plain', await put('sales1', 'note', { notes: 'n1' }), st('note'), 'WAITING_SUPPLIERS'); yes(ok, 'echo', await put('sales1', 'note', { notes: 'n2', status: 'waiting suppliers' }), st('note'), 'WAITING_SUPPLIERS'); ok(stored('onote').notes === 'n2', 'note stored'); });
  await check('FB5513', 'sales saves LOGGED (the rollback) on an order without an issued PO: works as before', async ok => yes(ok, 'sales1', await put('sales1', 'back', { status: 'LOGGED' }), st('back'), 'LOGGED'));
  await check('FB5514', 'the inventory role saves LOGGED: refused (403) by the rollback check', ok => no(ok, 'inv1', 403, () => put('inv1', 'note', { status: 'LOGGED' }), true));
}
if (SEC === 'C') {
  await check('FB5520', 'sales and order management create a normal order: it starts in LOGGED', async ok => { for (const [u, x] of [['sales1', {}], ['om1', { status: 'LOGGED' }]]) { const r = await create(u, x); ok(r.s === 201 && r.j.status === 'LOGGED', `${u} ${r.s} ${r.j && r.j.status}`); } });
  await check('FB5521', 'planning, procurement, sourcing and finance create an order in FULFILLED: refused (403), no order added', async ok => { for (const u of ['pln1', 'proc1', 'src1', 'fin1']) await no(ok, u, 403, () => create(u, { status: 'FULFILLED' })); });
  await check('FB5522', 'sales and order management create an order in IN_HOLD or REJECTED: refused (403), no order added', async ok => { for (const u of ['sales1', 'om1']) for (const s of ['IN_HOLD', 'REJECTED']) await no(ok, `${u} ${s}`, 403, () => create(u, { status: s })); });
  await check('FB5523', 'an admin and management create an order in WAITING_SUPPLIERS', async ok => { for (const u of ['adm1', 'mgr1']) { const r = await create(u, { status: 'WAITING_SUPPLIERS' }); ok(r.s === 201, `${u} ${r.s} ${r.j && r.j.error}`); } });
  await check('FB5524', 'a create cannot store statusBeforeHold or marginReleasedSig', async ok => { const r = await create('sales1', { statusBeforeHold: 'FULFILLED', marginReleasedSig: 'x' }); ok(r.s === 201, `http ${r.s}`); const o = stored(r.j && r.j.id); ok(o.id && !('statusBeforeHold' in o) && !('marginReleasedSig' in o), 'fields stored'); });
}
if (SEC === 'D') {
  await check('FB5530', 'finance, sales and order management hold and release: back to the status before', async ok => { for (const u of ['fin1', 'sales1', 'om1']) { yes(ok, u + ' hold', await act(u, 'hold', 'toggle-hold', { hold: true, reason: 'made up' }), st('hold'), 'IN_HOLD'); yes(ok, u + ' release', await act(u, 'hold', 'toggle-hold', { hold: false }), st('hold'), 'WAITING_SUPPLIERS'); } });
  await check('FB5531', 'the other roles hold an order: refused (403)', async ok => { for (const u of ['proc1', 'pln1', 'inv1', 'shp1', 'crm1']) await no(ok, u, 403, () => act(u, 'hold', 'toggle-hold', { hold: true, reason: 'x' })); });
  await check('FB5532', 'sales sends statusBeforeHold FULFILLED on a held order: not stored, the release returns to the real status', async ok => { await act('fin1', 'own', 'toggle-hold', { hold: true, reason: 'x' }); yes(ok, 'save', await put('sales1', 'own', { statusBeforeHold: 'FULFILLED' }), st('own'), 'IN_HOLD'); ok(stored('oown').statusBeforeHold === 'WAITING_SUPPLIERS', 'statusBeforeHold ' + stored('oown').statusBeforeHold); yes(ok, 'release', await act('fin1', 'own', 'toggle-hold', { hold: false }), st('own'), 'WAITING_SUPPLIERS'); });
  await check('FB5533', 'sales sends marginReleasedSig on a NEGATIVE_MARGIN order: not stored, the margin block stays', async ok => { yes(ok, 'save', await put('sales1', 'low', { marginReleasedSig: 'x', notes: 'n' }), st('low'), 'NEGATIVE_MARGIN'); ok(!('marginReleasedSig' in stored('olow')), 'field stored'); });
  await check('FB5534', 'finance held only through a group holds and releases (the Finance screen shows it)', async ok => { yes(ok, 'hold', await act('grpf', 'grp', 'toggle-hold', { hold: true, reason: 'x' }), st('grp'), 'IN_HOLD'); yes(ok, 'release', await act('grpf', 'grp', 'toggle-hold', { hold: false }), st('grp'), 'WAITING_SUPPLIERS'); });
  await check('FB5535', 'a cancelled (REJECTED) order cannot be put on hold (400), an admin included', async ok => { for (const u of ['fin1', 'adm1']) await no(ok, u, 400, () => act(u, 'rej', 'toggle-hold', { hold: true, reason: 'x' })); });
}
if (SEC === 'E') {
  const LINE = [['add-component', { itemId: 'inote', component: { description: 'x', quantity: 1, unit: 'pcs', unitCost: 1, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER' } }], ['update-component', { itemId: 'inote', compId: 'pnote', updates: { notes: 'x' } }], ['remove-component', { itemId: 'inote', compId: 'pnote' }], ['alter-line-item-qty', { itemId: 'inote', newQty: 3, reason: 'x' }], ['set-production-type', { itemId: 'inote', type: 'TRADING' }]];
  await check('FB5540', 'crm, shipment and inventory change lines or parts of an order: refused (403)', async ok => { for (const u of ['crm1', 'shp1', 'inv1']) for (const [a, p] of LINE) await no(ok, `${u} ${a}`, 403, () => act(u, 'note', a, p)); });
  await check('FB5541', 'procurement and planning still change a part note', async ok => { for (const u of ['proc1', 'pln1']) yes(ok, u, await act(u, 'note', 'update-component', { itemId: 'inote', compId: 'pnote', updates: { notes: 'by ' + u } }), st('note'), 'WAITING_SUPPLIERS'); });
  await check('FB5542', 'crm and sales take the order into the hub: refused (403); the inventory role may', async ok => { for (const u of ['crm1', 'sales1']) await no(ok, u, 403, () => act(u, 'made', 'receive-hub')); yes(ok, 'inv1', await act('inv1', 'made', 'receive-hub'), st('made'), 'IN_PRODUCT_HUB'); });
  await check('FB5543', 'sales and finance confirm a delivery: refused (403)', async ok => { for (const u of ['sales1', 'fin1']) await no(ok, u, 403, () => act(u, 'wait', 'confirm-delivery', { items: [{ itemId: 'iwait', qty: 1 }], podFilePath: POD })); });
  await check('FB5544', 'finance and sales attach a Gov. e-invoice: refused (403); the Gov.EInvoice role may', async ok => { for (const u of ['fin1', 'sales1']) await no(ok, u, 403, () => act(u, 'wait', 'attach-einvoice', { einvoiceFile: EINV })); yes(ok, 'gov1', await act('gov1', 'wait', 'attach-einvoice', { einvoiceFile: EINV }), st('wait'), 'WAITING_SUPPLIERS'); });
  await check('FB5545', 'sales files a cost sheet or takes parts from a stock order: refused (403)', async ok => { await no(ok, 'sheet', 403, () => act('sales1', 'note', 'upload-cost-sheet', { itemId: 'inote', costSheetFile: 'x' })); await no(ok, 'stock', 403, () => act('sales1', 'note', 'allocate-stock-component', { itemId: 'inote', stockOrderId: 'x', stockCompId: 'x', allocateQty: 1 })); });
  await check('FB5546', 'Settings shows the Shipment screen to the warehouse role: that role passes the role check of confirm-delivery', async ok => {
    const wh = () => act('wh1', 'wait', 'confirm-delivery', { items: [], podFilePath: POD }); await no(ok, 'before', 403, wh);
    const s = (db().settings || [])[0], { emailConfig, openaiConfig, claudeConfig, aiProvider, ledgerAccounts, ...rest } = s;
    const r = await call('adm1', 'PUT', '/api/v1/settings/system_settings', { ...rest, roleMappings: { ...s.roleMappings, shipment: ['shipment', 'warehouse'] } }); ok(r.s === 200, `settings ${r.s}`);
    const a = await no(ok, 'after', 400, wh, true); ok(/Items array/.test((a.j || {}).error), 'reaches the delivery step'); });
}
if (SEC === 'F') {
  await check('FB5550', 'finalize-study on a FULFILLED order: refused (400), an admin included', async ok => { for (const u of ['pln1', 'adm1']) await no(ok, u, 400, () => act(u, 'done', 'finalize-study')); });
  await check('FB5551', 'start-production on WAITING_SUPPLIERS and finish-production on WAITING_FACTORY: refused (400)', async ok => { await no(ok, 'start', 400, () => act('fac1', 'wait', 'start-production')); await no(ok, 'finish', 400, () => act('fac1', 'fac', 'finish-production')); });
  await check('FB5552', 'hub intake with nothing made (WAITING_SUPPLIERS) and of a FULFILLED order: refused (400)', async ok => { for (const k of ['wait', 'done']) await no(ok, k, 400, () => act('inv1', k, 'receive-hub')); });
  await check('FB5553', 'a delivery is not confirmed while the order is on hold (400)', async ok => { yes(ok, 'hold', await act('fin1', 'hold', 'toggle-hold', { hold: true, reason: 'x' }), st('hold'), 'IN_HOLD'); await no(ok, 'delivery', 400, () => act('shp1', 'hold', 'confirm-delivery', { items: [{ itemId: 'ihold', qty: 1 }], podFilePath: POD })); });
  await check('FB5554', 'a cost sheet is filed on a held and on a FULFILLED service order, the status stays', async ok => { for (const [k, s] of [['svch', 'IN_HOLD'], ['svcd', 'FULFILLED']]) { yes(ok, k, await act('proc1', k, 'upload-cost-sheet', { itemId: 'i' + k, costSheetFile: 'uploads/cost-sheets/made-up.xlsx' }), st(k), s); ok(JSON.stringify(stored('o' + k)).includes('made-up.xlsx'), k + ': sheet not filed'); } });
  await check('FB5555', 'the factory role starts and finishes production from the right statuses', async ok => { yes(ok, 'start', await act('fac1', 'fac', 'start-production'), st('fac'), 'MANUFACTURING'); yes(ok, 'finish', await act('fac1', 'fac', 'finish-production'), st('fac'), 'MANUFACTURING_COMPLETED'); });
}
if (SEC === 'G') { // the whole workflow of one trading order, each step by the role of its screen, never by an admin
  let id = '', it = '', comp = '';
  const O = () => stored(id), a = (u, action, payload) => call(u, 'POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload: payload || {} });
  const step = async (ok, u, action, payload, want) => yes(ok, `${u} ${action}`, await a(u, action, payload), O().status, want);
  await check('FB5560', 'sales creates the order: LOGGED', async ok => { const r = await create('sales1'); id = r.j && r.j.id; it = ((O().items || [])[0] || {}).id; ok(r.s === 201 && O().status === 'LOGGED' && it, `${r.s} ${O().status}`); });
  await check('FB5561', 'planning accepts the line and finishes the review: WAITING_SUPPLIERS', async ok => { await step(ok, 'pln1', 'toggle-acceptance', { itemId: it }, 'TECHNICAL_REVIEW'); await step(ok, 'pln1', 'finalize-study', {}, 'WAITING_SUPPLIERS'); comp = ((O().items[0].components || [])[0] || {}).id; });
  await check('FB5562', 'procurement sends the RFP, awards it and issues the PO', async ok => { await step(ok, 'proc1', 'send-rfp-batch', { components: [comp], rfpSupplierIds: ['s1'] }); await step(ok, 'proc1', 'award-tender-batch', { components: [{ id: comp, unitCost: 10, taxPercent: 14 }], supplierId: 's1', supplierName: 'Sup Y', leadTimeDays: 3 }); await step(ok, 'proc1', 'issue-po-batch', { components: [comp], poNumber: 'PO-FB5500' }, 'WAITING_SUPPLIERS'); });
  await check('FB5563', 'inventory receives the goods: IN_PRODUCT_HUB (automatic move)', ok => step(ok, 'inv1', 'receive-component', { itemId: it, compId: comp, qty: 2 }, 'IN_PRODUCT_HUB'));
  await check('FB5564', 'finance issues the invoice (INVOICED) and clears the dispatch', async ok => { await step(ok, 'fin1', 'issue-invoice', {}, 'INVOICED'); await step(ok, 'fin1', 'approve-dispatch-receipt', { items: [{ itemId: it, qty: 2 }] }); });
  await check('FB5565', 'inventory releases (HUB_RELEASED), shipment confirms the delivery: DELIVERED', async ok => { await step(ok, 'inv1', 'release-delivery', { items: [{ itemId: it, qty: 2 }] }, 'HUB_RELEASED'); await step(ok, 'inv1', 'ship-items', { items: [{ itemId: it, qty: 2 }] }); await step(ok, 'shp1', 'confirm-delivery', { items: [{ itemId: it, qty: 2 }], podFilePath: POD }, 'DELIVERED'); });
  await check('FB5566', 'finance records the full payment: WAITING_GOVE (automatic move)', ok => step(ok, 'fin1', 'record-payment', { amount: 228, moneyAccount: 'ma_bank', memo: 'made-up' }, 'WAITING_GOVE'));
  await check('FB5567', 'the Gov.EInvoice role attaches the e-invoice: FULFILLED', ok => step(ok, 'gov1', 'attach-einvoice', { einvoiceFile: EINV }, 'FULFILLED'));
}
if (SEC === 'H' && PHASE === '1') {
  await check('FB5570', 'with an API key of a sales user the save of FULFILLED is refused (403)', async ok => { const r = await call('adm1', 'POST', '/api/v1/api-keys', { name: 'made-up key', username: 'sales1', allowLive: true }); const key = r.j && (r.j.secret || r.j.key || r.j.apiKey); ok(key, `no key (${r.s}; fields ${Object.keys(r.j || {})})`); if (key) await no(ok, 'key', 403, () => put({ key, owner: 'sales1' }, 'log', { status: 'FULFILLED' })); });
  await check('FB5571', 'before the restart: finance puts an order on hold, a sales save of FULFILLED is refused', async ok => { yes(ok, 'hold', await act('fin1', 'hold', 'toggle-hold', { hold: true, reason: 'x' }), st('hold'), 'IN_HOLD'); await no(ok, 'sales1', 403, () => put('sales1', 'hold', { status: 'FULFILLED' })); });
}
if (SEC === 'H' && PHASE === '2') {
  await check('FB5572', 'after the restart: the hold is kept, the refused status is not there', async ok => { ok(st('hold') === 'IN_HOLD' && st('log') === 'LOGGED', `${st('hold')} ${st('log')}`); });
  await check('FB5573', 'after the restart: finance releases to WAITING_SUPPLIERS, a sales save of FULFILLED is still refused', async ok => { yes(ok, 'release', await act('fin1', 'hold', 'toggle-hold', { hold: false }), st('hold'), 'WAITING_SUPPLIERS'); await no(ok, 'sales1', 403, () => put('sales1', 'hold', { status: 'FULFILLED' })); });
}
