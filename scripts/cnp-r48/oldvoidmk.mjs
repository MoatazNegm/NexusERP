// R48 round 3 (FB3370-FB3377): made-up seed with hand-written payments VOIDED before order.voidedPayments existed (before v1.0001231:
// the payment is a ledger ADDITION, the void a 'Payment VOIDED' DEDUCTION row; no version from R48 writes these shapes), plus a payment
// that exists only in an order's history and an order ADDITION whose payment was removed before voids were kept.
// usage: node scripts/cnp-r48/oldvoidmk.mjs scripts/cnp-r48/oldvoid.json
import fs from 'node:fs';
import { baseDb } from './seed.mjs';
const db = baseDb();
const L = (o) => ({ user: 'mu_fin', ...o });
const pay = (id, oid, cust, po, rc, amt, date, extra = {}) => L({ id, type: 'ADDITION', amount: amt, date, orderId: oid, receiptNumber: rc, category: 'Customer Payment',
  description: `Customer Payment: ${cust}`, customerName: cust, fromAccount: `Customer ${cust} / PO ${po}`, toAccount: 'Cash/Bank', ...extra });
const vd = (id, oid, cust, rc, amt, date, extra = {}) => L({ id, type: 'DEDUCTION', amount: amt, date, orderId: oid, receiptNumber: rc,
  description: `Payment VOIDED (${rc}): ${cust}`, fromAccount: 'Cash/Bank', toAccount: `Customer ${cust}`, ...extra });
db.ledger.push(
  // V1 (FB3370): no cash box field on either row; the payment's To names Main Cash, the void's From names Main Cash. Treasury: both Unassigned
  pay('lv1_a', 'o1', 'Alpha Co', 'PO-101', 'LV1', 100, '2026-11-10T10:00:00.000Z', { toAccount: 'Main Cash' }),
  vd('lv1_v', 'o1', 'Alpha Co', 'LV1', 100, '2026-11-11T10:00:00.000Z', { fromAccount: 'Main Cash' }),
  // V2 (FB3371 a): both rows carry Bank A. Treasury: Bank A in and out
  pay('lv2_a', 'o2', 'Alpha Co', 'PO-102', 'LV2', 60, '2026-11-10T11:00:00.000Z', { moneyAccount: 'ma_bank', toAccount: 'Bank A' }),
  vd('lv2_v', 'o2', 'Alpha Co', 'LV2', 60, '2026-11-11T11:00:00.000Z', { moneyAccount: 'ma_bank', fromAccount: 'Bank A' }),
  // V3 (FB3371 b): payment carries Bank A, its void row Main Cash. Treasury: both on Main Cash (the void row's own account)
  pay('lv3_a', 'o2', 'Alpha Co', 'PO-102', 'LV3', 40, '2026-11-12T11:00:00.000Z', { moneyAccount: 'ma_bank', toAccount: 'Bank A' }),
  vd('lv3_v', 'o2', 'Alpha Co', 'LV3', 40, '2026-11-13T11:00:00.000Z', { moneyAccount: 'ma_cash', fromAccount: 'Main Cash' }),
  // V4 (FB3372): two voids on PO-201 on different dates and two cash boxes: 300 (payment Old Bank, void Main Cash), 500 (payment To
  // 'Bank A' without a field, void without a field). Treasury: 300 on Main Cash, 500 Unassigned
  pay('lv4_a', 'o3', 'Beta Ltd', 'PO-201', 'LV4A', 300, '2026-11-14T09:00:00.000Z', { moneyAccount: 'ma_old', toAccount: 'Old Bank' }),
  pay('lv4_b', 'o3', 'Beta Ltd', 'PO-201', 'LV4B', 500, '2026-11-15T09:00:00.000Z', { toAccount: 'Bank A' }),
  vd('lv4_av', 'o3', 'Beta Ltd', 'LV4A', 300, '2026-11-16T09:00:00.000Z', { moneyAccount: 'ma_cash', fromAccount: 'Main Cash' }),
  vd('lv4_bv', 'o3', 'Beta Ltd', 'LV4B', 500, '2026-11-18T09:00:00.000Z', { fromAccount: 'Bank A' }),
  // V5 (FB3373): partial: a payment of 100 taken 70 in cash (ADDITION To 'Bank A', no field) and 30 from the general wallet (its TRANSFER,
  // same receipt, same moment); the void reverses the cash part 70 (no field). Treasury: 70 Unassigned in and out; the wallet part is no money
  pay('lv5_a', 'o1', 'Alpha Co', 'PO-101', 'LV5', 70, '2026-11-20T10:00:00.000Z', { toAccount: 'Bank A' }),
  L({ id: 'lv5_t', type: 'TRANSFER', amount: 30, date: '2026-11-20T10:00:00.000Z', orderId: 'o1', receiptNumber: 'LV5', description: 'Wallet part of a payment: Alpha Co',
    fromAccount: 'Customer Alpha Co (general wallet)', toAccount: 'Customer Alpha Co / PO PO-101' }),
  vd('lv5_v', 'o1', 'Alpha Co', 'LV5', 70, '2026-11-21T10:00:00.000Z', { fromAccount: 'Bank A' }),
  // V6 (FB3374): payment carries Main Cash, its void row no field. Treasury: both Unassigned
  pay('lv6_a', 'o3', 'Beta Ltd', 'PO-201', 'LV6', 25, '2026-11-22T09:00:00.000Z', { moneyAccount: 'ma_cash', toAccount: 'Main Cash' }),
  vd('lv6_v', 'o3', 'Beta Ltd', 'LV6', 25, '2026-11-23T09:00:00.000Z'),
  // a live old payment kept on Bank A (control: not a void; Treasury and CnP Bank A +90)
  L({ id: 'lc_led', type: 'ADDITION', amount: 90, date: '2026-11-24T09:00:00.000Z', orderId: 'o2', receiptNumber: 'LC1', category: 'Customer Payment',
    description: 'Customer Payment: Alpha Co', customerName: 'Alpha Co', fromAccount: 'Customer Alpha Co / PO PO-102', toAccount: 'Bank A', moneyAccount: 'ma_bank' }),
);
const o2 = db.orders.find((o) => o.id === 'o2');
o2.payments.push({ amount: 90, date: '2026-11-24T09:00:00.000Z', receiptNumber: 'LC1', ledgerEntryId: 'lc_led', user: 'mu_fin' });
// H1 (FB3376): a payment 75.00 that exists only in PO-102's history (oldest data: no payment, no ledger row of its receipt)
o2.history.push({ type: 'payment', amount: 75, receiptNumber: 'HIST-1', timestamp: '2026-11-25T09:00:00.000Z', user: 'mu_fin', message: 'Payment received (history only)', status: 'WAITING_SUPPLIERS' });
fs.writeFileSync(process.argv[2], JSON.stringify(db, null, 1));
console.log('written', process.argv[2]);
