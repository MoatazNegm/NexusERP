// R48 round 2 (FB3360-FB3369): CnP kinds on OLD data. The data file scripts/cnp-r48/old-4872b1c.json was written by v1.0001321
// (4872b1c: hand-written old row shapes from oldmk.mjs, then the money actions of oldA.mjs through that version's own API).
// Run on ONE private server seeded with it: SEED=scripts/cnp-r48/old-4872b1c.json scripts/cnp-r48/run-private.sh 8770 scripts/cnp-r48/old.mjs
// FB3360-FB3364: the cash box / bank of old rows equals Treasury's; FB3365-FB3369: old order-linked rows keep their order (R47 M0).
import { call, ck, done, near, sbDb } from './lib.mjs';
const Q = '?from=2026-01-01&to=2026-12-31';
const P = async (kind) => (await call('GET', `/api/v1/finance/cnp/positions${Q}${kind ? `&kind=${kind}` : ''}`)).j;
const E = async (kind, id) => (await call('GET', `/api/v1/finance/cnp/entries${Q}&kind=${kind}&cnpId=${encodeURIComponent(id)}`)).j;
const row = (p, id) => (p && p.rows ? p.rows.find((r) => r.cnpId === id) : null) || { income: 0, expense: 0, net: 0, count: 0 };
const ev = (e, pre) => (e && e.rows ? e.rows.filter((r) => String(r.eventId).startsWith(pre)) : []);
const fig = (r) => [r.income, r.expense, r.net];
const same = (a, b) => a.length === b.length && a.every((x, i) => near(x, b[i]));

const money = await P('MONEY');
const tre = (await call('GET', `/api/v1/finance/treasury-report${Q}`)).j;
const tnet = (id) => { const a = (tre.accounts || []).find((x) => x.id === id); return a ? Math.round((a.entered - a.paid) * 100) / 100 : 0; };
const bank = await E('MONEY', 'MONEY:ma_bank'), cash = await E('MONEY', 'MONEY:ma_cash'), un = await E('MONEY', 'MONEY:UNASSIGNED');
const inBank = (pre) => ev(bank, pre), inCash = (pre) => ev(cash, pre), inUn = (pre) => ev(un, pre);

// FB3360 party entry before R48 (the payment holds only ledgerEntryId)
ck('FB3360 a: the R47 party entry Beta Ltd -> Bank A 150.00 paying PO-201 (written by v1.0001321) is under Bank A, not under "Unassigned (older rows)"',
  inBank('pay_o3_0').length === 1 && near(inBank('pay_o3_0')[0].amount, 150) && inBank('pay_o3_0')[0].moneyAccount.name === 'Bank A' && inUn('pay_o3_0').length === 0, { b: inBank('pay_o3_0'), u: inUn('pay_o3_0').length });
ck('FB3360 b: Treasury names the same bank for it (Bank A movement of +150.00 on 2026-11-05)',
  ((tre.accounts || []).find((a) => a.id === 'ma_bank') || { movements: [] }).movements.some((m) => near(m.amount, 150) && String(m.date).startsWith('2026-11-05')), (tre.accounts || []).map((a) => a.id));
// FB3361 Ledger order payments before R48
ck('FB3361 a: Ledger > Add entry payment 200.00 of Alpha Co to PO-101 into Main Cash (payment with only ledgerEntryId) is under Main Cash',
  inCash('pay_o1_0').length === 1 && near(inCash('pay_o1_0')[0].amount, 200) && inUn('pay_o1_0').length === 0, { c: inCash('pay_o1_0'), u: inUn('pay_o1_0').length });
ck('FB3361 b: Ledger payment 70.00 to PO-201 with no cash box field and To "Bank A" is under Bank A (Treasury reads the To text)',
  inBank('pay_o3_1').length === 1 && near(inBank('pay_o3_1')[0].amount, 70), inBank('pay_o3_1'));
// FB3362 rows that name no cash box stay Unassigned (nothing invented)
ck('FB3362 a: Ledger payment 35.00 to PO-201 into the generic "Cash/Bank" and the old cost 30.00 from "Bank Account" stay under "Unassigned (older rows)" (Treasury: Unassigned too)',
  inUn('pay_o3_2').length === 1 && inUn('led_legacy_cu').length === 1 && inBank('pay_o3_2').length === 0 && inCash('led_legacy_cu').length === 0, { u: un && un.rows && un.rows.map((r) => r.eventId) });
// FB3363 voids
ck('FB3363 a: void of a Receive Payment 400.00 (Bank A) on a cancelled PO-102, refunded from Alpha Co general wallet (voidg_): the refund row is under Bank A, the voided payment too (net 0.00 on Bank A)',
  inBank('voidg_o2_0_').length === 1 && near(inBank('voidg_o2_0_')[0].amount, 400) && inBank('vpay_o2_0').length === 1 && inUn('voidg_o2_').length === 0, { g: inBank('voidg_o2_0_').length, v: inBank('vpay_o2_0').length });
