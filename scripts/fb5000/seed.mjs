// FB5000 (critical C5: ERP-SETTINGS-ANY-ROLE) made-up data only. usage: node seed.mjs <db.json> [empty]
// Users (made-up, made-up password hashes 'FB5000made-<name>'): adm1 admin, inv1 inventory, om1 order_management, fin1 finance,
// mgr1 management, proc1 procurement, crm1 crm, sales1 sales, nr1 (no role). Settings record 'system_settings' with made-up keys,
// the base role mappings, the delivery override switch off; variant 'empty' = no settings record at all (first-login bootstrap).
import fs from 'node:fs';
import crypto from 'node:crypto';
const [, , dbPath, variant] = process.argv;
const pw = (n) => crypto.createHash('sha256').update('FB5000made-' + n).digest('hex');
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false, liveAccess: true, password: pw(username) });
const ROLES = [['adm1', ['admin']], ['inv1', ['inventory']], ['om1', ['order_management']], ['fin1', ['finance']], ['mgr1', ['management']], ['proc1', ['procurement']], ['crm1', ['crm']], ['sales1', ['sales']], ['nr1', []]];
const users = ROLES.map(([n, r], i) => u('u' + (i + 1), n, r));
const settings = { id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false,
  emailConfig: { smtpServer: '', smtpPort: 0 }, minimumMarginPct: 5, inventoryDeliveryOverrideEnabled: false, storageBackend: 'local',
  tursoUrl: 'libsql://madeup-fb5000.invalid', useTurso: false, dropboxConfig: { appKey: 'madeup-start' },
  roleMappings: { dashboard: ['management'], orders: ['order_management'], technicalReview: ['planning'], finance: ['finance'], crm: ['crm'], inventory: ['inventory'], procurement: ['procurement'], reporting: ['management'] } };
// C6 (ERP-MODULES-ANY-ROLE): the Modules record 'system_modules' (values of INITIAL_CONFIG.modules); variant 'empty' has none either.
const MODULES = { id: 'system_modules', orderManagement: true, procurement: true, crm: true, inventory: true, technicalReview: true, suppliers: true, shipping: false, reception: true, finance: true, factory: true, govEInvoice: true };
const db = {
  settings: variant === 'empty' ? [] : [settings],
  users, userGroups: [], modules: variant === 'empty' ? [] : [MODULES], notifications: [], contracts: [], apiKeys: [], inventory: [], supplierPayments: [], ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', kind: 'bank', active: true }],
  customers: [{ id: 'c1', name: 'Alpha Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: [{ id: 's1', name: 'Sup Y', priceList: [], logs: [] }],
  orders: [],
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
console.log('seeded', users.length, 'made-up users, settings records:', db.settings.length, 'modules records:', db.modules.length);
