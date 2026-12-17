// FB5300 (critical C8: ERP-RECV-STOCK-DELETE, judge J-N9) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up, made-up password hashes 'FB5300made-<name>'): adm1 admin, inv1 inventory, wh1 warehouse, src1 sourcing, log1 logistics,
// mgr1 management, sales1 sales, fin1 finance, om1 order_management. Settings with mail off and an empty mail server, Turso off.
// Warehouse rows: inv_A Widget A 100 / 30 reserved; inv_B Gadget B 40 (orderRef ORD-T1, as an earlier warehouse receipt of ORD-T1 stamps
// it); inv_C Thing C 7; inv_D Bolt D 20 (orderRef ORD-T6); inv_P Gear P 2; inv_M Plate M 1; inv_F Nut F 0.
import fs from 'node:fs';
import crypto from 'node:crypto';
const [, , dbPath] = process.argv;
const now = '2026-12-18T10:00:00.000Z';
const pw = (n) => crypto.createHash('sha256').update('FB5300made-' + n).digest('hex');
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false, liveAccess: true, password: pw(username) });
const ROLES = [['adm1', ['admin']], ['inv1', ['inventory']], ['wh1', ['warehouse']], ['src1', ['sourcing']], ['log1', ['logistics']], ['mgr1', ['management']],
  ['sales1', ['sales']], ['fin1', ['finance']], ['om1', ['order_management']]];
const users = ROLES.map(([n, r], i) => u('u' + (i + 1), n, r));
const settings = { id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false,
  emailConfig: { smtpServer: '', smtpPort: 0, username: '', senderName: '', senderEmail: '', useSsl: false }, minimumMarginPct: 5, inventoryDeliveryOverrideEnabled: true,
  storageBackend: 'local', useTurso: false,
  roleMappings: { dashboard: ['management'], orders: ['order_management'], technicalReview: ['planning'], finance: ['finance'], crm: ['crm'], inventory: ['inventory'], procurement: ['procurement'], reporting: ['management'] } };
