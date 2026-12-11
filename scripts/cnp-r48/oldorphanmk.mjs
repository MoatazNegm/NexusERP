// R48 round 4 (FB3380-FB3386): made-up seed with order ledger ADDITIONs whose payment was removed before voids were kept (no live
// payment, no old void row: the operations log counts them as 'payment removed before voids were kept', Treasury books none), an old
// 'Payment VOIDED' row with no payment row at all, and the history-only payment of round 3. No version from R48 writes these shapes.
// usage: node scripts/cnp-r48/oldorphanmk.mjs scripts/cnp-r48/oldorphan.json
import fs from 'node:fs';
import { baseDb } from './seed.mjs';
const db = baseDb();
const L = (o) => ({ user: 'mu_fin', ...o });
const pay = (id, oid, cust, po, rc, amt, date, extra = {}) => L({ id, type: 'ADDITION', amount: amt, date, orderId: oid, receiptNumber: rc, category: 'Customer Payment',
  description: `Customer Payment: ${cust}`, customerName: cust, fromAccount: `Customer ${cust} / PO ${po}`, toAccount: 'Cash/Bank', ...extra });
const vd = (id, oid, cust, rc, amt, date, extra = {}) => L({ id, type: 'DEDUCTION', amount: amt, date, orderId: oid, receiptNumber: rc,
  description: `Payment VOIDED (${rc}): ${cust}`, fromAccount: 'Cash/Bank', toAccount: `Customer ${cust}`, ...extra });
// a fourth order with no payment row at all (FB3385: its only money row is an old void row)
db.orders.push({ ...JSON.parse(JSON.stringify(db.orders[2])), id: 'o4', internalOrderNumber: 'PO-301', customerReferenceNumber: 'REF-PO-301', orderDate: '2026-10-09T09:00:00.000Z', projectName: '' });
db.orders[3].items[0].id = 'i_o4';
db.orders[3].items[0].components = [];
db.ledger.push(
  // R1 (FB3380): no cash box field, To 'Main Cash' (the validator's S13L shape). Treasury: no row
  pay('or1_a', 'o1', 'Alpha Co', 'PO-101', 'OR1', 15, '2026-11-10T10:00:00.000Z', { toAccount: 'Main Cash' }),
  // R2 (FB3381): no cash box field, To 'Cash/Bank' (names no cash box). Treasury: no row
  pay('or2_a', 'o2', 'Alpha Co', 'PO-102', 'OR2', 20, '2026-11-11T10:00:00.000Z'),
  // R3 (FB3382): partial: 60 in cash (To 'Bank A', no field) + 40 from the general wallet (its TRANSFER, same receipt, same moment)
  pay('or3_a', 'o1', 'Alpha Co', 'PO-101', 'OR3', 60, '2026-11-12T10:00:00.000Z', { toAccount: 'Bank A' }),
  L({ id: 'or3_t', type: 'TRANSFER', amount: 40, date: '2026-11-12T10:00:00.000Z', orderId: 'o1', receiptNumber: 'OR3', description: 'Wallet part of a payment: Alpha Co',
    fromAccount: 'Customer Alpha Co (general wallet)', toAccount: 'Customer Alpha Co / PO PO-101' }),
  // R4 (FB3383/FB3384): two on PO-201 in two months and two cash boxes: 30 To 'Main Cash' (no field) in October, 35 with the field Bank A in November
  pay('or4_a', 'o3', 'Beta Ltd', 'PO-201', 'OR4A', 30, '2026-10-20T09:00:00.000Z', { toAccount: 'Main Cash' }),
  pay('or4_b', 'o3', 'Beta Ltd', 'PO-201', 'OR4B', 35, '2026-11-14T09:00:00.000Z', { moneyAccount: 'ma_bank', toAccount: 'Bank A' }),
  // V1 (FB3385): an old void row with no payment row (no ADDITION of PO-301), no field, From 'Main Cash' (the validator's S9N shape).
  // Treasury: +25 and -25 on Unassigned on the void date (net 0)
  vd('vo1_v', 'o4', 'Beta Ltd', 'VO1', 25, '2026-11-16T09:00:00.000Z', { fromAccount: 'Main Cash' }),
  // a live old payment kept on Bank A (control: Treasury and CnP Bank A +90)
  L({ id: 'lc_led', type: 'ADDITION', amount: 90, date: '2026-11-24T09:00:00.000Z', orderId: 'o2', receiptNumber: 'LC1', category: 'Customer Payment',
    description: 'Customer Payment: Alpha Co', customerName: 'Alpha Co', fromAccount: 'Customer Alpha Co / PO PO-102', toAccount: 'Bank A', moneyAccount: 'ma_bank' }),
);
const o2 = db.orders.find((o) => o.id === 'o2');
o2.payments.push({ amount: 90, date: '2026-11-24T09:00:00.000Z', receiptNumber: 'LC1', ledgerEntryId: 'lc_led', user: 'mu_fin' });
// H1: a payment 75.00 that exists only in PO-102's history (round 3 known difference, kept)
o2.history.push({ type: 'payment', amount: 75, receiptNumber: 'HIST-1', timestamp: '2026-11-25T09:00:00.000Z', user: 'mu_fin', message: 'Payment received (history only)', status: 'WAITING_SUPPLIERS' });
fs.writeFileSync(process.argv[2], JSON.stringify(db, null, 1));
console.log('written', process.argv[2]);
