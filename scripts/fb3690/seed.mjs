// FB3690 (round 1333 critical batch, ERP-AP-CONSUMED-UNKNOWN) made-up data only. usage: node seed.mjs <db.json>
// Two suppliers, three factory orders (MANUFACTURING) and their stock; the check scripts then register manufacturing through the app,
// which consumes the stock parts (source CONSUMED). Mail off, no outside storage.
//   ORD-M1 (Alpha Co, line 2 x 5,000, MANUFACTURING):
//     mb1 own-stock part 'stock bolt' 2 x 100 at 14% (source STOCK, inventory inv1, no supplier, no PO)  -> consumed: no AP (was 'Unknown' 228)
//     mp1 bought part 'bought plate' 4 x 250 at 14% from Alpha Parts on PO-M1-1, RECEIVED into inventory inv2, unpaid -> consumed: AP 1,140
//   ORD-M2 (Beta Ltd, line 4 x 1,000): mb2 own-stock part 'stock nut' 4 x 75 at 14% (inventory inv3) -> consumed 2 of 4, then 4 of 4: no AP
//   ORD-M3 (Alpha Co, line 1 x 3,000, WAITING_SUPPLIERS): mp3 ORDERED 1 x 1,000 at 14% from Beta Metals on PO-M3-1, 200 paid -> AP 940
//   ORD-M4 (Beta Ltd, line 4 x 500, MANUFACTURING, 1 of 4 registered): mn4 NEW part with no supplier 1 x 300, mn4b NEW part of Beta Metals
//     2 x 150 -> no AP, no cost (ruling 6)
// Expected AP total after the fix: 1,140 + 940 = 2,080 (before the fix: + 228 + 342 to 'Unknown' once consumed = 2,650).
import fs from 'node:fs';
const [, , dbPath] = process.argv;
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false });
const SUP = { supa: 'Alpha Parts', supb: 'Beta Metals' };
const part = (id, desc, qty, cost, o = {}) => ({ id, description: desc, componentNumber: 'CMP-' + id, quantity: qty, unit: 'pcs', unitCost: cost, taxPercent: 14, ...o });
const line = (id, desc, qty, price, comps, o = {}) => ({ id, orderNumber: '1', description: desc, quantity: qty, unit: 'pcs', pricePerUnit: price, taxPercent: 14, productionType: 'MANUFACTURING', manufacturedQty: 0, components: comps, ...o });
const order = (id, po, cust, status, items, o = {}) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'REF-' + po, customerName: cust, orderDate: '2026-12-05T09:00:00.000Z', status, items, payments: [], logs: [], ...o });
const inv = (id, sku, desc, qty, reserved, cost, o = {}) => ({ id, sku, description: desc, unit: 'pcs', quantityInStock: qty, quantityReserved: reserved, lastCost: cost, logs: [], ...o });
const db = {
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Factory', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false, emailConfig: { smtpServer: '', smtpPort: 0 } }],
  users: [u('u1', 'adm1', ['admin']), u('u2', 'mgr1', ['management']), u('u3', 'fin1', ['finance']), u('u4', 'sales1', ['sales'])],
  userGroups: [], modules: [], notifications: [], contracts: [], apiKeys: [],
  inventory: [
    inv('inv1', 'SKU-BOLT', 'stock bolt', 10, 2, 100),
    inv('inv2', 'SKU-PLATE', 'bought plate', 4, 4, 250, { poNumber: 'PO-M1-1', orderRef: 'ORD-M1' }),
    inv('inv3', 'SKU-NUT', 'stock nut', 10, 4, 75),
  ],
  supplierPayments: [
    { id: 'sp_m3', supplierId: 'supb', supplierName: SUP.supb, amount: 200, date: '2026-12-06T10:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1',
      allocations: [{ orderId: 'om3', orderNumber: 'ORD-M3', componentId: 'mp3', amount: 200 }] },
  ],
  ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', nameAr: 'الخزينة الرئيسية', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }],
  customers: [{ id: 'cu1', name: 'Alpha Co', walletBalances: {}, walletBalance: 0, logs: [] }, { id: 'cu2', name: 'Beta Ltd', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: Object.entries(SUP).map(([id, name]) => ({ id, name, priceList: [], logs: [] })),
  orders: [
    order('om1', 'ORD-M1', 'Alpha Co', 'MANUFACTURING', [line('im1', 'line M1', 2, 5000, [
      part('mb1', 'stock bolt', 2, 100, { source: 'STOCK', inventoryItemId: 'inv1', status: 'RESERVED' }),
      part('mp1', 'bought plate', 4, 250, { source: 'PROCUREMENT', supplierId: 'supa', supplierName: SUP.supa, poNumber: 'PO-M1-1', status: 'RECEIVED', receivedQty: 4, inventoryItemId: 'inv2', stockBooked: 4 }),
    ])]),
    order('om2', 'ORD-M2', 'Beta Ltd', 'MANUFACTURING', [line('im2', 'line M2', 4, 1000, [
      part('mb2', 'stock nut', 4, 75, { source: 'STOCK', inventoryItemId: 'inv3', status: 'RESERVED' }),
    ])]),
    order('om3', 'ORD-M3', 'Alpha Co', 'WAITING_SUPPLIERS', [line('im3', 'line M3', 1, 3000, [
      part('mp3', 'ordered frame', 1, 1000, { source: 'PROCUREMENT', supplierId: 'supb', supplierName: SUP.supb, poNumber: 'PO-M3-1', status: 'ORDERED' }),
    ], { productionType: 'TRADING' })]),
    order('om4', 'ORD-M4', 'Beta Ltd', 'MANUFACTURING', [line('im4', 'line M4', 4, 500, [
      part('mn4', 'not bought, no supplier yet', 1, 300, { source: 'PROCUREMENT', status: 'NEW' }),
      part('mn4b', 'not bought yet', 2, 150, { source: 'PROCUREMENT', supplierId: 'supb', supplierName: SUP.supb, status: 'NEW' }),
    ])]),
  ],
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
