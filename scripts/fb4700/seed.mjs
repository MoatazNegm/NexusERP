// FB4700 (critical batch C1 on v1.0001348: ERP-CONSUME-NO-ROLEGATE, ERP-1339-O4, ERP-T73-ROUNDING, ERP-1334-NONCRIT (a),
// ERP-1340-R2-NOTES N3) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up): one per role (adm1 admin, mgr1 management, fin1 finance, sales1 sales, om1 order_management, fac1 factory, wh1 warehouse,
// inv1 inventory, shp1 shipment, crm1 crm, gov1 Gov.EInvoice, pln1 planning, proc1 procurement, src1 sourcing, sup1 suppliers), norole (no
// role), salfac (sales + factory), clerk1 (role 'clerk', mapped to the Order Management menu in Settings > roleMappings).
// Section A (factory gate): ORD-A1 MANUFACTURING, line ia1 2 x 1,000, part fa1 own stock 4 of inA (10 on hand / 4 reserved);
//   ORD-A2 WAITING_FACTORY (start-production), ORD-A3 MANUFACTURING line ia3 2 x 500 no parts (register / finish).
// Section B (order line gate): ORD-B1 FULFILLED line ib1 2 x 100 at 14%; ORD-B2 LOGGED line ib2 1 x 50.
// Section C (blanket close): six contracts R1..R6, each with its own customer (wallet 0) and call-offs (DELIVERED):
//   R1: one call-off, two lines 1 x 1.004 at 14% (AR 2.29), paid 2.29      R2: one call-off 5 x 2.449 at 14% (AR 13.96), paid 13.96
//   R3: two call-offs, each 1 x 1.004 (AR 1.14 each), paid 1.14 each      R4: one call-off two lines 1 x 1.004, paid 3.00 (real overpayment 0.71)
//   R5: USD contract and call-off at rate 50, two lines 1 x 1.004 USD, paid 2.29 USD   R6: one call-off two lines 1 x 1.004, paid 2.00 (underpayment 0.29)
// Section D (released PO lot raised again): ORD-D1..D5 MANUFACTURING, line iDn 2 x 3,000, part dn bought on PO-Dn-1 (Alpha Parts),
//   RECEIVED 4 x 250 at 14% (stock row inDn 4 on hand / 4 reserved).
// Section E (admin hard delete): ORD-E1 delivered part e1 (PO-E1-1, 2 x 100, received, stock inE1 2 / 2) paid 228 (sp_e1);
//   ORD-E2 same shape unpaid (stock inE2 2 / 2); ORD-E3 REJECTED with a kept delivered PO part e3 (PO-E3-1, 1 x 100 received) paid 114;
//   ORD-E4 delivered part e4 (PO-E4-1, 1 x 100) paid 50 by sp_e45, which also pays 64 to ORD-E5 part e5 (PO-E5-1, delivered).
import fs from 'node:fs';
const [, , dbPath] = process.argv;
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false });
const SUP = { supa: 'Alpha Parts', supb: 'Beta Metals' };
const S = (id) => ({ supplierId: id, supplierName: SUP[id] });
const part = (id, desc, qty, cost, o = {}) => ({ id, description: desc, componentNumber: 'CMP-' + id, quantity: qty, unit: 'pcs', unitCost: cost, taxPercent: 14, ...o });
const line = (id, desc, qty, price, comps, o = {}) => ({ id, orderNumber: '1', description: desc, quantity: qty, unit: 'pcs', pricePerUnit: price, taxPercent: 14, productionType: 'MANUFACTURING', manufacturedQty: 0, components: comps, ...o });
const order = (id, po, cust, status, items, o = {}) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'REF-' + po, customerName: cust, orderDate: '2026-12-05T09:00:00.000Z', status, items, payments: [], logs: [], ...o });
const inv = (id, sku, desc, qty, reserved, cost, o = {}) => ({ id, sku, description: desc, unit: 'pcs', quantityInStock: qty, quantityReserved: reserved, lastCost: cost, logs: [], ...o });
const rec = (po, invId, qty, o = {}) => ({ source: 'PROCUREMENT', poNumber: po, status: 'RECEIVED', receivedQty: qty, inventoryItemId: invId, stockBooked: qty, procurementStartedAt: '2026-12-01T09:00:00.000Z', ...o });
const pay = (id, amount, o = {}) => ({ id, amount, date: '2026-12-06T10:00:00.000Z', method: 'Bank Transfer', moneyAccount: 'ma_bank', ...o });
const ROLES = [['adm1', 'admin'], ['mgr1', 'management'], ['fin1', 'finance'], ['sales1', 'sales'], ['om1', 'order_management'], ['fac1', 'factory'],
  ['wh1', 'warehouse'], ['inv1', 'inventory'], ['shp1', 'shipment'], ['crm1', 'crm'], ['gov1', 'Gov.EInvoice'], ['pln1', 'planning'],
  ['proc1', 'procurement'], ['src1', 'sourcing'], ['sup1', 'suppliers']];
