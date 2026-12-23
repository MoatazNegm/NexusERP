// FB5500 (critical t99: ERP-ORDER-STATUS-ROLES) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up, made-up password hashes 'FB5500made-<name>'): one per role, grpf (crm, group finance), grpm (crm, group management), nor1 no role.
// Orders: one made-up line each, named after the status they start in; see the list at the end.
import fs from 'node:fs';
import crypto from 'node:crypto';
const [, , dbPath] = process.argv;
const now = '2026-12-18T10:00:00.000Z';
const pw = (n) => crypto.createHash('sha256').update('FB5500made-' + n).digest('hex');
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
const orders = [
  order('log', 'LOGGED', 'TRADING', [], {}), wait('wait'), wait('note'), wait('hold'), wait('own'), wait('grp'), wait('odd'),
  order('done', 'FULFILLED', 'TRADING', [part('pdone', 'RESERVED')]),
  order('made', 'MANUFACTURING_COMPLETED', 'MANUFACTURING', [part('pmade', 'RESERVED')], {}),
  order('fac', 'WAITING_FACTORY', 'MANUFACTURING', [part('pfac', 'RESERVED')]),
  order('svch', 'IN_HOLD', 'OUTSOURCING', [part('psvch', 'RUNNING_OUTSOURCING_CONTRACT', { noRfpNeeded: true })], { statusBeforeHold: 'RUNNING_OUTSOURCING_CONTRACT' }),
  order('svcd', 'FULFILLED', 'OUTSOURCING', [part('psvcd', 'RUNNING_OUTSOURCING_CONTRACT', { noRfpNeeded: true })]),
  order('rej', 'REJECTED', 'TRADING', [part('prej', 'CANCELLED')]),
  order('low', 'NEGATIVE_MARGIN', 'TRADING', [part('plow', 'PENDING_OFFER', { unitCost: 500 })]),
];
// a line nobody accepted yet, no part: the save of LOGGED is not moved on again by the automatic review step
const back = wait('back'); back.items[0].isAccepted = false; back.items[0].components = []; orders.push(back);
const db = {
  settings: [settings], users, userGroups, modules: [{ id: 'system_modules', orderManagement: true, procurement: true, crm: true, inventory: true, technicalReview: true, suppliers: true, shipping: true, reception: true, finance: true, factory: true, govEInvoice: true }], notifications: [], contracts: [], apiKeys: [], inventory: [], supplierPayments: [], ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', kind: 'bank', active: true }],
  customers: [{ id: 'c1', name: 'Alpha Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: [{ id: 's1', name: 'Sup Y', priceList: [], logs: [] }],
  orders,
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
console.log('seeded', users.length, 'made-up users,', orders.length, 'orders');
