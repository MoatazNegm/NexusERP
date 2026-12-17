// FB4800 (critical C3: ERP-ORDERNAME-CASE-VARIANT) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up): one per role (adm1 admin, fin1 finance, om1 order_management, crm1 crm, ...).
// Customers: c1 'Alpha Trading', c2 'Beta Co', and the old case twins c3 'Acme' / c4 'ACME' (data from before CX16).
// Orders: ORD-OLD1 (oold1) stored with the case variant 'ALPHA TRADING' (an old split order); blanket contract ORD-AB1 (oab1, Alpha Trading,
// LOGGED, 100 x 10); ORD-G1 / ORD-G2 'GAMMA CO' and ORD-G3 'gamma co' (no customer Gamma yet); ORD-B9 (ob9) 'Beta Co'.
import fs from 'node:fs';
const [, , dbPath] = process.argv;
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false });
const line = (id, desc, qty, price, o = {}) => ({ id, orderNumber: '1', description: desc, quantity: qty, unit: 'pcs', pricePerUnit: price, productionType: 'TRADING', components: [], ...o });
const order = (id, po, cust, status, items, o = {}) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'REF-' + po, customerName: cust, orderDate: '2026-12-05T09:00:00.000Z', status, items, payments: [], logs: [], currency: 'L.E.', conversionRate: 1, ...o });
const ROLES = [['adm1', 'admin'], ['mgr1', 'management'], ['fin1', 'finance'], ['sales1', 'sales'], ['om1', 'order_management'], ['crm1', 'crm'], ['pln1', 'planning'], ['proc1', 'procurement']];
const users = ROLES.map(([n, r], i) => u('u' + (i + 1), n, [r]));
const cust = (id, name) => ({ id, name, email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] });
const db = {
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false,
    emailConfig: { smtpServer: '', smtpPort: 0 },
    roleMappings: { dashboard: ['management'], orders: ['order_management'], technicalReview: ['planning'], finance: ['finance'], procurement: ['procurement'], crm: ['crm'], reporting: ['management'] } }],
  users, userGroups: [], modules: [], notifications: [], contracts: [], apiKeys: [], inventory: [], supplierPayments: [], ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', kind: 'bank', active: true }],
  customers: [cust('c1', 'Alpha Trading'), cust('c2', 'Beta Co'), cust('c3', 'Acme'), cust('c4', 'ACME')],
  suppliers: [{ id: 's1', name: 'Sup Y', priceList: [], logs: [] }],
  orders: [
    order('oold1', 'ORD-OLD1', 'ALPHA TRADING', 'LOGGED', [line('lold1', 'old widget', 2, 100)]),
    order('oab1', 'ORD-AB1', 'Alpha Trading', 'LOGGED', [line('lab1', 'blanket widget', 100, 10)], { blanketOrder: true }),
    order('og1', 'ORD-G1', 'GAMMA CO', 'LOGGED', [line('lg1', 'gamma widget', 1, 100)]),
    order('og2', 'ORD-G2', 'GAMMA CO', 'LOGGED', [line('lg2', 'gamma widget', 1, 100)]),
    order('og3', 'ORD-G3', 'gamma co', 'LOGGED', [line('lg3', 'gamma widget', 1, 100)]),
    order('ob9', 'ORD-B9', 'Beta Co', 'LOGGED', [line('lb9', 'beta widget', 1, 100)]),
  ],
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
