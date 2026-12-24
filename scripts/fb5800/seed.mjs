// FB5800 (critical t99b: ERP-ORDER-HOLD-CHECKS) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up, made-up password hashes 'FB5800made-<name>'): one per role, grpf (crm, group finance), grpm (crm, group management), nor1 no role.
// Orders: one made-up line each, named after the status they start in; see the list at the end.
import fs from 'node:fs';
import crypto from 'node:crypto';
const [, , dbPath] = process.argv;
const now = '2026-12-18T10:00:00.000Z';
const pw = (n) => crypto.createHash('sha256').update('FB5800made-' + n).digest('hex');
const u = (id, username, roles, groupIds = []) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds, sandboxAccess: false, liveAccess: true, password: pw(username) });
const ROLES = [['adm1', ['admin']], ['mgr1', ['management']], ['om1', ['order_management']], ['sales1', ['sales']], ['pln1', ['planning']], ['proc1', ['procurement']],
  ['src1', ['sourcing']], ['fin1', ['finance']], ['inv1', ['inventory']], ['wh1', ['warehouse']], ['log1', ['logistics']], ['shp1', ['shipment']], ['fac1', ['factory']],
  ['gov1', ['Gov.EInvoice']], ['crm1', ['crm']], ['grpf', ['crm'], ['g_fin']], ['grpm', ['crm'], ['g_mgt']], ['nor1', []]];
const users = ROLES.map(([n, r, g], i) => u('u' + (i + 1), n, r, g || []));
const userGroups = [{ id: 'g_fin', name: 'Money team (made up)', roles: ['finance'], logs: [] }, { id: 'g_mgt', name: 'Lead team (made up)', roles: ['management'], logs: [] }];
const settings = { id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false,
  emailConfig: { smtpServer: '', smtpPort: 0, username: '', senderName: '', senderEmail: '', useSsl: false }, minimumMarginPct: 5, inventoryDeliveryOverrideEnabled: true,
  storageBackend: 'local', useTurso: false,
  roleMappings: { dashboard: ['management'], orders: ['order_management'], technicalReview: ['planning'], finance: ['finance'], crm: ['crm'], inventory: ['inventory'], procurement: ['procurement'], shipment: ['shipment'], reporting: ['management'] } };
const part = (id, status, extra = {}) => ({ id, componentNumber: 'CMP-' + id, description: 'part ' + id, quantity: 2, unit: 'pcs', unitCost: 10, taxPercent: 14, source: 'PROCUREMENT', status, statusUpdatedAt: now, ...extra });
const order = (k, status, productionType, components, extra = {}) => ({ id: 'o' + k, internalOrderNumber: 'ORD-' + k.toUpperCase(), customerName: 'Alpha Trading', customerReferenceNumber: 'REF-' + k, status, orderDate: now, logs: [],
  items: [{ id: 'i' + k, description: 'widget ' + k, quantity: 2, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType, isAccepted: true, components }], ...extra });
const wait = (k, extra) => order(k, 'WAITING_SUPPLIERS', 'TRADING', [part('p' + k, 'PENDING_OFFER')], extra);
const held = (k, was, extra = {}) => order(k, 'IN_HOLD', 'TRADING', [part('p' + k, 'PENDING_OFFER')], { ...(was === undefined ? {} : { statusBeforeHold: was }), ...extra });
const low = (k, extra) => order(k, 'NEGATIVE_MARGIN', 'TRADING', [part('p' + k, 'PENDING_OFFER', { unitCost: 500 })], extra);
const open = (k) => { const o = order(k, 'LOGGED', 'TRADING', []); o.items[0].isAccepted = false; return o; };
const svc = (k, status, partStatus, extra) => order(k, status, 'OUTSOURCING', [part('p' + k, partStatus, { noRfpNeeded: true, contractNumber: 'CON-' + k })], extra);
const orders = [
  wait('lock'), wait('lockb'), wait('lock2'), wait('roll'), wait('adm'), wait('adm2'), wait('exp'),
  order('done', 'FULFILLED', 'TRADING', [part('pdone', 'CONSUMED', { source: 'STOCK' })]), order('done2', 'FULFILLED', 'TRADING', [part('pdone2', 'RESERVED')]),
  order('sent', 'HUB_RELEASED', 'TRADING', [part('psent', 'RESERVED')]), order('hub', 'IN_PRODUCT_HUB', 'TRADING', [part('phub', 'RESERVED')]),
  open('log'), open('log2'), low('neg'),
  held('old'), held('old2'), held('rejh', 'REJECTED', { rejectedAt: now }), order('newl', 'LOGGED', 'MANUFACTURING', []), order('rev', 'TECHNICAL_REVIEW', 'MANUFACTURING', [part('prev', 'NEW')]), held('oldb', ''), held('oldi', 'IN_HOLD'), held('spell', 'waiting suppliers'),
// section F: an order to buy on hold, and service orders (one outsourcing line each) for the cost sheet
  wait('mix'), svc('fmade', 'MANUFACTURING', 'RECEIVED'), svc('fmadh', 'IN_HOLD', 'RECEIVED', { statusBeforeHold: 'MANUFACTURING' }), svc('fnew', 'LOGGED', 'NEW'), svc('fwaith', 'IN_HOLD', 'PENDING_OFFER', { statusBeforeHold: 'WAITING_SUPPLIERS' }),
];
const db = {
  settings: [settings], users, userGroups, modules: [{ id: 'system_modules', orderManagement: true, procurement: true, crm: true, inventory: true, technicalReview: true, suppliers: true, shipping: true, reception: true, finance: true, factory: true, govEInvoice: true }], notifications: [], contracts: [], apiKeys: [], inventory: [], supplierPayments: [], ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', kind: 'bank', active: true }],
  customers: [{ id: 'c2', name: 'Beta Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, minimumMarginPct: -99, logs: [] }, { id: 'c1', name: 'Alpha Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: [{ id: 's1', name: 'Sup Y', priceList: [], logs: [] }],
  orders,
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
console.log('seeded', users.length, 'made-up users,', orders.length, 'orders');