const users = ROLES.map(([n, r], i) => u('u' + (i + 1), n, [r]));
users.push(u('u90', 'norole', []), u('u91', 'salfac', ['sales', 'factory']), u('u92', 'clerk1', ['clerk']));
const custs = ['Alpha Co', 'Beta Ltd', 'Cust R1', 'Cust R2', 'Cust R3', 'Cust R4', 'Cust R5', 'Cust R6', 'Delta Co', 'Echo Co'];
const L2 = (p) => [line(p + 'a', 'line a', 1, 1.004, [], { productionType: 'TRADING' }), line(p + 'b', 'line b', 1, 1.004, [], { productionType: 'TRADING' })];
const root = (id, po, cust, o = {}) => order(id, po, cust, 'DELIVERED', [line('l' + id, 'blanket line', 100, 1.004, [], { productionType: 'TRADING' })], { blanketOrder: true, ...o });
const call = (id, po, cust, rootPo, items, paid, o = {}) => order(id, po, cust, 'DELIVERED', items, { blanketContractId: rootPo, payments: paid === null ? [] : [pay('p_' + id, paid)], ...o });
const dOrder = (n) => order('od' + n, 'ORD-D' + n, 'Delta Co', 'MANUFACTURING', [line('iD' + n, 'line D' + n, 2, 3000, [
  part('d' + n, 'bought plate D' + n, 4, 250, { ...rec('PO-D' + n + '-1', 'inD' + n, 4), ...S('supa') })])]);
