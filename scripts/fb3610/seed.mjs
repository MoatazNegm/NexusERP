// FB3610 (round 1330 critical batch) made-up data only. usage: node seed.mjs <live db.json>
// Users for the customer-create gate (section A), POs at 0 / 5 / 14 percent and odd percents (section B), orders with parts that
// are only AWARDED / pending / bought (section C); mail off, no outside storage.
import fs from 'node:fs';
const [, , livePath] = process.argv;
const u = (id, username, roles, o = {}) => ({ id, username, name: username.toUpperCase() + ' Made', email: `${username}@example.invalid`, roles, groupIds: [], sandboxAccess: false, ...o });
const comp = (id, sup, qty, cost, tax, status, o = {}) => {
  const c = { id, description: 'part ' + id, componentNumber: 'CMP-' + id, source: 'PROCUREMENT', supplierId: sup, supplierName: SUP[sup], quantity: qty, unit: 'pcs', unitCost: cost, status, ...o };
  if (tax !== undefined) c.taxPercent = tax;
  return c;
};
const SUP = { sup0: 'Zero Vat Supplies', sup5: 'Five Pct Supplies', sup14: 'Full Vat Supplies', supOld: 'Old Data Supplies' };
const line = (id, desc, qty, price, comps, o = {}) => ({ id, orderNumber: '1', description: desc, quantity: qty, unit: 'pcs', pricePerUnit: price, taxPercent: 14, productionType: 'TRADING', components: comps, ...o });
const order = (id, po, cust, status, items, o = {}) => ({ id, internalOrderNumber: po, customerReferenceNumber: 'REF-' + po, customerName: cust, orderDate: '2026-11-20T09:00:00.000Z', status, items, payments: [], logs: [], ...o });
const db = {
  settings: [{ id: 'system_settings', dbSchemaVersion: 11, companyName: 'Made Up Trading', ledgerAccounts: ['Office Rent', 'Fuel'], emailAlertsEnabled: false, emailConfig: { smtpServer: '', smtpPort: 0 }, minimumMarginPct: 10 }],
  users: [
    u('u1', 'adm1', ['admin']), u('u2', 'mgr1', ['management']), u('u3', 'crm1', ['crm']), u('u4', 'om1', ['order_management']),
    u('u5', 'sales1', ['sales']), u('u6', 'fin1', ['finance']), u('u7', 'ship1', ['shipment']), u('u8', 'tech1', ['planning']),
    u('u9', 'proc1', ['procurement']), u('u10', 'inv1', ['inventory']), u('u11', 'norole1', []), u('u12', 'norole2', undefined),
    u('u13', 'gcrm1', ['inventory'], { groupIds: ['g_crm'] }), u('u14', 'gadm1', ['planning'], { groupIds: ['g_adm'] }),
    u('u15', 'gfin1', ['shipment'], { groupIds: ['g_fin'] }),
  ],
  userGroups: [{ id: 'g_crm', name: 'CRM team', roles: ['crm'] }, { id: 'g_adm', name: 'Admins', roles: ['admin'] }, { id: 'g_fin', name: 'Finance team', roles: ['finance'] }],
  modules: [], inventory: [], notifications: [], contracts: [], apiKeys: [], ledger: [], supplierPayments: [],
  moneyAccounts: [{ id: 'ma_cash', name: 'Main Cash', nameAr: 'الخزينة الرئيسية', kind: 'cash', active: true }, { id: 'ma_bank', name: 'Bank A', nameAr: 'بنك أ', kind: 'bank', active: true }],
  customers: [{ id: 'cu1', name: 'Alpha Co', walletBalances: {}, walletBalance: 0, logs: [] }, { id: 'cu2', name: 'Beta Ltd', walletBalances: {}, walletBalance: 0, logs: [], minimumMarginPct: 10 }],
  suppliers: Object.entries(SUP).map(([id, name]) => ({ id, name, priceList: [], logs: [] })),
  orders: [
    // section B: one PO per supplier; 0 percent, 5 percent, 14 percent, a part with no stored percent (old data = 14) and a null one
    order('ob1', 'ORD-B1', 'Alpha Co', 'WAITING_SUPPLIERS', [
      line('ib1', 'line B1', 1, 9000, [
        comp('cb0', 'sup0', 1, 2000, 0, 'ORDERED', { poNumber: 'PO-B1-ZERO' }),
        comp('cb5', 'sup5', 4, 800, 5, 'ORDERED', { poNumber: 'PO-B1-FIVE' }),
        comp('cb14', 'sup14', 2, 500, 14, 'ORDERED', { poNumber: 'PO-B1-FULL' }),
        comp('cbm', 'supOld', 1, 100, undefined, 'ORDERED', { poNumber: 'PO-B1-OLD' }),
        comp('cbn', 'supOld', 1, 100, null, 'ORDERED', { poNumber: 'PO-B1-OLD' }),
      ]),
    ]),
    // section B: award dialog prefill (a part priced at 0 percent waits for its award) and a 0 percent line with no parts (placeholder)
    order('ob2', 'ORD-B2', 'Alpha Co', 'WAITING_SUPPLIERS', [
      line('ib2', 'line B2', 3, 1000, [comp('cba', 'sup0', 3, 400, 0, 'RFP_SENT', { rfpSupplierIds: ['sup0'] })]),
      line('ib3', 'line B3 export', 2, 500, [], { taxPercent: 0 }),
    ]),
    // section C: a part only AWARDED (no supplier PO) beside a bought part
    order('oc1', 'ORD-C1', 'Alpha Co', 'WAITING_SUPPLIERS', [
      line('ic1', 'line C1', 10, 1000, [comp('cc1a', 'sup14', 10, 500, 14, 'AWARDED'), comp('cc1b', 'sup5', 2, 1000, 14, 'ORDERED', { poNumber: 'PO-C1-1' })]),
    ]),
    // section C: every part only AWARDED (CX14 shape), customer with a 10 percent minimum margin (planned markup 5.3 percent)
    order('oc2', 'ORD-C2', 'Beta Ltd', 'WAITING_SUPPLIERS', [
      line('ic2', 'line C2', 1, 10000, [comp('cc2a', 'sup14', 1, 6000, 14, 'AWARDED'), comp('cc2b', 'sup0', 1, 3500, 0, 'AWARDED')]),
    ]),
    // section C: every status side by side
    order('oc3', 'ORD-C3', 'Alpha Co', 'WAITING_SUPPLIERS', [
      line('ic3', 'line C3', 1, 20000, [
        comp('cc3n', 'sup14', 1, 100, 14, 'NEW'), comp('cc3p', 'sup14', 1, 200, 14, 'PENDING_OFFER'), comp('cc3r', 'sup14', 1, 300, 14, 'RFP_SENT'),
        comp('cc3x', 'sup14', 1, 400, 14, 'CANCELLED', { poNumber: 'PO-C3-X' }), comp('cc3s', 'sup14', 1, 500, 14, 'NEW', { source: 'STOCK' }),
        comp('cc3o', 'sup14', 1, 600, 14, 'ORDERED', { poNumber: 'PO-C3-1' }), comp('cc3v', 'sup14', 1, 700, 14, 'RECEIVED', { poNumber: 'PO-C3-2', receivedQty: 1 }),
      ]),
    ]),
    // section C: invoiced order with one AWARDED part and one bought part (COGS)
    order('oc4', 'ORD-C4', 'Alpha Co', 'INVOICED', [
      line('ic4', 'line C4', 1, 5000, [comp('cc4a', 'sup14', 1, 1000, 14, 'AWARDED'), comp('cc4b', 'sup14', 1, 2000, 14, 'RECEIVED', { poNumber: 'PO-C4-1', receivedQty: 1 })]),
    ], { invoiceNumber: 'INV-C4' }),
  ],
};
fs.writeFileSync(livePath, JSON.stringify(db, null, 1));
