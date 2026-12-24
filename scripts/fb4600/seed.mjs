// FB3710 (round 1334 critical batch: ERP-MFG-COMPLETE-UNBOUGHT-PARTS + ERP-MFG-RELEASE-PO-AP-DROP) made-up data only.
// usage: node seed.mjs <db.json> [stale]   ('stale' adds the section C orders whose parts an older version already set to 'Manufactured')
// Three suppliers, made-up orders in production and their stock; the check scripts drive production through the app. Mail off.
//  Section A (parts never bought on an order whose production completes):
//   ORD-A1 (Alpha Co, MANUFACTURING, line ia1 1 x 5,000 MANUFACTURING), every part at 14 percent:
//     a_new  NEW 1 x 300 of Beta Metals (supb)                 -> no PO: no AP (was 342 to Beta Metals once 'Manufactured')
//     a_can  CANCELLED 1 x 400 of Alpha Parts, PO-A1-9 cancelled -> no AP (was 456 again)
//     a_rfp  RFP_SENT 1 x 50 of Beta Metals                    -> no AP (was 57)
//     a_pend PENDING_OFFER 1 x 100, no supplier                 -> no AP (was 'Unknown' 114)
//     a_awd  AWARDED 1 x 200 of Alpha Parts                      -> no AP (was 228)
//     a_buy  RECEIVED 2 x 100 of Alpha Parts on PO-A1-1 (stock inA, 2 reserved) -> bought: AP 228, becomes Manufactured
//     a_stk  own stock 1 x 100 (stock inS, no supplier, no PO)   -> consumed, becomes Manufactured, no AP
//   ORD-A2 (Beta Ltd, MANUFACTURING, line ia2 2 x 1,000): a2_new NEW 1 x 500 of Beta Metals; a2_buy ORDERED 1 x 150 of Beta Metals on
//     PO-A2-1 (bought, not delivered: AP 171) -> finished by 'finish-production'
//   ORD-A3 (Beta Ltd, WAITING_SUPPLIERS, TRADING line ia3 1 x 900): a3_rec RECEIVED 1 x 100 of Alpha Parts on PO-A3-1 (AP 114), a3_new NEW
//     1 x 60 of Beta Metals, a3_can CANCELLED 1 x 40 (PO-A3-9) -> the trading move to the hub must leave a3_new / a3_can as they are
//   AP before production (section A): Alpha Parts 228 + 114 + Beta Metals 171 = 513. Report cost of ORD-A1 = 200 + 100 = 300.
//  Section B (bought PO lot partly used, the rest released to free stock):
//   ORD-B1 (Alpha Co, MANUFACTURING, line ib1 2 x 3,000): b1 RECEIVED 4 x 250 of Alpha Parts on PO-B1-1 (stock inB1 4, 4 reserved), unpaid -> AP 1,140
//   ORD-B2 (Beta Ltd, MANUFACTURING, line ib2 1 x 2,000): b2 RECEIVED 2 x 300 of Beta Metals on PO-B2-1 (stock inB2 2, 2 reserved) -> AP 684
//   ORD-B3 (Alpha Co, MANUFACTURING, line ib3 1 x 1,500): b3 RECEIVED 3 x 100 of Gamma Tools on PO-B3-1 (stock inB3 3, 3 reserved), paid 342
//     in full by supplier payment sp_b3 -> AP 0
//   ORD-B4 (Beta Ltd, MANUFACTURING, line ib4 1 x 800): b4 own stock 4 x 50 (stock inB4 10, 4 reserved), no supplier, no PO -> no AP
//   AP before production (section B): Alpha Parts 1,140 + Beta Metals 684 = 1,824 (Gamma Tools 0).
//  Section C ('stale', older data): ORD-C1 parts already 'Manufactured' by an older version although never bought (c_new no PO, c_can
//   cancelled PO-C1-9, nothing received), next to a bought part c_buy (PO-C1-1, received) that is rightly 'Manufactured'.
import fs from 'node:fs';
const [, , dbPath, variantArg0] = process.argv;
// Section Q1 ('qold', round 1341 round 2): the stored data the BASE code (v1.0001340) wrote from variant j with oldq-make.mjs (older paid
// allocations from stock, payments made through its supplier payment PO list); copied as it is.
if (variantArg0 === 'qold') { fs.copyFileSync(new URL('./oldq-db.json', import.meta.url), dbPath); process.exit(0); }
// Section R ('rold', round 1341 round 3): the stored data the BASE code (v1.0001340) wrote from variant q with oldr-make.mjs (stock parts
// whose used units it left NEW / PENDING_OFFER with quantity 0, one labeled field set by its --post step); copied as it is.
if (variantArg0 === 'rold') { fs.copyFileSync(new URL('./oldr-db.json', import.meta.url), dbPath); process.exit(0); }
// Section S2 ('sold', round 1342): the stored data the BASE code (v1.0001341) wrote from variant s with olds-make.mjs (stock orders ORD-Z9 /
// ORD-Z10 cancelled after the order that used their units: the paid money left on the supplier general wallet, see olds-make.mjs)
if (variantArg0 === 'sold') { fs.copyFileSync(new URL('./olds-db.json', import.meta.url), dbPath); process.exit(0); }
// Section T2 ('told', round 1343): the stored data the BASE code (v1.0001342) wrote from variant t with oldt-make.mjs (stock orders ORD-K14 /
// ORD-K15 cancelled with delivered in-transit entries on ORD-E14 / ORD-E15); copied as it is
if (variantArg0 === 'told') { fs.copyFileSync(new URL('./oldt-db.json', import.meta.url), dbPath); process.exit(0); }
const variantArg = variantArg0 === 'p' ? 'o' : ((variantArg0 === 'q' || variantArg0 === 's' || variantArg0 === 't') ? 'j' : variantArg0); // section P ('p', round 1341) = the variant o data + its own block at the end; section Q2 ('q', round 1341 round 2) = the variant j data + its own block
const variant = (variantArg === 'k' || variantArg === 'l' || variantArg === 'm' || variantArg === 'n' || variantArg === 'o') ? 'j' : variantArg; // sections K ('k', round 1337 round 2), L ('l', round 1338), M ('m', round 1339) and N ('n', round 1340) start from the variant j data
const u = (id, username, roles) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false });
const SUP = { supa: 'Alpha Parts', supb: 'Beta Metals', supc: 'Gamma Tools' };
const S = (id) => ({ supplierId: id, supplierName: SUP[id] });
const part = (id, desc, qty, cost, o = {}) => ({ id, description: desc, componentNumber: 'CMP-' + id, quantity: qty, unit: 'pcs', unitCost: cost, taxPercent: 14, ...o });
const line = (id, desc, qty, price, comps, o = {}) => ({ id, orderNumber: '1', description: desc, quantity: qty, unit: 'pcs', pricePerUnit: price, taxPercent: 14, productionType: 'MANUFACTURING', manufacturedQty: 0, components: comps, ...o });
const order = (id, po, cust, status, items, o = {}) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'REF-' + po, customerName: cust, orderDate: '2026-12-05T09:00:00.000Z', status, items, payments: [], logs: [], ...o });
const inv = (id, sku, desc, qty, reserved, cost, o = {}) => ({ id, sku, description: desc, unit: 'pcs', quantityInStock: qty, quantityReserved: reserved, lastCost: cost, logs: [], ...o });
const rec = (po, invId, qty, o = {}) => ({ source: 'PROCUREMENT', poNumber: po, status: 'RECEIVED', receivedQty: qty, inventoryItemId: invId, stockBooked: qty, procurementStartedAt: '2026-12-01T09:00:00.000Z', ...o });
const db = {
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Factory', ledgerAccounts: ['Office Rent'], emailAlertsEnabled: false, emailConfig: { smtpServer: '', smtpPort: 0 } }],
  users: [u('u1', 'adm1', ['admin']), u('u2', 'mgr1', ['management']), u('u3', 'fin1', ['finance']), u('u4', 'sales1', ['sales'])],
  userGroups: [], modules: [], notifications: [], contracts: [], apiKeys: [],
  inventory: [
    inv('inA', 'SKU-A-BUY', 'bought bracket', 2, 2, 100, { poNumber: 'PO-A1-1', orderRef: 'ORD-A1' }),
    inv('inS', 'SKU-STK', 'stock washer', 10, 1, 100),
    inv('inB1', 'SKU-B1', 'bought plate', 4, 4, 250, { poNumber: 'PO-B1-1', orderRef: 'ORD-B1' }),
    inv('inB2', 'SKU-B2', 'bought shaft', 2, 2, 300, { poNumber: 'PO-B2-1', orderRef: 'ORD-B2' }),
    inv('inB3', 'SKU-B3', 'bought gear', 3, 3, 100, { poNumber: 'PO-B3-1', orderRef: 'ORD-B3' }),
    inv('inB4', 'SKU-B4', 'stock spring', 10, 4, 50),
  ],
  supplierPayments: [
    { id: 'sp_b3', supplierId: 'supc', supplierName: SUP.supc, amount: 342, date: '2026-12-06T10:00:00.000Z', moneyAccount: 'ma_bank', user: 'fin1', unallocatedAdvance: 0,
      allocations: [{ orderId: 'ob3', orderNumber: 'ORD-B3', componentId: 'b3', amount: 342 }] },
  ],
  ledger: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', nameAr: 'الخزينة الرئيسية', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }],
  customers: [{ id: 'cu1', name: 'Alpha Co', walletBalances: {}, walletBalance: 0, logs: [] }, { id: 'cu2', name: 'Beta Ltd', walletBalances: {}, walletBalance: 0, logs: [] }],
  suppliers: Object.entries(SUP).map(([id, name]) => ({ id, name, priceList: [], logs: [] })),
  orders: [
    order('oa1', 'ORD-A1', 'Alpha Co', 'MANUFACTURING', [line('ia1', 'line A1', 1, 5000, [
      part('a_new', 'not bought, supplier picked', 1, 300, { source: 'PROCUREMENT', status: 'NEW', ...S('supb') }),
      part('a_can', 'cancelled PO part', 1, 400, { source: 'PROCUREMENT', status: 'CANCELLED', poNumber: 'PO-A1-9', ...S('supa') }),
      part('a_rfp', 'asked for offers', 1, 50, { source: 'PROCUREMENT', status: 'RFP_SENT', ...S('supb') }),
      part('a_pend', 'waiting for an offer, no supplier', 1, 100, { source: 'PROCUREMENT', status: 'PENDING_OFFER' }),
      part('a_awd', 'awarded, no PO issued', 1, 200, { source: 'PROCUREMENT', status: 'AWARDED', ...S('supa') }),
      part('a_buy', 'bought bracket', 2, 100, { ...rec('PO-A1-1', 'inA', 2), ...S('supa') }),
      part('a_stk', 'stock washer', 1, 100, { source: 'STOCK', inventoryItemId: 'inS', status: 'RESERVED' }),
    ])]),
    order('oa2', 'ORD-A2', 'Beta Ltd', 'MANUFACTURING', [line('ia2', 'line A2', 2, 1000, [
      part('a2_new', 'not bought yet', 1, 500, { source: 'PROCUREMENT', status: 'NEW', ...S('supb') }),
      part('a2_buy', 'ordered rod', 1, 150, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: 'PO-A2-1', procurementStartedAt: '2026-12-02T09:00:00.000Z', ...S('supb') }),
    ])]),
    order('oa3', 'ORD-A3', 'Beta Ltd', 'WAITING_SUPPLIERS', [line('ia3', 'line A3', 1, 900, [
      part('a3_rec', 'received cable', 1, 100, { ...rec('PO-A3-1', null, 1), inventoryItemId: undefined, ...S('supa') }),
      part('a3_new', 'not bought clip', 1, 60, { source: 'PROCUREMENT', status: 'NEW', ...S('supb') }),
      part('a3_can', 'cancelled PO tape', 1, 40, { source: 'PROCUREMENT', status: 'CANCELLED', poNumber: 'PO-A3-9', ...S('supb') }),
    ], { productionType: 'TRADING' })]),
    order('ob1', 'ORD-B1', 'Alpha Co', 'MANUFACTURING', [line('ib1', 'line B1', 2, 3000, [part('b1', 'bought plate', 4, 250, { ...rec('PO-B1-1', 'inB1', 4), ...S('supa') })])]),
    order('ob2', 'ORD-B2', 'Beta Ltd', 'MANUFACTURING', [line('ib2', 'line B2', 1, 2000, [part('b2', 'bought shaft', 2, 300, { ...rec('PO-B2-1', 'inB2', 2), ...S('supb') })])]),
    order('ob3', 'ORD-B3', 'Alpha Co', 'MANUFACTURING', [line('ib3', 'line B3', 1, 1500, [part('b3', 'bought gear', 3, 100, { ...rec('PO-B3-1', 'inB3', 3), ...S('supc') })])]),
    order('ob4', 'ORD-B4', 'Beta Ltd', 'MANUFACTURING', [line('ib4', 'line B4', 1, 800, [part('b4', 'stock spring', 4, 50, { source: 'STOCK', inventoryItemId: 'inB4', status: 'RESERVED' })])]),
  ],
};
if (variant === 'stale') {
  db.orders.push(order('oc1', 'ORD-C1', 'Alpha Co', 'MANUFACTURING_COMPLETED', [line('ic1', 'line C1', 1, 4000, [
    part('c_new', 'never bought', 1, 300, { source: 'PROCUREMENT', status: 'Manufactured', ...S('supb') }),
    part('c_can', 'cancelled PO part', 1, 400, { source: 'PROCUREMENT', status: 'Manufactured', poNumber: 'PO-C1-9', ...S('supa') }),
    part('c_buy', 'bought bracket', 2, 100, { ...rec('PO-C1-1', 'inA', 2), status: 'Manufactured', ...S('supa') }),
    part('c_stk', 'stock washer', 1, 100, { source: 'CONSUMED', inventoryItemId: 'inS', consumedQty: 1, status: 'Manufactured' }),
  ], { manufacturedQty: 1, status: 'Manufactured' })], { logs: [{ id: 'l1', timestamp: '2026-12-03T09:00:00.000Z', message: 'Supplier PO PO-C1-9 cancelled for: cancelled PO part', status: 'MANUFACTURING', user: 'adm1' }] }));
}
// Section G ('g', round 5): one more made-up order ORD-A9 (Gamma Co, MANUFACTURING, line ia9 1 x 700) with an own-stock part a9_stk
// 'bought bracket from stock' 1 unit RESERVED on the same stock row inA (inA becomes 3 in stock, 3 reserved), so a cancel of ORD-A1 that
// released the consumed bracket's units a second time would show on another order's reservation; and ORD-A8 (Gamma Co, MANUFACTURING,
// line ia8 1 x 900) with a8_buy 'bought bolt' RECEIVED 3 x 100 of Gamma Tools on PO-A8-1 (stock inG 3, 3 reserved), unpaid -> AP 342,
// for a part used in part only (its source stays PROCUREMENT).
if (variant === 'g' || variant === 'h' || variant === 'i' || variant === 'j') { // section H ('h', round 1335) and section I ('i', round 1336) start from the same data
  const a = db.inventory.find(i => i.id === 'inA'); a.quantityInStock = 3; a.quantityReserved = 3;
  db.inventory.push(inv('inG', 'SKU-G', 'bought bolt', 3, 3, 100, { poNumber: 'PO-A8-1', orderRef: 'ORD-A8' }));
  db.customers.push({ id: 'cu3', name: 'Gamma Co', walletBalances: {}, walletBalance: 0, logs: [] });
  db.orders.push(order('oa9', 'ORD-A9', 'Gamma Co', 'MANUFACTURING', [line('ia9', 'line A9', 1, 700, [
    part('a9_stk', 'bought bracket from stock', 1, 100, { source: 'STOCK', inventoryItemId: 'inA', status: 'RESERVED' })])]));
  db.orders.push(order('oa8', 'ORD-A8', 'Gamma Co', 'MANUFACTURING', [line('ia8', 'line A8', 1, 900, [
    part('a8_buy', 'bought bolt', 3, 100, { ...rec('PO-A8-1', 'inG', 3), ...S('supc') })])]));
}
// Section H ('h', round 1335, ERP-P1-LINE-LOWER-STOCK): the variant g data plus ORD-H1 (Gamma Co, MANUFACTURING, line ih1 3 x 1,000) with
// own-stock part h_stk 'stock bolt' 6 x 50 RESERVED on stock row inH (10 in stock, 6 reserved); ORD-H2 (Gamma Co, MANUFACTURING, line
// ih2 2 x 500) with own-stock part h2_stk 'stock nut' 4 x 50 RESERVED on stock row inH2 (10 in stock, 4 reserved); ORD-H3 (Gamma Co,
// MANUFACTURING_COMPLETED, line ih3) as an older version left it: line quantity 1 although 2 units were made, part h3_stk 'stock pin'
// 2 x 50 used whole (source CONSUMED) on stock row inH3 (5 in stock, 0 reserved).
if (variant === 'h' || variant === 'i' || variant === 'j') {
  db.inventory.push(inv('inH', 'SKU-H', 'stock bolt', 10, 6, 50), inv('inH2', 'SKU-H2', 'stock nut', 10, 4, 50), inv('inH3', 'SKU-H3', 'stock pin', 5, 0, 50));
  db.orders.push(order('oh1', 'ORD-H1', 'Gamma Co', 'MANUFACTURING', [line('ih1', 'line H1', 3, 1000, [
    part('h_stk', 'stock bolt', 6, 50, { source: 'STOCK', inventoryItemId: 'inH', status: 'RESERVED' })])]));
  db.orders.push(order('oh2', 'ORD-H2', 'Gamma Co', 'MANUFACTURING', [line('ih2', 'line H2', 2, 500, [
    part('h2_stk', 'stock nut', 4, 50, { source: 'STOCK', inventoryItemId: 'inH2', status: 'RESERVED' })])]));
  db.orders.push(order('oh3', 'ORD-H3', 'Gamma Co', 'MANUFACTURING_COMPLETED', [line('ih3', 'line H3', 1, 900, [
    part('h3_stk', 'stock pin', 2, 50, { source: 'CONSUMED', inventoryItemId: 'inH3', status: 'Manufactured', consumedQty: 2 })], { manufacturedQty: 2, status: 'Manufactured' })]));
}
// Section I ('i', round 1336, ERP-1336-C1 / C2): the variant h data plus five stock orders ORD-S1 .. ORD-S5 (Internal Stock, STOCK-OS1 ..,
// TRADING line is<k>), each holding stock part s<k> 'stock rod <k>' 5 x 40 received on PO-S<k>-1 of Beta Metals (stock row inV<k>: 5 in
// stock, 5 reserved by the stock order), and twelve made-up orders ORD-V1 .. ORD-V12 of Gamma Co (MANUFACTURING, line iv<n> 2 x 1,000, no
// parts) that take allocations from them. One more made-up user wh1 (warehouse role only: may not cancel or roll back an order).
if (variant === 'i' || variant === 'j') {
  db.users.push(u('u5', 'wh1', ['warehouse']));
  db.customers.push({ id: 'cu9', name: 'Internal Stock', walletBalances: {}, walletBalance: 0, logs: [] });
  for (let k = 1; k <= 5; k++) {
    db.inventory.push(inv('inV' + k, 'SKU-V' + k, 'stock rod ' + k, 5, 5, 40, { poNumber: `PO-S${k}-1`, orderRef: 'ORD-S' + k }));
    db.orders.push(order('os' + k, 'ORD-S' + k, 'Internal Stock', 'WAITING_SUPPLIERS', [line('is' + k, 'stock rods ' + k, 5, 0, [
      part('s' + k, 'stock rod ' + k, 5, 40, { ...rec(`PO-S${k}-1`, 'inV' + k, 5), ...S('supb') })], { productionType: 'TRADING' })], { customerReferenceNumber: 'STOCK-OS' + k }));
  }
  for (let n = 1; n <= 12; n++) db.orders.push(order('ov' + n, 'ORD-V' + n, 'Gamma Co', 'MANUFACTURING', [line('iv' + n, 'line V' + n, 2, 1000, [])]));
}
// Section J ('j', round 1337, ERP-1337-C4 / C5): the variant i data plus
//   ORD-J1 (Gamma Co, WAITING_SUPPLIERS, TRADING line ij1 2 x 500): part j1a 'trading lamp' 2 x 60 of Beta Metals on PO-J1-1, received
//     through the warehouse (viaWarehouse, RESERVED, 2 received) on stock row inJ; ORD-J2 (Gamma Co, MANUFACTURING, line ij2 1 x 900): own-stock
//     part j2_stk 'trading lamp' 3 x 60 RESERVED on the same row inJ (inJ 5 in stock, 5 reserved = 2 for ORD-J1 + 3 for ORD-J2);
//   ORD-J3 (Gamma Co, MANUFACTURING, line ij3 1 x 800): part j3_buy 'bought hinge' 2 x 30 of Alpha Parts on PO-J3-1 RECEIVED 2 on stock
//     row inK, unpaid; ORD-J4 (Gamma Co, MANUFACTURING, line ij4 1 x 600): own-stock part j4_stk 'bought hinge' 1 x 30 RESERVED on inK
//     (inK 3 in stock, 3 reserved = 2 for ORD-J3 + 1 for ORD-J4);
//   ORD-SJ (Internal Stock, STOCK-OSJ, WAITING_SUPPLIERS, TRADING line isj 5 x 0): stock part sj 'stock tube' 5 x 40 ORDERED on PO-SJ-1 of
//     Beta Metals (not received yet; stock row inSJ 0 in stock, 0 reserved).
//   pairs of orders sharing one stock row (one part each; Gamma Co, MANUFACTURING, one line 1 x 500):
//     inM 'stock clamp' 5 / 3: ORD-M1 m1_stk own stock 2 RESERVED, ORD-M2 m2_stk own stock 1 RESERVED;
//     inR 'bought pin' 3 / 3: ORD-R1 r1_buy 2 x 20 of Alpha Parts on PO-R1-1 RECEIVED 2, ORD-R2 r2_stk own stock 1 RESERVED;
//     inT 'stock ring' 6 / 4: ORD-T1 t1_stk own stock 2 RESERVED, ORD-T2 t2_stk own stock 2 RESERVED;
//     inU 'bought cog' 4 / 4: ORD-U1 u1_buy 3 x 10 of Gamma Tools on PO-U1-1 RECEIVED 3, ORD-U2 u2_stk own stock 1 RESERVED;
//   ORD-L1 (Gamma Co, LOGGED, TRADING line WITHOUT an id 2 x 300 'id-less lamp line', no counts: older data shape);
//   ORD-L2 (Gamma Co, WAITING_SUPPLIERS, TRADING line il2 2 x 300 'line L2'): part l2 'trading bulb' 2 x 30 ORDERED on PO-L2-1 of Beta Metals.
if (variant === 'j') {
  db.inventory.push(inv('inJ', 'SKU-J', 'trading lamp', 5, 5, 60), inv('inK', 'SKU-K', 'bought hinge', 3, 3, 30), inv('inSJ', 'CMP-sj', 'stock tube', 0, 0, 40));
  db.orders.push(order('oj1', 'ORD-J1', 'Gamma Co', 'WAITING_SUPPLIERS', [line('ij1', 'line J1', 2, 500, [
    part('j1a', 'trading lamp', 2, 60, { ...rec('PO-J1-1', 'inJ', 2), status: 'RESERVED', viaWarehouse: true, ...S('supb') })], { productionType: 'TRADING' })]));
  db.orders.push(order('oj2', 'ORD-J2', 'Gamma Co', 'MANUFACTURING', [line('ij2', 'line J2', 1, 900, [
    part('j2_stk', 'trading lamp', 3, 60, { source: 'STOCK', inventoryItemId: 'inJ', status: 'RESERVED' })])]));
  db.orders.push(order('oj3', 'ORD-J3', 'Gamma Co', 'MANUFACTURING', [line('ij3', 'line J3', 1, 800, [
    part('j3_buy', 'bought hinge', 2, 30, { ...rec('PO-J3-1', 'inK', 2), ...S('supa') })])]));
  db.orders.push(order('oj4', 'ORD-J4', 'Gamma Co', 'MANUFACTURING', [line('ij4', 'line J4', 1, 600, [
    part('j4_stk', 'bought hinge', 1, 30, { source: 'STOCK', inventoryItemId: 'inK', status: 'RESERVED' })])]));
  const pair = (row, desc, a, b) => { // a / b: [orderId, po, partId, qty, extra]
    for (const [oid, po, pid, q, x] of [a, b]) db.orders.push(order(oid, po, 'Gamma Co', 'MANUFACTURING', [line('i' + oid.slice(1), 'line ' + po.slice(4), 1, 500, [
      part(pid, desc, q, 20, x || { source: 'STOCK', inventoryItemId: row, status: 'RESERVED' })])]));
  };
  db.inventory.push(inv('inM', 'SKU-M', 'stock clamp', 5, 3, 20), inv('inR', 'SKU-R', 'bought pin', 3, 3, 20), inv('inT', 'SKU-T', 'stock ring', 6, 4, 20), inv('inU', 'SKU-U', 'bought cog', 4, 4, 10));
  pair('inM', 'stock clamp', ['om1', 'ORD-M1', 'm1_stk', 2], ['om2', 'ORD-M2', 'm2_stk', 1]);
  pair('inR', 'bought pin', ['or1', 'ORD-R1', 'r1_buy', 2, { ...rec('PO-R1-1', 'inR', 2), ...S('supa') }], ['or2', 'ORD-R2', 'r2_stk', 1]);
  pair('inT', 'stock ring', ['ot1', 'ORD-T1', 't1_stk', 2], ['ot2', 'ORD-T2', 't2_stk', 2]);
  pair('inU', 'bought cog', ['ou1', 'ORD-U1', 'u1_buy', 3, { ...rec('PO-U1-1', 'inU', 3), unitCost: 10, ...S('supc') }], ['ou2', 'ORD-U2', 'u2_stk', 1]);
  const l1 = line('x', 'id-less lamp line', 2, 300, [], { productionType: 'TRADING' }); delete l1.id; delete l1.manufacturedQty;
  db.orders.push(order('ol1', 'ORD-L1', 'Gamma Co', 'LOGGED', [l1]));
  db.orders.push(order('ol2', 'ORD-L2', 'Gamma Co', 'WAITING_SUPPLIERS', [line('il2', 'line L2', 2, 300, [
    part('l2', 'trading bulb', 2, 30, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: 'PO-L2-1', procurementStartedAt: '2026-12-02T09:00:00.000Z', ...S('supb') })], { productionType: 'TRADING', orderNumber: 'SKU-L2' })]));
  db.orders.push(order('osj', 'ORD-SJ', 'Internal Stock', 'WAITING_SUPPLIERS', [line('isj', 'stock tubes', 5, 0, [
    part('sj', 'stock tube', 5, 40, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: 'PO-SJ-1', procurementStartedAt: '2026-12-02T09:00:00.000Z', ...S('supb') })], { productionType: 'TRADING' })], { customerReferenceNumber: 'STOCK-OSJ' }));
}
// Section K ('k', round 1337 round 2, ERP-1337-DUPLINE / ERP-1337-ADDLINE-LOCK): the variant j data plus one more made-up user om1
// (order_management role only) and older data that already holds one line id twice (as the old add-line / save hole left it):
//   ORD-K1 (Gamma Co, MANUFACTURING): line ik1 'line K1' 2 x 500 with 2 made, and a second line ik1 'older copy K1' 1 x 500 with 0 made;
//   ORD-K3 (Gamma Co, MANUFACTURING): line ik3 'line K3' 3 x 500 with 2 made, and a second line ik3 'older copy K3' 2 x 500 with 1 made;
//   ORD-K4 (Gamma Co, MANUFACTURING, line ik4 'line K4' 2 x 500): part kp 'stock disc' 2 x 20 used whole (CONSUMED, consumedQty 2) and an
//     older copy kp 'stock disc' 1 x 20 own stock RESERVED (no consumedQty) on stock row inKD (5 in stock, 1 reserved);
//   ORD-K5 (Gamma Co, LOGGED, TRADING line ik5 'line K5' 2 x 100, no parts): an editable order for the normal add-line / save flows.
if (variantArg === 'k' || variantArg === 'l' || variantArg === 'm' || variantArg === 'n' || variantArg === 'o') { // section L ('l') = the variant k data + the block below (section M ('m') = the variant l data + its own block)
  db.users.push(u('u6', 'om1', ['order_management']));
  db.inventory.push(inv('inKD', 'SKU-KD', 'stock disc', 5, 1, 20));
  db.orders.push(order('ok1', 'ORD-K1', 'Gamma Co', 'MANUFACTURING', [line('ik1', 'line K1', 2, 500, [], { manufacturedQty: 2 }), line('ik1', 'older copy K1', 1, 500, [])]));
  db.orders.push(order('ok3', 'ORD-K3', 'Gamma Co', 'MANUFACTURING', [line('ik3', 'line K3', 3, 500, [], { manufacturedQty: 2 }), line('ik3', 'older copy K3', 2, 500, [], { manufacturedQty: 1 })]));
  db.orders.push(order('ok4', 'ORD-K4', 'Gamma Co', 'MANUFACTURING', [line('ik4', 'line K4', 2, 500, [
    part('kp', 'stock disc', 2, 20, { source: 'CONSUMED', inventoryItemId: 'inKD', status: 'Manufactured', consumedQty: 2 }),
    part('kp', 'stock disc', 1, 20, { source: 'STOCK', inventoryItemId: 'inKD', status: 'RESERVED' })])]));
  db.orders.push(order('ok5', 'ORD-K5', 'Gamma Co', 'LOGGED', [line('ik5', 'line K5', 2, 100, [], { productionType: 'TRADING' })]));
}
// Section L ('l', round 1338: ERP-1338-OLDER, ERP-1338-LOCK, ERP-1338-MINOR): the variant k data plus one more made-up user salfin
// (sales + finance) and:
//   stock (A+B): four own-stock trading pairs, each on its own stock row (6 in stock, 3 reserved = 2 for the trading order + 1 for the
//     other): ORD-X1 / X2 'stock gear' (inX), ORD-Y1 / Y2 'stock cam' (inY), ORD-Q1 / Q2 'stock lens' (inQ), ORD-W1 / W2 'stock knob'
//     (inW). ORD-<k>1: Gamma Co, WAITING_SUPPLIERS, TRADING line i<k>1 'line <k>1' 2 x 500 (orderNumber SKU-<k>1) with own-stock part
//     <k>1_stk 2 RESERVED; ORD-<k>2: MANUFACTURING, line i<k>2 1 x 500 with own-stock part <k>2_stk 1 RESERVED.
//     ORD-D5 (older data shape): IN_PRODUCT_HUB, TRADING line id5 'line D5' 2 x 300 (SKU-D5) without parts, 2 units at the hub.
//   lock (C): ORD-LM (MANUFACTURING), ORD-LG (LOGGED), ORD-LH (IN_HOLD, held from LOGGED), ORD-LT (TECHNICAL_REVIEW): two lines each (i<x>1 1 x 500 with
//     own-stock part <x>_stk 1 RESERVED on stock row inLP 'stock pad' (20 in stock, 4 reserved), i<x>2 1 x 500 without parts).
//   ids (D+E+F): ORD-N1 (MANUFACTURING): line in1 'line N1' 3 x 500 with 2 made, line in1b 'line N1b' 1 x 500;
//     ORD-N3 (MANUFACTURING): line in3 'line N3' 2 x 500 with own-stock part n3_stk 'stock plug' 4 RESERVED (stock row inNP 10 / 4),
//     line in3b 'line N3b' 1 x 500 without parts;
//     ORD-N4 (older data, MANUFACTURING): line id iu twice: 'line U A' 3 x 500 nothing made, 'older copy U B' 2 x 500 with 2 made;
//     ORD-N6 (older data, MANUFACTURING): the same shape as ORD-N4 with line id iw ('line W A' nothing made, 'older copy W B' 2 made);
//     ORD-N5 (older data, MANUFACTURING, line in5 3 x 500): part id pu twice on stock row inNU 'stock clip' (8 in stock, 4 reserved):
//     'stock clip' 3 own stock RESERVED nothing used, 'stock clip older copy' 3 own stock RESERVED with 2 used.
if (variantArg === 'l' || variantArg === 'm' || variantArg === 'n' || variantArg === 'o') {
  db.users.push(u('u7', 'salfin', ['sales', 'finance']));
  const stk = (pid, desc, q, row, o = {}) => part(pid, desc, q, 20, { source: 'STOCK', inventoryItemId: row, status: 'RESERVED', ...o });
  for (const [k, desc] of [['X', 'stock gear'], ['Y', 'stock cam'], ['Q', 'stock lens'], ['W', 'stock knob']]) {
    const lk = k.toLowerCase();
    db.inventory.push(inv('in' + k, 'SKU-' + k, desc, 6, 3, 20));
    db.orders.push(order('o' + lk + '1', 'ORD-' + k + '1', 'Gamma Co', 'WAITING_SUPPLIERS', [line('i' + lk + '1', 'line ' + k + '1', 2, 500, [stk(lk + '1_stk', desc, 2, 'in' + k)], { productionType: 'TRADING', orderNumber: 'SKU-' + k + '1' })]));
    db.orders.push(order('o' + lk + '2', 'ORD-' + k + '2', 'Gamma Co', 'MANUFACTURING', [line('i' + lk + '2', 'line ' + k + '2', 1, 500, [stk(lk + '2_stk', desc, 1, 'in' + k)])]));
  }
  db.orders.push(order('od5', 'ORD-D5', 'Gamma Co', 'IN_PRODUCT_HUB', [line('id5', 'line D5', 2, 300, [], { productionType: 'TRADING', orderNumber: 'SKU-D5', hubReceivedQty: 2, status: 'Manufactured' })]));
  db.inventory.push(inv('inLP', 'SKU-LP', 'stock pad', 20, 4, 20));
  for (const [x, st] of [['lm', 'MANUFACTURING'], ['lg', 'LOGGED'], ['lh', 'IN_HOLD'], ['lt', 'TECHNICAL_REVIEW']]) {
    db.orders.push(order('o' + x, 'ORD-' + x.toUpperCase(), 'Gamma Co', st, [line('i' + x + '1', 'line ' + x.toUpperCase() + '1', 1, 500, [stk(x + '_stk', 'stock pad', 1, 'inLP')]), line('i' + x + '2', 'line ' + x.toUpperCase() + '2', 1, 500, [])], st === 'IN_HOLD' ? { statusBeforeHold: 'LOGGED' } : {}));
  }
  db.orders.push(order('on1', 'ORD-N1', 'Gamma Co', 'MANUFACTURING', [line('in1', 'line N1', 3, 500, [], { manufacturedQty: 2 }), line('in1b', 'line N1b', 1, 500, [])]));
  db.inventory.push(inv('inNP', 'SKU-NP', 'stock plug', 10, 4, 20), inv('inNU', 'SKU-NU', 'stock clip', 8, 4, 20));
  db.orders.push(order('on3', 'ORD-N3', 'Gamma Co', 'MANUFACTURING', [line('in3', 'line N3', 2, 500, [stk('n3_stk', 'stock plug', 4, 'inNP')]), line('in3b', 'line N3b', 1, 500, [])]));
  db.orders.push(order('on4', 'ORD-N4', 'Gamma Co', 'MANUFACTURING', [line('iu', 'line U A', 3, 500, []), line('iu', 'older copy U B', 2, 500, [], { manufacturedQty: 2 })]));
  db.orders.push(order('on6', 'ORD-N6', 'Gamma Co', 'MANUFACTURING', [line('iw', 'line W A', 3, 500, []), line('iw', 'older copy W B', 2, 500, [], { manufacturedQty: 2 })]));
  db.orders.push(order('on5', 'ORD-N5', 'Gamma Co', 'MANUFACTURING', [line('in5', 'line N5', 3, 500, [
    stk('pu', 'stock clip', 3, 'inNU'), stk('pu', 'stock clip older copy', 3, 'inNU', { consumedQty: 2 })])]));
}
// Section M ('m', round 1339: ERP-1339-O1, stored stock): the variant l data plus made-up users proc1 (procurement), src1 (sourcing) and
// inv1 (inventory) and:
//   ORD-RV1 .. ORD-RV8 (Gamma Co, WAITING_SUPPLIERS, TRADING line irv<k> 'line RV<k>' 2 x 300, orderNumber SKU-RV<k>): part rv<k>
//     'trading valve <k>' 2 x 30 of Beta Metals ORDERED on PO-RV<k>-1 (no stock row yet; the receipt books it through the warehouse);
//   ORD-RVK (WAITING_SUPPLIERS, TRADING line irvk 2 x 300): own-stock part rvk_stk 'stock seal rvk' 2 RESERVED on stock row inRVK (4 in
//     stock, 2 reserved) + bought part rvk 'trading valve k' 2 ORDERED on PO-RVK-1;
//   ORD-RVY (older mixed order at the hub, IN_PRODUCT_HUB): TRADING line irvy 2 x 300 whose part rvy 'trading valve y' 2 was received
//     through the warehouse (viaWarehouse, RESERVED, 2 received, PO-RVY-1, stock row inRVY 2 / 2, hub 2) + MANUFACTURING line irvy2 1 x 500
//     with 1 made and 1 at the hub;
//   ORD-RVT (WAITING_SUPPLIERS, TRADING line irvt 'line RVT' 2 x 300, SKU-RVT, no parts): target of a stock allocation (with ORD-SJ / ORD-V11).
if (variantArg === 'm' || variantArg === 'n' || variantArg === 'o') {
  db.users.push(u('u8', 'proc1', ['procurement']), u('u9', 'src1', ['sourcing']), u('u10', 'inv1', ['inventory']));
  const bp = (pid, desc, po) => part(pid, desc, 2, 30, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: po, procurementStartedAt: '2026-12-02T09:00:00.000Z', ...S('supb') });
  for (let k = 1; k <= 8; k++) db.orders.push(order('mrv' + k, 'ORD-RV' + k, 'Gamma Co', 'WAITING_SUPPLIERS', [line('irv' + k, 'line RV' + k, 2, 300, [bp('rv' + k, 'trading valve ' + k, 'PO-RV' + k + '-1')], { productionType: 'TRADING', orderNumber: 'SKU-RV' + k })]));
  db.inventory.push(inv('inRVK', 'SKU-RVKS', 'stock seal rvk', 4, 2, 20), inv('inRVY', 'CMP-rvy', 'trading valve y', 2, 2, 30));
  db.orders.push(order('mrvk', 'ORD-RVK', 'Gamma Co', 'WAITING_SUPPLIERS', [line('irvk', 'line RVK', 2, 300, [part('rvk_stk', 'stock seal rvk', 2, 20, { source: 'STOCK', inventoryItemId: 'inRVK', status: 'RESERVED' }), bp('rvk', 'trading valve k', 'PO-RVK-1')], { productionType: 'TRADING', orderNumber: 'SKU-RVK' })]));
  db.orders.push(order('mrvy', 'ORD-RVY', 'Gamma Co', 'IN_PRODUCT_HUB', [line('irvy', 'line RVY', 2, 300, [part('rvy', 'trading valve y', 2, 30, { ...rec('PO-RVY-1', 'inRVY', 2), status: 'RESERVED', viaWarehouse: true, ...S('supb') })], { productionType: 'TRADING', orderNumber: 'SKU-RVY', hubReceivedQty: 2 }),
    line('irvy2', 'line RVY2', 1, 500, [], { manufacturedQty: 1, hubReceivedQty: 1 })]));
  db.orders.push(order('mrvt', 'ORD-RVT', 'Gamma Co', 'WAITING_SUPPLIERS', [line('irvt', 'line RVT', 2, 300, [], { productionType: 'TRADING', orderNumber: 'SKU-RVT' })]));
}
// Section N ('n', round 1340: ERP-1340-F1 money, ERP-1340-F2 / F3 stored stock): the variant m data plus (all Gamma Co, supplier Beta Metals
// supb, parts 2 x 30 at 14 % = 68.40 per PO unless said otherwise):
//   ORD-NA1 .. ORD-NA6 (WAITING_SUPPLIERS, TRADING line inna<k> 'line NA<k>' 2 x 300): part na<k> 'n valve a<k>' 2 ORDERED on PO-NA<k>-1;
//   ORD-NS1 (OUTSOURCING line ins1 1 x 3,000): service part ns1 'n service s1' 3 months x 500 RUNNING_CONTRACT on PO-NS1-1;
//   ORD-NSX / ORD-NSY / ORD-NSZ (Internal Stock, STOCK-NSX / -NSY / -NSZ): stock parts nsx 5 / nsy 3 / nsz 3 'n tube x / y / z' x 40
//     ORDERED on PO-NSX-1 / PO-NSY-1 / PO-NSZ-1 (rows inNSX / inNSY / inNSZ 0 / 0); ORD-NT1 / ORD-NT2 (TRADING line 2 x 300, no parts):
//     allocation targets;
//   ORD-NM1 (WAITING_SUPPLIERS, MANUFACTURING line inm1 1 x 900): part nm1 'n plate m1' 2 ORDERED on PO-NM1-1;
//   ORD-NB1 .. ORD-NB5 (TRADING line innb<k> 2 x 300): part nb<k> 'n valve b<k>' 2 ORDERED on PO-NB<k>-1; ORD-NB6 (MANUFACTURING line
//     innb6 1 x 900, no parts): target of an own-stock part;
//   ORD-NC1, ORD-NC4, ORD-NC5 (TRADING line innc<k> 'line NC<k>' 4 x 300, SKU-NC<k>): ONE part nc<k> 'n valve c<k>' 2 ORDERED on PO-NC<k>-1;
//   ORD-NC2 (TRADING line innc2 4 x 300): own-stock part nc2s 'n stock plate c2' 2 RESERVED on inNC2 (5 / 2) + part nc2b 2 ORDERED;
//   ORD-NC3 (TRADING line innc3 2 x 300, kit): parts nc3a 'n bolt c3' 2 and nc3b 'n nut c3' 2 ORDERED; ORD-NC6 (TRADING line innc6 2 x 300):
//     part nc6 'n valve c6' 2 ORDERED on PO-NC6-1.
if (variantArg === 'n' || variantArg === 'o') {
  const nb = (pid, desc, q, po, o = {}) => part(pid, desc, q, 30, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: po, procurementStartedAt: '2026-12-02T09:00:00.000Z', ...S('supb'), ...o });
  const tl = (iid, desc, q, comps, o = {}) => line(iid, desc, q, 300, comps, { productionType: 'TRADING', orderNumber: 'SKU-' + desc.replace(/^line /, ''), ...o });
  const one = (oid, k, kind) => order(oid, 'ORD-' + k, 'Gamma Co', 'WAITING_SUPPLIERS', [tl('i' + oid, 'line ' + k, 2, [nb(oid.slice(1), 'n valve ' + kind, 2, 'PO-' + k + '-1')])]);
  for (let k = 1; k <= 6; k++) db.orders.push(one('nna' + k, 'NA' + k, 'a' + k));
  for (let k = 1; k <= 5; k++) db.orders.push(one('nnb' + k, 'NB' + k, 'b' + k));
  db.orders.push(order('nns1', 'ORD-NS1', 'Gamma Co', 'WAITING_SUPPLIERS', [line('ins1', 'line NS1 service', 1, 3000, [nb('ns1', 'n service s1', 3, 'PO-NS1-1', { unitCost: 500, unit: 'month', status: 'RUNNING_CONTRACT' })], { productionType: 'OUTSOURCING' })]));
  for (const [k, q] of [['x', 5], ['y', 3], ['z', 3]]) {
    db.inventory.push(inv('inNS' + k.toUpperCase(), 'CMP-ns' + k, 'n tube ' + k, 0, 0, 40));
    db.orders.push(order('nns' + k, 'ORD-NS' + k.toUpperCase(), 'Internal Stock', 'WAITING_SUPPLIERS', [line('ins' + k, 'n stock tubes ' + k, q, 0, [nb('ns' + k, 'n tube ' + k, q, 'PO-NS' + k.toUpperCase() + '-1', { unitCost: 40 })], { productionType: 'TRADING' })], { customerReferenceNumber: 'STOCK-NS' + k.toUpperCase() }));
  }
  db.orders.push(order('nnt1', 'ORD-NT1', 'Gamma Co', 'WAITING_SUPPLIERS', [tl('innt1', 'line NT1', 2, [])]), order('nnt2', 'ORD-NT2', 'Gamma Co', 'WAITING_SUPPLIERS', [tl('innt2', 'line NT2', 2, [])]));
  db.orders.push(order('nnm1', 'ORD-NM1', 'Gamma Co', 'WAITING_SUPPLIERS', [line('innm1', 'line NM1', 1, 900, [nb('nm1', 'n plate m1', 2, 'PO-NM1-1')])]));
  db.orders.push(order('nnb6', 'ORD-NB6', 'Gamma Co', 'MANUFACTURING', [line('innb6', 'line NB6', 1, 900, [])]));
  for (const k of [1, 4, 5]) db.orders.push(order('nnc' + k, 'ORD-NC' + k, 'Gamma Co', 'WAITING_SUPPLIERS', [tl('innc' + k, 'line NC' + k, 4, [nb('nc' + k, 'n valve c' + k, 2, 'PO-NC' + k + '-1')])]));
  db.inventory.push(inv('inNC2', 'CMP-nc2s', 'n stock plate c2', 5, 2, 30));
  db.orders.push(order('nnc2', 'ORD-NC2', 'Gamma Co', 'WAITING_SUPPLIERS', [tl('innc2', 'line NC2', 4, [part('nc2s', 'n stock plate c2', 2, 30, { source: 'STOCK', status: 'RESERVED', inventoryItemId: 'inNC2' }), nb('nc2b', 'n valve c2', 2, 'PO-NC2-1')])]));
  db.orders.push(order('nnc3', 'ORD-NC3', 'Gamma Co', 'WAITING_SUPPLIERS', [tl('innc3', 'line NC3', 2, [nb('nc3a', 'n bolt c3', 2, 'PO-NC3-1'), nb('nc3b', 'n nut c3', 2, 'PO-NC3-2')])]));
  db.orders.push(order('nnc6', 'ORD-NC6', 'Gamma Co', 'WAITING_SUPPLIERS', [tl('innc6', 'line NC6', 2, [nb('nc6', 'n valve c6', 2, 'PO-NC6-1')])]));
}
// Section O ('o', round 1340 round 2: validator V1340-G1, money): the variant n data plus (all Gamma Co, supplier Beta Metals supb, parts
// x 30 at 14 %, 2 units = 68.40, TRADING lines 2 x 300):
//   ORD-OS1 .. ORD-OS5, ORD-OS7: line ioos<k> 'line OS<k>' with TWO parts of ONE PO (siblings) os<k>a 'o valve a<k>' 2 and os<k>b 'o nut b<k>' 2
//     ORDERED on PO-OS<k>-1; ORD-OS6: three siblings os6a / os6b / os6c 2 each on PO-OS6-1;
//   ORD-OR1: one part or1 'o valve r1' 2 ORDERED on PO-OR1-1 (re-buy and revert again);
//   ORD-OD1 / ORD-OD2: one part od1 / od2 'o valve d1 / d2' 2 ORDERED, both on the SAME PO number PO-OD-1 (same supplier, two orders).
if (variantArg === 'o') {
  const ob = (pid, desc, q, po) => part(pid, desc, q, 30, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: po, procurementStartedAt: '2026-12-02T09:00:00.000Z', ...S('supb') });
  const ol = (oid, k, comps) => order(oid, 'ORD-' + k, 'Gamma Co', 'WAITING_SUPPLIERS', [line('i' + oid, 'line ' + k, 2, 300, comps, { productionType: 'TRADING', orderNumber: 'SKU-' + k })]);
  for (const k of [1, 2, 3, 4, 5, 7]) db.orders.push(ol('oos' + k, 'OS' + k, [ob('os' + k + 'a', 'o valve a' + k, 2, 'PO-OS' + k + '-1'), ob('os' + k + 'b', 'o nut b' + k, 2, 'PO-OS' + k + '-1')]));
  db.orders.push(ol('oos6', 'OS6', ['a', 'b', 'c'].map(x => ob('os6' + x, 'o part ' + x + '6', 2, 'PO-OS6-1'))));
  db.orders.push(ol('oor1', 'OR1', [ob('or1', 'o valve r1', 2, 'PO-OR1-1')]));
  for (const k of [1, 2]) db.orders.push(ol('ood' + k, 'OD' + k, [ob('od' + k, 'o valve d' + k, 2, 'PO-OD-1')]));
}
// Section P ('p', round 1341 critical batch: ERP-INTRANSIT-AP-DOUBLE, ERP-ALLOC-G1, ERP-IT18-ZEROQTY, ERP-PAY-ABC, ERP-R36-UPLOADS): the
// variant o data plus (supplier Beta Metals supb, every part 5 x 100 at 14 % = PO gross 570):
//   ORD-SP1 .. ORD-SP6 (Internal Stock, STOCK-OSP<k>, TRADING line isp<k> 5 x 0): part sp<k> 'p tube <k>' 5 x 100 ORDERED on PO-SP<k>-1 (in
//     transit, nothing received; stock row inSP<k> 0 / 0);
//   ORD-SR1 .. ORD-SR4 (Internal Stock, STOCK-OSR<k>): part sr<k> 'p rod <k>' 5 x 100 RECEIVED 5 on PO-SR<k>-1 (stock row inSR<k> 5 in stock,
//     5 reserved by the stock order);
//   ORD-PV1 .. ORD-PV12 (Gamma Co, MANUFACTURING, line ipv<n> 'line PV<n>' 4 x 1,000, no parts) that take allocations;
//   older stored data (as v1.0001340 and earlier wrote it, no stockAllocMark.fromStock): ORD-SO1 (Internal Stock, STOCK-OSO1) part so1
//     'p bolt o1' quantity 1, allocatedQty 4, RECEIVED 5 on PO-SO1-1 + ORD-PO1 (Gamma Co, MANUFACTURING, line ipo1 4 x 1,000) entry po1e 4 x 100
//     taken from that received stock and used up by production (source CONSUMED, consumedQty 4, PO-SO1-1, no receipt of its own);
//     ORD-SO2 part so2 'p bolt o2' quantity 2, allocatedQty 3, RECEIVED 2 on PO-SO2-1 + ORD-PO2 entry po2e 3 x 100 allocated in transit, received
//     on its own (receivedQty 3) and used up (CONSUMED, consumedQty 3);
//   ORD-PZ1 (Gamma Co, MANUFACTURING, line ipz1 2 x 1,000 at 14 %); ORD-PZ2 (lines ipz2a 2 x 1,000 and ipz2b 1 x 500); ORD-PZ3 (withholding
//     applies, line ipz3 2 x 1,000); ORD-PZ4 (older data: line ipz4 stored quantity 0, no alteration, 1,000); ORD-PZ5 (older data: line ipz5
//     with no quantity, 1,000); one more made-up user sbx1 (sales, liveAccess false: sandbox only).
if (variantArg0 === 'p') {
  db.users.push({ ...u('u11', 'sbx1', ['sales']), liveAccess: false });
  const tube = (k) => part('sp' + k, 'p tube ' + k, 5, 100, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: `PO-SP${k}-1`, procurementStartedAt: '2026-12-02T09:00:00.000Z', ...S('supb') });
  for (let k = 1; k <= 6; k++) {
    db.inventory.push(inv('inSP' + k, 'CMP-sp' + k, 'p tube ' + k, 0, 0, 100));
    db.orders.push(order('osp' + k, 'ORD-SP' + k, 'Internal Stock', 'WAITING_SUPPLIERS', [line('isp' + k, 'p tubes ' + k, 5, 0, [tube(k)], { productionType: 'TRADING' })], { customerReferenceNumber: 'STOCK-OSP' + k }));
  }
  for (let k = 1; k <= 4; k++) {
    db.inventory.push(inv('inSR' + k, 'SKU-SR' + k, 'p rod ' + k, 5, 5, 100, { poNumber: `PO-SR${k}-1`, orderRef: 'ORD-SR' + k }));
    db.orders.push(order('osr' + k, 'ORD-SR' + k, 'Internal Stock', 'WAITING_SUPPLIERS', [line('isr' + k, 'p rods ' + k, 5, 0, [
      part('sr' + k, 'p rod ' + k, 5, 100, { ...rec(`PO-SR${k}-1`, 'inSR' + k, 5), ...S('supb') })], { productionType: 'TRADING' })], { customerReferenceNumber: 'STOCK-OSR' + k }));
  }
  for (let n = 1; n <= 12; n++) db.orders.push(order('opv' + n, 'ORD-PV' + n, 'Gamma Co', 'MANUFACTURING', [line('ipv' + n, 'line PV' + n, 4, 1000, [])]));
  db.inventory.push(inv('inSO1', 'SKU-SO1', 'p bolt o1', 1, 1, 100), inv('inSO2', 'SKU-SO2', 'p bolt o2', 2, 2, 100));
  db.orders.push(order('oso1', 'ORD-SO1', 'Internal Stock', 'WAITING_SUPPLIERS', [line('iso1', 'p bolts o1', 5, 0, [
    part('so1', 'p bolt o1', 1, 100, { ...rec('PO-SO1-1', 'inSO1', 5), allocatedQty: 4, ...S('supb') })], { productionType: 'TRADING', allocatedQty: 4 })], { customerReferenceNumber: 'STOCK-OSO1' }));
  db.orders.push(order('opo1', 'ORD-PO1', 'Gamma Co', 'MANUFACTURING', [line('ipo1', 'line PO1', 4, 1000, [
    part('po1e', 'p bolt o1', 4, 100, { source: 'CONSUMED', status: 'RESERVED', consumedQty: 4, poNumber: 'PO-SO1-1', inventoryItemId: 'inSO1', procurementStartedAt: '2026-12-01T09:00:00.000Z', ...S('supb'),
      allocatedFromStockOrderId: 'oso1', allocatedFromStockOrderRef: 'STOCK-OSO1', allocatedFromStockCompId: 'so1', allocatedFromStockItemId: 'iso1' })])]));
  db.orders.push(order('oso2', 'ORD-SO2', 'Internal Stock', 'WAITING_SUPPLIERS', [line('iso2', 'p bolts o2', 5, 0, [
    part('so2', 'p bolt o2', 2, 100, { ...rec('PO-SO2-1', 'inSO2', 2), allocatedQty: 3, ...S('supb') })], { productionType: 'TRADING', allocatedQty: 3 })], { customerReferenceNumber: 'STOCK-OSO2' }));
  db.orders.push(order('opo2', 'ORD-PO2', 'Gamma Co', 'MANUFACTURING', [line('ipo2', 'line PO2', 4, 1000, [
    part('po2e', 'p bolt o2', 3, 100, { source: 'CONSUMED', status: 'RECEIVED', receivedQty: 3, consumedQty: 3, poNumber: 'PO-SO2-1', inventoryItemId: 'inSO2', procurementStartedAt: '2026-12-01T09:00:00.000Z', ...S('supb'),
      allocatedFromStockOrderId: 'oso2', allocatedFromStockOrderRef: 'STOCK-OSO2', allocatedFromStockCompId: 'so2', allocatedFromStockItemId: 'iso2' })])]));
  db.orders.push(order('opz1', 'ORD-PZ1', 'Gamma Co', 'MANUFACTURING', [line('ipz1', 'line PZ1', 2, 1000, [])]));
  db.orders.push(order('opz2', 'ORD-PZ2', 'Gamma Co', 'MANUFACTURING', [line('ipz2a', 'line PZ2a', 2, 1000, []), line('ipz2b', 'line PZ2b', 1, 500, [])]));
  db.orders.push(order('opz3', 'ORD-PZ3', 'Gamma Co', 'MANUFACTURING', [line('ipz3', 'line PZ3', 2, 1000, [])], { appliesWithholdingTax: true }));
  db.orders.push(order('opz4', 'ORD-PZ4', 'Gamma Co', 'MANUFACTURING', [line('ipz4', 'line PZ4', 0, 1000, [])]));
  const l5 = line('ipz5', 'line PZ5', 1, 1000, []); delete l5.quantity;
  db.orders.push(order('opz5', 'ORD-PZ5', 'Gamma Co', 'MANUFACTURING', [l5]));
}
// Section Q2 ('q', round 1341 round 2: ERP-1341-F1 / F2 / O1 / PAYFORM): the variant j data plus (all Internal Stock / Gamma Co, supplier
// Beta Metals supb, 14 percent):
//   eight stock orders ORD-Q1 .. ORD-Q8 (STOCK-OQ<k>, TRADING line iq<k>), part q<k> 'q tube <k>' 5 x 40 ORDERED on PO-Q<k>-1 (in transit, gross
//     228, stock row inQ<k> 0 / 0);
//   five stock orders ORD-RQ1 .. ORD-RQ5 (STOCK-ORQ<k>), part rq<k> 'rq rod <k>' 5 x 40 received on PO-RQ<k>-1 (stock row inRQ<k> 5 / 5);
//   sixteen made-up orders ORD-W1 .. ORD-W16 (Gamma Co, MANUFACTURING, line iw<n> 2 x 1,000, no parts) that take allocations.
if (variantArg0 === 'q' || variantArg0 === 's' || variantArg0 === 't') { // section S ('s', round 1342) = the variant q data + its own block below (section T ('t', round 1343) = the variant s data + its own block)
  for (let k = 1; k <= 8; k++) {
    db.inventory.push(inv('inQ' + k, 'CMP-q' + k, 'q tube ' + k, 0, 0, 40));
    db.orders.push(order('oq' + k, 'ORD-Q' + k, 'Internal Stock', 'WAITING_SUPPLIERS', [line('iq' + k, 'q tubes ' + k, 5, 0, [
      part('q' + k, 'q tube ' + k, 5, 40, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: `PO-Q${k}-1`, procurementStartedAt: '2026-12-02T09:00:00.000Z', ...S('supb') })], { productionType: 'TRADING' })], { customerReferenceNumber: 'STOCK-OQ' + k }));
  }
  for (let k = 1; k <= 5; k++) {
    db.inventory.push(inv('inRQ' + k, 'SKU-RQ' + k, 'rq rod ' + k, 5, 5, 40, { poNumber: `PO-RQ${k}-1`, orderRef: 'ORD-RQ' + k }));
    db.orders.push(order('orq' + k, 'ORD-RQ' + k, 'Internal Stock', 'WAITING_SUPPLIERS', [line('irq' + k, 'rq rods ' + k, 5, 0, [
      part('rq' + k, 'rq rod ' + k, 5, 40, { ...rec(`PO-RQ${k}-1`, 'inRQ' + k, 5), ...S('supb') })], { productionType: 'TRADING' })], { customerReferenceNumber: 'STOCK-ORQ' + k }));
  }
  for (let n = 1; n <= 16; n++) db.orders.push(order('ow' + n, 'ORD-W' + n, 'Gamma Co', 'MANUFACTURING', [line('iw' + n, 'line W' + n, 2, 1000, [])]));
}
// Section S ('s', round 1342 critical batch: ERP-AP-CARD-UNKNOWN, ERP-STOCKCANCEL-KEPT): the variant q data plus
//   one more customer Delta Co (cu4); outsourcing orders of Delta Co (line productionType OUTSOURCING, part as the app writes it: source
//   PROCUREMENT, RUNNING_OUTSOURCING_CONTRACT, noRfpNeeded, quantity 1, 14 %, contract number, NO supplier and NO PO number):
//     ORD-X1 (RUNNING_OUTSOURCING_CONTRACT, project 'Delta Site', line ix1 1 x 20,000): part x1 'x1 team' 1 x 10,000 (gross 11,400);
//     ORD-X2 (older data: part x2 'x2 team' 1 x 2,000 with no noRfpNeeded flag, status RUNNING_OUTSOURCING_CONTRACT, contract number);
//     ORD-X3 (REJECTED, part x3 'x3 team' 1 x 3,000);
//     ORD-X4 (mixed, RUNNING_OUTSOURCING_CONTRACT): outsourcing line ix4a, part x4a 'x4 team' 1 x 5,000, and MANUFACTURING line ix4b with
//       part x4b 'x4 bolt' 2 x 100 of Beta Metals ORDERED on PO-X4-1 (gross 228);
//     ORD-X7 (an outsourcing line whose part went through an RFP: supplier Gamma Tools, ORDERED on PO-X7-1, 1 x 1,000, gross 1,140);
//   ORD-X5 (Gamma Co, MANUFACTURING, line ix5): part x5 'x5 rod' 1 x 300 ORDERED on PO-X5-1 with NO supplier (a data fault, not outsourcing);
//   ORD-X6 (Gamma Co, MANUFACTURING, line ix6): part x6 'x6 rod' 2 x 100 ORDERED on PO-X6-1 of supplier id supz 'Zeta Old', whose supplier
//     record no longer exists (deleted);
//   ten stock orders ORD-Z1 .. ORD-Z10 (Internal Stock, STOCK-OZ<k>, TRADING line iz<k>), part z<k> 'z rod <k>' 5 x 40 received on
//     PO-Z<k>-1 of Beta Metals (gross 228, stock row inZ<k> 5 / 5); twelve made-up orders ORD-Y1 .. ORD-Y12 (Gamma Co, MANUFACTURING,
//     line iy<n> 5 x 1,000, no parts) that take allocations.
if (variantArg0 === 's' || variantArg0 === 't') {
  db.customers.push({ id: 'cu4', name: 'Delta Co', walletBalances: {}, walletBalance: 0, logs: [] });
  const osp = (id, desc, cost, o = {}) => part(id, desc, 1, cost, { source: 'PROCUREMENT', status: 'RUNNING_OUTSOURCING_CONTRACT', noRfpNeeded: true, realCost: cost, workingResourceCount: 3, contractNumber: 'CON-' + id, procurementStartedAt: '2026-12-02T09:00:00.000Z', ...o });
  const oline = (id, desc, price, comps) => line(id, desc, 1, price, comps, { productionType: 'OUTSOURCING', realCost: comps[0] ? comps[0].unitCost : 0, workingResourceCount: 3 });
  db.orders.push(order('ox1', 'ORD-X1', 'Delta Co', 'RUNNING_OUTSOURCING_CONTRACT', [oline('ix1', 'outsourcing X1', 20000, [osp('x1', 'x1 team', 10000)])], { projectName: 'Delta Site' }));
  const x2 = osp('x2', 'x2 team', 2000); delete x2.noRfpNeeded;
  db.orders.push(order('ox2', 'ORD-X2', 'Delta Co', 'RUNNING_OUTSOURCING_CONTRACT', [oline('ix2', 'outsourcing X2', 4000, [x2])]));
  db.orders.push(order('ox3', 'ORD-X3', 'Delta Co', 'REJECTED', [oline('ix3', 'outsourcing X3', 6000, [osp('x3', 'x3 team', 3000)])]));
  db.orders.push(order('ox4', 'ORD-X4', 'Delta Co', 'RUNNING_OUTSOURCING_CONTRACT', [oline('ix4a', 'outsourcing X4', 9000, [osp('x4a', 'x4 team', 5000)]),
    line('ix4b', 'line X4b', 1, 800, [part('x4b', 'x4 bolt', 2, 100, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: 'PO-X4-1', procurementStartedAt: '2026-12-02T09:00:00.000Z', ...S('supb') })])]));
  db.orders.push(order('ox7', 'ORD-X7', 'Delta Co', 'WAITING_SUPPLIERS', [oline('ix7', 'outsourcing X7', 3000, [part('x7', 'x7 agency', 1, 1000, { source: 'PROCUREMENT', status: 'ORDERED', noRfpNeeded: false, poNumber: 'PO-X7-1', procurementStartedAt: '2026-12-02T09:00:00.000Z', ...S('supc') })])]));
  db.orders.push(order('ox5', 'ORD-X5', 'Gamma Co', 'MANUFACTURING', [line('ix5', 'line X5', 1, 900, [part('x5', 'x5 rod', 1, 300, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: 'PO-X5-1', procurementStartedAt: '2026-12-02T09:00:00.000Z' })])]));
  db.orders.push(order('ox6', 'ORD-X6', 'Gamma Co', 'MANUFACTURING', [line('ix6', 'line X6', 1, 900, [part('x6', 'x6 rod', 2, 100, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: 'PO-X6-1', procurementStartedAt: '2026-12-02T09:00:00.000Z', supplierId: 'supz', supplierName: 'Zeta Old' })])]));
  for (let k = 1; k <= 10; k++) {
    db.inventory.push(inv('inZ' + k, 'SKU-Z' + k, 'z rod ' + k, 5, 5, 40, { poNumber: `PO-Z${k}-1`, orderRef: 'ORD-Z' + k }));
    db.orders.push(order('oz' + k, 'ORD-Z' + k, 'Internal Stock', 'WAITING_SUPPLIERS', [line('iz' + k, 'z rods ' + k, 5, 0, [
      part('z' + k, 'z rod ' + k, 5, 40, { ...rec(`PO-Z${k}-1`, 'inZ' + k, 5), ...S('supb') })], { productionType: 'TRADING' })], { customerReferenceNumber: 'STOCK-OZ' + k }));
  }
  for (let n = 1; n <= 12; n++) db.orders.push(order('oy' + n, 'ORD-Y' + n, 'Gamma Co', 'MANUFACTURING', [line('iy' + n, 'line Y' + n, 5, 1000, [])]));
}
// Section T ('t', round 1343 critical batch: ERP-STOCKCANCEL-DELIVERED-ENTRY, money): the variant s data plus (Internal Stock / Gamma Co,
//   supplier Beta Metals supb, 14 percent):
//   fifteen stock orders ORD-K1 .. ORD-K15 (STOCK-OK<k>, TRADING line ik<k>), part k<k> 'k tube <k>' 5 x 40 ORDERED on PO-K<k>-1 (in transit,
//     gross 228, stock row inK<k> 0 / 0);
//   fifteen made-up orders ORD-E1 .. ORD-E15 (Gamma Co, MANUFACTURING, line ie<n> 5 x 1,000, no parts) that take allocations in transit.
if (variantArg0 === 't') {
  for (let k = 1; k <= 15; k++) {
    db.inventory.push(inv('inK' + k, 'CMP-k' + k, 'k tube ' + k, 0, 0, 40));
    db.orders.push(order('ok' + k, 'ORD-K' + k, 'Internal Stock', 'WAITING_SUPPLIERS', [line('ik' + k, 'k tubes ' + k, 5, 0, [
      part('k' + k, 'k tube ' + k, 5, 40, { source: 'PROCUREMENT', status: 'ORDERED', poNumber: `PO-K${k}-1`, procurementStartedAt: '2026-12-02T09:00:00.000Z', ...S('supb') })], { productionType: 'TRADING' })], { customerReferenceNumber: 'STOCK-OK' + k }));
  }
  for (let n = 1; n <= 15; n++) db.orders.push(order('oe' + n, 'ORD-E' + n, 'Gamma Co', 'MANUFACTURING', [line('ie' + n, 'line E' + n, 5, 1000, [])]));
}
fs.writeFileSync(dbPath, JSON.stringify(db, null, 1));