ck('FB3363 b: the voidg_ row keeps Alpha Co general wallet and PO-102 (WALLET and ORDER tags) and its counter account Alpha Co',
  inBank('voidg_o2_0_').length === 1 && inBank('voidg_o2_0_')[0].tags.some((t) => t.id === 'PARTY:customer:cu1') && inBank('voidg_o2_0_')[0].tags.some((t) => t.id === 'ORDER:o2'), inBank('voidg_o2_0_')[0] && inBank('voidg_o2_0_')[0].tags);
ck('FB3363 c: void of a party-entry payment 80.00 (the void record names no cash box): payment and void both under "Unassigned (older rows)", as Treasury (net 0.00)',
  inUn('vpay_o1_0').length === 1 && inUn('void_o1_0').length === 1 && inCash('vpay_o1_0').length === 0, { u: un && un.rows && un.rows.map((r) => r.eventId) });
// FB3364 every money account equals Treasury
const ids = [['MONEY:ma_cash', 'ma_cash'], ['MONEY:ma_bank', 'ma_bank'], ['MONEY:UNASSIGNED', 'UNASSIGNED']];
ck('FB3364 a: per cash box / bank the CnP net equals Treasury entered - paid: Main Cash 20.00, Bank A 208.00, Unassigned 5.00',
  ids.every(([c, t]) => near(row(money, c).net, tnet(t))) && near(row(money, 'MONEY:ma_cash').net, 20) && near(row(money, 'MONEY:ma_bank').net, 208) && near(row(money, 'MONEY:UNASSIGNED').net, 5),
  ids.map(([c, t]) => [c, row(money, c).net, tnet(t)]));
ck('FB3364 b: old costs without a cash box field follow their From text: Fuel 12.00 from "Bank A" under Bank A, Transportation 45.00 from "Main Cash" under Main Cash; the reconcile line says yes',
  inBank('led_legacy_fu').length === 1 && inCash('led_legacy_tr').length === 1 && money.reconcile && money.reconcile.equal === true, { r: money.reconcile });

// FB3365-FB3369 orders on old rows
const r47 = await P(''), ord = await P('ORDER'), cus = await P('CUSTOMER'), prj = await P('PROJECT'), cst = await P('CUSTOM');
const o1 = await E('ORDER', 'ORDER:o1');
ck('FB3365 a: kind Orders: PO-101 income 200.00, expense 70.00 (Transportation 45.00 + commission 25.00 of old rows), net 130.00; the same as the R47 list',
  same(fig(row(ord, 'ORDER:o1')), [200, 70, 130]) && same(fig(row(r47, 'ORDER:o1')), [200, 70, 130]), { ord: fig(row(ord, 'ORDER:o1')), r47: fig(row(r47, 'ORDER:o1')) });
ck('FB3365 b: the PO-101 drill-down lists the old Transportation 45.00 row with order PO-101 (derived), its cash box Main Cash and its counter account Transportation (not the order\'s customer); the commission row\'s counter account is Beta Ltd',
  ev(o1, 'led_legacy_tr').length === 1 && ev(o1, 'led_legacy_tr')[0].tags.some((t) => t.id === 'ORDER:o1' && t.source === 'derived') && ev(o1, 'led_legacy_tr')[0].moneyAccount.name === 'Main Cash' && ev(o1, 'led_legacy_tr')[0].counterAccount.name === 'Transportation' && ev(o1, 'led_legacy_cb').length === 1 && ev(o1, 'led_legacy_cb')[0].counterAccount.name === 'Beta Ltd', ev(o1, 'led_legacy_tr').concat(ev(o1, 'led_legacy_cb')).map((r) => [r.eventId, r.counterAccount, r.moneyAccount]));
ck('FB3366 a: kind Customers: Alpha Co expense 45.00 (its PO-101 Transportation); Beta Ltd expense 55.00 (commission 25.00 paid to Beta Ltd on PO-101: the counter account wins, + customs 30.00 on its PO-201)',
  near(row(cus, 'CUSTOMER:cu1').expense, 45) && near(row(cus, 'CUSTOMER:cu2').expense, 55), { a: fig(row(cus, 'CUSTOMER:cu1')), b: fig(row(cus, 'CUSTOMER:cu2')) });
ck('FB3366 b: kind Projects: Alpha Co / Project Tower expense 70.00, Beta Ltd / Project Mall expense 30.00 (the projects of the orders)',
  near(row(prj, 'PROJECT:cu1:Tower').expense, 70) && near(row(prj, 'PROJECT:cu2:Mall').expense, 30), { t: fig(row(prj, 'PROJECT:cu1:Tower')), m: fig(row(prj, 'PROJECT:cu2:Mall')) });
