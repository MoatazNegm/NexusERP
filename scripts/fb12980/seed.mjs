// FB12980 (t224: several invoices per PO, due dates, payment schedule) made-up data only. usage: node seed.mjs <db.json>
// Users (made-up, made-up password hashes 'FB12980made-<name>'): one per role, grpf (crm, group finance), grpm (crm, group management), nor1 no role.
// Orders 'o<name>': one made-up line of 10 x 100 + 14% = 1,140.00 (service orders 2 x 100).
import fs from 'node:fs';
import crypto from 'node:crypto';
const [, , dbPath] = process.argv;
const now = '2026-12-18T10:00:00.000Z';
const pw = (n) => crypto.createHash('sha256').update('FB12980made-' + n).digest('hex');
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
const many = (k, status, extra = {}, line = {}) => { const o = order(k, status, 'TRADING', status === 'LOGGED' ? [] : [part('p' + k, status === 'WAITING_SUPPLIERS' ? 'PENDING_OFFER' : 'RESERVED')], extra); Object.assign(o.items[0], { quantity: 10, components: o.items[0].components.map(c => ({ ...c, quantity: 10 })) }, line); return o; };
const orders = [
  many('log', 'LOGGED'), many('wait', 'WAITING_SUPPLIERS'), many('mfg', 'WAITING_SUPPLIERS', {}, { productionType: 'MANUFACTURING' }), many('race', 'WAITING_SUPPLIERS'), many('dbl', 'WAITING_SUPPLIERS'),
  many('hub', 'IN_PRODUCT_HUB'), many('sent', 'HUB_RELEASED'), many('low', 'LOGGED'), many('rej', 'REJECTED', { rejectedAt: now }), many('usd', 'WAITING_SUPPLIERS', { currency: 'USD', conversionRate: 50 }),
  many('pay', 'WAITING_SUPPLIERS', { customerName: 'Beta Trading' }), many('pay2', 'WAITING_SUPPLIERS', { customerName: 'Beta Trading', appliesWithholdingTax: true }), many('pay3', 'WAITING_SUPPLIERS', { customerName: 'Beta Trading' }),
  many('old', 'INVOICED', { invoiceNumber: 'INV-261201-111', invoiceCurrency: 'L.E.', invoiceRate: 1, invoiceNetLE: 1000, invoiceVatLE: 140, invoiceGrossLE: 1140, logs: [{ timestamp: '2026-12-01T10:00:00.000Z', message: 'Official Tax Invoice Generated: INV-261201-111', status: 'INVOICED', user: 'fin1' }] }),
  many('early', 'WAITING_SUPPLIERS'), many('held', 'IN_PRODUCT_HUB'), many('mix', 'WAITING_SUPPLIERS', { appliesWithholdingTax: true }, { quantity: 3, pricePerUnit: 33.333 }),
  order('svclog', 'LOGGED', 'OUTSOURCING', []), order('svc', 'RUNNING_OUTSOURCING_CONTRACT', 'OUTSOURCING', [part('psvc', 'RECEIVED', { noRfpNeeded: true, contractNumber: 'CON-1' })]),
  many('stock', 'IN_PRODUCT_HUB', { customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-1' }),
];
{ const m = orders.find(o => o.id === 'omix'); m.items[0].components[0].quantity = 3; m.items.push({ ...m.items[0], id: 'i2mix', description: 'service kit mix', quantity: 10, pricePerUnit: 100, taxPercent: 0, components: [part('p2mix', 'PENDING_OFFER', { quantity: 10 })] }); }
Object.assign(orders.find(o => o.id === 'oearly').items[0].components[0], { status: 'ORDERED', poNumber: 'PO-E', supplierId: 's1', supplierName: 'Sup Y' });
// older orders: lines stored without an id ('b...'), one of them invoiced before there was a list; then orders for a changed type ('ty...')
const noId = (k, status, lines = 1, extra = {}) => { const o = many(k, status, { customerName: 'Gamma Trading', ...extra }), l = { ...o.items[0], components: [] }; delete l.id; o.items = Array.from({ length: lines }, () => ({ ...l })); return o; };
['pay', 'hold', 'full', 'field', 'add', 'back', 'void', 'rej'].forEach((k, i) => orders.push(noId('bo' + k, 'INVOICED', 1, { invoiceNumber: 'INV-261201-40' + i, invoiceCurrency: 'L.E.', invoiceRate: 1, invoiceNetLE: 1000, invoiceVatLE: 140, invoiceGrossLE: 1140,
  logs: [{ timestamp: '2026-12-01T10:00:00.000Z', message: 'Official Tax Invoice Generated: INV-261201-40' + i, status: 'INVOICED', user: 'fin1' }] })));
orders.push(noId('bfull', 'WAITING_SUPPLIERS'), noId('bpart', 'WAITING_SUPPLIERS'), noId('bfix', 'DELIVERED'), noId('bship', 'HUB_RELEASED'), noId('bold', 'WAITING_SUPPLIERS'), noId('btwo', 'WAITING_SUPPLIERS'), noId('bpair', 'WAITING_SUPPLIERS', 2));
orders.find(x => x.id === 'obship').items[0].shippedQty = 10;
{ const o = orders.find(x => x.id === 'obpair'); o.items.unshift({ ...o.items[0], id: 'i0bpair', description: 'first line bpair' }); }
for (const k of ['typart', 'tyall', 'tymix']) orders.push(many(k, 'LOGGED', { customerName: 'Gamma Trading' }));
{ const o = orders.find(x => x.id === 'otymix'); o.items.push({ ...o.items[0], id: 'i2tymix', description: 'second line tymix', components: [] }); }
const db = {
  settings: [settings], users, userGroups, modules: [{ id: 'system_modules', orderManagement: true, procurement: true, crm: true, inventory: true, technicalReview: true, suppliers: true, shipping: true, reception: true, finance: true, factory: true, govEInvoice: true }], notifications: [], contracts: [], apiKeys: [], inventory: [], supplierPayments: [], ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', kind: 'bank', active: true }],
  customers: [{ id: 'c2', name: 'Beta Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, minimumMarginPct: -99, logs: [] }, { id: 'c1', name: 'Alpha Trading', email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: [{ id: 's1', name: 'Sup Y', priceList: [], logs: [] }],
  orders,
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
console.log('seeded', users.length, 'made-up users,', orders.length, 'orders');
