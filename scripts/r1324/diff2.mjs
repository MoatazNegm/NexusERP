// Round 1324 differential replay 2 (shapes of FB3000, FB3010, FB3020, FB3110, FB3130, FB2900, FB2910, FB2920, FB1252): odd quantities, line delete,
// remove-component, rollback on null/text/list parts, allocation raise and return; base and fix must answer alike. Compare with diff.mjs --compare.
import fs from 'node:fs';
import { call, sbDb, disp } from './lib.mjs';
const ans = [];
const rec = async (label, p) => { const r = await p; ans.push([label, r.s, typeof r.j === 'object' && r.j && r.j.error ? String(r.j.error).slice(0, 90) : '']); return r; };
const o = (id) => sbDb().orders.find(x => x.id === id);
{
    const f = process.env.SBFILE; const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const S = { supplierId: 's1', supplierName: 'Made Up Supplier', unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT' };
    const L = (id, n, qty, type, comps) => ({ id: `it-${id}-${n}`, description: 'Line ' + n, quantity: qty, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: type, isAccepted: true, components: comps });
    const O = (id, items, x = {}) => ({ id, internalOrderNumber: id, customerReferenceNumber: 'REF-' + id, customerName: 'Made Up Co', orderDate: '2026-11-01T09:00:00.000Z', status: 'WAITING_SUPPLIERS', currency: 'L.E.', items, payments: [], logs: [], history: [], ...x });
    d.orders.push(
        O('E1', [L('E1', 0, 2, 'TRADING', [{ id: 'E1P', description: 'Line 0', status: 'ORDERED', poNumber: 'SPO-E1', quantity: 2, ...S }]), L('E1', 1, 3, 'TRADING', [{ id: 'E1Q', description: 'Line 1', status: 'PENDING_OFFER', quantity: 3, ...S }])]),
        O('E2', [L('E2', 0, 4, 'MANUFACTURING', [{ id: 'E2A', description: 'Gear', status: 'PENDING_OFFER', quantity: 4, ...S }, { id: 'E2B', description: 'Shaft', status: 'ORDERED', poNumber: 'SPO-E2', quantity: 4, ...S }])]),
        O('E3', [L('E3', 0, 2, 'TRADING', [null, 'text part', ['l'], { id: 'E3P', description: 'Line 0', status: 'PENDING_OFFER', quantity: 2, ...S }])]),
        O('E4', [L('E4', 0, 2, 'TRADING', [{ id: 'E4P', description: 'Line 0', status: 'AWARDED', quantity: 2, ...S }])], { status: 'IN_PRODUCTION' }),
        O('E5', [L('E5', 0, 6, 'TRADING', [{ id: 'E5P', description: 'Line 0', status: 'NEW', quantity: 6, ...S, unitCost: 0 }])]),
        O('GE5', [L('GE5', 0, 10, 'TRADING', [{ id: 'GE5C', description: 'Line 0', status: 'ORDERED', poNumber: 'SPO-GE5', quantity: 10, originalQuantity: 10, ...S }])], { customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-GE5', isStockOrder: true, status: 'IN_PRODUCTION' }),
    );
    fs.writeFileSync(f, JSON.stringify(d, null, 1));
}
const le = (id, n, b, u = 'mu_proc') => call('PUT', `/api/v1/orders/${id}/items/it-${id}-${n}`, b, u);
const sv = (id, fn, u = 'mu_proc') => { const it = JSON.parse(JSON.stringify(o(id).items)); fn(it); return call('PUT', `/api/v1/orders/${id}`, { items: it }, u); };
for (const q of [0, -1, 'abc', null, '3', 2.5, 1e9]) {
    await rec(`E1 line1 qty ${q}`, le('E1', 1, { quantity: q }));
    await rec(`E1 save line1 qty ${q}`, sv('E1', it => { it[1].quantity = q; }));
    await rec(`E2 save qty ${q}`, sv('E2', it => { it[0].quantity = q; }));
}
await rec('E1 add line qty 0', call('POST', '/api/v1/orders/E1/items', { description: 'Added', quantity: 0, unit: 'pcs', pricePerUnit: 10, taxPercent: 14, productionType: 'TRADING' }, 'mu_adm'));
await rec('E1 add line qty 2', call('POST', '/api/v1/orders/E1/items', { description: 'Added', quantity: 2, unit: 'pcs', pricePerUnit: 10, taxPercent: 14, productionType: 'TRADING' }, 'mu_adm'));
await rec('E1 save with a text line', sv('E1', it => { it.push('not a line'); }));
await rec('E1 delete PO line', call('DELETE', '/api/v1/orders/E1/items/it-E1-0', null, 'mu_adm'));
await rec('E1 save dropping the PO part', sv('E1', it => { it[0].components = []; }));
await rec('E1 line edit dropping the PO part', le('E1', 0, { components: [] }));
await rec('E1 remove PO part', disp('E1', 'remove-component', { itemId: 'it-E1-0', compId: 'E1P' }, 'mu_adm'));
await rec('E1 remove free part', disp('E1', 'remove-component', { itemId: 'it-E1-1', compId: 'E1Q' }, 'mu_adm'));
await rec('E1 delete free line', call('DELETE', '/api/v1/orders/E1/items/it-E1-1', null, 'mu_adm'));
await rec('E2 alter 4->3', disp('E2', 'alter-line-item-qty', { itemId: 'it-E2-0', newQty: 3, reason: 'made-up' }, 'mu_plan'));
await rec('E2 line edit 4->5', le('E2', 0, { quantity: 5 }));
await rec('E3 save as read', sv('E3', () => {}));
await rec('E3 hold', disp('E3', 'toggle-hold', { hold: true, reason: 'made-up' }, 'mu_adm'));
await rec('E3 release', disp('E3', 'toggle-hold', { hold: false }, 'mu_adm'));
await rec('E3 rollback', disp('E3', 'rollback-to-logged', { reason: 'made-up' }, 'mu_adm'));
await rec('E3 line edit 3', le('E3', 0, { quantity: 3 }));
await rec('E3 alter 3->2', disp('E3', 'alter-line-item-qty', { itemId: 'it-E3-0', newQty: 2, reason: 'made-up' }, 'mu_plan'));
await rec('E4 rollback', disp('E4', 'rollback-to-logged', { reason: 'made-up' }, 'mu_adm'));
await rec('E5 allocate 4', disp('E5', 'allocate-stock-component', { itemId: 'it-E5-0', stockOrderId: 'GE5', stockCompId: 'GE5C', allocateQty: 4, remainderQty: 2 }, 'mu_adm'));
const al = () => (o('E5').items[0].components.find(c => c && c.allocatedFromStockOrderId) || {});
await rec('E5 raise alloc to 6', disp('E5', 'update-component', { itemId: 'it-E5-0', compId: al().id, updates: { quantity: 6 } }, 'mu_adm'));
await rec('E5 raise alloc to 20', disp('E5', 'update-component', { itemId: 'it-E5-0', compId: al().id, updates: { quantity: 20 } }, 'mu_adm'));
await rec('E5 lower alloc to 1', disp('E5', 'update-component', { itemId: 'it-E5-0', compId: al().id, updates: { quantity: 1 } }, 'mu_adm'));
await rec('E5 alter 6->5', disp('E5', 'alter-line-item-qty', { itemId: 'it-E5-0', newQty: 5, reason: 'made-up' }, 'mu_plan'));
await rec('E5 remove alloc', disp('E5', 'remove-component', { itemId: 'it-E5-0', compId: al().id }, 'mu_adm'));
await rec('GE5 save as read', sv('GE5', () => {}, 'mu_adm'));
const gen = new Map(); const g = (v) => { if (!gen.has(v)) gen.set(v, 'GEN' + gen.size); return gen.get(v); };
const norm = (x) => {
    if (Array.isArray(x)) return x.map(norm);
    if (x && typeof x === 'object') { const out = {}; Object.keys(x).sort().forEach(k => { if (/^(logs|history|lineActivity|timestamp|date|sendPoId)$/i.test(k) || /At$/.test(k)) return; out[k] = norm(x[k]); }); return out; }
    if (typeof x === 'string' && /^(c|comp|item|rfp|award|sp|po|SPO|send|log|alloc)_?[-_]?\d{10,}/.test(x)) return g(x);
    if (typeof x === 'string' && /^\d{4}-\d\d-\d\dT/.test(x)) return 'TIME';
    return x;
};
const d = sbDb(); const orders = {};
d.orders.filter(x => /^G?E\d/.test(x.id)).forEach(x => { orders[x.id] = norm(x); });
fs.writeFileSync((process.env.OUT_DIR || '.') + '/diff.json', JSON.stringify({ ans, orders }));
console.log(`TOTAL ${ans.length} answers written; orders ${Object.keys(orders).length}`);