ck('FB3367 a: the R47 row (Fuel 90.00 on PO-101 carrying only the custom line Transport) is not counted under PO-101 (as R47) but under Transport 90.00; the cost naming a deleted order (20.00) has no order',
  ev(o1, 'led_legacy_r47').length === 0 && near(row(cst, 'cnp_tr').expense, 90) && !ord.rows.some((r) => r.cnpId === 'ORDER:o_gone'), { r47: ev(o1, 'led_legacy_r47').length, tr: fig(row(cst, 'cnp_tr')) });
ck('FB3367 b: kind Orders "Unallocated (this kind)" expense 122.00 (90.00 + 20.00 + Fuel 12.00); R47 Unallocated expense 32.00 (its 90.00 is a Transport line)',
  near(ord.unallocated.expense, 122) && near(r47.unallocated.expense, 32), { o: ord.unallocated, r: r47.unallocated });
ck('FB3368 a: every order of the R47 list has the same income / expense / net under kind Orders (PO-101, PO-201), PO-102 0.00 in both',
  r47.rows.filter((r) => r.cnpId.startsWith('ORDER:')).every((r) => same(fig(r), fig(row(ord, r.cnpId)))) && same(fig(row(ord, 'ORDER:o2')), [0, 0, 0]) && same(fig(row(ord, 'ORDER:o3')), [255, 30, 225]),
  { r47: r47.rows.map((r) => [r.cnpId, ...fig(r)]), ord: ord.rows.map((r) => [r.cnpId, ...fig(r)]) });
ck('FB3368 b: the Total is the same for the R47 list and every kind (income 455.00, expense 222.00)',
  [r47, ord, cus, prj, money, cst].every((p) => near(p.totals.income, 455) && near(p.totals.expense, 222)), [r47, ord, cus, prj, money].map((p) => p.totals));
// FB3369 Edit CnP on the old Transportation row keeps its order
const before = sbDb().ledger.find((e) => e.id === 'legacy_tr');
const lock = await call('PUT', '/api/v1/finance/cnp/entries/legacy_tr', { nature: 'EXPENSE', reason: 'made-up retag', cnp: [{ cnpId: 'ORDER:o3', pct: 100 }] });
const afterLock = sbDb().ledger.find((e) => e.id === 'legacy_tr');
const ed = await call('PUT', '/api/v1/finance/cnp/entries/legacy_tr', { nature: 'EXPENSE', reason: 'made-up retag', cnp: [{ cnpId: 'ORDER:o1', pct: 100 }, { cnpId: 'cnp_tr', amount: 20 }] });
const after = sbDb().ledger.find((e) => e.id === 'legacy_tr');
const r47b = await P(''), ord2 = await P('ORDER'), cus2 = await P('CUSTOMER'), cst2 = await P('CUSTOM'), tre2 = (await call('GET', `/api/v1/finance/treasury-report${Q}`)).j;
ck('FB3369 a: Edit CnP may not move the old Transportation row to another order: 400 "... comes from its document (PO-101) ..."; nothing written',
  lock.s === 400 && /comes from its document/.test(lock.j.error || '') && JSON.stringify(afterLock) === JSON.stringify(before), { s: lock.s, e: lock.j && lock.j.error });
ck('FB3369 b: Edit CnP adding Transport 20.00 is accepted; the row keeps PO-101 (stored as its automatic stamp) and PO-101 stays 200.00 / 70.00, Alpha Co expense 45.00; Transport 110.00',
  ed.s === 200 && after.cnpVersion === 1 && after.cnpAuto && after.cnpAuto.tags.some((t) => t.id === 'ORDER:o1') && same(fig(row(ord2, 'ORDER:o1')), [200, 70, 130]) && near(row(cus2, 'CUSTOMER:cu1').expense, 45) && near(row(cst2, 'cnp_tr').expense, 110)
  && same(fig(row(r47b, 'ORDER:o1')), [200, 25, 175]),
  { r47: fig(row(r47b, 'ORDER:o1')), s: ed.s, e: ed.j && ed.j.error, auto: after.cnpAuto, o1: fig(row(ord2, 'ORDER:o1')), tr: fig(row(cst2, 'cnp_tr')) });
ck('FB3369 c: the edit moved no money: Treasury per account unchanged, the row amount, accounts and dates unchanged',
  JSON.stringify((tre2.accounts || []).map((a) => [a.id, a.entered, a.paid])) === JSON.stringify((tre.accounts || []).map((a) => [a.id, a.entered, a.paid])) && after.amount === before.amount && after.fromAccount === before.fromAccount && after.date === before.date && after.orderId === before.orderId);
done();
