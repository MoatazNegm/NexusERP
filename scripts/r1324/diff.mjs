// Round 1324 differential replay: the same requests on the same made-up data (seed.mjs plus older shapes below) on the base and on the fix;
// writes every answer (status + first words of the text) and the final orders (generated ids, times and logs left out) to OUT_DIR/diff.json.
// Compare two runs with: node diff.mjs --compare base.json fix.json
import fs from 'node:fs';
import { call, sbDb, disp } from './lib.mjs';
if (process.argv[2] === '--compare') {
    const [a, b] = [process.argv[3], process.argv[4]].map(f => JSON.parse(fs.readFileSync(f, 'utf8')));
    let n = 0;
    a.ans.forEach((x, i) => { const y = b.ans[i]; if (JSON.stringify(x) !== JSON.stringify(y)) { n++; console.log('ANSWER', i, JSON.stringify(x).slice(0, 230), '\n   ->', JSON.stringify(y).slice(0, 230)); } });
    const ids = new Set([...Object.keys(a.orders), ...Object.keys(b.orders)]);
    ids.forEach(id => { if (JSON.stringify(a.orders[id]) !== JSON.stringify(b.orders[id])) { n++; const sa = JSON.stringify(a.orders[id]) || '', sb = JSON.stringify(b.orders[id]) || ''; let k = 0; while (k < sa.length && sa[k] === sb[k]) k++;
        console.log('ORDER', id, '@', k, sa.slice(Math.max(0, k - 120), k + 140), '\n   ->', sb.slice(Math.max(0, k - 120), k + 140)); } });
    console.log(`answers ${a.ans.length}/${b.ans.length}, differences ${n}`);
    process.exit(0);
}
const ans = [];
const rec = async (label, p) => { const r = await p; ans.push([label, r.s, typeof r.j === 'object' && r.j && r.j.error ? String(r.j.error).slice(0, 90) : '']); return r; };
const o = (id) => sbDb().orders.find(x => x.id === id);
const P = 'mu_proc', A = 'mu_adm';
// extra older shapes written straight into the sandbox copy before the server reads it (made-up)
{
    const f = process.env.SBFILE; const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const S = { supplierId: 's1', supplierName: 'Made Up Supplier', unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT' };
    const L = (id, qty, type, comps, x = {}) => ({ id: `it-${id}-0`, description: 'Line 0', quantity: qty, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: type, isAccepted: true, components: comps, ...x });
    const O = (id, items, x = {}) => ({ id, internalOrderNumber: id, customerReferenceNumber: 'REF-' + id, customerName: 'Made Up Co', orderDate: '2026-11-01T09:00:00.000Z', status: 'WAITING_SUPPLIERS', currency: 'L.E.', items, payments: [], logs: [], history: [], ...x });
    d.orders.push(
        O('D1', [L('D1', 4, 'TRADING', [{ id: 'D1P', description: 'Line 0', status: 'AWARDED', quantity: 4, ...S }])]),
        O('D2', [L('D2', 3, 'TRADING', [{ id: 'D2P', description: 'Line 0', status: 'ORDERED', poNumber: 'SPO-D2', quantity: 3, ...S }, null, 'note', ['l']])]),
        O('D3', [L('D3', 6, 'MANUFACTURING', [{ id: 'D3A', description: 'Gear', status: 'PENDING_OFFER', quantity: 12, ...S }, { id: 'D3B', description: 'Shaft', status: 'ORDERED', poNumber: 'SPO-D3', quantity: 6, ...S }, { id: 'D3C', description: 'Nut', status: 'NEW', quantity: 5, ...S }])]),
        O('D4', [L('D4', 5, 'OUTSOURCING', [{ id: 'D4P', description: 'Service', status: 'RUNNING_OUTSOURCING_CONTRACT', quantity: 5, ...S }])]),
        O('D5', [L('D5', 2, 'TRADING', [{ description: 'Line 0', status: 'AWARDED', quantity: 2, ...S }])]),
        O('D6', [L('D6', 8, 'TRADING', [{ id: 'D6P', description: 'Line 0', status: 'RECEIVED', poNumber: 'SPO-D6', quantity: 8, receivedQty: 8, ...S }])]),
        O('BK2', [L('BK2', 50, 'TRADING', [{ id: 'BK2P', description: 'Line 0', status: 'PENDING_OFFER', quantity: 50, ...S }])], { blanketOrder: true, status: 'IN_PRODUCTION', contractClosed: true }),
        O('CO2', [L('CO2', 5, 'TRADING', [{ id: 'CO2P', description: 'Line 0', status: 'PENDING_OFFER', quantity: 5, ...S }])], { blanketContractId: 'BK2' }),
    );
    fs.writeFileSync(f, JSON.stringify(d, null, 1));
}
const normal = ['A1', 'A2', 'A2W', 'A3', 'A4', 'A5', 'A5X', 'A6', 'A6M', 'CO1', 'B1', 'B2', 'B3', 'B4', 'B6', 'B8', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'CO2'];
// allocations first (shapes with stock-allocation parts)
await rec('alloc A2', disp('A2', 'allocate-stock-component', { itemId: 'it-A2-0', stockOrderId: 'GA2', stockCompId: 'GA2C', allocateQty: 3, remainderQty: 7 }));
await rec('alloc A2W', disp('A2W', 'allocate-stock-component', { itemId: 'it-A2W-0', stockOrderId: 'GA2W', stockCompId: 'GA2WC', allocateQty: 5 }));
await rec('alloc A3', disp('A3', 'allocate-stock-component', { itemId: 'it-A3-0', stockOrderId: 'GA3', stockCompId: 'GA3C', allocateQty: 10 }));
await rec('alloc B6N', disp('B6N', 'allocate-stock-component', { itemId: 'it-B6N-0', stockOrderId: 'GB6', stockCompId: 'GB6C', allocateQty: 3 }));
for (const id of normal) {
    const it = () => (o(id).items || [])[0]; const lid = `it-${id}-0`;
    const firstId = () => ((it().components || []).find(c => c && typeof c === 'object' && !Array.isArray(c) && c.id) || {}).id;
    await rec(`${id} save as read`, call('PUT', `/api/v1/orders/${id}`, { items: JSON.parse(JSON.stringify(o(id).items)) }, P));
    await rec(`${id} rename`, call('PUT', `/api/v1/orders/${id}/items/${lid}`, { description: 'Line 0 renamed' }, P));
    if (firstId()) await rec(`${id} notes`, disp(id, 'update-component', { itemId: lid, compId: firstId(), updates: { notes: 'made-up note' } }, P));
    await rec(`${id} hold`, disp(id, 'toggle-hold', { hold: true, reason: 'made-up' }, A));
    await rec(`${id} release`, disp(id, 'toggle-hold', { hold: false }, A));
    await rec(`${id} same qty`, call('PUT', `/api/v1/orders/${id}/items/${lid}`, { quantity: it().quantity }, P));
    await rec(`${id} qty +1`, call('PUT', `/api/v1/orders/${id}/items/${lid}`, { quantity: Number(it().quantity) + 1 }, P));
    const q = Number(it().quantity);
    await rec(`${id} alter -1`, disp(id, 'alter-line-item-qty', { itemId: lid, newQty: q - 1, reason: 'made-up' }, 'mu_plan'));
    await rec(`${id} alter half`, disp(id, 'alter-line-item-qty', { itemId: lid, newQty: Math.floor(q / 2), reason: 'made-up' }, 'mu_plan'));
    await rec(`${id} alter restore`, disp(id, 'alter-line-item-qty', { itemId: lid, newQty: q, reason: 'made-up' }, 'mu_plan'));
    const items = JSON.parse(JSON.stringify(o(id).items)); items[0].quantity = q + 2;
    await rec(`${id} save qty +2`, call('PUT', `/api/v1/orders/${id}`, { items }, P));
    await rec(`${id} add part`, disp(id, 'add-component', { itemId: lid, component: { description: 'Added part', source: 'PROCUREMENT', status: 'NEW', quantity: 1, unit: 'pcs', unitCost: 0 } }, P));
}
// PO workflows and returns
await rec('issue D1', disp('D1', 'issue-po-batch', { components: ['D1P'], supplierId: 's1', supplierName: 'Made Up Supplier' }, P));
await rec('cancel PO A1', disp('A1', 'cancel-component-po', { itemId: 'it-A1-0', compId: 'A1P', reason: 'made-up', isExtension: false }, P));
await rec('amend D6', disp('D6', 'amend-po-extension', { itemId: 'it-D6-0', compId: 'D6P', reason: 'made-up' }, P));
await rec('D6 save after amend', call('PUT', '/api/v1/orders/D6', { items: JSON.parse(JSON.stringify(o('D6').items)) }, P));
for (const id of ['A2', 'A3', 'B6N']) { const c = o(id).items[0].components.find(x => x && x.allocatedFromStockOrderId); if (c) await rec(`remove alloc ${id}`, disp(id, 'remove-component', { itemId: `it-${id}-0`, compId: c.id }, A)); }
for (const id of ['A5', 'B4', 'D1', 'A1', 'A6']) await rec(`rollback ${id}`, disp(id, 'rollback-to-logged', { reason: 'made-up' }, A));
await rec('stock save GB6', call('PUT', '/api/v1/orders/GB6', { items: JSON.parse(JSON.stringify(o('GB6').items)) }, A));
// normalised end state
const gen = new Map(); const g = (v) => { if (!gen.has(v)) gen.set(v, 'GEN' + gen.size); return gen.get(v); };
const norm = (x) => {
    if (Array.isArray(x)) return x.map(norm);
    if (x && typeof x === 'object') { const out = {}; Object.keys(x).sort().forEach(k => { if (/^(logs|history|lineActivity|statusUpdatedAt|lastUpdated|updatedAt|createdAt|procurementStartedAt|extendedAt|timestamp|date|dataEntryTimestamp|issuedAt|cancelledAt|rolledBackAt)$/i.test(k) || /At$/.test(k)) return; out[k] = norm(x[k]); }); return out; }
    if (typeof x === 'string' && /^(c|comp|item|rfp|award|sp|po|SPO|send|log|alloc)_?[-_]?\d{10,}/.test(x)) return g(x);
    if (typeof x === 'string' && /^\d{4}-\d\d-\d\dT/.test(x)) return 'TIME';
    return x;
};
const d = sbDb(); const orders = {};
d.orders.forEach(x => { orders[x.id] = norm(x); });
fs.writeFileSync((process.env.OUT_DIR || '.') + '/diff.json', JSON.stringify({ ans, orders, inventory: norm(d.inventory || []) }));
console.log(`TOTAL ${ans.length} answers written; orders ${d.orders.length}`);
