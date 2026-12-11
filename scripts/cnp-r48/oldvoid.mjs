// R48 round 3 (FB3370-FB3377): cash box / bank of payments VOIDED before order.voidedPayments existed = Treasury (must-fix 1), and the
// payment that exists only in an order's history (known difference, must-fix 2). Data: scripts/cnp-r48/oldvoid.json (oldvoidmk.mjs).
// Run on ONE private server: SEED=scripts/cnp-r48/oldvoid.json scripts/cnp-r48/run-private.sh 8870 scripts/cnp-r48/oldvoid.mjs
import { call, ck, done, near } from './lib.mjs';
const Q = '?from=2026-01-01&to=2026-12-31';
const money = (await call('GET', `/api/v1/finance/cnp/positions${Q}&kind=MONEY`)).j;
const tre = (await call('GET', `/api/v1/finance/treasury-report${Q}`)).j;
const ops = (await call('GET', `/api/v1/finance/operations-log${Q}`)).j;
const E = async (id) => (await call('GET', `/api/v1/finance/cnp/entries${Q}&kind=MONEY&cnpId=${encodeURIComponent(id)}`)).j;
const ids = async (id) => ((await E(id)).rows || []).map((r) => r.eventId);
const un = await ids('MONEY:UNASSIGNED'), cash = await ids('MONEY:ma_cash'), bank = await ids('MONEY:ma_bank'), old = await ids('MONEY:ma_old');
const unRows = (await E('MONEY:UNASSIGNED')).rows || [];
const has = (list, ...evs) => evs.every((e) => list.includes(e));
const none = (list, ...evs) => evs.every((e) => !list.includes(e));
const row = (cnpId) => ((money && money.rows) || []).find((r) => r.cnpId === cnpId) || { income: 0, expense: 0, net: 0 };
const tacc = (id) => (tre.accounts || []).find((a) => a.id === id) || { entered: 0, paid: 0, movements: [] };
const tnet = (id) => Math.round((tacc(id).entered - tacc(id).paid) * 100) / 100;
const tmv = (id, amt, day) => (tacc(id).movements || []).some((m) => near(m.amount, amt) && String(m.date).startsWith(day));
const where = { un, cash, bank, old };

ck('FB3370 a: old void, no cash box field on either row (payment To "Main Cash", void From "Main Cash"): payment led_lv1_a 100.00 and void led_lv1_v are both under "Unassigned (older rows)", none under Main Cash',
  has(un, 'led_lv1_a', 'led_lv1_v') && none(cash, 'led_lv1_a', 'led_lv1_v'), where);
ck('FB3370 b: Treasury books the same pair on Unassigned: +100.00 on 2026-11-10 (the payment date) and -100.00 on 2026-11-11',
  tmv('UNASSIGNED', 100, '2026-11-10') && tmv('UNASSIGNED', -100, '2026-11-11') && !tmv('ma_cash', 100, '2026-11-10'), tacc('UNASSIGNED').movements);
ck('FB3371 a: old void with the cash box field on both rows (Bank A): payment led_lv2_a 60.00 and void led_lv2_v under Bank A',
  has(bank, 'led_lv2_a', 'led_lv2_v') && none(un, 'led_lv2_a', 'led_lv2_v'), where);
ck('FB3371 b: payment row says Bank A, its void row Main Cash: payment led_lv3_a 40.00 and void led_lv3_v are both under Main Cash (the void row\'s own account, as Treasury: +40.00 on 2026-11-12 under Main Cash), none under Bank A',
  has(cash, 'led_lv3_a', 'led_lv3_v') && none(bank, 'led_lv3_a', 'led_lv3_v') && tmv('ma_cash', 40, '2026-11-12') && !tmv('ma_bank', 40, '2026-11-12'), where);
ck('FB3372 a: two voids on PO-201 on different dates: 300.00 (payment Old Bank, void Main Cash) -> both under Main Cash, nothing under Old Bank; 500.00 (payment To "Bank A" without field, void without field) -> both under Unassigned, none under Bank A',
  has(cash, 'led_lv4_a', 'led_lv4_av') && old.length === 0 && has(un, 'led_lv4_b', 'led_lv4_bv') && none(bank, 'led_lv4_b', 'led_lv4_bv'), where);
