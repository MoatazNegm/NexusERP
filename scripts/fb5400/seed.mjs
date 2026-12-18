// FB5400 (critical C9: ERP-INV-WRITE-NOROLEGATE, V-R50 N8) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up, made-up password hashes 'FB5400made-<name>'): adm1 admin, mgr1 management, inv1 inventory, grp1 no own role but member of
// group g_inv (roles inventory), fin1 finance, sales1 sales, crm1 crm, wh1 warehouse, log1 logistics, om1 order_management, nor1 no role.
// Settings with mail off and an empty mail server, Turso off, roleMappings.inventory ['inventory'].
// Inventory rows: inv_A Widget A 100 / 30 reserved cost 50 price 80; inv_B Gadget B 40 (orderRef ORD-T1, PO-T0) cost 20; inv_C Thing C 7 cost 9;
// inv_P Gear P 2 cost 12. Order ORD-T3: trading part cp3 Gear P 10 ORDERED on PO-T3 (the normal receipt, a legitimate stock move).
import fs from 'node:fs';
import crypto from 'node:crypto';
const [, , dbPath] = process.argv;
const now = '2026-12-18T10:00:00.000Z';
const pw = (n) => crypto.createHash('sha256').update('FB5400made-' + n).digest('hex');
const u = (id, username, roles, groupIds = []) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds, sandboxAccess: false, liveAccess: true, password: pw(username) });
const ROLES = [['adm1', ['admin']], ['mgr1', ['management']], ['inv1', ['inventory']], ['grp1', [], ['g_inv']], ['fin1', ['finance']], ['sales1', ['sales']],
  ['crm1', ['crm']], ['wh1', ['warehouse']], ['log1', ['logistics']], ['om1', ['order_management']], ['nor1', []]];
const users = ROLES.map(([n, r, g], i) => u('u' + (i + 1), n, r, g || []));
const userGroups = [{ id: 'g_inv', name: 'Store team (made up)', roles: ['inventory'], logs: [] }];
const settings = { id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false,
  emailConfig: { smtpServer: '', smtpPort: 0, username: '', senderName: '', senderEmail: '', useSsl: false }, minimumMarginPct: 5, inventoryDeliveryOverrideEnabled: true,
  storageBackend: 'local', useTurso: false,
  roleMappings: { dashboard: ['management'], orders: ['order_management'], technicalReview: ['planning'], finance: ['finance'], crm: ['crm'], inventory: ['inventory'], procurement: ['procurement'], reporting: ['management'] } };
const row = (id, sku, description, q, r, cost, extra = {}) => ({ id, sku, description, quantityInStock: q, quantityReserved: r, unit: 'pcs', lastCost: cost, category: 'Mechanical', minStockLevel: 0, lastUpdated: now, logs: [], ...extra });
const inventory = [
  row('inv_A', 'W-A', 'Widget A', 100, 30, 50, { price: 80 }),
  row('inv_B', 'G-B', 'Gadget B', 40, 0, 20, { orderRef: 'ORD-T1', poNumber: 'PO-T0' }),
  row('inv_C', 'T-C', 'Thing C', 7, 0, 9),
  row('inv_P', 'P-G', 'Gear P', 2, 0, 12),
];
const part = (id, description, componentNumber, quantity, source, status, extra = {}) => ({ id, componentNumber, description, quantity, unit: 'pcs', unitCost: 10, taxPercent: 14, source, status, statusUpdatedAt: now, ...extra });
const po = (n) => ({ poNumber: n, sendPoId: 'sp_' + n, supplierId: 's1', supplierName: 'Sup Y', procurementStartedAt: now });
const line = (id, description, quantity, productionType, components) => ({ id, description, quantity, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType, isAccepted: true, components });
const order = (id, num, items, extra = {}) => ({ id, internalOrderNumber: num, customerName: 'Alpha Trading', customerReferenceNumber: 'REF-' + num, status: 'WAITING_SUPPLIERS', orderDate: now, logs: [], items, ...extra });
const orders = [
  order('o3', 'ORD-T3', [line('it3', 'Gear P resale', 10, 'TRADING', [part('cp3', 'Gear P', 'P-G', 10, 'PROCUREMENT', 'ORDERED', po('PO-T3'))])]),
];
const db = {
  settings: [settings], users, userGroups, modules: [{ id: 'system_modules', orderManagement: true, procurement: true, crm: true, inventory: true, technicalReview: true, suppliers: true, shipping: false, reception: true, finance: true, factory: true, govEInvoice: true }], notifications: [], contracts: [], apiKeys: [], inventory, supplierPayments: [], ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', kind: 'bank', active: true }],
  customers: [{ id: 'c1', name: 'Alpha Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: [{ id: 's1', name: 'Sup Y', priceList: [], logs: [] }],
  orders,
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
console.log('seeded', users.length, 'made-up users,', inventory.length, 'inventory rows,', orders.length, 'order');
