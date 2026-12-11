// Round 1325 coder's own made-up seed (no real data): a stock order part id held more than once (FB3410, ERP-STOCK-DUPPART-ALLOC).
// usage: node seed.mjs <live db.json> <sandbox db file>   (both get the same made-up data; requests go to the sandbox copy)
import fs from 'node:fs';
const [, , livePath, sbPath] = process.argv;
const u = (id, username, n, roles) => ({ id, username, name: n, email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: true });
const S = { supplierId: 's1', supplierName: 'Made Up Supplier', unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT' };
const part = (id, status, qty, o = {}) => { const p = { ...(id ? { id } : {}), description: o.description || ('Part ' + (id || 'no-id')), status, quantity: qty, ...S, ...o };
    if (p.poNumber === undefined) delete p.poNumber; return p; };
const line = (oid, n, qty, type, comps, o = {}) => ({ id: `it-${oid}-${n}`, orderNumber: String(n + 1), description: o.description || `Line ${n}`, quantity: qty, unit: 'pcs',
    pricePerUnit: 1000, taxPercent: 14, productionType: type, isAccepted: true, components: comps, ...o });
const order = (id, status, items, o = {}) => ({ id, internalOrderNumber: id, customerReferenceNumber: 'REF-' + id, customerName: 'Made Up Co', orderDate: '2026-11-01T09:00:00.000Z',
    dataEntryTimestamp: '2026-11-01T09:00:00.000Z', status, currency: 'L.E.', paymentSlaDays: 30, items, payments: [], logs: [], history: [], ...o });
const T = 'TRADING', W = 'WAITING_SUPPLIERS';
const STK = (id) => ({ customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-' + id, technicalReviewFinishedAt: '2026-11-01T10:00:00.000Z' });
const stockOrd = (id, items) => order(id, W, items, STK(id));
const stock = (id, qty) => stockOrd(id, [line(id, 0, qty, T, [part(id + 'C', 'ORDERED', qty, { poNumber: 'SPO-' + id, description: 'Stock part ' + id })])]);
// a customer order whose only line asks for 10 (a new part at 0.00: the allocation replaces it)
const target = (id) => order(id, W, [line(id, 0, 10, T, [part(id + 'N', 'NEW', 10, { unitCost: 0 })])]);
// a customer order already holding an allocation of qty from stock part <so>C (older data written by the allocation)
const holder = (id, so, qty) => order(id, W, [line(id, 0, qty, T, [part(id + 'A', 'ORDERED', qty, { poNumber: 'SPO-' + so, description: 'Stock part ' + so,
    allocatedFromStockOrderId: so, allocatedFromStockOrderRef: 'STOCK-' + so, allocatedFromStockCompId: so + 'C', allocatedFromStockItemId: `it-${so}-0` })])]);
export const seedDb = () => ({
    settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Stock', emailAlertsEnabled: false, emailConfig: { smtpServer: '', smtpPort: 0, smtpUser: '', smtpPass: '' } }],
    users: [u('u1', 'mu_adm', 'Adm Made', ['admin']), u('u2', 'mu_fin', 'Fin Made', ['finance']), u('u5', 'mu_plan', 'Plan Made', ['planning']),
        u('u6', 'mu_proc', 'Proc Made', ['procurement']), u('u7', 'mu_mgmt', 'Mgmt Made', ['management'])],
    userGroups: [], modules: [], inventory: [], notifications: [], contracts: [], apiKeys: [], ledger: [], supplierPayments: [],
    customers: [{ id: 'cu1', name: 'Made Up Co', walletBalances: {}, walletBalance: 0, logs: [] }, { id: 'cu0', name: 'Internal Stock', walletBalances: {}, walletBalance: 0, logs: [] }],
    suppliers: [{ id: 's1', name: 'Made Up Supplier', priceList: [], logs: [] }],
    orders: [
        // FB3410 normal: a stock order with one part; a client copy of the part on its line
        stock('DA', 10), target('TA1'), target('TA2'), target('TA3'),
        // FB3411 older data: the copy (10, no PO) sits BEFORE the real part on the same line; 3 of 10 already allocated (TB0)
        stockOrd('DB', [line('DB', 0, 7, T, [part('DBC', 'PENDING_OFFER', 10, { description: 'Copy DB' }),
            part('DBC', 'ORDERED', 7, { poNumber: 'SPO-DB', description: 'Stock part DB', originalQuantity: 10, allocatedQty: 3 })], { originalQuantity: 10, allocatedQty: 3 })]),
        holder('TB0', 'DB', 3), target('TB1'), target('TB2'),
        // FB3412 older data: the copy (50, no PO) on line 1, the real part (10 on SPO-DC) on line 2
        stockOrd('DC', [line('DC', 0, 50, T, [part('DCC', 'PENDING_OFFER', 50, { description: 'Copy DC' })]),
            line('DC', 1, 10, T, [part('DCC', 'ORDERED', 10, { poNumber: 'SPO-DC', description: 'Stock part DC' })])]),
        target('TC1'), target('TC2'), target('TC3'),
        // FB3413 older data: same line [copy 10 no PO, real 6 of 10 with 4 allocated to TD1]
        stockOrd('DD', [line('DD', 0, 6, T, [part('DDC', 'PENDING_OFFER', 10, { description: 'Copy DD' }),
            part('DDC', 'ORDERED', 6, { poNumber: 'SPO-DD', description: 'Stock part DD', originalQuantity: 10, allocatedQty: 4 })], { originalQuantity: 10, allocatedQty: 4 })]),
        holder('TD1', 'DD', 4), target('TD2'), target('TD3'),
        // FB3414 older data: same line [real 10 on SPO-DE, copy 2 PENDING_OFFER]
        stockOrd('DE', [line('DE', 0, 10, T, [part('DEC', 'ORDERED', 10, { poNumber: 'SPO-DE', description: 'Stock part DE' }), part('DEC', 'PENDING_OFFER', 2, { description: 'Copy DE' })])]),
        stockOrd('DE2', [line('DE2', 0, 10, T, [part('DE2C', 'ORDERED', 10, { poNumber: 'SPO-DE2', description: 'Stock part DE2' }), part('DE2C', 'PENDING_OFFER', 2, { description: 'Copy DE2' })])]),
        target('TE1'), target('TE3'), target('TE4'),
        // FB3415 creating a duplicate: stock order DF with two parts on its line; a normal order NF with two parts (neighbour)
        stockOrd('DF', [line('DF', 0, 10, T, [part('DFC', 'ORDERED', 10, { poNumber: 'SPO-DF', description: 'Stock part DF' }), part('DFK', 'PENDING_OFFER', 5, { description: 'Other DF' })])]),
        order('NF', W, [line('NF', 0, 5, 'MANUFACTURING', [part('NF1', 'PENDING_OFFER', 2, { description: 'Bolt NF' }), part('NF2', 'PENDING_OFFER', 3, { description: 'Nut NF' })])]),
        // FB3416 normal stock allocation unchanged
        stock('DG', 10), target('TG1'), target('TG2'), target('TG3'),
        // FB3417 older data, partly received: same line [copy 10 on SPO-DH received 0, real 10 on SPO-DH received 4]
        stockOrd('DH', [line('DH', 0, 10, T, [part('DHC', 'ORDERED', 10, { poNumber: 'SPO-DH', description: 'Stock part DH', receivedQty: 0 }),
            part('DHC', 'ORDERED', 10, { poNumber: 'SPO-DH', description: 'Stock part DH', receivedQty: 4 })])]),
        target('TH1'),
        // ---- round 2 (validator must-fix): the copy that holds the PO gives the base; the smallest base only when no copy holds a PO
        // FB3418 a clean stock order DJ (10 on SPO-DJ): a client copy on a NEW line is refused; older data DI: copy of 1 on line 2
        stock('DJ', 10), target('TJ1'),
        stockOrd('DI', [line('DI', 0, 10, T, [part('DIC', 'ORDERED', 10, { poNumber: 'SPO-DI', description: 'Stock part DI' })]),
            line('DI', 1, 1, T, [part('DIC', 'PENDING_OFFER', 1, { description: 'Copy DI' })])]), target('TI1'), target('TI2'), target('TI3'),
        // FB3419 older data, same line: [copy 3 no PO, real 10 on SPO-DK] (the PO on the bigger copy)
        stockOrd('DK', [line('DK', 0, 10, T, [part('DKC', 'PENDING_OFFER', 3, { description: 'Copy DK' }), part('DKC', 'ORDERED', 10, { poNumber: 'SPO-DK', description: 'Stock part DK' })])]),
        target('TK1'), target('TK2'),
        // FB3420 older data: copy 20 no PO on line 1, real 10 on SPO-DL on line 2 (the PO on the smaller copy)
        stockOrd('DL', [line('DL', 0, 20, T, [part('DLC', 'PENDING_OFFER', 20, { description: 'Copy DL' })]),
            line('DL', 1, 10, T, [part('DLC', 'ORDERED', 10, { poNumber: 'SPO-DL', description: 'Stock part DL' })])]), target('TL1'), target('TL2'),
        // FB3421 older data, no copy holds a PO number: [10, copy 4] both ORDERED without a PO number
        stockOrd('DO', [line('DO', 0, 10, T, [part('DOC', 'ORDERED', 10, { description: 'Stock part DO' }), part('DOC', 'ORDERED', 4, { description: 'Copy DO' })])]),
        target('TO1'), target('TO2'),
        // FB3422 older data, partly received: real 10 on SPO-DQ received 4 (line 1), copy 2 no PO (line 2)
        stockOrd('DQ', [line('DQ', 0, 10, T, [part('DQC', 'ORDERED', 10, { poNumber: 'SPO-DQ', description: 'Stock part DQ', receivedQty: 4 })]),
            line('DQ', 1, 2, T, [part('DQC', 'PENDING_OFFER', 2, { description: 'Copy DQ' })])]), target('TQ1'),
        // FB3423 older data: real 4 of 10 on SPO-DR (6 allocated to TR0), copy 1 no PO on line 2
        stockOrd('DR', [line('DR', 0, 4, T, [part('DRC', 'ORDERED', 4, { poNumber: 'SPO-DR', description: 'Stock part DR', originalQuantity: 10, allocatedQty: 6 })], { originalQuantity: 10, allocatedQty: 6 }),
            line('DR', 1, 1, T, [part('DRC', 'PENDING_OFFER', 1, { description: 'Copy DR' })])]), holder('TR0', 'DR', 6), target('TR1'), target('TR2'),
        // ---- round 3 (validator 2 must-fix): a PO number a client sends is never stored on a new part / a part without one
        // FB3424 line add / FB3425 PUT save / FB3428 two steps: a stock part of 10 with no PO yet
        stockOrd('DS', [line('DS', 0, 10, T, [part('DSC', 'PENDING_OFFER', 10, { description: 'Stock part DS no PO' })])]), target('TS1'), target('TS2'),
        stockOrd('DU', [line('DU', 0, 10, T, [part('DUC', 'PENDING_OFFER', 10, { description: 'Stock part DU no PO' })])]), target('TU1'), target('TU2'),
        // FB3426 older data: no PO yet, real 10 on line 1 and a copy of 50 (no PO) on line 2; update-component tries to put a PO on the copy
        stockOrd('DV', [line('DV', 0, 10, T, [part('DVC', 'PENDING_OFFER', 10, { description: 'Stock part DV no PO' })]),
            line('DV', 1, 50, T, [part('DVC', 'PENDING_OFFER', 50, { description: 'Copy DV' })])]), target('TV1'), target('TV2'),
        // FB3427 a real PO (10 on SPO-DW) and a bigger client copy with a made-up PO number
        stock('DW', 10), target('TW1'), target('TW2'),
        stockOrd('DX', [line('DX', 0, 10, T, [part('DXC', 'PENDING_OFFER', 10, { description: 'Stock part DX no PO' })])]), target('TX1'), target('TX2'), target('TX3'),
        // FB3429 legit PO issue (AWARDED part, issue-po-batch) still sets the PO number; FB3430 a copy with the same PO number
        stockOrd('DY', [line('DY', 0, 10, T, [part('DYC', 'AWARDED', 10, { description: 'Stock part DY', awardId: 'aw-DY' })])]), target('TY1'), target('TY2'),
    ],
});
const main = () => {
    const db = seedDb();
    fs.writeFileSync(livePath, JSON.stringify(db, null, 1));
    if (sbPath) fs.writeFileSync(sbPath, JSON.stringify(db, null, 1));
};
if (process.argv[1] && process.argv[1].endsWith('seed.mjs')) main();
