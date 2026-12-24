// FB5700 checks (t100: stock per supplier, server side), identity gate ON. Env: BASE, DBFILE, SECTION (A..E), PHASE (1 or 2; section E only).
// Made-up users and data only (seed.mjs). Prints one 'PASS FBnnnn title' or 'FAIL FBnnnn title: why' line per check; detail lines start with '  '.
import fs from 'node:fs';
const BASE = process.env.BASE, SEC = process.env.SECTION || 'A', PHASE = process.env.PHASE || '1';
const db = () => JSON.parse(fs.readFileSync(process.env.DBFILE, 'utf8')); const J = JSON.stringify;
const cookies = {};
async function call(u, method, path, body) {
  if (cookies[u] === undefined) { const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: u, password: 'FB5700made-' + u, environment: 'live' }) }); cookies[u] = r.headers.getSetCookie().map(c => c.split(';')[0]).filter(c => c.split('=')[1]).join('; '); }
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie: cookies[u] }, body: body === undefined ? undefined : J(body) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  console.log(`  ${u} ${method} ${path} ${J(body) || ''} -> ${r.status} ${t.slice(0, 200).replace(/\s+/g, ' ')}`); return { s: r.status, j };
}
const OB = '/api/v1/inventory/opening-balance';
const inv = (k) => db().inventory.find(i => i.id === k || i.sku === k);
const lots = (k) => ((inv(k) || {}).supplierLots || []).map(l => `${l.supplierName || 'none'} ${l.quantity}`).sort().join(', ');
const st = (k) => { const i = inv(k); return i ? `${i.quantityInStock}: ${i.supplierLots ? lots(k) : 'no lots'}` : 'no row'; };
const comp = (o, c) => { for (const l of db().orders.find(x => x.id === o).items) for (const p of l.components || []) if (p.id === c) return p; };
const taken = (o, c) => ((comp(o, c) || {}).takenSupplierLots || []).map(l => `${l.supplierName || 'none'} ${l.quantity}`).sort().join(', ');
const act = (u, o, action, payload) => call(u, 'POST', `/api/v1/orders/${o}/dispatch-action`, { action, payload });
const add = (o) => call('inv1', 'POST', OB, { partNumber: 'NEW-1', description: 'made-up new part', cost: 5, price: 9, quantity: 6, supplierId: 's1', ...o });
// the lots add up to the stock figure and to the reserved figure on every stored record
const sums = () => db().inventory.filter(i => i.supplierLots).map(i => { const q = i.supplierLots.reduce((n, l) => n + l.quantity, 0), r = i.supplierLots.reduce((n, l) => n + l.reserved, 0);
  return Math.abs(q - Math.max(0, i.quantityInStock)) < 1e-6 && Math.abs(r - Math.max(0, Math.min(i.quantityReserved || 0, i.quantityInStock))) < 1e-6 ? '' : `${i.sku} lots ${q}/${r} stock ${i.quantityInStock}/${i.quantityReserved}`; }).filter(Boolean).join('; ');
