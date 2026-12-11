// R48 release 2 round 4 (FB3390 steps 54-63): made-up seed with Correct / Reverse chains as older versions wrote them, so a corrected
// row and its reversal can be read side by side. A Correct that changed To kept the original payer / receiver on the corrected row
// (stale party, e.g. "S1 Fuel" while To says "S1 Util"); v1.0001321 wrote no cnpAuto, v1.0001322 stamped cnpAuto from the stale party
// and a reversal copied the original's stamp (or derived it from the original's stale party). Nothing else is written here.
// usage: node scripts/cnp-r48/r4mk.mjs scripts/cnp-r48/r4old.json
import fs from 'node:fs';
import { baseDb } from './seed.mjs';
const db = baseDb();
const MONEY = { kind: 'money', id: 'ma_cash', name: 'Main Cash' };
const led = (n) => ({ kind: 'ledger', id: n, name: n });
const canon = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
const st = db.settings[0];
st.ledgerAccounts = [...st.ledgerAccounts, ...['S1', 'S2', 'S3', 'S4', 'S5', 'S7', 'S8', 'S9', 'S10', 'S6'].flatMap((k) => [`${k} Fuel`, `${k} Util`, `${k} Rent`])];
db.users.push({ id: 'u_r4a', username: 'r4ua', name: 'R4 User A', email: 'r4ua@example.invalid', roles: ['finance'], groupIds: [], sandboxAccess: true },
  { id: 'u_r4b', username: 'r4ub', name: 'R4 User B', email: 'r4ub@example.invalid', roles: ['finance'], groupIds: [], sandboxAccess: true });
// the v1.0001322 stamp of a manual row: the first non-money party (as stored, stale or not) + the cash box
const stampOf = (row) => {
  const p = [row.payer, row.receiver].find((x) => x && x.kind !== 'money');
  const t = p && p.kind === 'user' ? { kind: 'USER', id: `USER:${p.id}`, name: p.id } : p ? { kind: 'LEDGER', id: `LEDGER:${canon(p.id)}`, name: p.id } : null;
  return { v: 2, tags: [...(t ? [{ ...t, amount: row.amount }] : []), { kind: 'MONEY', id: 'MONEY:ma_cash', name: 'Main Cash', amount: row.amount }] };
};
let clock = Date.parse('2026-11-20T08:00:00.000Z');
const at = () => { clock += 60000; return new Date(clock).toISOString(); };
const common = (amt) => ({ user: 'mu_fin', amount: amt, moneyAccount: 'ma_cash', nature: 'EXPENSE', cnp: [{ cnpId: 'cnp_tr', amount: amt, pct: 100 }], cnpVersion: 1, logs: [] });
const out = [];
const original = (id, amt, fuel, ver) => {
  const o = { ...common(amt), id, date: at(), type: 'COST', description: `made-up r4 ${id}`, fromAccount: 'Main Cash', toAccount: fuel, payer: MONEY, receiver: led(fuel) };
  if (ver === '1322') o.cnpAuto = stampOf(o);
  out.push(o); return o;
};
const reversal = (orig, ver) => {
  const r = { ...common(orig.amount), id: `${orig.id}_rev`, date: at(), type: orig.type === 'COST' ? 'ADDITION' : 'COST', description: `Reversal of: made-up r4 ${orig.id} - made-up`,
    fromAccount: orig.toAccount, toAccount: orig.fromAccount, reversalOf: orig.id, reversalReason: 'made-up', payer: orig.receiver, receiver: orig.payer };
  if (ver === '1322') r.cnpAuto = orig.cnpAuto ? { v: 2, tags: orig.cnpAuto.tags.map((t) => ({ ...t })) } : stampOf(orig);
  Object.assign(orig, { reversedBy: r.id, reversedAt: r.date, reversedByUser: 'mu_fin', reversalReason: 'made-up' });
  out.push(r); return r;
};
// a Correct as v1.0001321 / v1.0001322 wrote it: reversal of the row + the corrected row with the row's payer / receiver (stale)
const correction = (orig, to, amt, ver) => {
  reversal(orig, ver);
  const c = { ...common(amt), id: `${orig.id}_c`, date: at(), type: 'COST', description: `made-up r4 ${orig.id} corrected`, fromAccount: 'Main Cash', toAccount: to,
    correctionOf: orig.id, correctionReason: 'made-up', payer: orig.payer, receiver: orig.receiver };
  if (ver === '1322') c.cnpAuto = stampOf(c);
  orig.correctedBy = c.id;
  out.push(c); return c;
};
// S1 / S7 / S8: 1321 correction (To a ledger account / a user / a cash box) reversed by 1321
{ const c = correction(original('r4s1', 250, 'S1 Fuel', '1321'), 'S1 Util', 250, '1321'); reversal(c, '1321'); }
{ const c = correction(original('r4s7', 270, 'S7 Fuel', '1321'), 'User r4ua', 270, '1321'); reversal(c, '1321'); }
{ const c = correction(original('r4s8', 280, 'S8 Fuel', '1321'), 'Bank A', 280, '1321'); reversal(c, '1321'); }
// S2: 1321 correction reversed by 1322 (stamp derived from the stale party)
{ const c = correction(original('r4s2', 260, 'S2 Fuel', '1321'), 'S2 Util', 260, '1321'); reversal(c, '1322'); }
// S3: 1321 correction left live (the tip reverses it); S5: all 1322 (stale stamp), left live (the tip reverses it)
correction(original('r4s3', 230, 'S3 Fuel', '1321'), 'S3 Util', 230, '1321');
correction(original('r4s5', 350, 'S5 Fuel', '1322'), 'S5 Rent', 350, '1322');
// S4: correction of a correction, both by 1321 (the second one live); S10: 1321 correction corrected again by 1322
{ const c = correction(original('r4s4', 250, 'S4 Fuel', '1321'), 'S4 Util', 250, '1321'); correction(c, 'S4 Rent', 410, '1321'); }
{ const c = correction(original('r4s10', 240, 'S10 Fuel', '1321'), 'S10 Util', 240, '1321'); correction(c, 'S10 Rent', 420, '1322'); }
// S9: correction of a correction by 1321, the tip reverses the second one
{ const c = correction(original('r4s9', 210, 'S9 Fuel', '1321'), 'S9 Util', 210, '1321'); correction(c, 'S9 Rent', 330, '1321'); }
db.ledger = [...(db.ledger || []), ...out];
// nice-to-have n2: two voided payments of PO-101 (400.00 each) whose stored payment records name their cash box by LABEL (Bank A /
// Main Cash) while the void rows carry the ids; each void row is dated 1 ms from the OTHER void (time alone swaps them)
const T = Date.parse('2026-12-09T10:00:00.000Z'), iso = (ms) => new Date(T + ms).toISOString();
const vp = (rc, ma, payAt, voidAt) => ({ receiptNumber: rc, date: iso(payAt), memo: `made-up ${ma}`, amount: 400, amountLE: 400, cashLE: 400, walletLE: 0, voidedAt: iso(voidAt), user: 'mu_fin',
  reason: 'made-up void', surplusBackLE: 0, cancelCreditBackLE: 0, leftBackLE: 0, idRule: 1, payId: `pay_r4_${rc}`, moneyAccount: ma, genBackRule: 1, genBackBy: {}, poDeltaLE: -400 });
