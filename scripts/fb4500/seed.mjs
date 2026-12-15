// FB4500 (non-critical batch 1347) made-up data only. usage: node seed.mjs <db.json>
// Two suppliers, two customers, made-up orders; mail off, no outside storage. Every part at 14 percent.
//  Section A (input checks on the server):
//   ORD-A (oa, Alpha Co, WAITING_SUPPLIERS, TRADING line ia 2 x 1,500): pa1 PENDING_OFFER 2 x 500 (no supplier), pa2 AWARDED 1 x 100 of
//          Alpha Parts (no PO yet)
//   ORD-O (oo, Beta Ltd, WAITING_SUPPLIERS, OUTSOURCING line io 1 x 5,000): po1 PENDING_OFFER 1 x 1,000 (outsourcing: no supplier)
//   ORD-P (op, Alpha Co, WAITING_SUPPLIERS, TRADING line ip 1 x 1,000): pp1 ORDERED 1 x 400 of Alpha Parts on PO-P-1 (payments go here)
//   ORD-L (ol, Beta Ltd, WAITING_SUPPLIERS, TRADING lines il1 1 x 900 and il2 1 x 800): pl1 / pl2 NEW (line edits)
//  Section B (stock part fully allocated; ERP-QTY-500PCT):
//   STK-1 (os, Internal Stock, ref STOCK-1, WAITING_SUPPLIERS, MANUFACTURING line is 5 x 0): ps1 ORDERED 5 x 60 of Beta Metals on PO-S-1
//   ORD-Q (oq, Beta Ltd, WAITING_SUPPLIERS, TRADING line iq 5 x 200): pq1 NEW 5 x 60 (no supplier yet; takes the stock)
//  Section H (hub and stock; every part of Beta Metals):
//   ORD-H1 (oh1, Beta Ltd, TRADING line ih1 2 x 500): h1a ORDERED 2 x 100 on PO-H1-1, h1b ORDERED 2 x 50 on PO-H1-2
//   ORD-H2 (oh2, Beta Ltd, TRADING line ih2 4 x 300): h2a ORDERED 4 x 50 on PO-H2-1, h2b ORDERED 4 x 20 on PO-H2-2 (a kit of two parts)
//   ORD-H3 (oh3, Beta Ltd, TRADING line ih3 2 x 500): h3a ORDERED 2 x 100 on PO-H3-1
//   ORD-H4 (oh4, Beta Ltd, TRADING line ih4 2 x 500): h4a ORDERED 2 x 100 on PO-H4-1
//   ORD-M1 (om1, Alpha Co, MANUFACTURING line im1 2 x 3,000): m1 RECEIVED 4 x 250 on PO-M1-1 (stock inM1 4, 4 reserved)
//   ORD-M4 (om4, Beta Ltd, MANUFACTURING line im4 1 x 800): m4 own stock 4 x 50 (stock inM4 10, 4 reserved), no supplier, no PO
//  Section C (ERP-1329-NICE 1/2): supplier payment sp_nofill 300 to Beta Metals stored WITHOUT unallocatedAdvance (older data), refund
//   record sp_ref0 -40 without it, payment sp_has0 80 with a stored advance of 0
//  Section U (screens): ORD-Z (oz, Alpha Co, MANUFACTURING): line iz1 'Zero line' 3 x 100 lowered to 0, iz2 'Two line' 5 x 40 lowered
//   to 2, iz3 'Plain line' 3 x 1,234.50 (parts NEW); ORD-U (ou, Beta Ltd): part pu1 with the unreadable stored unit cost text "1,000"
//   supplier payment sp_adv: 500 to Alpha Parts, unallocated (its general wallet 500)
import fs from 'node:fs';
const [, , dbPath] = process.argv;
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false });
const SUP = { supa: 'Alpha Parts', supb: 'Beta Metals' };
const part = (id, desc, qty, cost, sup, o = {}) => ({ id, description: desc, componentNumber: 'CMP-' + id, quantity: qty, unit: 'pcs', unitCost: cost, taxPercent: 14, source: 'PROCUREMENT', ...(sup ? { supplierId: sup, supplierName: SUP[sup] } : {}), ...o });
const line = (id, desc, qty, price, comps, type = 'TRADING') => ({ id, orderNumber: '1', description: desc, quantity: qty, unit: 'pcs', pricePerUnit: price, taxPercent: 14, productionType: type, components: comps });
const order = (id, po, cust, items, date, o = {}) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'REF-' + po, customerName: cust, orderDate: date, status: 'WAITING_SUPPLIERS', items, payments: [], logs: [], ...o });
const inv = (id, sku, desc, qty, reserved, cost, o = {}) => ({ id, sku, description: desc, unit: 'pcs', quantityInStock: qty, quantityReserved: reserved, lastCost: cost, logs: [], ...o });
const B = (o = {}) => ({ supplierId: 'supb', supplierName: SUP.supb, ...o });
const mline = (id, desc, qty, price, comps) => ({ ...line(id, desc, qty, price, comps, 'MANUFACTURING'), manufacturedQty: 0 });
const db = {
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false, emailConfig: { smtpServer: '', smtpPort: 0 }, minimumMarginPct: 1 }],
  users: [u('u1', 'adm1', ['admin']), u('u2', 'mgr1', ['management']), u('u3', 'fin1', ['finance']), u('u4', 'sales1', ['sales']), u('u5', 'proc1', ['procurement'])],
  userGroups: [], modules: [], notifications: [], contracts: [], apiKeys: [], ledger: [],
  inventory: [inv('inM1', 'SKU-M1', 'bought plate', 4, 4, 250, { poNumber: 'PO-M1-1', orderRef: 'ORD-M1' }), inv('inM4', 'SKU-M4', 'stock spring', 10, 4, 50)],
  supplierPayments: [
    { id: 'sp_nofill', supplierId: 'supb', supplierName: SUP.supb, amount: 300, date: '2026-12-02T11:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', memo: 'older advance', allocations: [] },
    { id: 'sp_ref0', supplierId: 'supb', supplierName: SUP.supb, amount: -40, isRefund: true, date: '2026-12-02T12:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', memo: 'older refund', allocations: [] },
    { id: 'sp_has0', supplierId: 'supb', supplierName: SUP.supb, amount: 80, date: '2026-12-02T12:30:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', memo: 'fully allocated earlier', unallocatedAdvance: 0, allocations: [] },
    { id: 'sp_adv', supplierId: 'supa', supplierName: SUP.supa, amount: 500, date: '2026-12-02T10:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', memo: 'advance', unallocatedAdvance: 500, allocations: [] },
  ],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', nameAr: 'الخزينة الرئيسية', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }],
  customers: [{ id: 'cu1', name: 'Alpha Co', walletBalances: {}, walletBalance: 0, logs: [] }, { id: 'cu2', name: 'Beta Ltd', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: Object.entries(SUP).map(([id, name]) => ({ id, name, priceList: [], logs: [] })),
  orders: [
    order('oa', 'ORD-A', 'Alpha Co', [line('ia', 'line A', 2, 1500, [part('pa1', 'steel plate', 2, 500, null, { status: 'PENDING_OFFER' }), part('pa2', 'bolt', 1, 100, 'supa', { status: 'AWARDED' })])], '2026-12-01T09:00:00.000Z'),
    order('oo', 'ORD-O', 'Beta Ltd', [line('io', 'install crew', 1, 5000, [part('po1', 'crew days', 1, 1000, null, { status: 'PENDING_OFFER' })], 'OUTSOURCING')], '2026-12-01T10:00:00.000Z'),
    order('op', 'ORD-P', 'Alpha Co', [line('ip', 'line P', 1, 1000, [part('pp1', 'gear', 1, 400, 'supa', { status: 'ORDERED', poNumber: 'PO-P-1' })])], '2026-12-01T11:00:00.000Z'),
    order('os', 'STK-1', 'Internal Stock', [line('is', 'stock bolts', 5, 0, [part('ps1', 'bolt M8', 5, 60, 'supb', { status: 'ORDERED', poNumber: 'PO-S-1' })], 'MANUFACTURING')], '2026-12-01T08:00:00.000Z', { customerReferenceNumber: 'STOCK-1' }),
    order('oq', 'ORD-Q', 'Beta Ltd', [line('iq', 'line Q', 5, 200, [part('pq1', 'bolt M8', 5, 60, null, { status: 'NEW' })])], '2026-12-01T08:30:00.000Z'),
    order('oh1', 'ORD-H1', 'Beta Ltd', [line('ih1', 'line H1', 2, 500, [part('h1a', 'hinge', 2, 100, 'supb', { status: 'ORDERED', poNumber: 'PO-H1-1' }), part('h1b', 'latch', 2, 50, 'supb', { status: 'ORDERED', poNumber: 'PO-H1-2' })])], '2026-12-02T08:00:00.000Z'),
    order('oh2', 'ORD-H2', 'Beta Ltd', [line('ih2', 'line H2', 4, 300, [part('h2a', 'bolt', 4, 50, 'supb', { status: 'ORDERED', poNumber: 'PO-H2-1' }), part('h2b', 'nut', 4, 20, 'supb', { status: 'ORDERED', poNumber: 'PO-H2-2' })])], '2026-12-02T08:10:00.000Z'),
    order('oh3', 'ORD-H3', 'Beta Ltd', [line('ih3', 'line H3', 2, 500, [part('h3a', 'panel', 2, 100, 'supb', { status: 'ORDERED', poNumber: 'PO-H3-1' })])], '2026-12-02T08:20:00.000Z'),
    order('oh4', 'ORD-H4', 'Beta Ltd', [line('ih4', 'line H4', 2, 500, [part('h4a', 'lamp', 2, 100, 'supb', { status: 'ORDERED', poNumber: 'PO-H4-1' })])], '2026-12-02T08:30:00.000Z'),
    order('om1', 'ORD-M1', 'Alpha Co', [mline('im1', 'line M1', 2, 3000, [part('m1', 'bought plate', 4, 250, 'supb', { poNumber: 'PO-M1-1', status: 'RECEIVED', receivedQty: 4, inventoryItemId: 'inM1', stockBooked: 4, procurementStartedAt: '2026-12-01T09:00:00.000Z' })])], '2026-12-02T09:00:00.000Z', { status: 'MANUFACTURING' }),
    order('om4', 'ORD-M4', 'Beta Ltd', [mline('im4', 'line M4', 1, 800, [part('m4', 'stock spring', 4, 50, null, { source: 'STOCK', inventoryItemId: 'inM4', status: 'RESERVED' })])], '2026-12-02T09:10:00.000Z', { status: 'MANUFACTURING' }),
    order('oz', 'ORD-Z', 'Alpha Co', [{ ...mline('iz1', 'Zero line', 3, 100, [part('z1', 'shim', 3, 10, null, { status: 'NEW' })]), alteredQty: 0 }, { ...mline('iz2', 'Two line', 5, 40, [part('z2', 'pin', 5, 4, null, { status: 'NEW' })]), alteredQty: 2 }, mline('iz3', 'Plain line', 3, 1234.5, [part('z3', 'cap', 3, 100, null, { status: 'NEW' })])], '2026-12-02T10:00:00.000Z', { status: 'MANUFACTURING' }),
    order('ou', 'ORD-U', 'Beta Ltd', [line('iu', 'line U', 1, 900, [part('pu1', 'odd part', 1, '1,000', null, { status: 'NEW' })])], '2026-12-02T10:10:00.000Z'),
    order('ol', 'ORD-L', 'Beta Ltd', [line('il1', 'line L1', 1, 900, [part('pl1', 'frame', 1, 300, null, { status: 'NEW' })]), line('il2', 'line L2', 1, 800, [part('pl2', 'cover', 1, 200, null, { status: 'NEW' })])], '2026-12-01T12:00:00.000Z'),
  ],
};
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