async function check(id, title, fn) {
  const why = []; const eq = (got, want, what) => { if (J(got) !== J(want)) why.push(`${what || 'value'} ${J(got)}, not ${J(want)}`); };
  const refused = async (code, fnR) => { const b = J(db().inventory); const r = await fnR(); eq(r.s, code, 'http'); if (!(r.j && r.j.error && /[؀-ۿ]/.test(r.j.errorAr || ''))) why.push('no English and Arabic text'); if (J(db().inventory) !== b) why.push('inventory changed'); };
  try { await fn(eq, refused); const s = sums(); if (s) why.push(s); } catch (e) { why.push('error ' + String(e && e.message).slice(0, 160)); }
  console.log(why.length ? `FAIL ${id} ${title}: ${why.join('; ')}` : `PASS ${id} ${title}`);
}
async function A() { // opening balance
  await check('FB5700', 'opening line without a supplier, or with an unknown one: refused, nothing changed', async (eq, refused) => { await refused(400, () => add({ supplierId: undefined })); await refused(400, () => add({ supplierId: 'nobody' })); });
  await check('FB5701', 'opening line of Alpha: stored in his lot, the name comes from the supplier list', async (eq) => { const r = await add({ supplierName: 'Forged' }); eq(r.s, 201, 'http'); eq(st('NEW-1'), '6: Alpha 6'); eq(inv('NEW-1').openingLots[0].supplierName, 'Alpha'); });
  await check('FB5702', 'the same part again: refused for the same supplier (409), stored for another', async (eq, refused) => { await refused(409, () => add({})); eq((await add({ supplierId: 's2', quantity: 4 })).s, 201, 'http'); eq(st('NEW-1'), '10: Alpha 6, Delta Co. 4'); eq(inv('NEW-1').openingLots.length, 2, 'lines'); });
  await check('FB5703', 'the list shows the supplier of each line', async (eq) => { const r = await call('inv1', 'GET', OB); eq((r.j.lines || r.j).map(l => l.supplierName).sort(), ['Alpha', 'Delta Co.']); });
  await check('FB5704', 'a line lowered and raised changes only its supplier\'s lot', async (eq) => { const id = inv('NEW-1').openingLots[0].id; await call('inv1', 'PUT', `${OB}/${id}`, { quantity: 2 }); eq(st('NEW-1'), '6: Alpha 2, Delta Co. 4'); await call('inv1', 'PUT', `${OB}/${id}`, { quantity: 5 }); eq(st('NEW-1'), '9: Alpha 5, Delta Co. 4'); });
  await check('FB5705', 'opening on old stock: the old units stay without a supplier; the line moves to another supplier', async (eq) => { const r = await add({ partNumber: 'old-a', quantity: 5 }); eq(st('OLD-A'), '25: Alpha 5, none 20'); eq((await call('inv1', 'PUT', `${OB}/${r.j.line.id}`, { supplierId: 's2' })).s, 200, 'http'); eq(st('OLD-A'), '25: Delta Co. 5, none 20'); });
  await check('FB5706', 'a removed line leaves its supplier\'s lot', async (eq) => { const l = inv('OLD-A').openingLots[0]; eq((await call('inv1', 'DELETE', `${OB}/${l.id}`)).s, 200, 'http'); eq(st('OLD-A'), '20: none 20'); });
  await check('FB5707', 'sales is still refused (403)', async (eq, refused) => { await refused(403, () => call('sales1', 'POST', OB, { partNumber: 'NEW-2', description: 'x', cost: 1, price: 1, quantity: 1, supplierId: 's1' })); });
}
async function B() { // Add item, row edit, adjust
  const item = { sku: 'ADD-1', description: 'made-up added part', quantityInStock: 7, unit: 'pcs', lastCost: 2, category: 'Mechanical', quantityReserved: 0 };
  await check('FB5710', 'Add item with stock: a supplier is required; forged lots are dropped', async (eq, refused) => { await refused(400, () => call('inv1', 'POST', '/api/v1/inventory', item)); const r = await call('inv1', 'POST', '/api/v1/inventory', { ...item, supplierId: 's2', supplierLots: [{ supplierId: 's1', supplierName: 'Alpha', quantity: 7, reserved: 0 }] }); eq(r.s < 300, true, 'stored'); eq(st('ADD-1'), '7: Delta Co. 7'); });
  await check('FB5711', 'Add item without stock needs no supplier', async (eq) => { const r = await call('inv1', 'POST', '/api/v1/inventory', { ...item, sku: 'ADD-0', quantityInStock: 0 }); eq(r.s < 300, true, 'stored'); eq(inv('ADD-0').quantityInStock, 0); });
  await check('FB5712', 'row edit: a raise needs a supplier, a lowering and other fields do not, sent lots are ignored', async (eq, refused) => { const p = (b) => call('inv1', 'PUT', '/api/v1/inventory/' + inv('ADD-1').id, b); await refused(400, () => p({ quantityInStock: 9 })); await p({ quantityInStock: 9, supplierId: 's1' }); eq(st('ADD-1'), '9: Alpha 2, Delta Co. 7'); await p({ location: 'R1', supplierLots: [] }); eq(st('ADD-1'), '9: Alpha 2, Delta Co. 7'); eq((await p({ quantityInStock: 8 })).s, 200, 'http'); eq(inv('ADD-1').quantityInStock, 8); });
  await check('FB5713', 'adjust up needs a supplier; adjust down may name one and is refused when his lot is too small', async (eq, refused) => { const a = (b) => call('inv1', 'POST', '/api/v1/inventory/adjust', { sku: 'OLD-A', ...b }); await refused(400, () => a({ delta: 3 })); await a({ delta: 3, supplierId: 's1' }); eq(st('OLD-A'), '23: Alpha 3, none 20'); await refused(400, () => a({ delta: -4, supplierId: 's1' })); await a({ delta: -1, supplierId: 's1' }); eq(st('OLD-A'), '22: Alpha 2, none 20'); });
  await check('FB5714', 'adjust down with supplierId \'\' or null: none named, and the stock without a supplier', async (eq, refused) => { const a = (b) => call('inv1', 'POST', '/api/v1/inventory/adjust', { sku: 'OLD-A', ...b }); await a({ delta: -5, supplierId: null }); eq(st('OLD-A'), '17: Alpha 2, none 15'); await refused(400, () => a({ delta: -16, supplierId: null })); eq((await a({ delta: -1, supplierId: '' })).s, 200, 'http'); eq(inv('OLD-A').quantityInStock, 16); });
  await check('FB5715', 'a figure below zero: adding starts from it, taking never raises it', async (eq) => { const a = (b) => call('inv1', 'POST', '/api/v1/inventory/adjust', { sku: 'NEG-C', ...b }); await a({ delta: -2 }); eq(inv('NEG-C').quantityInStock, -3); await a({ delta: 5, supplierId: 's1' }); eq(st('NEG-C'), '2: Alpha 2'); });
}
async function C() { // stock moved by orders
  await check('FB5720', 'the stock list names the supplier of what is still to come', async (eq) => { const r = await call('inv1', 'GET', '/api/v1/inventory'); const i = r.j.find(x => x.id === 'iOld'); eq(i.quantityIncoming, 10, 'incoming'); eq((i.incomingEntries || []).map(e => [e.supplierName, e.quantity]), [['Delta Co.', 10]]); });
  await check('FB5721', 'a receipt goes into the lot of the part\'s own supplier; the old units stay without one', async (eq) => { eq((await act('inv1', 'oBuy', 'receive-component', { itemId: 'lBuy', compId: 'cBuy', qty: 4 })).s, 200, 'http'); eq(st('OLD-A'), '24: Delta Co. 4, none 20'); });
  await check('FB5722', 'used by hand in the factory: the part remembers whose units it took', async (eq) => { eq((await act('fac1', 'oMake', 'consume-factory-component', { itemId: 'lMake', compId: 'cMake', qty: 3 })).s, 200, 'http'); eq(inv('iTwo').quantityInStock, 7); eq(taken('oMake', 'cMake'), 'Alpha 3'); eq(lots('iTwo'), 'Alpha 3, Delta Co. 4'); });
  await check('FB5723', 'an order save cannot forge or drop what a part took', async (eq) => { const o = db().orders.find(x => x.id === 'oMake'); const items = structuredClone(o.items); items[0].components[0].takenSupplierLots = [{ supplierId: 's2', supplierName: 'Delta Co.', quantity: 99 }]; eq((await call('adm1', 'PUT', '/api/v1/orders/oMake', { ...o, items })).s, 200, 'http'); eq(taken('oMake', 'cMake'), 'Alpha 3'); delete items[0].components[0].takenSupplierLots; await call('adm1', 'PUT', '/api/v1/orders/oMake', { ...o, items }); eq(taken('oMake', 'cMake'), 'Alpha 3'); });
  await check('FB5724', 'a delivery of more than there is: the figure goes below zero, the part notes only the units there were', async (eq) => { eq((await act('adm1', 'oShip', 'confirm-delivery', { podFilePath: 'uploads/pod/pod-1700000000000-1.pdf', items: [{ itemId: 'lShip', qty: 5 }] })).s, 200, 'http'); eq(st('iDel'), '-3: '); eq(taken('oShip', 'cShip'), 'Alpha 2'); });
  await check('FB5725', 'an order deleted: the used units come back, then its receipt leaves', async (eq) => { eq((await act('adm1', 'oUsed', 'hard-delete-order', { reason: 'made-up' })).s, 200, 'http'); eq(st('iUsed'), '5: Delta Co. 5'); });
}
async function D() { // made-up forged fields on the other order routes
  const forged = [{ supplierId: 's1', supplierName: 'Alpha', quantity: 50 }];
  await check('FB5730', 'a new order and a new line keep no sent supplier units', async (eq) => { const line = (id) => ({ id, description: 'x ' + id, quantity: 1, unit: 'pcs', pricePerUnit: 10, taxPercent: 14, productionType: 'TRADING', supplierLots: forged, components: [{ id: 'c' + id, description: 'y', quantity: 1, unit: 'pcs', unitCost: 4, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', takenSupplierLots: forged }] }); const r = await call('adm1', 'POST', '/api/v1/orders', { internalOrderNumber: 'ORD-NEW', customerReferenceNumber: 'R-NEW', customerName: 'Made Customer', status: 'LOGGED', orderDate: '2026-12-18', items: [line('n1')] }); eq(r.s < 300, true, 'order stored'); const o = db().orders.find(x => x.internalOrderNumber === 'ORD-NEW'); eq((await call('adm1', 'POST', `/api/v1/orders/${o.id}/items`, line('n2'))).s < 300, true, 'line stored'); eq(/takenSupplierLots|supplierLots/.test(J(db().orders.find(x => x.id === o.id).items)), false, 'forged fields stored'); });
  await check('FB5731', 'a line edit and update-component keep the stored value', async (eq) => { const l = structuredClone(db().orders.find(x => x.id === 'oUsed').items[0]); l.components[0].takenSupplierLots = forged; await call('adm1', 'PUT', '/api/v1/orders/oUsed/items/lUsed', l); eq(taken('oUsed', 'cUsed'), 'Alpha 4'); await act('adm1', 'oUsed', 'update-component', { itemId: 'lUsed', compId: 'cUsed', updates: { takenSupplierLots: forged } }); eq(taken('oUsed', 'cUsed'), 'Alpha 4'); });
}
async function E() { // old data and a server restart
  if (PHASE === '1') { const before = J(inv('iOld'));
    await check('FB5740', 'an old record without the new field is not rewritten by other saves', async (eq) => { await call('inv1', 'POST', '/api/v1/inventory/adjust', { id: 'iUsed', delta: 1, supplierId: 's1' }); eq(J(inv('iOld')), before); eq(st('iUsed'), '6: Alpha 1, Delta Co. 5'); }); return; }
  await check('FB5741', 'after a restart the lots are as stored and the next change works', async (eq) => { eq(st('iUsed'), '6: Alpha 1, Delta Co. 5'); eq((await call('inv1', 'POST', '/api/v1/inventory/adjust', { id: 'iUsed', delta: 1, supplierId: 's1' })).s, 200, 'http'); eq(st('iUsed'), '7: Alpha 2, Delta Co. 5'); });
}
const SECS = { A, B, C, D, E }; if (!SECS[SEC]) { console.log('unknown section ' + SEC); process.exit(2); }
await SECS[SEC]();
