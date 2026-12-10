// R48 coder's own made-up seed (no real data). usage: node seed.mjs <name|file.json> <live db.json> <sandbox db file>
import fs from 'node:fs';
const [, , name, livePath, sbPath] = process.argv;
const u = (id, username, n, roles) => ({ id, username, name: n, email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: true });
const comp = (id, sup, po, qty, cost, o = {}) => ({ id, description: 'part ' + id, source: 'PROCUREMENT', supplierId: sup, supplierName: sup === 'su1' ? 'Supplier One' : 'Supplier Two', status: 'ORDERED', poNumber: po, quantity: qty, unit: 'pcs', unitCost: cost, taxPercent: 14, receivedQty: 0, ...o });
const order = (id, po, cust, date, qty, price, comps, o = {}) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'REF-' + po, customerName: cust, orderDate: date, status: 'WAITING_SUPPLIERS', currency: 'L.E.', paymentSlaDays: 30,
  items: [{ id: 'i_' + id, orderNumber: '1', description: 'line of ' + po, quantity: qty, unit: 'pcs', pricePerUnit: price, taxPercent: 14, productionType: 'TRADING', components: comps }], payments: [], logs: [], history: [], ...o });
export const baseDb = () => ({
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent', 'Fuel', 'Utilities', 'Misc Income'], emailAlertsEnabled: false, emailConfig: { smtpServer: '', smtpPort: 0 } }],
  users: [u('u1', 'mu_adm', 'Adm Made', ['admin']), u('u2', 'mu_fin', 'Fin Made', ['finance']), u('u3', 'mu_mgmt', 'Mgmt Made', ['management']), u('u4', 'mu_crm', 'Crm Made', ['crm']), u('u5', 'mu_sales', 'Sales Made', ['sales']), u('u6', 'ali', 'Ali Made', ['logistics'])],
  userGroups: [], modules: [], inventory: [], notifications: [], contracts: [], apiKeys: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', nameAr: 'الخزينة الرئيسية', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }, { id: 'ma_old', name: 'Old Bank', nameAr: 'البنك القديم', kind: 'bank', active: false }],
  customers: [{ id: 'cu1', name: 'Alpha Co', walletBalances: {}, walletBalance: 0, logs: [] }, { id: 'cu2', name: 'Beta Ltd', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: [{ id: 'su1', name: 'Supplier One', priceList: [], logs: [] }, { id: 'su2', name: 'Supplier Two', priceList: [], logs: [] }],
  orders: [
    order('o1', 'PO-101', 'Alpha Co', '2026-10-01T09:00:00.000Z', 10, 100, [comp('c_o1', 'su1', 'SPO-101', 10, 50)], { projectName: 'Tower' }),
    order('o2', 'PO-102', 'Alpha Co', '2026-10-05T09:00:00.000Z', 5, 200, [comp('c_o2', 'su2', 'SPO-102', 5, 60)]),
    order('o3', 'PO-201', 'Beta Ltd', '2026-10-07T09:00:00.000Z', 1, 3000, [comp('c_o3a', 'su1', 'SPO-201', 4, 100), comp('c_o3b', 'su2', 'SPO-202', 2, 150)], { projectName: 'Mall' }),
  ],
  cnpAccounts: [{ id: 'cnp_tr', kind: 'CUSTOM', name: 'Transport', nameAr: 'النقل', active: true, logs: [] }, { id: 'cnp_mk', kind: 'CUSTOM', name: 'Marketing', nameAr: 'التسويق', active: true, logs: [] }, { id: 'cnp_old', kind: 'CUSTOM', name: 'Old Campaign', active: false, logs: [] }],
  supplierPayments: [], ledger: [],
});
const main = () => {
  let db;
  if (name === '-' || name === 'cnp' || !name) db = baseDb();
  else if (name === 'cnpmany') { // the CnP tab paging check: 210 more made-up customers with no movement (212 customers in all)
    db = baseDb();
    for (let i = 1; i <= 210; i++) db.customers.push({ id: `cum${i}`, name: `Made Up Customer ${String(i).padStart(3, '0')}`, walletBalances: {}, walletBalance: 0, logs: [] });
  }
  else if (name.endsWith('.json')) db = JSON.parse(fs.readFileSync(name, 'utf8'));
  else throw new Error('unknown seed ' + name);
  const live = { ...db };
  fs.writeFileSync(livePath, JSON.stringify(live, null, 1));
  if (sbPath) fs.writeFileSync(sbPath, JSON.stringify(db, null, 1));
};
if (process.argv[1] && process.argv[1].endsWith('seed.mjs')) main();
