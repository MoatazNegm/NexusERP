// usage: SEED=<oldmk output> run-private.sh PORT scripts/cnp-r48/oldA.mjs <out.json> on a v1.0001321 tree. Phase A on the BASE copy (4872b1c, v1.0001321): money actions as that version writes them; then the sandbox db is saved
import fs from 'node:fs';
import { call, sbDb } from './lib.mjs';
const OUT = process.argv[2];
const show = (n, r) => console.log(n, r.s, JSON.stringify(r.j).slice(0, 160));
// A1 party entry Beta Ltd -> Bank A 150 paying PO-201 (payment holds only ledgerEntryId)
show('A1', await call('POST', '/api/v1/finance/cnp/party-entry', { date: '2026-11-05T09:00:00.000Z', payer: { kind: 'customer', id: 'cu2' }, receiver: { kind: 'money', id: 'ma_bank' }, amount: 150, description: 'party entry Beta -> Bank A', nature: 'INCOME', cnp: [{ cnpId: 'ORDER:o3', amount: 150 }] }));
// A2 Ledger > Add entry: payment 200 of Alpha Co to PO-101 into Main Cash
show('A2', await call('POST', '/api/v1/ledger', { type: 'ADDITION', amount: 200, date: '2026-11-05T10:00:00.000Z', orderId: 'o1', description: 'ledger payment PO-101', fromAccount: 'Customer Alpha Co / PO PO-101', toAccount: 'Main Cash', moneyAccount: 'ma_cash' }));
// A3 Receive Payment 400 on PO-102 into Bank A, cancel PO-102, void the payment (refunded from the general wallet: voidg_)
show('A3a', await call('POST', '/api/v1/orders/o2/dispatch-action', { action: 'record-payment', payload: { amount: 400, moneyAccount: 'ma_bank', memo: 'made-up', date: '2026-11-06T09:00:00.000Z' } }));
show('A3b', await call('POST', '/api/v1/orders/o2/dispatch-action', { action: 'reject-order', payload: { reason: 'made-up cancel' } }));
show('A3c', await call('POST', '/api/v1/orders/o2/dispatch-action', { action: 'cancel-payment', payload: { index: 0, reason: 'made-up void' } }));
// A4 party entry Alpha Co -> Main Cash 80 paying PO-101, then voided on the order (void of a ledger-booked payment)
show('A4a', await call('POST', '/api/v1/finance/cnp/party-entry', { date: '2026-11-07T09:00:00.000Z', payer: { kind: 'customer', id: 'cu1' }, receiver: { kind: 'money', id: 'ma_cash' }, amount: 80, description: 'party entry Alpha -> Main Cash', nature: 'INCOME', cnp: [{ cnpId: 'ORDER:o1', amount: 80 }] }));
const o1 = sbDb().orders.find((o) => o.id === 'o1');
const ix = o1.payments.findIndex((p) => p && Math.abs(Number(p.amount) - 80) < 0.01);
show('A4b', await call('POST', '/api/v1/orders/o1/dispatch-action', { action: 'cancel-payment', payload: { index: ix, reason: 'made-up void of a ledger-booked payment' } }));
// A5 Ledger payment 70 to PO-201 with no cash box field, To names Bank A; A6 payment 35 to PO-201 into the generic 'Cash/Bank'
show('A5', await call('POST', '/api/v1/ledger', { type: 'ADDITION', amount: 70, date: '2026-11-08T10:00:00.000Z', orderId: 'o3', description: 'ledger payment PO-201 no box', fromAccount: 'Customer Beta Ltd / PO PO-201', toAccount: 'Bank A' }));
show('A6', await call('POST', '/api/v1/ledger', { type: 'ADDITION', amount: 35, date: '2026-11-08T11:00:00.000Z', orderId: 'o3', description: 'ledger payment PO-201 generic', fromAccount: 'Customer Beta Ltd / PO PO-201', toAccount: 'Cash/Bank' }));
fs.copyFileSync(process.env.SBFILE, OUT);
console.log('saved', OUT);
