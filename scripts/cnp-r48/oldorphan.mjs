// R48 round 4 (FB3380-FB3386): an order ledger ADDITION whose payment was removed before voids were kept (no live payment, no old void)
// has no Treasury row, so CnP counts it under "Unassigned (older rows)", never on the cash box its To text or field names; an old void
// row with no payment row stays under Unassigned (-). Every named cash box / bank equals Treasury in every window.
// Data: scripts/cnp-r48/oldorphan.json (oldorphanmk.mjs).
// Run on ONE private server: SEED=scripts/cnp-r48/oldorphan.json scripts/cnp-r48/run-private.sh 8960 scripts/cnp-r48/oldorphan.mjs
import { call, ck, done, near } from './lib.mjs';
const W = { OCT: '?from=2026-10-01&to=2026-10-31', NOV: '?from=2026-11-01&to=2026-11-30', ALL: '?from=2020-01-01&to=2030-12-31' };
const get = async (Q) => {
  const money = (await call('GET', `/api/v1/finance/cnp/positions${Q}&kind=MONEY`)).j;
  const tre = (await call('GET', `/api/v1/finance/treasury-report${Q}`)).j;
  return { money, tre };
};
const row = (m, cnpId) => ((m && m.rows) || []).find((r) => r.cnpId === cnpId) || { income: 0, expense: 0, net: 0 };
const tacc = (t, id) => ((t && t.accounts) || []).find((a) => a.id === id) || { entered: 0, paid: 0, movements: [] };
const tnet = (t, id) => Math.round((tacc(t, id).entered - tacc(t, id).paid) * 100) / 100;
const anyMv = (t, amt, day) => ((t && t.accounts) || []).some((a) => (a.movements || []).some((m) => near(m.amount, amt) && String(m.date).startsWith(day)));
const tmv = (t, id, amt, day) => (tacc(t, id).movements || []).some((m) => near(m.amount, amt) && String(m.date).startsWith(day));
const ALL = await get(W.ALL), OCT = await get(W.OCT), NOV = await get(W.NOV);
const E = async (id) => ((await call('GET', `/api/v1/finance/cnp/entries${W.ALL}&kind=MONEY&cnpId=${encodeURIComponent(id)}`)).j || {}).rows || [];
const unR = await E('MONEY:UNASSIGNED'), cashR = await E('MONEY:ma_cash'), bankR = await E('MONEY:ma_bank'), oldR = await E('MONEY:ma_old');
const ids = (rs) => rs.map((r) => r.eventId);
const un = ids(unR), cash = ids(cashR), bank = ids(bankR), old = ids(oldR);
const has = (list, ...evs) => evs.every((e) => list.includes(e));
const none = (list, ...evs) => evs.every((e) => !list.includes(e));
const where = { un, cash, bank, old };
const ops = (await call('GET', `/api/v1/finance/operations-log${W.ALL}`)).j;
const opsRows = (ops && (ops.rows || ops.operations || ops.events)) || [];
const opsPay = (id, amt) => opsRows.some((r) => r.id === id && r.type === 'CUSTOMER_PAYMENT' && near(r.amount, amt));
const named = ['ma_cash', 'ma_bank', 'ma_old'];
const boxesEqual = (w) => named.every((id) => near(row(w.money, `MONEY:${id}`).net, tnet(w.tre, id)));
const boxInfo = (w) => named.map((id) => [id, row(w.money, `MONEY:${id}`).net, tnet(w.tre, id)]).concat([['UN', row(w.money, 'MONEY:UNASSIGNED').net, tnet(w.tre, 'UNASSIGNED')]]);

ck('FB3380 a: order ADDITION led_or1_a 15.00 (PO-101, To "Main Cash", no cash box field, no payment, no void) is under "Unassigned (older rows)", not under Main Cash',
  has(un, 'led_or1_a') && none(cash, 'led_or1_a'), where);
ck('FB3380 b: Treasury has no row for it (no +15.00 on 2026-11-10 in any account); the operations log counts it as a customer payment 15.00 (payment removed before voids were kept)',
  !anyMv(ALL.tre, 15, '2026-11-10') && opsPay('led_or1_a', 15), opsRows.filter((r) => String(r.id).startsWith('led_or')).map((r) => [r.id, r.type, r.amount]));
ck('FB3381 a: order ADDITION led_or2_a 20.00 (PO-102, To "Cash/Bank", no field) is under Unassigned, in no named cash box or bank; Treasury has no +20.00 on 2026-11-11',
  has(un, 'led_or2_a') && none(cash, 'led_or2_a') && none(bank, 'led_or2_a') && none(old, 'led_or2_a') && !anyMv(ALL.tre, 20, '2026-11-11'), where);