const o1 = db.orders.find((o) => o.id === 'o1');
o1.voidedPayments = [vp('RCV-PO101-01-R4', 'Bank A', 0, 13), vp('RCV-PO101-02-R4', 'Main Cash', 5, 22)];
const vrow = (id, ma, ms) => ({ id, date: iso(ms), user: 'mu_fin', moneyAccount: ma, type: 'DEDUCTION', amount: 400, description: 'Payment VOIDED: Alpha Co - PO PO-101 - made-up void',
  category: 'Customer Payment Reversal', fromAccount: 'Bank Account', toAccount: 'Customer Alpha Co / PO PO-101', customerName: 'Alpha Co', orderId: 'o1', poNumber: 'PO-101', voidOfPayment: true, voidRecorded: true, logs: [] });
db.ledger.push(vrow('led_r4_void_bank', 'ma_bank', 23), vrow('led_r4_void_cash', 'ma_cash', 12));
// and the other way round on PO-102 (300.00 each, an hour later): payment records carry the ids, the void rows name the box by label
const T2 = 3600000, o2 = db.orders.find((o) => o.id === 'o2');
o2.voidedPayments = [{ ...vp('RCV-PO102-01-R4', 'ma_bank', T2, T2 + 13), amount: 300, amountLE: 300, cashLE: 300, poDeltaLE: -300 }, { ...vp('RCV-PO102-02-R4', 'ma_cash', T2 + 5, T2 + 22), amount: 300, amountLE: 300, cashLE: 300, poDeltaLE: -300 }];
const vrow2 = (id, ma, ms) => ({ ...vrow(id, ma, ms), amount: 300, description: 'Payment VOIDED: Alpha Co - PO PO-102 - made-up void', toAccount: 'Customer Alpha Co / PO PO-102', orderId: 'o2', poNumber: 'PO-102' });
db.ledger.push(vrow2('led_r4_void2_bank', 'Bank A', T2 + 23), vrow2('led_r4_void2_cash', 'Main Cash', T2 + 12));
fs.writeFileSync(process.argv[2], JSON.stringify(db, null, 1));
console.log('written', process.argv[2], db.ledger.length, 'ledger rows');
