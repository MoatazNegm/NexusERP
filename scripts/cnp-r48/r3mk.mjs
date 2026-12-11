// R48 release 2 round 3 (FB3390 steps 44-51): made-up seed with corrections that older versions wrote after a Correct that changed
// To: v1.0001322 kept the original payer / receiver (Fuel) on the corrected row and stamped cnpAuto from it (LEDGER Fuel); a version
// before R48 (v1.0001321) kept the same stale receiver and wrote no cnpAuto. Rows are written here in those shapes, nothing else.
// usage: node scripts/cnp-r48/r3mk.mjs scripts/cnp-r48/r3old.json
import fs from 'node:fs';
import { baseDb } from './seed.mjs';
const db = baseDb();
const money = { kind: 'money', id: 'ma_cash', name: 'Main Cash' }, fuel = { kind: 'ledger', id: 'Fuel', name: 'Fuel' };
const tag = (kind, id, name, amount) => ({ kind, id, name, amount });
const trio = (k, amt, to, stamp, date) => {
  const o = `ledger_old${k}_o`, r = `ledger_old${k}_r`, c = `ledger_old${k}_c`;
  const lines = [{ cnpId: 'cnp_tr', amount: amt, pct: 100 }];
  const auto = (moneyFirst) => (stamp ? { cnpAuto: { v: 2, tags: moneyFirst ? [tag('MONEY', 'MONEY:ma_cash', 'Main Cash', amt), tag('LEDGER', 'LEDGER:fuel', 'Fuel', amt)] : [tag('LEDGER', 'LEDGER:fuel', 'Fuel', amt), tag('MONEY', 'MONEY:ma_cash', 'Main Cash', amt)] } } : {});
  const base = { user: 'mu_fin', amount: amt, moneyAccount: 'ma_cash', nature: 'EXPENSE', cnp: lines, cnpVersion: 1 };
  return [
    { ...base, id: o, date: `${date}T08:00:00.000Z`, type: 'COST', description: `made-up old ${k} fuel`, fromAccount: 'Main Cash', toAccount: 'Fuel', payer: money, receiver: fuel,
      reversedBy: r, reversedAt: `${date}T09:00:00.000Z`, reversedByUser: 'mu_fin', reversalReason: 'made-up', correctedBy: c, logs: [], ...auto(false) },
    { ...base, id: r, date: `${date}T09:00:00.000Z`, type: 'ADDITION', description: `Reversal of: made-up old ${k} fuel - made-up`, fromAccount: 'Fuel', toAccount: 'Main Cash',
      reversalOf: o, reversalReason: 'made-up', payer: fuel, receiver: money, logs: [], ...auto(false) },
    // the stale shape: To changed to the new account, payer / receiver copied from the original (receiver still Fuel)
    { ...base, id: c, date: `${date}T09:00:00.000Z`, type: 'COST', description: `made-up old ${k} corrected`, fromAccount: 'Main Cash', toAccount: to,
      correctionOf: o, correctionReason: 'made-up', payer: money, receiver: fuel, logs: [], ...auto(false) },
  ];
};
db.ledger = [...(db.ledger || []), ...trio('1322', 410, 'Office Rent', true, '2026-12-10'), ...trio('1321', 220, 'Utilities', false, '2026-12-01')];
// validator nice-to-have n1: two voided payments of PO-101 (400.00 each, one from Bank A, one from Main Cash) 9 ms apart whose void rows'
// dates are each 1 ms from the OTHER void (hand-made, a shape no screen writes on purpose): matching by time alone swaps them
const T = Date.parse('2026-12-09T10:00:00.000Z'), iso = (ms) => new Date(T + ms).toISOString();
const vp = (rc, ma, payAt, voidAt) => ({ receiptNumber: rc, date: iso(payAt), memo: `made-up ${ma}`, amount: 400, amountLE: 400, cashLE: 400, walletLE: 0, voidedAt: iso(voidAt), user: 'mu_fin',
  reason: 'made-up void', surplusBackLE: 0, cancelCreditBackLE: 0, leftBackLE: 0, idRule: 1, payId: `pay_r3_${ma}`, moneyAccount: ma, genBackRule: 1, genBackBy: {}, poDeltaLE: -400 });
const o1 = db.orders.find((o) => o.id === 'o1');
o1.voidedPayments = [vp('RCV-PO101-01-R3', 'ma_bank', 0, 13), vp('RCV-PO101-02-R3', 'ma_cash', 5, 22)];
const vrow = (id, ma, at) => ({ id, date: iso(at), user: 'mu_fin', moneyAccount: ma, type: 'DEDUCTION', amount: 400, description: 'Payment VOIDED: Alpha Co - PO PO-101 - made-up void',
  category: 'Customer Payment Reversal', fromAccount: 'Bank Account', toAccount: 'Customer Alpha Co / PO PO-101', customerName: 'Alpha Co', orderId: 'o1', poNumber: 'PO-101', voidOfPayment: true, voidRecorded: true, logs: [] });
db.ledger.push(vrow('led_r3_void_bank', 'ma_bank', 23), vrow('led_r3_void_cash', 'ma_cash', 12));
fs.writeFileSync(process.argv[2], JSON.stringify(db, null, 1));
console.log('written', process.argv[2], db.ledger.length, 'ledger rows');
