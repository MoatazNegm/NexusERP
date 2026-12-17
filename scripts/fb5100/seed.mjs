// FB5100 (R50 inventory opening balance + opening tab switches) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up): adm1 admin, inv1 inventory (the keeper), mgr1 management, fin1 finance, sales1 sales, crm1 crm, wh1 warehouse
// (not an inventory screen role here), plan1 planning (Technical Review), grp1 (no own role, group 'Store team' with role inventory),
// grpadm (no own role, group 'Admins' with role admin).
// Inventory: EX-100 'existing bolt' 5 on hand at cost 10 (no price), EX-200 'existing nut' 0 on hand cost 0, EX-300 'reserved washer'
// 4 on hand 2 reserved. Orders: om1 / om2 manufacturing lines in TECHNICAL_REVIEW (customer Alpha Trading) for stock takes.
import fs from 'node:fs';
const [, , dbPath] = process.argv;
const u = (id, username, roles, groupIds = []) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds, sandboxAccess: false });
const users = [
  u('u1', 'adm1', ['admin']), u('u2', 'inv1', ['inventory']), u('u3', 'mgr1', ['management']), u('u4', 'fin1', ['finance']),
  u('u5', 'sales1', ['sales']), u('u6', 'crm1', ['crm']), u('u7', 'wh1', ['warehouse']), u('u8', 'plan1', ['planning']),
  u('u9', 'grp1', [], ['g_store']), u('u10', 'grpadm', [], ['g_adm']),
];
const line = (id, desc, qty) => ({ id, orderNumber: 'SKU-' + id, description: desc, quantity: qty, unit: 'pcs', pricePerUnit: 500, taxPercent: 14, productionType: 'MANUFACTURING', components: [] });
const order = (id, po, items) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'CPO-' + po, customerName: 'Alpha Trading', orderDate: '2026-12-05T09:00:00.000Z', status: 'TECHNICAL_REVIEW', items, payments: [], logs: [], currency: 'L.E.', conversionRate: 1, paymentSlaDays: 30 });
const inv = (id, sku, description, q, cost, o = {}) => ({ id, sku, description, category: 'Mechanical', quantityInStock: q, quantityReserved: 0, unit: 'pcs', lastCost: cost, logs: [], ...o });
const db = {
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', companyAddress: '1 Made Up Street', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false,
    emailConfig: { smtpServer: '', smtpPort: 0 },
    roleMappings: { dashboard: ['management'], orders: ['order_management'], technicalReview: ['planning'], finance: ['finance'], procurement: ['procurement'], crm: ['crm'], reporting: ['management'], inventory: ['inventory'] } }],
  users, userGroups: [{ id: 'g_store', name: 'Store team', roles: ['inventory'] }, { id: 'g_adm', name: 'Admins', roles: ['admin'] }],
  modules: [], notifications: [], contracts: [], apiKeys: [], supplierPayments: [], ledger: [],
  inventory: [inv('ex100', 'EX-100', 'existing bolt', 5, 10), inv('ex200', 'EX-200', 'existing nut', 0, 0), inv('ex300', 'EX-300', 'reserved washer', 4, 3, { quantityReserved: 2 })],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', kind: 'bank', active: true }],
  customers: [{ id: 'c1', name: 'Alpha Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: [{ id: 's1', name: 'Sup Y', priceList: [], logs: [] }],
  orders: [order('om1', 'ORD-M1', [line('im1', 'machine m1', 2)]), order('om2', 'ORD-M2', [line('im2', 'machine m2', 1)]), order('om3', 'ORD-M3', [line('im3', 'machine m3', 1)])],
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