const row = (id, sku, description, q, r, cost, extra = {}) => ({ id, sku, description, quantityInStock: q, quantityReserved: r, unit: 'pcs', lastCost: cost, category: 'Mechanical', minStockLevel: 0, lastUpdated: now, ...extra });
const inventory = [
  row('inv_A', 'W-A', 'Widget A', 100, 30, 50),
  row('inv_B', 'G-B', 'Gadget B', 40, 0, 20, { orderRef: 'ORD-T1', poNumber: 'PO-T0' }),
  row('inv_C', 'T-C', 'Thing C', 7, 0, 9),
  row('inv_D', 'B-D', 'Bolt D', 20, 0, 3, { orderRef: 'ORD-T6', poNumber: 'PO-T0' }),
  row('inv_P', 'P-G', 'Gear P', 2, 0, 12),
  row('inv_M', 'M-P', 'Plate M', 1, 0, 30),
  row('inv_F', 'N-F', 'Nut F', 0, 0, 1),
];
const part = (id, description, componentNumber, quantity, source, status, extra = {}) => ({ id, componentNumber, description, quantity, unit: 'pcs', unitCost: 10, taxPercent: 14, ...(source === null ? {} : { source }), status, statusUpdatedAt: now, ...extra });
const po = (n) => ({ poNumber: n, sendPoId: 'sp_' + n, supplierId: 's1', supplierName: 'Sup Y', procurementStartedAt: now });
const line = (id, description, quantity, productionType, components) => ({ id, description, quantity, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType, isAccepted: true, components });
const order = (id, num, items, extra = {}) => ({ id, internalOrderNumber: num, customerName: 'Alpha Trading', customerReferenceNumber: 'REF-' + num, status: 'WAITING_SUPPLIERS', orderDate: now, logs: [], items, ...extra });
const orders = [
  // ORD-T1 / ORD-T2: STOCK parts of TRADING lines on the same row inv_A (5 and 25 reserved of the 30)
  order('o1', 'ORD-T1', [line('it1', 'Widget A resale', 5, 'TRADING', [part('cs1', 'Widget A', 'W-A', 5, 'STOCK', 'RESERVED', { inventoryItemId: 'inv_A' })])]),
  order('o2', 'ORD-T2', [line('it2', 'Widget A resale', 25, 'TRADING', [part('cs2', 'Widget A', 'W-A', 25, 'STOCK', 'RESERVED', { inventoryItemId: 'inv_A' })])]),
  // ORD-T3: procurement trading part on a PO (Gear P, 10 ordered), the normal receipt
  order('o3', 'ORD-T3', [line('it3', 'Gear P resale', 10, 'TRADING', [part('cp3', 'Gear P', 'P-G', 10, 'PROCUREMENT', 'ORDERED', po('PO-T3'))])]),
  // ORD-T4: mixed line: 5 from stock (inv_C) + 5 bought on PO-T4 (same item Thing C)
  order('o4', 'ORD-T4', [line('it4', 'Thing C resale', 10, 'TRADING', [part('cs4', 'Thing C', 'T-C', 5, 'STOCK', 'RESERVED', { inventoryItemId: 'inv_C' }), part('cp4', 'Thing C', 'T-C', 5, 'PROCUREMENT', 'ORDERED', po('PO-T4'))])]),
  // ORD-T5: manufacturing line: a STOCK part (inv_C 2), a procured plate on PO-T5, a part already consumed from stock
  order('o5', 'ORD-T5', [line('it5', 'Machine M', 1, 'MANUFACTURING', [part('cm5', 'Thing C', 'T-C', 2, 'STOCK', 'RESERVED', { inventoryItemId: 'inv_C' }), part('cp5', 'Plate M', 'M-P', 4, 'PROCUREMENT', 'ORDERED', po('PO-T5')), part('cc5', 'Thing C', 'T-C', 1, 'CONSUMED', 'RESERVED', { inventoryItemId: 'inv_C' })])]),
  // ORD-T6: older trading parts: no source (ORDERED, linked to inv_B / RESERVED linked to inv_D), COMPANY_COST source ORDERED
  order('o6', 'ORD-T6', [line('it6', 'Gadget B resale', 3, 'TRADING', [part('cn6', 'Gadget B', 'G-B', 3, null, 'ORDERED', { inventoryItemId: 'inv_B', poNumber: 'PO-T6' })]),
    line('it6b', 'Bolt D resale', 2, 'TRADING', [part('cr6', 'Bolt D', 'B-D', 2, null, 'RESERVED', { inventoryItemId: 'inv_D' })]),
    line('it6c', 'Gear P resale', 2, 'TRADING', [part('cq6', 'Gear P', 'P-G', 2, 'COMPANY_COST', 'ORDERED', { inventoryItemId: 'inv_P', poNumber: 'PO-T6' })]),
    line('it6d', 'Plate M legacy', 1, 'MANUFACTURING', [part('cl6', 'Plate M', 'M-P', 1, null, 'ORDERED', { poNumber: 'PO-T6' })])]),
  // ORD-T7: internal stock order, Bolt D 6 on PO-T7
  order('o7', 'ORD-T7', [line('it7', 'Bolt D for stock', 6, 'TRADING', [part('cp7', 'Bolt D', 'B-D', 6, 'PROCUREMENT', 'ORDERED', po('PO-T7'))])], { customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-T7' }),
  // ORD-T8: a part of a customer trading line bought for stock (ORDERED_FOR_STOCK), Nut F 6
  order('o8', 'ORD-T8', [line('it8', 'Nut F resale', 6, 'TRADING', [part('cf8', 'Nut F', 'N-F', 6, 'PROCUREMENT', 'ORDERED_FOR_STOCK', { ...po('PO-T8'), forStock: true })])]),
  // ORD-T9: outsourcing service received per month
  order('o9', 'ORD-T9', [line('it9', 'Operator months', 3, 'OUTSOURCING', [part('sv9', 'Operator month', 'OP-M', 3, 'PROCUREMENT', 'RUNNING_OUTSOURCING_CONTRACT', { unitCost: 1000, unit: 'month', contractNumber: 'CT-T9' })])], { status: 'RUNNING_OUTSOURCING_CONTRACT' }),
  // ORD-T10: procurement trading part not ordered yet (PENDING_OFFER)
  order('o10', 'ORD-T10', [line('it10', 'Gear P resale', 4, 'TRADING', [part('cp10', 'Gear P', 'P-G', 4, 'PROCUREMENT', 'PENDING_OFFER')])]),
  // ORD-T11: older data: a STOCK part already in ORDERED (linked to inv_B) and a STOCK part marked for stock (ORDERED_FOR_STOCK, inv_C)
  order('o11', 'ORD-T11', [line('it11', 'Gadget B resale', 4, 'TRADING', [part('cso11', 'Gadget B', 'G-B', 4, 'STOCK', 'ORDERED', { inventoryItemId: 'inv_B' })]),
    line('it11b', 'Thing C resale', 3, 'TRADING', [part('csf11', 'Thing C', 'T-C', 3, 'STOCK', 'ORDERED_FOR_STOCK', { inventoryItemId: 'inv_C', forStock: true })])]),
];
const db = {
  settings: [settings], users, userGroups: [], modules: [{ id: 'system_modules', orderManagement: true, procurement: true, crm: true, inventory: true, technicalReview: true, suppliers: true, shipping: false, reception: true, finance: true, factory: true, govEInvoice: true }], notifications: [], contracts: [], apiKeys: [], inventory, supplierPayments: [], ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', kind: 'bank', active: true }],
  customers: [{ id: 'c1', name: 'Alpha Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: [{ id: 's1', name: 'Sup Y', priceList: [], logs: [] }],
  orders,
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
console.log('seeded', users.length, 'made-up users,', inventory.length, 'warehouse rows,', orders.length, 'orders');