ck('FB3382 a: partial payment removed (60.00 cash To "Bank A" without field + 40.00 general wallet TRANSFER, same receipt OR3): led_or3_a 60.00 under Unassigned, not Bank A; the wallet part led_or3_t is in no cash box',
  has(un, 'led_or3_a') && none(bank, 'led_or3_a') && [un, cash, bank, old].every((l) => !l.includes('led_or3_t')), where);
ck('FB3382 b: Bank A = Treasury = 90.00 (only the live payment LC1)', near(row(ALL.money, 'MONEY:ma_bank').net, 90) && near(tnet(ALL.tre, 'ma_bank'), 90), boxInfo(ALL));
ck('FB3383 a: two on PO-201 in two cash boxes: led_or4_a 30.00 (To "Main Cash", no field, 2026-10-20) and led_or4_b 35.00 (field Bank A, 2026-11-14) are both under Unassigned, none under Main Cash or Bank A',
  has(un, 'led_or4_a', 'led_or4_b') && none(cash, 'led_or4_a', 'led_or4_b') && none(bank, 'led_or4_a', 'led_or4_b'), where);
ck('FB3383 b: Treasury has neither (no +30.00 on 2026-10-20, no +35.00 on 2026-11-14 in any account)', !anyMv(ALL.tre, 30, '2026-10-20') && !anyMv(ALL.tre, 35, '2026-11-14'), null);
ck('FB3384 a: October only (2026-10-01..2026-10-31): Main Cash 0.00 = Treasury 0.00, Bank A 0.00 = 0.00, Unassigned 30.00 (led_or4_a)',
  boxesEqual(OCT) && near(row(OCT.money, 'MONEY:ma_cash').net, 0) && near(row(OCT.money, 'MONEY:UNASSIGNED').net, 30) && OCT.money.reconcile && OCT.money.reconcile.equal === true, boxInfo(OCT));
ck('FB3384 b: November only: every named cash box / bank = Treasury (Main Cash 0.00, Bank A 90.00), Unassigned 180.00 (15 + 20 + 60 + 35 + 75 - 25), reconcile yes',
  boxesEqual(NOV) && near(row(NOV.money, 'MONEY:ma_bank').net, 90) && near(row(NOV.money, 'MONEY:UNASSIGNED').net, 180) && NOV.money.reconcile && NOV.money.reconcile.equal === true, boxInfo(NOV));
const v = unR.find((r) => r.eventId === 'led_vo1_v');
ck('FB3385 a: old void row led_vo1_v 25.00 of PO-301 with no payment row (no field, From "Main Cash") is under Unassigned as money out (-25.00), not under Main Cash',
  Boolean(v) && none(cash, 'led_vo1_v') && (near(v.amount, -25) || (near(v.amount, 25) && /out|expense/i.test(String(v.direction || v.side || '')))), v || where);
ck('FB3385 b: Treasury books that void as +25.00 and -25.00 on Unassigned on 2026-11-16 (net 0) and nothing on Main Cash: the CnP difference -25.00 is only under Unassigned',
  tmv(ALL.tre, 'UNASSIGNED', 25, '2026-11-16') && tmv(ALL.tre, 'UNASSIGNED', -25, '2026-11-16') && !tmv(ALL.tre, 'ma_cash', -25, '2026-11-16'), tacc(ALL.tre, 'UNASSIGNED').movements);
ck('FB3386 a: whole range 2020-01-01..2030-12-31: every named cash box / bank = Treasury (Main Cash 0.00, Bank A 90.00, Old Bank 0.00)',
  boxesEqual(ALL) && near(row(ALL.money, 'MONEY:ma_cash').net, 0), boxInfo(ALL));
ck('FB3386 b: Unassigned 210.00 = Treasury Unassigned 0.00 + history-only 75.00 + payment rows left without payment (15 + 20 + 60 + 30 + 35 = 160.00) - old void without payment row 25.00; reconcile yes (CnP total = operations log)',
  near(row(ALL.money, 'MONEY:UNASSIGNED').net, tnet(ALL.tre, 'UNASSIGNED') + 75 + 160 - 25) && near(row(ALL.money, 'MONEY:UNASSIGNED').net, 210) && ALL.money.reconcile && ALL.money.reconcile.equal === true,
  { u: row(ALL.money, 'MONEY:UNASSIGNED'), t: tnet(ALL.tre, 'UNASSIGNED'), r: ALL.money.reconcile });
ck('FB3386 c: the operations log lists the five payment rows left without payment as customer payments (15, 20, 60, 30, 35)',
  opsPay('led_or1_a', 15) && opsPay('led_or2_a', 20) && opsPay('led_or3_a', 60) && opsPay('led_or4_a', 30) && opsPay('led_or4_b', 35), opsRows.filter((r) => String(r.id).startsWith('led_or')).map((r) => [r.id, r.type, r.amount]));
done();
