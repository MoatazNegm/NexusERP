// FB5600 (critical t98: ERP-ORDER-STALE-SAVE) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up, made-up password hashes 'FB5600made-<name>'): adm1 admin, sales1 sales, om1 order management, fin1 finance, shp1 shipment.
// Orders (Alpha Trading): LOGGED ones with one line 10 x 100.00, olocked WAITING_SUPPLIERS, oroot a closed blanket contract with its call-off ocall, oen / oar for the screens, oold1 / oold2 = old records with few fields.
import fs from 'node:fs';
import crypto from 'node:crypto';
const [, , dbPath] = process.argv;
const now = new Date().toISOString();
const pw = (n) => crypto.createHash('sha256').update('FB5600made-' + n).digest('hex');
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: true, liveAccess: true, password: pw(username) });
const users = [['adm1', 'admin'], ['sales1', 'sales'], ['om1', 'order_management'], ['fin1', 'finance'], ['shp1', 'shipment']].map(([n, r], i) => u('u' + (i + 1), n, [r]));
const settings = { id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false,
  emailConfig: { smtpServer: '', smtpPort: 0, username: '', senderName: '', senderEmail: '', useSsl: false }, minimumMarginPct: 5, storageBackend: 'local', useTurso: false,
  roleMappings: { dashboard: ['management'], orders: ['order_management'], technicalReview: ['planning'], finance: ['finance'], shipment: ['shipment'] } };
const line = (id, extra = {}) => ({ id, description: 'widget ' + id, quantity: 10, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType: 'TRADING', isAccepted: false, components: [], logs: [], ...extra });
const order = (k, extra = {}) => ({ id: 'o' + k, internalOrderNumber: 'ORD-' + k.toUpperCase(), customerName: 'Alpha Trading', customerReferenceNumber: 'REF-' + k, status: 'LOGGED', orderDate: now, dataEntryTimestamp: now, logs: [], items: [line('i' + k)], ...extra });
const orders = ['price', 'again', 'head', 'whole', 'rev', 'add', 'chg', 'del', 'drop', 'back', 'plain', 'hold', 'race', 'key', 'boot'].map(k => order(k));
orders.push(order('locked', { status: 'WAITING_SUPPLIERS', items: [line('ilocked', { isAccepted: true, components: [{ id: 'plocked', componentNumber: 'CMP-1', description: 'part', quantity: 10, unit: 'pcs', unitCost: 10, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', statusUpdatedAt: now }] })] }));
const day = { orderDate: now.slice(0, 10) }; // a date only, as the order screen stores it: with a time of today the form takes it for a future date and locks Save
orders.push(order('en', day), order('ar', day), order('root', { blanketOrder: true, contractClosed: true, status: 'FULFILLED' }), order('call', { blanketContractId: 'REF-root' }));
orders.push({ id: 'oold1', internalOrderNumber: 'ORD-OLD1', customerName: 'Alpha Trading', customerReferenceNumber: 'REF-old1', status: 'LOGGED', orderDate: '2025-01-05', items: [{ id: 'iold1', description: 'old widget', quantity: 10, unit: 'pcs', pricePerUnit: 100 }] });
orders.push({ id: 'oold2', internalOrderNumber: 'ORD-OLD2', customerName: 'Alpha Trading', customerReferenceNumber: 'REF-old2', status: 'LOGGED', orderDate: '2025-01-06', logs: null, items: [{ id: 'iold2', description: 'قطعة قديمة', quantity: 1, unit: 'pcs', pricePerUnit: 12.5, components: null }] });
const db = {
  settings: [settings], users, userGroups: [], modules: [{ id: 'system_modules', orderManagement: true, procurement: true, crm: true, inventory: true, technicalReview: true, suppliers: true, shipping: true, reception: true, finance: true, factory: true, govEInvoice: true }], notifications: [], contracts: [], apiKeys: [], inventory: [], supplierPayments: [], ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }],
  customers: [{ id: 'c1', name: 'Alpha Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] }], suppliers: [], orders,
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
console.log('seeded', users.length, 'made-up users,', orders.length, 'orders');
