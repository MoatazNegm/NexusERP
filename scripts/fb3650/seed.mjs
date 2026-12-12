// FB3650 (round 1332 critical batch, ERP-LEDGER-VAT-UNBOUGHT) made-up data only. usage: node seed.mjs <db.json>
// Orders whose parts are bought (ORDERED / RECEIVED / STOCK), only AWARDED, CANCELLED or still to be bought (NEW, PENDING_OFFER,
// RFP_SENT), one USD order, one booked tax payment; mail off, no outside storage.
// Hand figures (ruling 6: a part not bought, or cancelled, is no cost and gives no input VAT; STOCK and bought parts count):
//   ORD-V1 invoiced: output 1,400; input 280 (ORDERED 2 x 1,000 at 14%) + 25 (RECEIVED 1 x 500 at 5%) = 305 (base 305)
//   ORD-V2 (CX14 shape, both parts AWARDED): input 0 (base 840 + 0)
//   ORD-V3: CANCELLED 400 at 14% no input; ORDERED 600 at 14% = 84 (base 140)
//   ORD-V4: NEW 14, PENDING_OFFER 28, RFP_SENT 42, AWARDED 140 none; STOCK 70 + RECEIVED 98 = 168 (base 392)
//   ORD-V5 USD invoiced at rate 50: output 100 x 14% x 50 = 700; input ORDERED 140 (L.E., not converted); AWARDED 280 none (base 420)
//   ORD-V6 REJECTED: nothing (as before)
//   output 2,100; input 697 (base 2,097); tax paid 100 -> Net VAT 1,303 (base -97)
import fs from 'node:fs';
const [, , dbPath, variant] = process.argv; // variant 'B' (section B, second server): the data below plus ORD-V7..V9 and three more suppliers
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false });
const SUP = { sup14: 'Full Vat Supplies', sup5: 'Five Pct Supplies', sup0: 'Zero Vat Supplies' };
if (variant === 'B') Object.assign(SUP, { suprej: 'Rejected Only Supplies', supkept: 'Kept Po Supplies', supcan: 'Cancelled Only Supplies' });
const comp = (id, sup, qty, cost, tax, status, o = {}) => ({ id, description: 'part ' + id, componentNumber: 'CMP-' + id, source: 'PROCUREMENT', supplierId: sup, supplierName: SUP[sup], quantity: qty, unit: 'pcs', unitCost: cost, taxPercent: tax, status, ...o });
const line = (id, desc, qty, price, comps, o = {}) => ({ id, orderNumber: '1', description: desc, quantity: qty, unit: 'pcs', pricePerUnit: price, taxPercent: 14, productionType: 'TRADING', components: comps, ...o });
const order = (id, po, cust, status, items, o = {}) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'REF-' + po, customerName: cust, orderDate: '2026-12-05T09:00:00.000Z', status, items, payments: [], logs: [], ...o });
const db = {
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false, emailConfig: { smtpServer: '', smtpPort: 0 } }],
  users: [u('u1', 'adm1', ['admin']), u('u2', 'mgr1', ['management']), u('u3', 'fin1', ['finance']), u('u4', 'sales1', ['sales'])],
  userGroups: [], modules: [], inventory: [], notifications: [], contracts: [], apiKeys: [], supplierPayments: [],
  ledger: [
    { id: 'lg_tax1', type: 'COST', date: '2026-12-06T10:00:00.000Z', amount: 100, category: 'Tax Settlement', fromAccount: 'Main Cash', toAccount: 'Tax Authority / مصلحة الضرائب', moneyAccount: 'ma_cash', description: 'VAT paid for November (made up)', user: 'fin1' },
  ],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', nameAr: 'الخزينة الرئيسية', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }],
  customers: [{ id: 'cu1', name: 'Alpha Co', walletBalances: {}, walletBalance: 0, logs: [] }, { id: 'cu2', name: 'Beta Ltd', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: Object.entries(SUP).map(([id, name]) => ({ id, name, priceList: [], logs: [] })),
  orders: [
    order('ov1', 'ORD-V1', 'Alpha Co', 'INVOICED', [line('iv1', 'line V1', 1, 10000, [
      comp('cv1o', 'sup14', 2, 1000, 14, 'ORDERED', { poNumber: 'PO-V1-1' }),
      comp('cv1r', 'sup5', 1, 500, 5, 'RECEIVED', { poNumber: 'PO-V1-2', receivedQty: 1 }),
    ])], { invoiceNumber: 'INV-V1' }),
    order('ov2', 'ORD-V2', 'Beta Ltd', 'WAITING_SUPPLIERS', [line('iv2', 'line V2', 1, 10000, [
      comp('cv2a', 'sup14', 1, 6000, 14, 'AWARDED'), comp('cv2b', 'sup0', 1, 3500, 0, 'AWARDED'),
    ])]),
    order('ov3', 'ORD-V3', 'Alpha Co', 'WAITING_SUPPLIERS', [line('iv3', 'line V3', 1, 5000, [
      comp('cv3x', 'sup14', 1, 400, 14, 'CANCELLED', { poNumber: 'PO-V3-X' }), comp('cv3o', 'sup14', 1, 600, 14, 'ORDERED', { poNumber: 'PO-V3-1' }),
    ])]),
    order('ov4', 'ORD-V4', 'Alpha Co', 'WAITING_SUPPLIERS', [line('iv4', 'line V4', 1, 20000, [
      comp('cv4n', 'sup14', 1, 100, 14, 'NEW'), comp('cv4p', 'sup14', 1, 200, 14, 'PENDING_OFFER'), comp('cv4f', 'sup14', 1, 300, 14, 'RFP_SENT'),
      comp('cv4a', 'sup14', 1, 1000, 14, 'AWARDED'), comp('cv4s', 'sup14', 1, 500, 14, 'NEW', { source: 'STOCK' }),
      comp('cv4r', 'sup14', 1, 700, 14, 'RECEIVED', { poNumber: 'PO-V4-1', receivedQty: 1 }),
    ])]),
    order('ov5', 'ORD-V5', 'Alpha Co', 'INVOICED', [line('iv5', 'line V5', 1, 100, [
      comp('cv5o', 'sup14', 1, 1000, 14, 'ORDERED', { poNumber: 'PO-V5-1' }), comp('cv5a', 'sup14', 1, 2000, 14, 'AWARDED'),
    ])], { invoiceNumber: 'INV-V5', currency: 'USD', conversionRate: 50 }),
    order('ov6', 'ORD-V6', 'Beta Ltd', 'REJECTED', [line('iv6', 'line V6', 1, 3000, [comp('cv6o', 'sup14', 1, 1000, 14, 'ORDERED', { poNumber: 'PO-V6-1' })])]),
  ],
};
// Section B data variant (round 1332 round 2, M1 supplier AP master table and M2 Ledger cost lines), on top of the data above:
//   ORD-V7 REJECTED (cancelled order, nothing kept): ORDERED 1 x 800 at 14 on PO-V7-1 (Rejected Only Supplies) -> no AP, no cost
//   ORD-V8 REJECTED, its cancel KEPT the delivered PO-V8-1 (RECEIVED 1 x 1,000 at 14, Kept Po Supplies) -> AP 1,140, kept PO cost 1,140
//   ORD-V9 open (WAITING_SUPPLIERS, line 1 x 3,000): CANCELLED 1 x 900 at 14 on PO-V9-X and AWARDED 1 x 400 at 14 (Cancelled Only
//   Supplies) -> no AP, no cost (WIP stays 1,800; Pipeline Projected + 3,000)
if (variant === 'B') db.orders.push(
  order('ov7', 'ORD-V7', 'Beta Ltd', 'REJECTED', [line('iv7', 'line V7', 1, 4000, [comp('cv7o', 'suprej', 1, 800, 14, 'ORDERED', { poNumber: 'PO-V7-1' })])]),
  order('ov8', 'ORD-V8', 'Beta Ltd', 'REJECTED', [line('iv8', 'line V8', 1, 2000, [comp('cv8k', 'supkept', 1, 1000, 14, 'RECEIVED', { poNumber: 'PO-V8-1', receivedQty: 1, keptOnOrderCancel: true })])]),
  order('ov9', 'ORD-V9', 'Alpha Co', 'WAITING_SUPPLIERS', [line('iv9', 'line V9', 1, 3000, [
    comp('cv9x', 'supcan', 1, 900, 14, 'CANCELLED', { poNumber: 'PO-V9-X' }), comp('cv9a', 'supcan', 1, 400, 14, 'AWARDED'),
  ])]),
);
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
