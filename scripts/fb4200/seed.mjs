// FB4200 (ERP-UI-SUPPLIER-REFUND-ORDERS) made-up data only. usage: node seed.mjs <db.json>
// Two suppliers, two customers, five orders with supplier PO parts; mail off, no outside storage. Every part at 14 percent.
//   ORD-A1 (oa, Alpha Co, WAITING_SUPPLIERS, TRADING line ia1 2 x 1,500): pa1 2 x 500 from Alpha Parts on PO-A1-1, ORDERED, paid 1,140 by sp_a1
//   ORD-B1 (ob, Beta Ltd, WAITING_SUPPLIERS, TRADING line ib1 1 x 2,000): pb1 1 x 1,000 from Alpha Parts on PO-B1-1, ORDERED, 500 paid by sp_b1
//          (sp_b1 = 800: 500 on pb1, 300 left unallocated = Alpha Parts supplier wallet 300)
//   ORD-C1 (oc, Alpha Co, WAITING_SUPPLIERS): pc1 1 x 800 from Beta Metals on PO-C1-1, ORDERED, unpaid (sp_c1 200 unallocated)
//   ORD-D1 (od, Beta Ltd, WAITING_SUPPLIERS): pd1 1 x 300 of Alpha Parts, NEW (never bought, no money)
//   ORD-E1 (oe, Alpha Co, WAITING_SUPPLIERS): pe1 1 x 400 from Alpha Parts on PO-E1-1, ORDERED, paid 456 by sp_e1
// Hand figures at the start: AP Alpha Parts = 1,140 - 1,140 + 1,140 - 500 + 456 - 456 = 640; Beta Metals 912; Alpha Parts wallet 300;
// Beta Metals wallet 200.
import fs from 'node:fs';
const [, , dbPath] = process.argv;
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false });
const SUP = { supa: 'Alpha Parts', supb: 'Beta Metals' };
const part = (id, desc, qty, cost, sup, o = {}) => ({ id, description: desc, componentNumber: 'CMP-' + id, quantity: qty, unit: 'pcs', unitCost: cost, taxPercent: 14, source: 'PROCUREMENT', supplierId: sup, supplierName: SUP[sup], ...o });
const line = (id, desc, qty, price, comps) => ({ id, orderNumber: '1', description: desc, quantity: qty, unit: 'pcs', pricePerUnit: price, taxPercent: 14, productionType: 'TRADING', components: comps });
const order = (id, po, cust, items, date) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'REF-' + po, customerName: cust, orderDate: date, status: 'WAITING_SUPPLIERS', items, payments: [], logs: [] });
const alloc = (oid, no, cid, amount) => ({ orderId: oid, orderNumber: no, componentId: cid, amount });
const db = {
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false, emailConfig: { smtpServer: '', smtpPort: 0 } }],
  users: [u('u1', 'adm1', ['admin']), u('u2', 'mgr1', ['management']), u('u3', 'fin1', ['finance']), u('u4', 'sales1', ['sales']), u('u5', 'proc1', ['procurement'])],
  userGroups: [], modules: [], notifications: [], contracts: [], apiKeys: [], inventory: [], ledger: [],
  supplierPayments: [
    { id: 'sp_a1', supplierId: 'supa', supplierName: SUP.supa, amount: 1140, date: '2026-12-02T10:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', memo: 'PO-A1-1 in full', unallocatedAdvance: 0, allocations: [alloc('oa', 'ORD-A1', 'pa1', 1140)] },
    { id: 'sp_b1', supplierId: 'supa', supplierName: SUP.supa, amount: 800, date: '2026-12-03T10:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', memo: 'PO-B1-1 part + advance', unallocatedAdvance: 300, allocations: [alloc('ob', 'ORD-B1', 'pb1', 500)] },
    { id: 'sp_c1', supplierId: 'supb', supplierName: SUP.supb, amount: 200, date: '2026-12-03T11:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', memo: 'advance', unallocatedAdvance: 200, allocations: [] },
    { id: 'sp_e1', supplierId: 'supa', supplierName: SUP.supa, amount: 456, date: '2026-12-04T10:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', memo: 'PO-E1-1 in full', unallocatedAdvance: 0, allocations: [alloc('oe', 'ORD-E1', 'pe1', 456)] },
  ],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', nameAr: 'الخزينة الرئيسية', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }],
  customers: [{ id: 'cu1', name: 'Alpha Co', walletBalances: {}, walletBalance: 0, logs: [] }, { id: 'cu2', name: 'Beta Ltd', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: Object.entries(SUP).map(([id, name]) => ({ id, name, priceList: [], logs: [] })),
  cnpAccounts: [{ id: 'cnp_freight', name: 'Freight', nameAr: 'شحن', active: true, createdAt: '2026-12-01T00:00:00.000Z', createdBy: 'fin1' }],
  orders: [
    order('oa', 'ORD-A1', 'Alpha Co', [line('ia1', 'line A1', 2, 1500, [part('pa1', 'steel plate', 2, 500, 'supa', { poNumber: 'PO-A1-1', status: 'ORDERED' })])], '2026-12-01T09:00:00.000Z'),
    order('ob', 'ORD-B1', 'Beta Ltd', [line('ib1', 'line B1', 1, 2000, [part('pb1', 'motor', 1, 1000, 'supa', { poNumber: 'PO-B1-1', status: 'ORDERED' })])], '2026-12-01T10:00:00.000Z'),
    order('oc', 'ORD-C1', 'Alpha Co', [line('ic1', 'line C1', 1, 1500, [part('pc1', 'frame', 1, 800, 'supb', { poNumber: 'PO-C1-1', status: 'ORDERED' })])], '2026-12-01T11:00:00.000Z'),
    order('od', 'ORD-D1', 'Beta Ltd', [line('id1', 'line D1', 1, 900, [part('pd1', 'bracket', 1, 300, 'supa', { status: 'NEW' })])], '2026-12-01T12:00:00.000Z'),
    order('oe', 'ORD-E1', 'Alpha Co', [line('ie1', 'line E1', 1, 1000, [part('pe1', 'gear', 1, 400, 'supa', { poNumber: 'PO-E1-1', status: 'ORDERED' })])], '2026-12-01T13:00:00.000Z'),
  ],
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
