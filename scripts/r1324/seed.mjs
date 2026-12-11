// Round 1324 coder's own made-up seed (no real data): alter-line-item-qty and id-less PO parts (FB3400, FB3405).
// usage: node seed.mjs <live db.json> <sandbox db file>   (both get the same made-up data; requests go to the sandbox copy)
import fs from 'node:fs';
const [, , livePath, sbPath] = process.argv;
const u = (id, username, n, roles) => ({ id, username, name: n, email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: true });
const S = { supplierId: 's1', supplierName: 'Made Up Supplier', unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT' };
// a part; id null = stored without id (older or hand-made data: the key is left out)
const part = (id, status, qty, o = {}) => { const p = { ...(id ? { id } : {}), description: o.description || ('Part ' + (id || 'no-id')), status, quantity: qty, ...S, ...o };
    if (p.poNumber === undefined) delete p.poNumber; return p; };
const line = (oid, n, qty, type, comps, o = {}) => ({ id: `it-${oid}-${n}`, orderNumber: String(n + 1), description: o.description || `Line ${n}`, quantity: qty, unit: 'pcs',
    pricePerUnit: 1000, taxPercent: 14, productionType: type, isAccepted: true, components: comps, ...o });
const order = (id, status, items, o = {}) => ({ id, internalOrderNumber: id, customerReferenceNumber: 'REF-' + id, customerName: 'Made Up Co', orderDate: '2026-11-01T09:00:00.000Z',
    dataEntryTimestamp: '2026-11-01T09:00:00.000Z', status, currency: 'L.E.', paymentSlaDays: 30, items, payments: [], logs: [], history: [], ...o });
const stock = (id, qty) => order(id, 'WAITING_SUPPLIERS', [line(id, 0, qty, 'TRADING', [part(id + 'C', 'ORDERED', qty, { poNumber: 'SPO-' + id, description: 'Stock part ' + id })])],
    { customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-' + id });
const T = 'TRADING', M = 'MANUFACTURING', W = 'WAITING_SUPPLIERS';
// older data: line 0 a plain trade line, line 1 a PO amended by PO Extension & Amendment (3 received on the PO, 7 back to procurement)
const extOrd = (id) => order(id, W, [line(id, 0, 5, T, [part(id + 'Q', 'PENDING_OFFER', 5)]),
    line(id, 1, 10, T, [part(id + 'X', 'Manufactured', 3, { poNumber: 'SPO-' + id, receivedQty: 3, isExtension: true, supersededOriginalPo: true, originalPoQuantity: 10 }),
        part(id + 'L', 'PENDING_OFFER', 7, { unitCost: 0, splitFromExtensionPo: 'SPO-' + id })])]);
export const seedDb = () => ({
    settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', emailAlertsEnabled: false, emailConfig: { smtpServer: '', smtpPort: 0, smtpUser: '', smtpPass: '' } }],
    users: [u('u1', 'mu_adm', 'Adm Made', ['admin']), u('u2', 'mu_fin', 'Fin Made', ['finance']), u('u3', 'mu_sales', 'Sales Made', ['sales']), u('u4', 'mu_om', 'Om Made', ['order_management']),
        u('u5', 'mu_plan', 'Plan Made', ['planning']), u('u6', 'mu_proc', 'Proc Made', ['procurement']), u('u7', 'mu_mgmt', 'Mgmt Made', ['management'])],
    userGroups: [], modules: [], inventory: [], notifications: [], contracts: [], apiKeys: [], ledger: [], supplierPayments: [],
    customers: [{ id: 'cu1', name: 'Made Up Co', walletBalances: {}, walletBalance: 0, logs: [] }, { id: 'cu0', name: 'Internal Stock', walletBalances: {}, walletBalance: 0, logs: [] }],
    suppliers: [{ id: 's1', name: 'Made Up Supplier', priceList: [], logs: [] }],
    orders: [
        // ---- FB3400 alter-line-item-qty ----
        order('A1', W, [line('A1', 0, 10, T, [part('A1P', 'ORDERED', 10, { poNumber: 'SPO-A1', sendPoId: 'SP-A1' })])]),
        order('A2', W, [line('A2', 0, 10, T, [part('A2P', 'NEW', 10, { unitCost: 0 })])]), stock('GA2', 10),
        // a trade line whose first part was awarded before the allocation (not cleared): the first part follows the line
        order('A2W', W, [line('A2W', 0, 5, T, [part('A2WP', 'AWARDED', 5)])]), stock('GA2W', 2),
        order('A3', W, [line('A3', 0, 500, M, [part('A3X', 'PENDING_OFFER', 500, { description: 'Bolt A3' })])]), stock('GA3', 10),
        order('A4', W, [line('A4', 0, 10, M, [part('A4P1', 'PENDING_OFFER', 20, { description: 'Plate A4' }), part('A4P2', 'NEW', 3, { description: 'Screw A4' })]),
            line('A4', 1, 10, T, [part('A4T', 'PENDING_OFFER', 10)])]),
        // odd stored entries (older data): a capped trade line and a manufacturing line
        order('A4O', W, [line('A4O', 0, 3, T, [part('A4OA', 'AWARDED', 3), ['l'], 7, 'note', part(null, 'AWARDED', 3, { description: 'no id' })])]),
        order('A4M', W, [line('A4M', 0, 2, M, [part('A4MA', 'PENDING_OFFER', 2), 'note'])]),
        order('A5', W, [line('A5', 0, 10, T, [part('A5P', 'ORDERED', 10, { poNumber: 'SPO-A5' })])]),
        // older data: a PO amended by PO Extension & Amendment (3 received stay on the PO, 7 back to procurement)
        order('A5X', W, [line('A5X', 0, 10, T, [part('A5E', 'Manufactured', 3, { poNumber: 'SPO-A5X', receivedQty: 3, isExtension: true, supersededOriginalPo: true, supersededPoNumber: 'SPO-A5X', originalPoQuantity: 10 }),
            part('A5L', 'PENDING_OFFER', 7, { unitCost: 0, splitFromExtensionPo: 'SPO-A5X' })])]),
        order('A6', W, [line('A6', 0, 10, T, [part('A6P', 'PENDING_OFFER', 10)])]),
        order('A6M', W, [line('A6M', 0, 10, M, [part('A6MP', 'ORDERED', 20, { poNumber: 'SPO-A6M', description: 'Frame A6M' }), part('A6MF', 'PENDING_OFFER', 5, { description: 'Paint A6M' })])]),
        order('BK1', 'IN_PRODUCTION', [line('BK1', 0, 100, T, [part('BK1P', 'PENDING_OFFER', 100)])], { blanketOrder: true }),
        order('CO1', W, [line('CO1', 0, 5, T, [part('CO1P', 'PENDING_OFFER', 5)])], { blanketContractId: 'BK1' }),
        // ---- FB3405 id-less issued PO parts, client exemption flags ----
        order('B1', W, [line('B1', 0, 2, T, [part(null, 'ORDERED', 2, { poNumber: 'SPO-B1', description: 'Line 0' })])]),
        order('B2', W, [line('B2', 0, 3, T, [part(null, 'ORDERED', 2, { poNumber: 'SPO-B2', description: 'Line 0' })])]),
        order('B2H', W, [line('B2H', 0, 3, T, [part(null, 'ORDERED', 2, { poNumber: 'SPO-B2H', description: 'Line 0' })])]),
        order('B3', W, [line('B3', 0, 3, T, [part(null, 'ORDERED', 2, { poNumber: 'SPO-B3', description: 'Line 0' })])]),
        order('B4', W, [line('B4', 0, 2, T, [part('B4P', 'ORDERED', 2, { poNumber: 'SPO-B4', description: 'Line 0' })])]),
        order('B5', W, [line('B5', 0, 2, T, [part('B5P', 'ORDERED', 2, { poNumber: 'SPO-B5', description: 'Line 0' })])]),
        order('B5S', W, [line('B5S', 0, 2, T, [part('B5SP', 'ORDERED', 2, { poNumber: 'SPO-B5S', description: 'Line 0' })])]),
        order('B5A', W, [line('B5A', 0, 2, T, [part('B5AP', 'ORDERED', 2, { poNumber: 'SPO-B5A', description: 'Line 0' })])]),
        order('B6', W, [line('B6', 0, 10, T, [part('B6E', 'Manufactured', 3, { poNumber: 'SPO-B6', receivedQty: 3, isExtension: true, supersededOriginalPo: true, originalPoQuantity: 10, description: 'Line 0' }),
            part('B6L', 'PENDING_OFFER', 7, { unitCost: 0, splitFromExtensionPo: 'SPO-B6', description: 'Line 0' })])]),
        order('B6N', W, [line('B6N', 0, 3, T, [part('B6NP', 'NEW', 3, { unitCost: 0 })])]), stock('GB6', 10),
        // two id-less PO parts with the same PO number on one older line (place matching)
        order('B8', W, [line('B8', 0, 2, T, [part(null, 'ORDERED', 2, { poNumber: 'SPO-B8', description: 'Line 0' }), part(null, 'ORDERED', 4, { poNumber: 'SPO-B8', description: 'Line 0' })])]),
        // ---- FB3405 steps 8-14 (round 2): a sent copy of a part id never takes the stored exemption fields ----
        order('C1', W, [line('C1', 0, 10, T, [part('C1N', 'NEW', 10, { unitCost: 0 })])]), stock('GC1', 10),
        order('C1M', W, [line('C1M', 0, 500, M, [part('C1MX', 'PENDING_OFFER', 500, { description: 'Bolt C1M' })])]),
        extOrd('C2'), extOrd('C3'), extOrd('C3E'), extOrd('C4'), extOrd('C6'),
        order('C5', W, [line('C5', 0, 5, T, [part('C5Q', 'PENDING_OFFER', 5)]),
            line('C5', 1, 10, T, [part('C5X', 'Manufactured', 3, { poNumber: 'SPO-C5', receivedQty: 3, isExtension: true, supersededOriginalPo: true, originalPoQuantity: 10 }),
                part(null, 'PENDING_OFFER', 7, { unitCost: 0, splitFromExtensionPo: 'SPO-C5', description: 'Leftover C5' })])]),
        order('C6N', W, [line('C6N', 0, 10, T, [part('C6NP', 'NEW', 10, { unitCost: 0 })])]), stock('GC6', 10),
        order('C8', W, [line('C8', 0, 10, T, [part('C8P', 'PENDING_OFFER', 10)])]),
    ],
});
const main = () => {
    const db = seedDb();
    fs.writeFileSync(livePath, JSON.stringify(db, null, 1));
    if (sbPath) fs.writeFileSync(sbPath, JSON.stringify(db, null, 1));
};
if (process.argv[1] && process.argv[1].endsWith('seed.mjs')) main();
