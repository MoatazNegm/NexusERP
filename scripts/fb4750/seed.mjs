// FB4750 (critical batch C2 on fix-crit1: ERP-HARDDEL-UNDELIVERED-PAY, ERP-ORDER-CREATE-NOGATE) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up): one per role (adm1 admin, mgr1 management, fin1 finance, sales1 sales, om1 order_management, fac1 factory, wh1 warehouse,
// inv1 inventory, shp1 shipment, crm1 crm, gov1 Gov.EInvoice, pln1 planning, proc1 procurement, src1 sourcing, sup1 suppliers), norole (no
// role), salfac (sales + factory), clerk1 (role 'clerk', mapped to the Order Management menu in Settings > roleMappings).
// Section A (admin hard delete, supplier Alpha Parts): parts are bought on POs at 100 + 14% tax.
//   ORD-H1 part h1 PO-H1-1 ORDERED 2 x 100, nothing received, paid 228 (sp_h1).
//   ORD-H2 part h2 PO-H2-1 ORDERED 1 x 100 and ORD-H3 part h3 PO-H3-1 ORDERED 1 x 100, one payment sp_h23 228 = 114 + 114.
//   ORD-H4 part h4 PO-H4-1 ORDERED 1 x 100, payment sp_h4 164 = 114 on h4 + 50 already in the supplier general wallet.
//   ORD-H5 part h5a PO-H5A-1 RECEIVED 1 (stock inH5 1 / 1) and part h5b PO-H5B-1 ORDERED, payment sp_h5 228 = 114 + 114.
//   ORD-H6 REJECTED, kept delivered part h6 PO-H6-1 (1 received), paid 114 (sp_h6).
//   ORD-H7 part h7 PO-H7-1 ORDERED, unpaid.
//   ORD-H8 and ORD-H9 same shape as ORD-H1 (PO-H8-1 / PO-H9-1), paid 228 each (sp_h8, sp_h9): one is cancelled, one hard deleted.
// Section B (order create): customer Bravo Co; blanket contract ORD-BR1 (Bravo Co, LOGGED, 100 x 10).
import fs from 'node:fs';
const [, , dbPath] = process.argv;
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false });
const SUP = { supa: 'Alpha Parts', supb: 'Beta Metals' };
const S = (id) => ({ supplierId: id, supplierName: SUP[id] });
const part = (id, desc, qty, cost, o = {}) => ({ id, description: desc, componentNumber: 'CMP-' + id, quantity: qty, unit: 'pcs', unitCost: cost, taxPercent: 14, ...o });
const line = (id, desc, qty, price, comps, o = {}) => ({ id, orderNumber: '1', description: desc, quantity: qty, unit: 'pcs', pricePerUnit: price, taxPercent: 14, productionType: 'MANUFACTURING', manufacturedQty: 0, components: comps, ...o });
const order = (id, po, cust, status, items, o = {}) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'REF-' + po, customerName: cust, orderDate: '2026-12-05T09:00:00.000Z', status, items, payments: [], logs: [], ...o });
const inv = (id, sku, desc, qty, reserved, cost, o = {}) => ({ id, sku, description: desc, unit: 'pcs', quantityInStock: qty, quantityReserved: reserved, lastCost: cost, logs: [], ...o });
const ordered = (po, o = {}) => ({ source: 'PROCUREMENT', poNumber: po, status: 'ORDERED', receivedQty: 0, procurementStartedAt: '2026-12-01T09:00:00.000Z', ...S('supa'), ...o });
const rec = (po, invId, qty, o = {}) => ({ source: 'PROCUREMENT', poNumber: po, status: 'RECEIVED', receivedQty: qty, inventoryItemId: invId, stockBooked: qty, procurementStartedAt: '2026-12-01T09:00:00.000Z', ...S('supa'), ...o });
const al = (oid, po, cid, poNum, amount) => ({ orderId: oid, orderNumber: po, componentId: cid, poNumber: poNum, amount });
const spay = (id, amount, allocations, adv = 0) => ({ id, supplierId: 'supa', supplierName: SUP.supa, amount, date: '2026-12-06T10:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', unallocatedAdvance: adv, allocations });
const ROLES = [['adm1', 'admin'], ['mgr1', 'management'], ['fin1', 'finance'], ['sales1', 'sales'], ['om1', 'order_management'], ['fac1', 'factory'],
  ['wh1', 'warehouse'], ['inv1', 'inventory'], ['shp1', 'shipment'], ['crm1', 'crm'], ['gov1', 'Gov.EInvoice'], ['pln1', 'planning'],
  ['proc1', 'procurement'], ['src1', 'sourcing'], ['sup1', 'suppliers']];
