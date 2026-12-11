// Round 1324 regression: sheets FB3100 (steps 1-6, PO terms) and FB3140 (steps 1-6, COSTQTY routes) on their own made-up data.
import fs from 'node:fs';
import { call, sbDb, disp, ck, done, refused, short } from './lib.mjs';
{
    const f = process.env.SBFILE; const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const P = (id, st, q, po, x = {}) => ({ id, description: 'Line 0', status: st, quantity: q, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', supplierId: 's1', supplierName: 'Made Up Supplier', ...(po ? { poNumber: po } : {}), ...x });
    const O = (id, comp, type = 'TRADING', q = 2) => ({ id, internalOrderNumber: id, customerReferenceNumber: 'REF-' + id, customerName: 'Made Up Co', orderDate: '2026-11-01T09:00:00.000Z', status: 'WAITING_SUPPLIERS', currency: 'L.E.',
        items: [{ id: `it-${id}-0`, description: 'Line 0', quantity: q, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: type, isAccepted: true, components: [comp] }], payments: [], logs: [], history: [] });
    d.suppliers.push({ id: 's2', name: 'S2', priceList: [], logs: [] });
    ['K1', 'K2', 'K3', 'K5', 'K6', 'M1', 'M2', 'M3', 'M6', 'M9', 'M10'].forEach(id => d.orders.push(O(id, P('P' + id, 'ORDERED', 2, 'SPO-' + id))));
    d.orders.push(O('K3B', P('PK3B', 'ORDERED', 2, 'SPO-K3B', { unitCost: '100', taxPercent: null })), O('K4', P('PK4', 'AWARDED', 2)), O('K7', P('PK7', 'RECEIVED', 2, 'SPO-K7', { receivedQty: 2 })),
        O('M4', P('PM4', 'AWARDED', 2)), O('M5', P('PM5', 'RFP_SENT', 2, null, { unitCost: 0 })), O('M7', P('PM7', 'PENDING_OFFER', 2, null, { unitCost: 0 })), O('M8', P('PM8', 'ORDERED', 2, 'SPO-M8'), 'MANUFACTURING'));
    fs.writeFileSync(f, JSON.stringify(d, null, 1));
}
const o = (id) => sbDb().orders.find(x => x.id === id); const pt = (id) => o(id).items[0].components.find(c => c && c.id === 'P' + id) || {};
const uc = (id, updates, u = 'mu_proc') => disp(id, 'update-component', { itemId: `it-${id}-0`, compId: 'P' + id, updates }, u);
const le = (id, b, u = 'mu_proc') => call('PUT', `/api/v1/orders/${id}/items/it-${id}-0`, b, u);
const sv = (id, fn, u = 'mu_proc') => { const it = JSON.parse(JSON.stringify(o(id).items)); fn(it[0]); return call('PUT', `/api/v1/orders/${id}`, { items: it }, u); };
const award = (id, cost, sup, tax, u = 'mu_proc') => disp(id, 'award-tender-batch', { components: [{ id: 'P' + id, unitCost: cost, taxPercent: tax }], supplierId: sup, supplierName: sup === 's2' ? 'S2' : 'Made Up Supplier', taxPercent: tax }, u);
const rfp = (id, u = 'mu_proc') => disp(id, 'send-rfp-batch', { components: ['P' + id] }, u);
const issue = (id, po, u = 'mu_proc') => disp(id, 'issue-po-batch', { components: ['P' + id], poNumber: po }, u);
let a, b, c, e;
a = await uc('K1', { unitCost: 999 }); b = await uc('K1', { quantity: 5 }); ck('FB3100 1', refused(a, 'SPO-K1') && refused(b, 'SPO-K1') && pt('K1').unitCost === 100 && pt('K1').quantity === 2, [short(a), short(b)]);
a = await sv('K2', l => { l.components[0].unitCost = 999; }); b = await le('K2', { components: [{ ...pt('K2'), unitCost: 999 }] }); c = await uc('K2', { supplierId: 's2' }); e = await uc('K2', { taxPercent: 0 });
ck('FB3101 2', [a, b, c, e].every(x => refused(x, 'SPO-K2')) && pt('K2').unitCost === 100 && pt('K2').supplierId === 's1', [a, b, c, e].map(short));
a = await uc('K3', { notes: 'made-up note', contractStartDate: '2026-12-20' }); b = await uc('K3', { unitCost: '100', quantity: 2 }); c = await sv('K3B', () => {});
ck('FB3102 3', [a, b, c].every(x => x.s === 200) && pt('K3').notes === 'made-up note' && pt('K3B').poNumber === 'SPO-K3B', [a, b, c].map(short));
a = await uc('K4', { unitCost: 150 }); b = await uc('K1', { poNumber: '' }); ck('FB3103 4', a.s === 200 && pt('K4').unitCost === 150 && refused(b, 'SPO-K1') && pt('K1').poNumber === 'SPO-K1', [short(a), short(b)]);
a = await uc('K5', { unitCost: 999 }, 'mu_adm'); b = await uc('K5', { unitCost: 999 }, 'mu_fin'); c = await uc('K5', { unitCost: 999 }, 'mu_mgmt'); e = await uc('K5', { quantity: 3 }, 'mu_om');
ck('FB3104 5', [a, b, c, e].every(x => x.s === 400) && pt('K5').quantity === 2 && pt('K5').unitCost === 100, [a, b, c, e].map(short));
a = await disp('K6', 'cancel-component-po', { itemId: 'it-K6-0', compId: 'PK6', reason: 'made-up test' }, 'mu_proc'); b = await uc('K6', { unitCost: 120 }); c = await uc('K7', { unitCost: 999 });
ck('FB3105 6', a.s === 200 && !pt('K6').poNumber && b.s === 200 && pt('K6').unitCost === 120 && refused(c, 'SPO-K7') && pt('K7').unitCost === 100, [short(a), short(b), short(c)]);
a = await le('M1', { quantity: 5 }); b = await sv('M1', l => { l.quantity = 7; }); ck('FB3140 1', refused(a, 'SPO-M1') && refused(b, 'SPO-M1') && pt('M1').quantity === 2, [short(a), short(b)]);
a = await award('M2', 999, 's2', 0); b = await issue('M2', 'SPO-NEWM2'); ck('FB3141 2', refused(a, 'PM2') && b.s === 400 && pt('M2').poNumber === 'SPO-M2' && pt('M2').unitCost === 100, [short(a), short(b)]);
a = await rfp('M3'); b = await disp('M3', 'rollback-to-logged', { reason: 'made-up' }, 'mu_adm'); ck('FB3142 3', refused(a, 'PM3') && b.s === 400 && pt('M3').status === 'ORDERED', [short(a), short(b)]);
a = await rfp('M7'); b = await award('M5', 120, 's1', 14); c = await le('M4', { quantity: 5 });
ck('FB3143 4', [a, b, c].every(x => x.s === 200) && pt('M7').status === 'RFP_SENT' && pt('M5').status === 'AWARDED' && pt('M5').unitCost === 120 && pt('M4').quantity === 5, [a, b, c].map(short));
a = await le('M6', { quantity: 2, description: 'Line 0 renamed' }); b = await sv('M8', l => { l.quantity = 3; }); c = await uc('M6', { supplierName: 'Other Name' });
ck('FB3144 5', a.s === 200 && b.s === 200 && pt('M8').quantity === 2 && o('M8').items[0].quantity === 3 && refused(c, 'Other Name') && pt('M6').supplierName === 'Made Up Supplier', [short(a), short(b), short(c)]);
a = await award('M9', 130, 's1', 14, 'mu_adm'); b = await le('M10', { quantity: 4 }, 'mu_adm');
const w1 = await disp('M9', 'cancel-component-po', { itemId: 'it-M9-0', compId: 'PM9', reason: 'made-up test' }, 'mu_proc'); const w2 = await rfp('M9'); const w3 = await award('M9', 130, 's1', 14); const w4 = await issue('M9', 'SPO-NEWM9');
ck('FB3145 6', a.s === 400 && b.s === 400 && pt('M10').quantity === 2 && [w1, w2, w3, w4].every(x => x.s === 200) && pt('M9').status === 'ORDERED' && pt('M9').unitCost === 130, [a, b, w1, w2, w3, w4].map(short));
done();