ck('FB3372 b: Treasury agrees: Main Cash +300.00 on 2026-11-14 and -300.00 on 2026-11-16; Unassigned +500.00 on 2026-11-15 and -500.00 on 2026-11-18',
  tmv('ma_cash', 300, '2026-11-14') && tmv('ma_cash', -300, '2026-11-16') && tmv('UNASSIGNED', 500, '2026-11-15') && tmv('UNASSIGNED', -500, '2026-11-18'), [tacc('ma_cash').movements, tacc('UNASSIGNED').movements]);
ck('FB3373 a: partial payment (70.00 cash To "Bank A" without field + 30.00 from the general wallet), the cash part voided: led_lv5_a 70.00 and led_lv5_v under Unassigned, none under Bank A; the wallet part (led_lv5_t) is in no cash box',
  has(un, 'led_lv5_a', 'led_lv5_v') && none(bank, 'led_lv5_a', 'led_lv5_v') && [un, cash, bank, old].every((l) => !l.includes('led_lv5_t')), where);
ck('FB3374 a: payment row with the field Main Cash, its void row without field: led_lv6_a 25.00 and led_lv6_v both under Unassigned (Treasury: +25.00 on 2026-11-22 Unassigned), none under Main Cash',
  has(un, 'led_lv6_a', 'led_lv6_v') && none(cash, 'led_lv6_a', 'led_lv6_v') && tmv('UNASSIGNED', 25, '2026-11-22'), where);
ck('FB3375 a: every named cash box / bank equals Treasury entered - paid: Main Cash 0.00 = 0.00, Bank A 90.00 = 90.00 (the live payment LC1), Old Bank no value',
  near(row('MONEY:ma_cash').net, tnet('ma_cash')) && near(row('MONEY:ma_cash').net, 0) && near(row('MONEY:ma_bank').net, tnet('ma_bank')) && near(row('MONEY:ma_bank').net, 90) && near(row('MONEY:ma_old').net, 0),
  [['cash', row('MONEY:ma_cash').net, tnet('ma_cash')], ['bank', row('MONEY:ma_bank').net, tnet('ma_bank')], ['old', row('MONEY:ma_old').net]]);
ck('FB3375 b: "Unassigned (older rows)" = Treasury Unassigned 0.00 + 75.00 (the history-only payment, FB3376) = 75.00; the reconcile line says yes (in 1,260.00, out 1,095.00, net 165.00)',
  near(row('MONEY:UNASSIGNED').net, tnet('UNASSIGNED') + 75) && near(row('MONEY:UNASSIGNED').net, 75) && money.reconcile && money.reconcile.equal === true && near(money.reconcile.totalIn, 1260) && near(money.reconcile.totalOut, 1095),
  { u: row('MONEY:UNASSIGNED'), t: tnet('UNASSIGNED'), r: money.reconcile });
const h = unRows.find((r) => r.eventId === 'hist_o2_0');
const opsRows = (ops && (ops.rows || ops.operations || ops.events)) || [];
ck('FB3376 a: the payment 75.00 found only in PO-102\'s history (receipt HIST-1, no payment, no ledger row) is in the operations log and in CnP under "Unassigned (older rows)" with PO-102 and Alpha Co',
  Boolean(h) && near(h.amount, 75) && h.tags.some((t) => t.id === 'ORDER:o2') && opsRows.some((r) => r.id === 'hist_o2_0' && near(r.amount, 75)), { h, ops: opsRows.filter((r) => String(r.id).startsWith('hist_')).length });
ck('FB3376 b: Treasury has no row for it (no +75.00 movement on 2026-11-25 in any account): the known difference of DEVELOPMENT.md "R48 CnP analysis dimensions"; CnP keeps it so its total equals the operations log',
  (tre.accounts || []).every((a) => !(a.movements || []).some((m) => near(m.amount, 75) && String(m.date).startsWith('2026-11-25'))), (tre.accounts || []).map((a) => a.id));
done();
