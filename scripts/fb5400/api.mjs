// FB5400 checks (critical C9: ERP-INV-WRITE-NOROLEGATE, V-R50 N8: any role changed Inventory rows), identity gate ON (section G: OFF).
// Env: BASE, DBFILE, SECTION (A..I), PHASE (1 or 2; section I only). Made-up users and data only (seed.mjs).
// Prints one 'PASS FBnnnn title' or 'FAIL FBnnnn title: why' line per check; detail lines start with '  '.
import fs from 'node:fs';
const BASE = process.env.BASE, DBF = process.env.DBFILE, SEC = process.env.SECTION || 'A', PHASE = process.env.PHASE || '1';
const GATE_OFF = SEC === 'G';
const db = () => JSON.parse(fs.readFileSync(DBF, 'utf8'));
const det = (s) => console.log('  ' + s);
const res = (id, title, ok, why) => console.log(ok ? `PASS ${id} ${title}` : `FAIL ${id} ${title}: ${why}`);
const cookies = {};
async function login(u) {
  if (cookies[u] !== undefined) return cookies[u];
  const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'FB5400made-' + u, environment: 'live' }) });
  const sc = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map(c => c.split(';')[0]).filter(c => c.split('=')[1]);
  det(`login ${u} -> ${r.status} cookie=${sc.length ? 'yes' : 'no'}`);
  cookies[u] = sc.join('; ');
  return cookies[u];
}
// who: a user name (session cookie, or x-user when the gate is off), '' = nobody, or { key } = an API key of the throwaway server
async function call(who, method, path, body) {
  const h = { 'content-type': 'application/json' };
  if (who && typeof who === 'object') h['x-api-key'] = who.key;
  else if (who && GATE_OFF) h['x-user'] = who;
  else if (who) { const ck = await login(who); if (ck) h.cookie = ck; }
  const r = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  let t = ''; try { t = await r.text(); } catch {}
  let j = null; try { j = JSON.parse(t); } catch {}
  const shown = path.startsWith('/api/v1/api-keys') ? '(key reply not printed)' : t.slice(0, 160).replace(/\s+/g, ' ');
  det(`${who && typeof who === 'object' ? 'key:' + who.owner : (who || 'nobody')} ${method} ${path} -> ${r.status} ${shown}`);
  return { s: r.status, t, j };
}
// t100: stock that comes in names its supplier (Sup Y of seed.mjs): adjust up, Add item with stock, opening line
const adjust = (u, body) => call(u, 'POST', '/api/v1/inventory/adjust', body.delta > 0 ? { supplierId: 's1', ...body } : body);
const put = (u, id, body) => call(u, 'PUT', `/api/v1/inventory/${id}`, body);
const post = (u, body) => call(u, 'POST', '/api/v1/inventory', body.quantityInStock > 0 ? { supplierId: 's1', ...body } : body);
const del = (u, id) => call(u, 'DELETE', `/api/v1/inventory/${id}`);
const invRows = () => (db().inventory || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
const invSnap = () => JSON.stringify(invRows());
const row = (id) => (db().inventory || []).find(r => r && r.id === id) || null;
const rowBySku = (sku) => (db().inventory || []).find(r => r && String(r.sku || '').toLowerCase() === sku.toLowerCase()) || null;
const comp = (oid, cid) => { const o = (db().orders || []).find(x => x && x.id === oid); for (const it of (o ? o.items : [])) for (const c of (it.components || [])) if (c && c.id === cid) return c; return null; };
const arOk = (r) => !!(r.j && typeof r.j.errorAr === 'string' && /[؀-ۿ]/.test(r.j.errorAr));
// a refusal: 403 (with an English and an Arabic text unless noAr), the Inventory rows byte-for-byte unchanged
const refused = (r, invB, noAr) => {
  const why = [];
  if (r.s !== 403) why.push(`http ${r.s}`);
  if (r.s === 403 && !noAr && !arOk(r)) why.push('no Arabic text');
  if (r.s === 403 && !noAr && !(r.j && typeof r.j.error === 'string' && /nothing was changed/i.test(r.j.error))) why.push('no English text');
  if (invSnap() !== invB) why.push('inventory rows changed');
  return why;
};
const T = async (id, title, fn) => { try { const why = await fn(); res(id, title, !why.length, why.join('; ')); } catch (e) { res(id, title, false, 'error ' + String(e && e.message || e).slice(0, 160)); } };
const qty = (id) => { const r = row(id); return r ? r.quantityInStock : undefined; };

async function A() { // POST /api/v1/inventory/adjust: roles outside the Inventory screen are refused
  const cases = [['FB5400', 'sales1', 'sales'], ['FB5401', 'fin1', 'finance'], ['FB5402', 'crm1', 'crm'], ['FB5403', 'wh1', 'warehouse (not mapped to Inventory)'],
    ['FB5404', 'log1', 'logistics (not mapped)'], ['FB5405', 'om1', 'order management']];
  for (const [id, u, what] of cases) await T(id, `${what}: stock adjust is refused (403), rows unchanged`, async () => { const i0 = invSnap(); return refused(await adjust(u, { id: 'inv_A', delta: 7, reason: 'FB5400' }), i0); });
  await T('FB5406', 'a user with no role: stock adjust is refused (403), rows unchanged', async () => { const i0 = invSnap(); return refused(await adjust('nor1', { sku: 'W-A', delta: -5 }), i0, true); });
  await T('FB5407', 'sales by part number and a negative delta: refused, quantity and reserved unchanged', async () => {
    const i0 = invSnap(); const why = refused(await adjust('sales1', { sku: 'g-b', delta: -40, reason: 'FB5400' }), i0);
    if (qty('inv_B') !== 40) why.push(`inv_B ${qty('inv_B')}`); return why;
  });
}
async function B() { // PUT /api/v1/inventory/:id: roles outside the Inventory screen are refused
  await T('FB5410', 'sales: quantity on hand change refused (403), rows unchanged', async () => { const i0 = invSnap(); return refused(await put('sales1', 'inv_A', { quantityInStock: 999 }), i0); });
  await T('FB5411', 'finance: cost change refused (403), rows unchanged', async () => { const i0 = invSnap(); return refused(await put('fin1', 'inv_A', { lastCost: 1 }), i0); });
  await T('FB5412', 'crm: price change refused (403), rows unchanged', async () => { const i0 = invSnap(); return refused(await put('crm1', 'inv_A', { price: 1 }), i0); });
  await T('FB5413', 'order management: reserved quantity change refused (403), rows unchanged', async () => { const i0 = invSnap(); return refused(await put('om1', 'inv_A', { quantityReserved: 0 }), i0); });
  await T('FB5414', 'warehouse: order reference change refused (403), rows unchanged', async () => { const i0 = invSnap(); return refused(await put('wh1', 'inv_B', { orderRef: 'ORD-X', poNumber: 'PO-X' }), i0); });
  await T('FB5415', 'a user with no role: whole-row change refused (403), rows unchanged', async () => { const i0 = invSnap(); return refused(await put('nor1', 'inv_C', { ...row('inv_C'), quantityInStock: 0 }), i0, true); });
  await T('FB5416', 'sales: PUT of an unknown id (a create through PUT) refused, no row added', async () => {
    const i0 = invSnap(); const why = refused(await put('sales1', 'inv_NEW', { id: 'inv_NEW', sku: 'NEW-1', description: 'Made up', quantityInStock: 50 }), i0);
    if (row('inv_NEW')) why.push('row inv_NEW created'); return why;
  });
}
async function C() { // POST /api/v1/inventory (Add item) and DELETE /api/v1/inventory/:id: refused for the other roles
  const item = (sku) => ({ sku, description: 'Made up ' + sku, quantityInStock: 25, unit: 'pcs', lastCost: 4, category: 'Mechanical', quantityReserved: 0 });
  await T('FB5420', 'sales: Add item refused (403), no row added', async () => { const i0 = invSnap(); const why = refused(await post('sales1', item('S-1')), i0); if (rowBySku('S-1')) why.push('row added'); return why; });
  await T('FB5421', 'finance: Add item refused (403), no row added', async () => { const i0 = invSnap(); const why = refused(await post('fin1', item('F-1')), i0); if (rowBySku('F-1')) why.push('row added'); return why; });
  await T('FB5422', 'crm and warehouse: Add item refused (403), no row added', async () => {
    const i0 = invSnap(); const why = refused(await post('crm1', item('C-1')), i0); why.push(...refused(await post('wh1', item('WH-1')), i0)); if (rowBySku('C-1') || rowBySku('WH-1')) why.push('row added'); return why;
  });
  await T('FB5423', 'a user with no role: Add item refused (403), no row added', async () => { const i0 = invSnap(); const why = refused(await post('nor1', item('N-1')), i0, true); if (rowBySku('N-1')) why.push('row added'); return why; });
  await T('FB5424', 'sales and finance: delete of a row refused (403), the row stays', async () => {
    const i0 = invSnap(); const why = refused(await del('sales1', 'inv_A'), i0); why.push(...refused(await del('fin1', 'inv_B'), i0)); if (!row('inv_A') || !row('inv_B')) why.push('row gone'); return why;
  });
  await T('FB5425', 'the keeper\'s delete answers as before (no delete route): the row stays', async () => {
    const i0 = invSnap(); const r = await del('inv1', 'inv_C'); const why = []; if (r.s === 403) why.push('keeper refused 403'); if (invSnap() !== i0 || !row('inv_C')) why.push('rows changed'); return why;
  });
}
async function D() { // the legitimate writers keep working
  await T('FB5430', 'keeper (inventory): stock adjust +5 then -3 stored, with a log line', async () => {
    const why = []; const a = await adjust('inv1', { id: 'inv_C', delta: 5, reason: 'FB5400 count' }); const b = await adjust('inv1', { sku: 't-c', delta: -3, reason: 'FB5400 count' });
    if (a.s !== 200 || b.s !== 200) why.push(`http ${a.s}/${b.s}`); if (qty('inv_C') !== 9) why.push(`inv_C ${qty('inv_C')}`);
    const logs = (row('inv_C') || {}).logs || []; if (!logs.some(l => /Stock level adjusted from 12 to 9/.test(JSON.stringify(l)))) why.push('no adjust log'); return why;
  });
  await T('FB5431', 'keeper: Inventory > Add item (screen payload) stores the row', async () => {
    const r = await post('inv1', { sku: 'K-1', description: 'Keeper item', quantityInStock: 12, unit: 'pcs', lastCost: 3, category: 'Mechanical', quantityReserved: 0 }); const k = rowBySku('K-1'); const why = [];
    if (r.s < 200 || r.s > 299) why.push(`http ${r.s}`); if (!k || k.quantityInStock !== 12 || k.lastCost !== 3) why.push(`row ${JSON.stringify(k && [k.quantityInStock, k.lastCost])}`); return why;
  });
  await T('FB5432', 'keeper: edit of description and cost stored, nothing else changes', async () => {
    const before = row('inv_B'); const r = await put('inv1', 'inv_B', { description: 'Gadget B v2', lastCost: 21 }); const b = row('inv_B'); const why = [];
    if (r.s !== 200) why.push(`http ${r.s}`); if (!b || b.description !== 'Gadget B v2' || b.lastCost !== 21) why.push('edit not stored');
    if (b && (b.quantityInStock !== before.quantityInStock || b.orderRef !== before.orderRef)) why.push('other fields changed'); return why;
  });
  await T('FB5433', 'admin: adjust, edit and Add item work', async () => {
    const why = []; const a = await adjust('adm1', { id: 'inv_P', delta: 4 }); const b = await put('adm1', 'inv_P', { price: 30 }); const c = await post('adm1', { sku: 'AD-1', description: 'Admin item', quantityInStock: 1, unit: 'pcs', lastCost: 1, category: 'Mechanical', quantityReserved: 0 });
    if (a.s !== 200 || b.s !== 200 || c.s < 200 || c.s > 299) why.push(`http ${a.s}/${b.s}/${c.s}`); if (qty('inv_P') !== 6 || (row('inv_P') || {}).price !== 30 || !rowBySku('AD-1')) why.push('not stored'); return why;
  });
  await T('FB5434', 'management: adjust, edit and Add item work', async () => {
    const why = []; const a = await adjust('mgr1', { id: 'inv_A', delta: 2 }); const b = await put('mgr1', 'inv_A', { minStockLevel: 10 }); const c = await post('mgr1', { sku: 'MG-1', description: 'Mgmt item', quantityInStock: 1, unit: 'pcs', lastCost: 1, category: 'Mechanical', quantityReserved: 0 });
    if (a.s !== 200 || b.s !== 200 || c.s < 200 || c.s > 299) why.push(`http ${a.s}/${b.s}/${c.s}`); if (qty('inv_A') !== 102 || (row('inv_A') || {}).minStockLevel !== 10 || !rowBySku('MG-1')) why.push('not stored'); return why;
  });
  await T('FB5435', 'reads unchanged: sales, finance and crm still read the Inventory list and a row (200)', async () => {
    const why = []; for (const u of ['sales1', 'fin1', 'crm1']) { const l = await call(u, 'GET', '/api/v1/inventory'); const o = await call(u, 'GET', '/api/v1/inventory/inv_A'); if (l.s !== 200 || o.s !== 200) why.push(`${u} ${l.s}/${o.s}`); if (l.s === 200 && !(Array.isArray(l.j) && l.j.length >= 4)) why.push(`${u} list`); }
    return why;
  });
  await T('FB5436', 'the reserved-floor check of the adjust is unchanged for the keeper (400, nothing changed)', async () => {
    const i0 = invSnap(); const r = await adjust('inv1', { id: 'inv_A', delta: -95 }); const why = []; if (r.s !== 400) why.push(`http ${r.s}`); if (invSnap() !== i0) why.push('rows changed'); return why;
  });
}
async function E() { // the Inventory screen mapping and group roles (identity gate ON)
  const setMap = async (inv) => { const s = (db().settings || [])[0]; return call('adm1', 'PUT', '/api/v1/settings/system_settings', { roleMappings: { ...s.roleMappings, inventory: inv } }); };
  await T('FB5440', 'group-only inventory user, gate ON: refused (403) by the existing no-role refusal, rows unchanged (pre-existing, V-R50 N1)', async () => {
    const i0 = invSnap(); return refused(await adjust('grp1', { id: 'inv_C', delta: 1 }), i0, true);
  });
  await T('FB5441', 'Settings maps Inventory to inventory + warehouse: the warehouse user adjusts (200, stored)', async () => {
    const why = []; const m = await setMap(['inventory', 'warehouse']); if (m.s !== 200) why.push(`settings http ${m.s}`);
    const r = await adjust('wh1', { id: 'inv_C', delta: 2 }); if (r.s !== 200) why.push(`http ${r.s}`); if (qty('inv_C') !== 9) why.push(`inv_C ${qty('inv_C')}`); return why;
  });
  await T('FB5442', 'with that mapping the warehouse user edits and adds rows (200)', async () => {
    const why = []; const a = await put('wh1', 'inv_C', { lastCost: 10 }); const b = await post('wh1', { sku: 'WH-2', description: 'Wh item', quantityInStock: 2, unit: 'pcs', lastCost: 1, category: 'Mechanical', quantityReserved: 0 });
    if (a.s !== 200 || b.s < 200 || b.s > 299) why.push(`http ${a.s}/${b.s}`); if ((row('inv_C') || {}).lastCost !== 10 || !rowBySku('WH-2')) why.push('not stored'); return why;
  });
  await T('FB5443', 'mapping back to inventory only: the warehouse user is refused again (403), rows unchanged', async () => {
    const why = []; const m = await setMap(['inventory']); if (m.s !== 200) why.push(`settings http ${m.s}`); const i0 = invSnap(); why.push(...refused(await adjust('wh1', { id: 'inv_C', delta: 1 }), i0)); return why;
  });
  await T('FB5444', 'Inventory mapped to warehouse only: the inventory-role user is refused (the mapping decides), admin and management still write', async () => {
    const why = []; const m = await setMap(['warehouse']); if (m.s !== 200) why.push(`settings http ${m.s}`); const i0 = invSnap(); why.push(...refused(await adjust('inv1', { id: 'inv_C', delta: 1 }), i0));
    const a = await adjust('adm1', { id: 'inv_C', delta: 1 }); const b = await adjust('mgr1', { id: 'inv_C', delta: 1 }); if (a.s !== 200 || b.s !== 200) why.push(`admin/mgmt ${a.s}/${b.s}`); if (qty('inv_C') !== 11) why.push(`inv_C ${qty('inv_C')}`);
    await setMap(['inventory']); return why;
  });
  await T('FB5445', 'the refusal text names the mapped roles (English) and has an Arabic text', async () => {
    const r = await put('sales1', 'inv_A', { quantityInStock: 1 }); const why = []; if (r.s !== 403) why.push(`http ${r.s}`); if (!(r.j && /inventory roles \(inventory\)/.test(r.j.error || ''))) why.push('roles not named'); if (!arOk(r)) why.push('no Arabic'); return why;
  });
}
async function F() { // R50 opening balance and order-work stock moves are untouched
  await T('FB5450', 'keeper: inventory opening balance line still stored (R50 route)', async () => {
    const r = await call('inv1', 'POST', '/api/v1/inventory/opening-balance', { partNumber: 'OB-1', description: 'Opening part', unit: 'pcs', cost: 5, price: 9, quantity: 8, supplierId: 's1' }); const o = rowBySku('OB-1'); const why = [];
    if (r.s < 200 || r.s > 299) why.push(`http ${r.s}`); if (!o || o.quantityInStock !== 8 || !(Array.isArray(o.openingLots) && o.openingLots.length === 1)) why.push('opening not stored'); return why;
  });
  await T('FB5451', 'sales: inventory opening balance still refused (403), rows unchanged', async () => {
    const i0 = invSnap(); return refused(await call('sales1', 'POST', '/api/v1/inventory/opening-balance', { partNumber: 'OB-2', description: 'x', unit: 'pcs', cost: 1, price: 1, quantity: 1 }), i0);
  });
  await T('FB5452', 'keeper plain edit with forged opening lines keeps the stored ones (R50 protection kept)', async () => {
    const o = rowBySku('OB-1'); const lots0 = JSON.stringify(o && o.openingLots); const b0 = JSON.stringify(o && o.openingBaseline);
    const r = await put('inv1', o.id, { description: 'Opening part v2', openingLots: [{ id: 'forged', quantity: 999 }], openingBaseline: 999 }); const n = row(o.id); const why = [];
    if (r.s !== 200) why.push(`http ${r.s}`); if (JSON.stringify(n.openingLots) !== lots0 || JSON.stringify(n.openingBaseline) !== b0) why.push('opening lines changed'); if (n.description !== 'Opening part v2') why.push('edit not stored'); return why;
  });
  await T('FB5453', 'sales: adjust of the opening row refused, its lots and quantity unchanged', async () => {
    const o = rowBySku('OB-1'); const i0 = invSnap(); return refused(await adjust('sales1', { id: o.id, delta: 50 }), i0);
  });
  await T('FB5454', 'keeper receipt of a PO part (order dispatch action, not these routes) still raises the stock', async () => {
    const r = await call('inv1', 'POST', '/api/v1/orders/o3/dispatch-action', { action: 'receive-component', payload: { itemId: 'it3', compId: 'cp3', qty: 3 } }); const c = comp('o3', 'cp3'); const why = [];
    if (r.s !== 200) why.push(`http ${r.s}`); if (qty('inv_P') !== 5) why.push(`inv_P ${qty('inv_P')}`); if (!c || c.receivedQty !== 3) why.push(`cp3 ${c && c.receivedQty}`); return why;
  });
  await T('FB5455', 'sales receipt of the same part is refused by its own action gate (403), rows unchanged', async () => {
    const i0 = invSnap(); const r = await call('sales1', 'POST', '/api/v1/orders/o3/dispatch-action', { action: 'receive-component', payload: { itemId: 'it3', compId: 'cp3', qty: 1 } }); const why = [];
    if (r.s !== 403) why.push(`http ${r.s}`); if (invSnap() !== i0) why.push('rows changed'); return why;
  });
}
async function G() { // identity gate OFF (x-user header): the same gate holds
  await T('FB5460', 'gate OFF: sales adjust and edit refused (403), rows unchanged', async () => {
    const i0 = invSnap(); const why = refused(await adjust('sales1', { id: 'inv_A', delta: 3 }), i0); why.push(...refused(await put('sales1', 'inv_A', { lastCost: 2 }), i0)); return why;
  });
  await T('FB5461', 'gate OFF: keeper adjust stored (200)', async () => {
    const r = await adjust('inv1', { id: 'inv_A', delta: 3 }); const why = []; if (r.s !== 200) why.push(`http ${r.s}`); if (qty('inv_A') !== 103) why.push(`inv_A ${qty('inv_A')}`); return why;
  });
  await T('FB5462', 'gate OFF: group-only inventory user writes (group roles count, as on the R50 routes)', async () => {
    const r = await adjust('grp1', { id: 'inv_A', delta: 1 }); const p = await post('grp1', { sku: 'GR-1', description: 'Group item', quantityInStock: 1, unit: 'pcs', lastCost: 1, category: 'Mechanical', quantityReserved: 0 }); const why = [];
    if (r.s !== 200 || p.s < 200 || p.s > 299) why.push(`http ${r.s}/${p.s}`); if (qty('inv_A') !== 104 || !rowBySku('GR-1')) why.push('not stored'); return why;
  });
  await T('FB5463', 'gate OFF: a user with no role gets the no-role text (403), rows unchanged', async () => {
    const i0 = invSnap(); const r = await adjust('nor1', { id: 'inv_A', delta: 1 }); const why = refused(r, i0); if (!(r.j && /no role assigned/.test(r.j.error || ''))) why.push('not the no-role text'); return why;
  });
  await T('FB5464', 'gate OFF: no user named at all is refused (401 or 403), rows unchanged', async () => {
    const i0 = invSnap(); const why = [];
    for (const r of [await adjust('', { id: 'inv_A', delta: 1 }), await post('', { sku: 'AN-1', description: 'x', quantityInStock: 1 }), await put('', 'inv_A', { quantityInStock: 1 })]) if (r.s !== 401 && r.s !== 403) why.push(`http ${r.s}`);
    if (invSnap() !== i0 || rowBySku('AN-1')) why.push('inventory rows changed'); return why;
  });
}
async function H() { // API-key sign-in (keys of the throwaway server, made by its admin; key text never printed)
  const mk = async (owner) => { const r = await call('adm1', 'POST', '/api/v1/api-keys', { name: 'FB5400 ' + owner, username: owner, allowLive: true }); return r.j && r.j.key ? { key: r.j.key, owner } : null; };
  const K = {}; for (const u of ['sales1', 'fin1', 'inv1', 'mgr1', 'crm1']) K[u] = await mk(u);
  const need = (u) => { if (!K[u]) throw new Error('no key for ' + u); return K[u]; };
  await T('FB5470', 'sales API key: adjust refused (403), rows unchanged', async () => { const i0 = invSnap(); return refused(await adjust(need('sales1'), { id: 'inv_A', delta: 9 }), i0); });
  await T('FB5471', 'finance API key: cost edit refused (403), rows unchanged', async () => { const i0 = invSnap(); return refused(await put(need('fin1'), 'inv_A', { lastCost: 0 }), i0); });
  await T('FB5472', 'crm API key: Add item refused (403), no row added', async () => { const i0 = invSnap(); const why = refused(await post(need('crm1'), { sku: 'CK-1', description: 'x', quantityInStock: 5, unit: 'pcs', lastCost: 1, category: 'Mechanical', quantityReserved: 0 }), i0); if (rowBySku('CK-1')) why.push('row added'); return why; });
  await T('FB5473', 'keeper API key: adjust stored (200)', async () => { const r = await adjust(need('inv1'), { id: 'inv_C', delta: 4 }); const why = []; if (r.s !== 200) why.push(`http ${r.s}`); if (qty('inv_C') !== 11) why.push(`inv_C ${qty('inv_C')}`); return why; });
  await T('FB5474', 'management API key: edit stored (200)', async () => { const r = await put(need('mgr1'), 'inv_C', { price: 15 }); const why = []; if (r.s !== 200) why.push(`http ${r.s}`); if ((row('inv_C') || {}).price !== 15) why.push('not stored'); return why; });
}
async function I() { // persistence after a server restart
  if (PHASE === '1') {
    await T('FB5480', 'before restart: keeper adjust +5 stored, sales adjust refused', async () => {
      const why = []; const a = await adjust('inv1', { id: 'inv_A', delta: 5, reason: 'FB5400 before restart' }); if (a.s !== 200) why.push(`keeper http ${a.s}`);
      const i0 = invSnap(); why.push(...refused(await adjust('sales1', { id: 'inv_A', delta: 50 }), i0)); if (qty('inv_A') !== 105) why.push(`inv_A ${qty('inv_A')}`); return why;
    });
    return;
  }
  await T('FB5481', 'after restart: the keeper\'s adjust is kept (105 on hand, 30 reserved, log line)', async () => {
    const a = row('inv_A'); const why = []; if (!a || a.quantityInStock !== 105 || a.quantityReserved !== 30) why.push(`inv_A ${a && a.quantityInStock}/${a && a.quantityReserved}`);
    if (!((a && a.logs) || []).some(l => /FB5400 before restart/.test(JSON.stringify(l)))) why.push('no log'); return why;
  });
  await T('FB5482', 'after restart: the refused change left nothing (no sales log line, other rows as seeded)', async () => {
    const why = []; const a = row('inv_A'); if (((a && a.logs) || []).some(l => /sales1/.test(JSON.stringify(l)))) why.push('sales log line');
    if (qty('inv_B') !== 40 || qty('inv_C') !== 7 || qty('inv_P') !== 2 || invRows().length !== 4) why.push('other rows changed'); return why;
  });
  await T('FB5483', 'after restart: sales adjust still refused (403)', async () => { const i0 = invSnap(); return refused(await adjust('sales1', { id: 'inv_A', delta: 1 }), i0); });
  await T('FB5484', 'after restart: finance edit and crm Add item still refused (403)', async () => {
    const i0 = invSnap(); const why = refused(await put('fin1', 'inv_B', { lastCost: 0 }), i0); why.push(...refused(await post('crm1', { sku: 'CR-9', description: 'x', quantityInStock: 1 }), i0)); return why;
  });
  await T('FB5485', 'after restart: keeper edit still stored (200)', async () => {
    const r = await put('inv1', 'inv_C', { lastCost: 11 }); const why = []; if (r.s !== 200) why.push(`http ${r.s}`); if ((row('inv_C') || {}).lastCost !== 11) why.push('not stored'); return why;
  });
}
const SECS = { A, B, C, D, E, F, G, H, I };
if (!SECS[SEC]) { console.log('unknown section ' + SEC); process.exit(2); }
await SECS[SEC]();