const users = ROLES.map(([n, r], i) => u('u' + (i + 1), n, [r]));
users.push(u('u90', 'norole', []), u('u91', 'salfac', ['sales', 'factory']), u('u92', 'clerk1', ['clerk']));
const hOrder = (n, items, o) => order('oh' + n, 'ORD-H' + n, 'Echo Co', 'MANUFACTURING', [line('ih' + n, 'line H' + n, 1, 2000, items)], o);
const db = {
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Factory', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false,
    emailConfig: { smtpServer: '', smtpPort: 0 },
    roleMappings: { dashboard: ['management'], orders: ['order_management', 'clerk'], technicalReview: ['planning'], finance: ['finance'], procurement: ['procurement'],
      factory: ['factory'], inventory: ['inventory'], shipment: ['shipment'], crm: ['crm'], suppliers: ['procurement', 'suppliers'], reporting: ['management'], govEInvoice: ['Gov.EInvoice'] } }],
  users, userGroups: [], modules: [], notifications: [], contracts: [], apiKeys: [],
  inventory: [inv('inH5', 'SKU-H5', 'bought bracket H5A', 1, 1, 100), inv('inH6', 'SKU-H6', 'bought bracket H6', 1, 0, 100)],
  supplierPayments: [
    spay('sp_h1', 228, [al('oh1', 'ORD-H1', 'h1', 'PO-H1-1', 228)]),
    spay('sp_h23', 228, [al('oh2', 'ORD-H2', 'h2', 'PO-H2-1', 114), al('oh3', 'ORD-H3', 'h3', 'PO-H3-1', 114)]),
    spay('sp_h4', 164, [al('oh4', 'ORD-H4', 'h4', 'PO-H4-1', 114)], 50),
    spay('sp_h5', 228, [al('oh5', 'ORD-H5', 'h5a', 'PO-H5A-1', 114), al('oh5', 'ORD-H5', 'h5b', 'PO-H5B-1', 114)]),
    spay('sp_h6', 114, [al('oh6', 'ORD-H6', 'h6', 'PO-H6-1', 114)]),
    spay('sp_h8', 228, [al('oh8', 'ORD-H8', 'h8', 'PO-H8-1', 228)]),
    spay('sp_h9', 228, [al('oh9', 'ORD-H9', 'h9', 'PO-H9-1', 228)]),
  ],
  ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', nameAr: 'الخزينة الرئيسية', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }],
  customers: ['Echo Co', 'Bravo Co'].map((name, i) => ({ id: 'cu' + (i + 1), name, walletBalances: {}, walletBalance: 0, logs: [] })),
  suppliers: Object.entries(SUP).map(([id, name]) => ({ id, name, priceList: [], logs: [] })),
  orders: [
    hOrder(1, [part('h1', 'bought bracket H1', 2, 100, ordered('PO-H1-1'))]),
    hOrder(2, [part('h2', 'bought bracket H2', 1, 100, ordered('PO-H2-1'))]),
    hOrder(3, [part('h3', 'bought bracket H3', 1, 100, ordered('PO-H3-1'))]),
    hOrder(4, [part('h4', 'bought bracket H4', 1, 100, ordered('PO-H4-1'))]),
    hOrder(5, [part('h5a', 'bought bracket H5A', 1, 100, rec('PO-H5A-1', 'inH5', 1)), part('h5b', 'bought bracket H5B', 1, 100, ordered('PO-H5B-1'))]),
    order('oh6', 'ORD-H6', 'Echo Co', 'REJECTED', [line('ih6', 'line H6', 1, 900, [part('h6', 'bought bracket H6', 1, 100, { ...rec('PO-H6-1', 'inH6', 1), keptOnOrderCancel: true })])]),
    hOrder(7, [part('h7', 'bought bracket H7', 1, 100, ordered('PO-H7-1'))]),
    hOrder(8, [part('h8', 'bought bracket H8', 2, 100, ordered('PO-H8-1'))]),
    hOrder(9, [part('h9', 'bought bracket H9', 2, 100, ordered('PO-H9-1'))]),
    order('obr1', 'ORD-BR1', 'Bravo Co', 'LOGGED', [line('lbr1', 'blanket line', 100, 10, [], { productionType: 'TRADING' })], { blanketOrder: true }),
  ],
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
