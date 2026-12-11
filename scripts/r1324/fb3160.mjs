// Round 1324 regression: sheet FB3160 (steps 1-10, TRADING mirror and set-production-type with an issued PO part) on its own made-up data,
// written into the sandbox copy before the first request. Expected answers as the sheet states for v1.0001320 or later.
import fs from 'node:fs';
import { call, sbDb, disp, ck, done, refused, short } from './lib.mjs';
{
    const f = process.env.SBFILE; const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const P = (id, st, q, po) => ({ id, description: 'Line 0', status: st, quantity: q, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', supplierId: 's1', supplierName: 'Made Up Supplier', ...(po ? { poNumber: po } : {}) });
    const O = (id, q, comp) => ({ id, internalOrderNumber: id, customerReferenceNumber: 'REF-' + id, customerName: 'Made Up Co', orderDate: '2026-11-01T09:00:00.000Z', status: 'WAITING_SUPPLIERS', currency: 'L.E.',
        items: [{ id: `it-${id}-0`, description: 'Line 0', quantity: q, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: 'TRADING', isAccepted: true, components: [comp] }], payments: [], logs: [], history: [] });
    for (let i = 1; i <= 13; i++) d.orders.push(O('T' + i, 2, P('PT' + i, 'ORDERED', 2, 'SPO-T' + i)));
    for (let i = 1; i <= 5; i++) d.orders.push(O('L' + i, 3, P('PL' + i, 'ORDERED', 2, 'SPO-L' + i)));
    d.orders.push(O('U1', 2, P('PU1', 'AWARDED', 2)));
    fs.writeFileSync(f, JSON.stringify(d, null, 1));
}
const o = (id) => sbDb().orders.find(x => x.id === id); const L = (id) => o(id).items[0]; const pq = (id) => (L(id).components.find(c => c && c.poNumber) || {}).quantity;
const le = (id, b, u = 'mu_adm') => call('PUT', `/api/v1/orders/${id}/items/it-${id}-0`, b, u);
const sv = (id, fn, u = 'mu_adm') => { const it = JSON.parse(JSON.stringify(o(id).items)); fn(it[0]); return call('PUT', `/api/v1/orders/${id}`, { items: it }, u); };
const spt = (id, type, u = 'mu_adm') => disp(id, 'set-production-type', { itemId: `it-${id}-0`, type }, u);
let r, r2;
r = await le('T1', { quantity: 5, allocatedQty: 1 }); ck('FB3160 1', refused(r, 'PO Extension & Amendment', 'SPO-T1') && L('T1').quantity === 2 && pq('T1') === 2, short(r));
r = await sv('T2', l => { l.quantity = 5; l.components[0].allocatedQty = 1; }); r2 = await sv('T3', l => { l.quantity = 6; l.allocatedQty = 1; });
ck('FB3161 2', refused(r, 'SPO-T2') && refused(r2, 'SPO-T3') && pq('T2') === 2 && pq('T3') === 2 && L('T2').quantity === 2, [short(r), short(r2)]);
r = await sv('T4', l => { l.quantity = 5; l.components.push({ id: 'EXT', description: 'Line 0', quantity: 3, source: 'PROCUREMENT', status: 'PENDING_OFFER', isExtension: true }); });
r2 = await le('T5', { quantity: 5, components: [{ ...L('T5').components[0], forStock: true }] }); const r3 = await le('T6', { allocatedQty: 1 });
ck('FB3162 3', refused(r, 'SPO-T4') && refused(r2, 'SPO-T5') && r3.s === 200 && L('T6').quantity === 2 && pq('T6') === 2 && pq('T4') === 2 && pq('T5') === 2, [short(r), short(r2), short(r3)]);
r = await le('T7', { productionType: 'MANUFACTURING', quantity: 5 }); r2 = await le('T7', { productionType: 'TRADING' });
const r4 = await sv('T8', l => { l.quantity = 5; l.productionType = 'MANUFACTURING'; }); const r5 = await sv('T8', l => { l.productionType = 'TRADING'; });
ck('FB3163 4', r.s === 200 && r4.s === 200 && refused(r2, 'SPO-T7') && refused(r5, 'SPO-T8') && L('T7').productionType === 'MANUFACTURING' && pq('T7') === 2 && pq('T8') === 2, [short(r), short(r2), short(r4), short(r5)]);
r = await le('T9', { productionType: 'MANUFACTURING', quantity: 5 }); r2 = await le('T9', { productionType: 'TRADING', quantity: 2 });
const r6 = await le('T10', { productionType: 'MANUFACTURING' }); const r7 = await le('T10', { productionType: 'TRADING' });
ck('FB3164 5', [r, r2, r6, r7].every(x => x.s === 200) && L('T9').productionType === 'TRADING' && L('T9').quantity === 2 && pq('T9') === 2 && pq('T10') === 2, [short(r), short(r2), short(r6), short(r7)]);
r = await sv('L1', () => {}, 'mu_proc'); r2 = await disp('L2', 'update-component', { itemId: 'it-L2-0', compId: 'PL2', updates: { notes: 'made-up note' } }, 'mu_proc'); const r8 = await disp('L3', 'toggle-hold', { hold: true, reason: 'made-up test' });
ck('FB3165 6', [r, r2, r8].every(x => x.s === 200) && ['L1', 'L2', 'L3'].every(id => L(id).quantity === 3 && pq(id) === 2), [short(r), short(r2), short(r8)]);
r = await le('L4', { description: 'renamed' }); const a = pq('L4'); r2 = await le('L4', { quantity: 4 }); const b = [L('L4').quantity, pq('L4')]; const r9 = await le('L4', { quantity: 2 });
ck('FB3166 7', r.s === 200 && a === 2 && refused(r2, 'SPO-L4') && b.join() === '3,2' && r9.s === 200 && L('L4').quantity === 2 && pq('L4') === 2, [short(r), a, short(r2), b, short(r9)]);
r = await spt('T11', 'MANUFACTURING', 'mu_sales'); r2 = await disp('T11', 'rollback-to-logged', { reason: 'made-up' });
ck('FB3167 8', refused(r, 'SPO-T11') && r2.s === 400 && /SPO-T11/.test(r2.j.error) && pq('T11') === 2, [short(r), short(r2)]);
r = await spt('T12', 'TRADING'); r2 = await spt('L5', 'OUTSOURCING', 'mu_plan');
ck('FB3168 9', refused(r, 'SPO-T12') && refused(r2, 'SPO-L5') && pq('T12') === 2 && pq('L5') === 2, [short(r), short(r2)]);
r = await spt('U1', 'MANUFACTURING'); r2 = await disp('T13', 'cancel-component-po', { itemId: 'it-T13-0', compId: 'PT13', reason: 'made-up test' }, 'mu_proc'); const r10 = await spt('T13', 'MANUFACTURING');
ck('FB3169 10', [r, r2, r10].every(x => x.s === 200) && L('U1').productionType === 'MANUFACTURING' && L('T13').productionType === 'MANUFACTURING', [short(r), short(r2), short(r10)]);
done();
