// Procurement Dashboard test data: a private, made-up test database (never the live db.json).
//   node seed.cjs <output db.json path>
// Every timestamp is an offset from the fixed reference time T0, and the UI test freezes the browser clock at T0,
// so every SLA colour is the same on every run, whenever it is run.
const fs = require('fs');
const crypto = require('crypto');

const T0 = process.env.PD_T0 || '2026-12-20T12:00:00.000Z'; // PD_T0=<ISO time> seeds relative to that moment (use the current time to try the screen by hand)
const T0_MS = new Date(T0).getTime();
const ago = (hours) => new Date(T0_MS - hours * 3600000).toISOString();
const daysFromT0 = (days) => new Date(T0_MS + days * 86400000).toISOString().slice(0, 10);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const PASSWORD = 'Test@1234';

// SLA limits used by the test (hours): pending offer 2, RFP sent 24, awarded (issue PO) 1, ordered 72. At risk = 25% or less left.
const THRESHOLDS = { pendingOfferLimitHrs: 2, rfpSentLimitHrs: 24, awardedLimitHrs: 8, issuePoLimitHrs: 1, orderedLimitHrs: 72 };

let n = 0;
const comp = (o) => ({ id: `c${++n}`, source: 'PROCUREMENT', unit: 'pcs', quantity: 1, unitCost: 0, taxPercent: 14, componentNumber: `CMP-${n}`, ...o });
const item = (id, orderNumber, productionType, comps) => ({ id, orderNumber, description: `Item ${orderNumber}`, quantity: 1, unit: 'pcs', pricePerUnit: 1000, productionType, components: comps });
const order = (id, internal, cust, ref, status, items, extra = {}) => ({
  id, internalOrderNumber: internal, customerReferenceNumber: ref, customerName: cust, orderDate: '2026-12-01', dataEntryTimestamp: '2026-12-01T08:00:00.000Z',
  status, paymentSlaDays: 30, items, logs: [], payments: [], ...extra,
});

