// FB5500 (critical t99: ERP-ORDER-STATUS-ROLES) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up, made-up password hashes 'FB5500made-<name>'): one per role, grpf (crm, group finance), grpm (crm, group management), nor1 no role.
// Orders: one made-up line each, named after the status they start in; the orders of sections I and J have one or two lines.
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
// Sections I and J (finish of an open technical review). LOGGED orders with lines nobody accepted yet:
const NP = (id, x = {}) => part(id, 'NEW', x), stock = (id, x = {}) => part(id, 'RESERVED', { source: 'STOCK', inventoryItemId: 'invA', ...x });
const rl = (id, type, components, x = {}) => ({ id, description: 'widget ' + id, quantity: 2, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType: type, isAccepted: false, components, ...x });
const rev = (k, items, extra = {}, status = 'LOGGED') => ({ id: 'o' + k, internalOrderNumber: 'ORD-' + k.toUpperCase(), customerName: 'Alpha Trading', customerReferenceNumber: 'REF-' + k, status, orderDate: now, dataEntryTimestamp: now, logs: [], items, ...extra });
const con = (k) => ({ noRfpNeeded: true, contractNumber: 'CON-' + k }), svc = (k, n = 1, extra = {}) => rev(k, Array.from({ length: n }, (_, i) => rl('i' + k + i, 'OUTSOURCING', [NP('p' + k + i, { unitCost: 0, ...con(k + i) })])), extra);
orders.push(svc('r1'), svc('r2'), svc('r3'), svc('r4', 1, { blanketOrder: true }), svc('r5', 2), svc('r6', 2, { blanketOrder: true }), svc('r7'), svc('r8'), svc('r10'), svc('r14'), svc('r15'), svc('r16'),
  rev('r9', [rl('ir90', 'OUTSOURCING', [NP('pr90', { unitCost: 0, ...con('r9') })]), rl('ir91', 'MANUFACTURING', [stock('pr91')])]),
  rev('r11', [rl('ir110', 'TRADING', [])]), rev('r12', [rl('ir120', 'MANUFACTURING', [])]), rev('r13', [rl('ir130', 'MANUFACTURING', [NP('pr130')])]),
  rev('stk', [rl('istk', 'TRADING', [part('pstk', 'ORDERED', { quantity: 50, poNumber: 'PO-S1', sendPoId: 'sp1', supplierId: 's1', supplierName: 'Sup Y' })], { quantity: 50, isAccepted: true, pricePerUnit: 0 })],
    { customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-1', technicalReviewFinishedAt: now }, 'WAITING_SUPPLIERS'));
// older or later orders, seeded in their status: finished by the log line only, by the field only, by neither
const FIN = { timestamp: now, message: 'Technical study finalized and pushed to Procurement', status: 'WAITING_SUPPLIERS', user: 'pln1' }, acc = { isAccepted: true };
const run = (k, status, extra) => rev(k, [rl('i' + k, 'OUTSOURCING', [part('p' + k, 'RUNNING_OUTSOURCING_CONTRACT', con(k))], acc)], extra, status), inStock = (k, status, type = 'TRADING') => rev(k, [rl('i' + k, type, [stock('p' + k)], acc)], {}, status);
orders.push(run('a1', 'RUNNING_OUTSOURCING_CONTRACT', { logs: [FIN] }), run('a6', 'RUNNING_OUTSOURCING_CONTRACT', { technicalReviewFinishedAt: now }), run('a3', 'RUNNING_OUTSOURCING_CONTRACT'),
  run('d2', 'INVOICED'), run('d3', 'IN_HOLD', { statusBeforeHold: 'RUNNING_OUTSOURCING_CONTRACT' }), inStock('d4', 'MANUFACTURING', 'MANUFACTURING'), inStock('d5', 'IN_PRODUCT_HUB'), inStock('d6', 'DELIVERED'));
// J: a line from stock and a line to buy (z4: one line, half of each; y: a factory line with a part of each)
const two = (k) => rev(k, [rl('i' + k + '0', 'TRADING', [stock('s' + k)]), rl('i' + k + '1', 'TRADING', [NP('p' + k)])]), fac2 = (k) => rev(k, [rl('i' + k + '0', 'MANUFACTURING', [stock('s' + k), NP('p' + k)])]);
orders.push(two('z1'), two('z2'), rev('z4', [rl('iz40', 'TRADING', [NP('pz4', { quantity: 1 }), stock('sz4', { quantity: 1 })])]), fac2('y1'), fac2('y2'), two('y3'), two('y4'));
// per later status: n = open, nothing left to buy; e = review ended, a part to buy is NEW; o = open, only the outsourcing line has a NEW part
for (const [i, s] of ['MANUFACTURING', 'MANUFACTURING_COMPLETED', 'INVOICED', 'ISSUE_INVOICE'].entries()) {
  const bought = (id) => part(id, 'RESERVED');
  orders.push(rev('n' + i, [rl('in' + i, 'MANUFACTURING', [stock('sn' + i), bought('pn' + i)], acc)], {}, s),
    rev('e' + i, [rl('ie' + i, 'MANUFACTURING', [stock('se' + i), NP('pe' + i)], acc)], { logs: [FIN], technicalReviewFinishedAt: now }, s),
    rev('o' + i, [rl('io' + i + '0', 'MANUFACTURING', [stock('so' + i)], acc), rl('io' + i + '1', 'OUTSOURCING', [NP('po' + i, { noRfpNeeded: false })], acc)], {}, s));
}
const db = {
  settings: [settings], users, userGroups, modules: [{ id: 'system_modules', orderManagement: true, procurement: true, crm: true, inventory: true, technicalReview: true, suppliers: true, shipping: true, reception: true, finance: true, factory: true, govEInvoice: true }], notifications: [], contracts: [], apiKeys: [], inventory: [{ id: 'invA', sku: 'SKU-A', description: 'stock A', quantityInStock: 500, quantityReserved: 0, unit: 'pcs', lastCost: 10, logs: [] }], supplierPayments: [], ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', kind: 'bank', active: true }],
  customers: [{ id: 'c1', name: 'Alpha Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: [{ id: 's1', name: 'Sup Y', priceList: [], logs: [] }],
  orders,
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
console.log('seeded', users.length, 'made-up users,', orders.length, 'orders');
