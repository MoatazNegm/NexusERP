// FB5700 (t100: stock per supplier) made-up data only. usage: node seed.mjs <db.json>
import fs from 'node:fs';
import crypto from 'node:crypto';
const [, , dbPath] = process.argv;
const now = '2026-12-18T10:00:00.000Z';
const pw = (n) => crypto.createHash('sha256').update('FB5700made-' + n).digest('hex');
const users = [['adm1', ['admin']], ['inv1', ['inventory']], ['sales1', ['sales']], ['fac1', ['factory']], ['fin1', ['finance']]].map(([n, roles], i) =>
  ({ id: 'u' + (i + 1), username: n, name: n.toUpperCase() + ' Made', email: `${n}@example.invalid`, roles, groupIds: [], sandboxAccess: false, liveAccess: true, password: pw(n) }));
const settings = { id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false,
  emailConfig: { smtpServer: '', smtpPort: 0, username: '', senderName: '', senderEmail: '', useSsl: false }, minimumMarginPct: 5, storageBackend: 'local', useTurso: false,
  roleMappings: { dashboard: ['management'], orders: ['order_management'], technicalReview: ['planning'], finance: ['finance'], crm: ['crm'], inventory: ['inventory'], procurement: ['procurement'], factory: ['factory'], reporting: ['management'] } };
const row = (id, sku, q, r = 0, extra = {}) => ({ id, sku, description: 'made-up part ' + sku, quantityInStock: q, quantityReserved: r, unit: 'pcs', lastCost: 5, category: 'Mechanical', minStockLevel: 0, lastUpdated: now, logs: [], ...extra });
const lot = (supplierId, supplierName, quantity, reserved = 0) => ({ supplierId, supplierName, quantity, reserved });
const inventory = [
  row('iOld', 'OLD-A', 20),
  row('iTwo', 'TWO-B', 10, 8, { supplierLots: [lot('s1', 'Alpha', 6, 6), lot('s2', 'Delta Co.', 4, 2)] }),
  row('iNeg', 'NEG-C', -3),
  row('iDel', 'DEL-D', 2, 2, { supplierLots: [lot('s1', 'Alpha', 2, 2)] }),
  row('iUsed', 'USE-E', 5, 0, { supplierLots: [lot('s2', 'Delta Co.', 5)] }),
  row('iLate', 'LATE-F', 6, 3, { supplierLots: [lot('s1', 'Alpha', 6, 3)] }),
];
const part = (id, sku, quantity, source, status, extra = {}) => ({ id, componentNumber: sku, description: 'made-up part ' + sku, quantity, unit: 'pcs', unitCost: 5, taxPercent: 14, source, status, statusUpdatedAt: now, ...extra });
const po = (n, sid, sname) => ({ poNumber: n, sendPoId: 'sp_' + n, supplierId: sid, supplierName: sname, procurementStartedAt: now });
const line = (id, quantity, productionType, components, extra = {}) => ({ id, description: 'made-up goods ' + id, quantity, unit: 'pcs', pricePerUnit: 100, taxPercent: 14, productionType, isAccepted: true, components, ...extra });
const order = (id, status, items, extra = {}) => ({ id, internalOrderNumber: 'ORD-' + id, customerName: 'Made Customer', customerReferenceNumber: 'REF-' + id, status, orderDate: now, dataEntryTimestamp: now, logs: [], items, ...extra });
const orders = [
  order('oMake', 'MANUFACTURING', [line('lMake', 4, 'MANUFACTURING', [part('cMake', 'TWO-B', 8, 'STOCK', 'RESERVED', { inventoryItemId: 'iTwo' })])]),
  order('oBuy', 'WAITING_SUPPLIERS', [line('lBuy', 10, 'TRADING', [part('cBuy', 'OLD-A', 10, 'PROCUREMENT', 'ORDERED', po('PO-1', 's2', 'Delta Co.'))])]),
  order('oShip', 'TRANSIT_TO_HUB', [line('lShip', 5, 'TRADING', [part('cShip', 'DEL-D', 5, 'STOCK', 'RESERVED', { inventoryItemId: 'iDel' })], { manufacturedQty: 5, hubReceivedQty: 5, approvedForDispatchQty: 5, dispatchedQty: 5, shippedQty: 5 })], { status: 'IN_TRANSIT' }),
  order('oUsed', 'MANUFACTURING', [line('lUsed', 2, 'MANUFACTURING', [part('cUsed', 'USE-E', 4, 'CONSUMED', 'CONSUMED', { supplierId: 's1', supplierName: 'Alpha', inventoryItemId: 'iUsed', receivedQty: 4, consumedQty: 4, takenSupplierLots: [{ supplierId: 's1', supplierName: 'Alpha', quantity: 4 }] })])]),
  order('oRoot', 'MANUFACTURING', [line('lRoot', 3, 'MANUFACTURING', [part('cRoot', 'LATE-F', 3, 'STOCK', 'RESERVED', { inventoryItemId: 'iLate' })])], { blanketOrder: true }),
  order('oBase', 'LOGGED', [line('lBase', 5, 'TRADING', [])], { blanketOrder: true }),
  order('oCall', 'LOGGED', [line('lCall', 1, 'TRADING', [])], { blanketContractId: 'REF-oBase' }),
];
const db = {
  settings: [settings], users, userGroups: [], modules: [{ id: 'system_modules', orderManagement: true, procurement: true, crm: true, inventory: true, technicalReview: true, suppliers: true, shipping: true, reception: true, finance: true, factory: true, govEInvoice: true }],
  notifications: [], contracts: [], apiKeys: [], inventory, supplierPayments: [], ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', kind: 'cash', active: true }],
  customers: [{ id: 'c1', name: 'Made Customer', email: '', phone: '', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: [{ id: 's1', name: 'Alpha', priceList: [], logs: [] }, { id: 's2', name: 'Delta Co.', priceList: [], logs: [] }],
  orders,
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
console.log('seeded', users.length, 'made-up users,', inventory.length, 'inventory rows,', orders.length, 'orders');