const db = {
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Factory', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false,
    emailConfig: { smtpServer: '', smtpPort: 0 },
    roleMappings: { dashboard: ['management'], orders: ['order_management', 'clerk'], technicalReview: ['planning'], finance: ['finance'], procurement: ['procurement'],
      factory: ['factory'], inventory: ['inventory'], shipment: ['shipment'], crm: ['crm'], suppliers: ['procurement', 'suppliers'], reporting: ['management'], govEInvoice: ['Gov.EInvoice'] } }],
  users, userGroups: [], modules: [], notifications: [], contracts: [], apiKeys: [],
  inventory: [
    inv('inA', 'SKU-A', 'stock bolt', 10, 4, 20),
    ...[1, 2, 3, 4, 5].map(n => inv('inD' + n, 'SKU-D' + n, 'bought plate D' + n, 4, 4, 250, { poNumber: 'PO-D' + n + '-1', orderRef: 'ORD-D' + n })),
    inv('inE1', 'SKU-E1', 'bought bracket E1', 2, 2, 100), inv('inE2', 'SKU-E2', 'bought bracket E2', 2, 2, 100),
    inv('inE3', 'SKU-E3', 'bought bracket E3', 1, 0, 100), inv('inE4', 'SKU-E4', 'bought bracket E4', 1, 1, 100), inv('inE5', 'SKU-E5', 'bought bracket E5', 1, 1, 100),
  ],
  supplierPayments: [
    { id: 'sp_e1', supplierId: 'supa', supplierName: SUP.supa, amount: 228, date: '2026-12-06T10:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', unallocatedAdvance: 0,
      allocations: [{ orderId: 'oe1', orderNumber: 'ORD-E1', componentId: 'e1', poNumber: 'PO-E1-1', amount: 228 }] },
    { id: 'sp_e3', supplierId: 'supa', supplierName: SUP.supa, amount: 114, date: '2026-12-06T10:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', unallocatedAdvance: 0,
      allocations: [{ orderId: 'oe3', orderNumber: 'ORD-E3', componentId: 'e3', poNumber: 'PO-E3-1', amount: 114 }] },
    { id: 'sp_e45', supplierId: 'supa', supplierName: SUP.supa, amount: 114, date: '2026-12-06T10:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', unallocatedAdvance: 0,
      allocations: [{ orderId: 'oe4', orderNumber: 'ORD-E4', componentId: 'e4', poNumber: 'PO-E4-1', amount: 50 }, { orderId: 'oe5', orderNumber: 'ORD-E5', componentId: 'e5', poNumber: 'PO-E5-1', amount: 64 }] },
  ],
  ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', nameAr: 'الخزينة الرئيسية', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }],
  customers: custs.map((name, i) => ({ id: 'cu' + (i + 1), name, walletBalances: {}, walletBalance: 0, logs: [] })),
  suppliers: Object.entries(SUP).map(([id, name]) => ({ id, name, priceList: [], logs: [] })),
  orders: [
    order('oa1', 'ORD-A1', 'Alpha Co', 'MANUFACTURING', [line('ia1', 'line A1', 2, 1000, [part('fa1', 'Bolt MU', 4, 20, { source: 'STOCK', inventoryItemId: 'inA', status: 'RESERVED' })])]),
    order('oa2', 'ORD-A2', 'Alpha Co', 'WAITING_FACTORY', [line('ia2', 'line A2', 1, 800, [])]),
    order('oa3', 'ORD-A3', 'Alpha Co', 'MANUFACTURING', [line('ia3', 'line A3', 2, 500, [])]),
    order('ob1', 'ORD-B1', 'Beta Ltd', 'FULFILLED', [line('ib1', 'line B1', 2, 100, [], { productionType: 'TRADING' })]),
    order('ob2', 'ORD-B2', 'Beta Ltd', 'LOGGED', [line('ib2', 'line B2', 1, 50, [], { productionType: 'TRADING' })]),
    root('or1', 'ORD-R1', 'Cust R1'), call('oc1', 'ORD-C1', 'Cust R1', 'ORD-R1', L2('c1'), 2.29),
    root('or2', 'ORD-R2', 'Cust R2'), call('oc2', 'ORD-C2', 'Cust R2', 'ORD-R2', [line('c2a', 'line a', 5, 2.449, [], { productionType: 'TRADING' })], 13.96),
    root('or3', 'ORD-R3', 'Cust R3'), call('oc3a', 'ORD-C3A', 'Cust R3', 'ORD-R3', [line('c3a', 'line a', 1, 1.004, [], { productionType: 'TRADING' })], 1.14),
    call('oc3b', 'ORD-C3B', 'Cust R3', 'ORD-R3', [line('c3b', 'line b', 1, 1.004, [], { productionType: 'TRADING' })], 1.14),
    root('or4', 'ORD-R4', 'Cust R4'), call('oc4', 'ORD-C4', 'Cust R4', 'ORD-R4', L2('c4'), 3.00),
    root('or5', 'ORD-R5', 'Cust R5', { currency: 'USD', conversionRate: 50 }), call('oc5', 'ORD-C5', 'Cust R5', 'ORD-R5', L2('c5'), 2.29, { currency: 'USD', conversionRate: 50 }),
    root('or6', 'ORD-R6', 'Cust R6'), call('oc6', 'ORD-C6', 'Cust R6', 'ORD-R6', L2('c6'), 2.00),
    ...[1, 2, 3, 4, 5].map(dOrder),
    order('oe1', 'ORD-E1', 'Echo Co', 'MANUFACTURING', [line('ie1', 'line E1', 1, 2000, [part('e1', 'bought bracket E1', 2, 100, { ...rec('PO-E1-1', 'inE1', 2), ...S('supa') })])]),
    order('oe2', 'ORD-E2', 'Echo Co', 'MANUFACTURING', [line('ie2', 'line E2', 1, 2000, [part('e2', 'bought bracket E2', 2, 100, { ...rec('PO-E2-1', 'inE2', 2), ...S('supa') })])]),
    order('oe3', 'ORD-E3', 'Echo Co', 'REJECTED', [line('ie3', 'line E3', 1, 900, [part('e3', 'bought bracket E3', 1, 100, { ...rec('PO-E3-1', 'inE3', 1), keptOnOrderCancel: true, ...S('supa') })])]),
    order('oe4', 'ORD-E4', 'Echo Co', 'MANUFACTURING', [line('ie4', 'line E4', 1, 900, [part('e4', 'bought bracket E4', 1, 100, { ...rec('PO-E4-1', 'inE4', 1), ...S('supa') })])]),
    order('oe5', 'ORD-E5', 'Echo Co', 'MANUFACTURING', [line('ie5', 'line E5', 1, 900, [part('e5', 'bought bracket E5', 1, 100, { ...rec('PO-E5-1', 'inE5', 1), ...S('supa') })])]),
  ],
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