function build() {
  n = 0;
  const orders = [
    // ---- Trade / Manufacture tab ----
    order('o1', 'INT-1001', 'Alpha Co', 'PO-A', 'WAITING_SUPPLIERS', [item('i1', 'A-1', 'TRADING', [
      comp({ description: 'A1 pending ok', status: 'PENDING_OFFER', statusUpdatedAt: ago(0.5) }),      // 1.5h left of 2h  -> ok
      comp({ description: 'A2 pending overdue', status: 'PENDING_OFFER', statusUpdatedAt: ago(3) }),   // 1h over          -> overdue
      comp({ description: 'A3 pending risk', status: 'PENDING_OFFER', statusUpdatedAt: ago(1.7) }),    // 0.3h left (<=0.5) -> risk
    ])]),
    order('o2', 'INT-1002', 'Beta Ltd', 'PO-B', 'WAITING_SUPPLIERS', [item('i2', 'B-1', 'TRADING', [
      comp({ description: 'B1 rfp ok', status: 'RFP_SENT', statusUpdatedAt: ago(5) }),                 // 19h left of 24h -> ok
      comp({ description: 'B2 rfp overdue', status: 'RFP_SENT', statusUpdatedAt: ago(30) }),           // 6h over         -> overdue
      comp({ description: 'B3 rfp risk', status: 'RFP_SENT', statusUpdatedAt: ago(19) }),              // 5h left (<=6)   -> risk
    ])]),
    order('o3', 'INT-1003', 'Alpha Co', 'PO-C', 'WAITING_SUPPLIERS', [item('i3', 'C-1', 'MANUFACTURING', [
      comp({ description: 'C1 awarded ok', status: 'AWARDED', statusUpdatedAt: ago(1 / 3), supplierName: 'Supplier One', quantity: 4, unitCost: 100 }),    // 40min left of 60 -> ok
      comp({ description: 'C2 awarded risk', status: 'AWARDED', statusUpdatedAt: ago(0.8), supplierName: 'Supplier One', quantity: 2, unitCost: 50 }),     // 12min left (<=15) -> risk
      comp({ description: 'C3 awarded overdue', status: 'AWARDED', statusUpdatedAt: ago(3), supplierName: 'Supplier One', quantity: 10, unitCost: 100 }),  // 2h over -> overdue
    ])]),
    order('o4', 'INT-1004', 'Gamma SA', 'PO-D', 'WAITING_SUPPLIERS', [item('i4', 'D-1', 'TRADING', [
      comp({ description: 'D1 ordered ok', status: 'ORDERED', statusUpdatedAt: ago(10), poNumber: 'PO-S-1', supplierName: 'Supplier One', quantity: 5, unitCost: 80 }),       // ok
      comp({ description: 'D2 ordered overdue', status: 'ORDERED', statusUpdatedAt: ago(80), poNumber: 'PO-S-2', supplierName: 'Supplier Two', quantity: 2, unitCost: 500 }), // 8h over -> overdue
      comp({ description: 'D3 received', status: 'RECEIVED', statusUpdatedAt: ago(100), poNumber: 'PO-S-3', supplierName: 'Supplier Two', receivedQty: 1 }),                   // no SLA
    ])]),
    // ---- Outsourcing tab ----
    order('o5', 'INT-2001', 'Delta Group', 'PO-E', 'WAITING_SUPPLIERS', [item('i5', 'E-1', 'OUTSOURCING', [
      comp({ description: 'E1 out pending ok', status: 'PENDING_OFFER', statusUpdatedAt: ago(1) }),                                                 // 1h left of 2h -> ok
      comp({ description: 'E2 out rfp overdue', status: 'RFP_SENT', statusUpdatedAt: ago(27) }),                                                  // 3h over -> overdue (not tied with any other overdue line)
      comp({ description: 'E3 contract expiring', status: 'RUNNING_CONTRACT', statusUpdatedAt: ago(500), supplierName: 'Supplier Two', quantity: 1, unitCost: 9000, contractNumber: 'CON-1', contractStartDate: daysFromT0(-350), contractDuration: '12 Months' }), // ends in ~15 days -> expiring
      comp({ description: 'E4 contract waiting', status: 'WAITING_CONTRACT_START', statusUpdatedAt: ago(200), supplierName: 'Supplier One', contractNumber: 'CON-2', contractStartDate: daysFromT0(10), contractDuration: '6 Months' }),
      comp({ description: 'E5 contract running ok', status: 'RUNNING_CONTRACT', statusUpdatedAt: ago(900), supplierName: 'Supplier One', contractNumber: 'CON-3', contractStartDate: daysFromT0(-60), contractDuration: '12 Months' }),
    ])]),
    // ---- Must never appear on either tab or in the dashboard ----
    order('o6', 'INT-9001', 'Alpha Co', 'PO-X', 'REJECTED', [item('i6', 'X-1', 'TRADING', [comp({ description: 'X rejected order', status: 'PENDING_OFFER', statusUpdatedAt: ago(50) })])]),
    order('o7', 'INT-9002', 'Alpha Co', 'PO-Y', 'LOGGED', [item('i7', 'Y-1', 'TRADING', [comp({ description: 'Y logged order', status: 'PENDING_OFFER', statusUpdatedAt: ago(50) })])]),
  ];
  const users = [
    { id: 'u_proc', username: 'proc1', name: 'Procurement One', email: 'proc1@test.local', roles: ['procurement'], groupIds: [], password: sha(PASSWORD) },
    { id: 'u_admin', username: 'admin1', name: 'Admin One', email: 'admin1@test.local', roles: ['admin'], groupIds: [], password: sha(PASSWORD) },
    { id: 'u_super', username: 'super1', name: 'Superuser One', email: 'super1@test.local', roles: [], groupIds: ['grp_super'], password: sha(PASSWORD) },
    { id: 'u_fin', username: 'fin1', name: 'Finance One', email: 'fin1@test.local', roles: ['finance'], groupIds: [], password: sha(PASSWORD) },
    { id: 'u_sourcing', username: 'src1', name: 'Sourcing One', email: 'src1@test.local', roles: ['sourcing'], groupIds: [], password: sha(PASSWORD) },
    { id: 'u_mgmt', username: 'mgr1', name: 'Manager One', email: 'mgr1@test.local', roles: ['management'], groupIds: [], password: sha(PASSWORD) },
  ];
  const userGroups = [
    { id: 'grp_super', name: 'Superusers', description: 'Full administrative control', roles: ['admin', 'management', 'order_management', 'factory', 'procurement', 'finance', 'crm', 'inventory'] },
  ];
  const suppliers = [
    { id: 'su1', name: 'Supplier One', contactName: 'S One', parts: [] },
    { id: 'su2', name: 'Supplier Two', contactName: 'S Two', parts: [] },
  ];
  return {
    settings: [{ id: 'system_settings', dbSchemaVersion: 11, ...THRESHOLDS, roleMappings: { procurement: ['procurement', 'sourcing'] } }], // the sourcing role can open Procurement here but must not get the dashboard
    modules: [{ id: 'system_modules', procurement: true, finance: true, suppliers: true }],
    users, userGroups, orders, customers: [], inventory: [], suppliers, notifications: [], contracts: [], supplierPayments: [], apiKeys: [],
  };
}

module.exports = { build, T0, T0_MS, PASSWORD, THRESHOLDS };

if (require.main === module) {
  const out = process.argv[2];
  if (!out) { console.error('usage: node seed.cjs <output db.json>'); process.exit(2); }
  fs.writeFileSync(out, JSON.stringify(build(), null, 1));
  console.log('seeded', out);
}
