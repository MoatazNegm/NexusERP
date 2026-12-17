// FB4900 (R49 ERP-DELIVERY-OVERRIDE) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up): adm1 admin, inv1 inventory (the keeper), fin1 finance, mgr1 management, sales1 sales, om1 order_management, crm1 crm.
// Customers: c1 'Alpha Trading', c2 'Beta Co'. Supplier s1 'Sup Y'. Trading orders whose supplier part is ORDERED (WAITING_SUPPLIERS)
// unless noted; the checks receive them themselves with the normal receipt (receive-component) where they need goods at the hub.
import fs from 'node:fs';
const [, , dbPath] = process.argv;
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false });
const part = (id, qty, o = {}) => ({ id, description: 'part ' + id, componentNumber: 'CMP-' + id, quantity: qty, unit: 'pcs', unitCost: 60, taxPercent: 14,
  source: 'PROCUREMENT', status: 'ORDERED', poNumber: 'SPO-' + id, supplierId: 's1', supplierName: 'Sup Y', procurementStartedAt: '2026-12-02T09:00:00.000Z', ...o });
const line = (id, desc, qty, comps, o = {}) => ({ id, orderNumber: 'SKU-' + id, description: desc, quantity: qty, unit: 'pcs', pricePerUnit: 100, taxPercent: 14,
  productionType: 'TRADING', components: comps, ...o });
const order = (id, po, cust, status, items, o = {}) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'CPO-' + po, customerName: cust,
  orderDate: '2026-12-05T09:00:00.000Z', status, items, payments: [], logs: [], currency: 'L.E.', conversionRate: 1, ...o });
const ROLES = [['adm1', 'admin'], ['inv1', 'inventory'], ['fin1', 'finance'], ['mgr1', 'management'], ['sales1', 'sales'], ['om1', 'order_management'], ['crm1', 'crm']];
const users = ROLES.map(([n, r], i) => u('u' + (i + 1), n, [r]));
const cust = (id, name) => ({ id, name, email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] });
const trade = (k, cust1 = 'Alpha Trading', q = 10) => order('o' + k, 'ORD-' + k.toUpperCase(), cust1, 'WAITING_SUPPLIERS', [line('i' + k, 'widget ' + k, q, [part('p' + k, q)])]);
const db = {
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', companyAddress: '1 Made Up Street', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false,
    emailConfig: { smtpServer: '', smtpPort: 0 },
    roleMappings: { dashboard: ['management'], orders: ['order_management'], technicalReview: ['planning'], finance: ['finance'], procurement: ['procurement'], crm: ['crm'], reporting: ['management'], inventory: ['inventory'] } }],
  users, userGroups: [], modules: [], notifications: [], contracts: [], apiKeys: [], inventory: [], supplierPayments: [], ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', kind: 'bank', active: true }],
  customers: [cust('c1', 'Alpha Trading'), cust('c2', 'Beta Co')],
  suppliers: [{ id: 's1', name: 'Sup Y', priceList: [], logs: [] }],
  orders: [
    trade('a1'), trade('a2'), trade('a3'),
    trade('b1'), trade('b4'), trade('b5'),
    // older data: line of 3 with 5 at the hub (the order needs only 3)
    order('ob2', 'ORD-B2', 'Alpha Trading', 'IN_PRODUCT_HUB', [line('ib2', 'widget b2', 3, [part('pb2', 5, { status: 'Manufactured', receivedQty: 5 })], { hubReceivedQty: 5 })]),
    order('ob3', 'ORD-B3', 'Alpha Trading', 'IN_HOLD', [line('ib3', 'widget b3', 2, [part('pb3', 2, { status: 'Manufactured', receivedQty: 2 })], { hubReceivedQty: 2 })]),
    trade('c1'), trade('c2', 'Beta Co', 6),
    order('od2', 'ORD-D2', 'Alpha Trading', 'WAITING_SUPPLIERS', [line('id2', 'widget d2', 5, [part('pd2', 8)])]),
    // older data: 2 delivered but none shipped (the delivery step of the combined action must refuse after the receipt step passed)
    order('od3', 'ORD-D3', 'Alpha Trading', 'WAITING_SUPPLIERS', [line('id3', 'widget d3', 5, [part('pd3', 5)], { deliveredQty: 2 })]),
    order('od4', 'ORD-D4', 'Alpha Trading', 'WAITING_SUPPLIERS', [line('id4', 'kit d4', 4, [part('pd4a', 4), part('pd4b', 4)])]),
    order('od5', 'ORD-D5', 'Alpha Trading', 'WAITING_SUPPLIERS', [line('id5', 'machine d5', 2, [part('pd5', 2)], { productionType: 'MANUFACTURING', manufacturedQty: 0 })]),
    trade('d6'),
    trade('e1'), trade('e2'),
    trade('f1'), trade('f2'),
    trade('g1'), trade('g2'),
    // twins: the same order delivered by the keeper path (h1) and by the normal finance path (h2); h3 / h4 for the combined action twin
    trade('h1', 'Beta Co', 4), trade('h2', 'Beta Co', 4), trade('h3', 'Beta Co', 3), trade('h4', 'Beta Co', 3),
  ],
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
