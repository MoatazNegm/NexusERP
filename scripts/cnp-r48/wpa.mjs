// FB3300-FB3305 (R48 WP-A core): pure functions of shared/cnp.js on made-up rows. usage: node wpa.mjs  (APP_DIR, OUT_DIR, VARIANT optional)
// APP_DIR = the app tree to test (default: the tree this script is in); OUT_DIR = scratch folder for the dry-run copy.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { ck, done, near, r2 } from './lib.mjs';
import { baseDb } from './seed.mjs';
const APP = process.env.APP_DIR || path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const OUT = process.env.OUT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'cnp-r48-'));
const V = process.env.VARIANT || 'app';
const cnp = await import(path.join(APP, 'shared', 'cnp.js'));
const has = (f) => typeof cnp[f] === 'function';
const D = '2026-11-02T10:00:00.000Z';
const mkDb = () => {
  const db = baseDb();
  const o1 = db.orders.find(o => o.id === 'o1');
  o1.payments = [{ amount: 1000, date: D, receiptNumber: 'RCV-1', payId: 'pay1', moneyAccount: 'ma_bank', user: 'mu_fin', memo: 'made-up' }];
  db.ledger = [
    { id: 'L1', date: D, type: 'ADDITION', amount: 1000, category: 'Customer Payment', customerName: 'Alpha Co', orderId: 'o1', poNumber: 'PO-101', receiptNumber: 'RCV-1', payId: 'pay1', moneyAccount: 'ma_bank', fromAccount: 'Customer Alpha Co / PO PO-101', toAccount: 'Bank Account' },
    { id: 'adv_cust_cu1_1', date: D, type: 'ADDITION', amount: 500, category: 'Customer Advance', customerName: 'Alpha Co', account: 'Customer Alpha Co / Project Tower', moneyAccount: 'ma_cash', fromAccount: 'Customer Deposit', toAccount: 'Bank Account' },
    { id: 'adv_cust_cu2_1', date: D, type: 'ADDITION', amount: 250, category: 'Customer Advance', customerName: 'Beta Ltd', account: 'Customer Beta Ltd / Self', moneyAccount: 'ma_cash', fromAccount: 'Customer Deposit', toAccount: 'Bank Account' },
    { id: 'L4', date: D, type: 'REFUND', amount: 100, category: 'Customer Refunds', customerName: 'Beta Ltd', fromAccount: 'Customer Beta Ltd / Self', toAccount: 'Bank Account', moneyAccount: 'ma_bank' },
    { id: 'L5', date: D, type: 'COST', amount: 300, category: 'Tax Settlement', fromAccount: 'Cash/Bank', toAccount: 'Tax Authority / مصلحة الضرائب', moneyAccount: 'ma_bank' },
    { id: 'L6', date: D, type: 'COST', amount: 200, fromAccount: 'Main Cash', toAccount: 'Fuel', moneyAccount: 'ma_cash', description: 'fuel' },
    { id: 'L7', date: D, type: 'COST', amount: 150, fromAccount: 'Main Cash', toAccount: 'User ali', moneyAccount: 'ma_cash', description: 'ali custody' },
    { id: 'sp_ledg_sp1', date: D, type: 'COST', amount: 800, category: 'Supplier Payment', fromAccount: 'Cash/Bank', toAccount: 'Accounts Payable', supplierId: 'su1' },
  ];
  db.supplierPayments = [
    { id: 'sp1', supplierId: 'su1', supplierName: 'Supplier One', amount: 800, date: D, moneyAccount: 'ma_bank', allocations: [{ orderId: 'o1', orderNumber: 'PO-101', amount: 570 }, { orderId: 'o3', orderNumber: 'PO-201', amount: 130 }], unallocatedAdvance: 100 },
    { id: 'sp2', supplierId: 'su2', supplierName: 'Supplier Two', amount: -50, isRefund: true, date: D, moneyAccount: 'ma_cash', allocations: [] },
  ];
  return db;
};
const pos = (db, kind, extra = {}) => cnp.computeCnpDimension(db, { kind, ...extra });
const row = (p, id) => (p.rows || []).find(r => r.cnpId === id) || { income: 0, expense: 0, net: 0, count: 0 };
const T = (fn) => { try { return fn(); } catch (e) { return null; } };

// ---- FB3300 per-kind limit (R48-D1) ----
{
  const db = baseDb();
  const accts = [...cnp.cnpAccountList(db, { includeInactive: true }), ...(has('dimensionValues') ? cnp.dimensionValues(db, 'CUSTOMER') : [{ id: 'CUSTOMER:cu1', kind: 'CUSTOMER', name: 'Alpha Co', active: true }])];
  const a = cnp.normalizeCnpLines([{ cnpId: 'CUSTOMER:cu1', pct: 100 }, { cnpId: 'ORDER:o1', pct: 100 }, { cnpId: 'cnp_tr', pct: 60 }], 1000, accts);
  ck('FB3300 a: customer 100 % + order 100 % + custom 60 % on 1,000.00 accepted (each kind its own limit)', a.ok && a.lines.length === 3 && near(a.lines[2].amount, 600) && near(a.lines[0].amount, 1000), a);
  const b = cnp.normalizeCnpLines([{ cnpId: 'cnp_tr', pct: 60 }, { cnpId: 'cnp_mk', pct: 50 }], 1000, accts);
  ck('FB3300 b: custom 60 % + custom 50 % refused (same kind over 100 %), English and Arabic, nothing recorded', !b.ok && /Custom CnP accounts/.test(b.refusal.en) && /1100\.00/.test(b.refusal.en) && /Nothing was recorded/.test(b.refusal.en) && /حسابات التكلفة والربح المخصصة/.test(b.refusal.ar), b);
  const c = cnp.normalizeCnpLines([{ cnpId: 'cnp_tr', pct: 33.33 }, { cnpId: 'cnp_mk', pct: 66.67 }, { cnpId: 'ORDER:o1', pct: 50 }], 100.01, accts);
  ck('FB3300 c: remainder rule per kind: custom 33.33 % + 66.67 % of 100.01 = 33.33 + 66.68 (last line takes the cent), order 50 % = 50.01', c.ok && near(c.lines[0].amount, 33.33) && near(c.lines[1].amount, 66.68) && near(c.lines[2].amount, 50.01), c);
  const d = cnp.normalizeCnpLines([{ cnpId: 'ORDER:o1', amount: 600 }, { cnpId: 'ORDER:o2', amount: 500 }], 1000, accts);
  ck('FB3300 d: two orders 600 + 500 on 1,000.00 refused (orders are one kind), names the kind', !d.ok && /Orders \(POs\)/.test(d.refusal.en), d);
  const e = cnp.normalizeCnpLines([{ cnpId: 'cnp_tr', pct: 60 }, { cnpId: 'ORDER:o1', pct: 40 }], 1000, accts);
  ck('FB3300 e: an R47-valid entry (custom 60 % + order 40 %) stays valid with the same amounts', e.ok && near(e.lines[0].amount, 600) && near(e.lines[1].amount, 400), e);
}
// ---- FB3301 automatic tags per movement (write-time stamps) ----
{
  const db = mkDb();
  const st = (id, hint) => T(() => cnp.cnpAutoOfRow(db, db.ledger.find(e => e.id === id), hint));
  const ids = (s) => (s && s.tags ? s.tags.map(t => t.id).join('|') : JSON.stringify(s));
  ck('FB3301 a: Receive Payment cash row -> customer + order + project of the order + cash box/bank, each 100 %', ids(st('L1', 'customerPayment')) === 'CUSTOMER:cu1|ORDER:o1|PROJECT:cu1:Tower|MONEY:ma_bank' && st('L1').tags.every(t => t.amount === 1000), ids(st('L1')));
  ck('FB3301 b: customer advance to project Tower -> customer + project + cash box; general advance -> customer + general wallet + cash box', ids(st('adv_cust_cu1_1')) === 'CUSTOMER:cu1|PROJECT:cu1:Tower|MONEY:ma_cash' && ids(st('adv_cust_cu2_1')) === 'CUSTOMER:cu2|PARTY:customer:cu2|MONEY:ma_cash', [ids(st('adv_cust_cu1_1')), ids(st('adv_cust_cu2_1'))]);
  ck('FB3301 c: customer refund out of the general wallet -> customer + general wallet + bank', ids(st('L4')) === 'CUSTOMER:cu2|PARTY:customer:cu2|MONEY:ma_bank', ids(st('L4')));
  ck('FB3301 d: tax settlement -> tax authority + bank; Fuel cost -> ledger account Fuel + cash; cost to "User ali" -> system user ali + cash', ids(st('L5')) === 'TAX:SETTLEMENT|MONEY:ma_bank' && ids(st('L6')) === 'LEDGER:fuel|MONEY:ma_cash' && ids(st('L7')) === 'USER:ali|MONEY:ma_cash', [ids(st('L5')), ids(st('L6')), ids(st('L7'))]);
  const sp1 = T(() => cnp.cnpAutoOfSupplierRecord(db, db.supplierPayments[0])), sp2 = T(() => cnp.cnpAutoOfSupplierRecord(db, db.supplierPayments[1]));
  ck('FB3301 e: supplier payment record -> supplier + bank only (orders follow the allocations when read); supplier refund with no order -> supplier + supplier wallet + cash', ids(sp1) === 'SUPPLIER:su1|MONEY:ma_bank' && ids(sp2) === 'SUPPLIER:su2|PARTY:supplier:su2|MONEY:ma_cash' && sp2.tags.every(t => t.amount === 50), [ids(sp1), ids(sp2)]);
  const none = ['TRANSFER', 'OPENING'].map(t => T(() => cnp.cnpAutoOfRow(db, { id: 'x' + t, type: t, amount: 10 })));
  const wt = T(() => cnp.cnpAutoOfRow(db, { id: 'xw', type: 'ADDITION', amount: 10, walletTransfer: true }));
  ck('FB3301 f: wallet transfers, openings and wallet moves get no tags (not money events, R45 / D7)', none.every(x => x === null) && wt === null, [none, wt]);
  const rev = T(() => cnp.cnpAutoCopyOf(db, { ...db.ledger.find(e => e.id === 'L6'), cnpAuto: st('L6') }));
  ck('FB3301 g: a reversal copies the original automatic tags (Fuel + Main Cash, 200.00 each)', ids(rev) === 'LEDGER:fuel|MONEY:ma_cash' && rev.tags.every(t => t.amount === 200), rev);
}
// ---- FB3302 read-time derivation (D5) and the R47 manual-wins rule ----
{
  const db = mkDb();
  const before = JSON.stringify(db);
  const ent = T(() => cnp.cnpDimensionEntries(db, { kind: 'CUSTOMER', cnpId: 'CUSTOMER:cu1' })) || {};
  const rp = (ent.rows || []).find(r => r.eventId === 'pay_o1_0');
  ck('FB3302 a: an old Receive Payment row (no stamp) is derived when read: customer, order, project, bank; tags marked derived; drill-down opens ledger row L1', rp && rp.ledgerId === 'L1' && rp.derived && rp.tags.map(t => t.id).join('|') === 'CUSTOMER:cu1|ORDER:o1|PROJECT:cu1:Tower|MONEY:ma_bank' && rp.tags.every(t => t.source === 'derived') && rp.moneyAccount.name === 'Bank A', rp || ent);
  ck('FB3302 b: reading changes nothing stored (database object byte-identical after the reads)', JSON.stringify(db) === before);
  const db2 = mkDb();
  db2.ledger.push({ id: 'adv_cust_cu2_9', date: D, type: 'ADDITION', amount: 1000, category: 'Customer Advance', customerName: 'Beta Ltd', account: 'Customer Beta Ltd / Self', moneyAccount: 'ma_bank', fromAccount: 'Customer Deposit', toAccount: 'Bank Account',
    payer: { kind: 'customer', id: 'cu2', name: 'Beta Ltd' }, receiver: { kind: 'money', id: 'ma_bank', name: 'Bank A' }, nature: 'INCOME', cnp: [{ cnpId: 'cnp_mk', amount: 300, pct: 30 }, { cnpId: 'PARTY:customer:cu2', amount: 700, pct: 70 }], cnpVersion: 1, cnpEntryId: 'cnpe_1' });
  const e9 = T(() => (cnp.cnpDimensionEntries(db2, { kind: 'WALLET', cnpId: 'PARTY:customer:cu2' }).rows || []).find(r => r.eventId === 'led_adv_cust_cu2_9'));
  const tg = (id) => e9 && e9.tags.find(t => t.id === id);
  ck('FB3302 c: an R47 party entry keeps its stored wallet line (700.00, from the document) over the derived 100 %, custom Marketing 300.00 manual, customer and bank derived 1,000.00', e9 && near(e9.lineAmount, 700) && tg('PARTY:customer:cu2').source === 'auto' && tg('cnp_mk').source === 'manual' && near(tg('cnp_mk').amount, 300) && tg('CUSTOMER:cu2').amount === 1000 && tg('MONEY:ma_bank').source === 'derived', e9);
  const st = cnp.cnpAutoOfRow && cnp.cnpAutoOfRow(db, db.ledger[0], 'customerPayment');
  const db3 = mkDb(); db3.ledger[0].cnpAuto = st;
  const e3 = T(() => (cnp.cnpDimensionEntries(db3, { kind: 'ORDER', cnpId: 'ORDER:o1' }).rows || []).find(r => r.eventId === 'pay_o1_0'));
  ck('FB3302 d: the same row with its write-time stamp shows the same tags, marked auto (not derived)', e3 && e3.tags.map(t => t.id).join('|') === 'CUSTOMER:cu1|ORDER:o1|PROJECT:cu1:Tower|MONEY:ma_bank' && e3.tags.every(t => t.source === 'auto') && !e3.derived, e3);
  const db4 = mkDb(); db4.ledger[0].cnpAuto = st; db4.orders[0].projectName = 'Tower 2';
  const e4 = T(() => (cnp.cnpDimensionEntries(db4, { kind: 'PROJECT', cnpId: 'PROJECT:cu1:Tower' }).rows || []).find(r => r.eventId === 'pay_o1_0'));
  ck('FB3302 e: R48-D6 a stamped payment keeps the project of the payment day after the order moves to project "Tower 2"', e4 && near(e4.lineAmount, 1000), e4);
}
// ---- FB3303 positions per kind, totals, reconcile, slice (hand-checked figures) ----
{
  const db = mkDb();
  const K = has('computeCnpDimension') ? cnp.DIMENSION_KINDS : [];
  const all = K.map(k => pos(db, k));
  ck('FB3303 a: all 10 kinds have the same Total (income 1,700.00 - expense 1,450.00 = net 250.00) and every reconcile line says equal (in 1,800.00 out 1,550.00)', K.length === 10 && all.every(p => near(p.totals.net, 250) && p.reconcile.equal && near(p.reconcile.totalIn, 1800) && near(p.reconcile.totalOut, 1550)), all.map(p => [p.kind, p.totals, p.reconcile]));
  const c = all.length ? pos(db, 'CUSTOMER') : {};
  ck('FB3303 b: Customers: Alpha Co income 1,500.00; Beta Ltd income 150.00 (250.00 advance - 100.00 refund); Unallocated net -1,400.00', near(row(c, 'CUSTOMER:cu1').income, 1500) && near(row(c, 'CUSTOMER:cu2').income, 150) && near(c.unallocated && c.unallocated.net, -1400), c);
  const m = all.length ? pos(db, 'MONEY') : {};
  ck('FB3303 c: Cash boxes and banks: Bank A income 900.00 / expense 1,100.00, Main Cash income 750.00 / expense 300.00, no Unallocated', near(row(m, 'MONEY:ma_bank').income, 900) && near(row(m, 'MONEY:ma_bank').expense, 1100) && near(row(m, 'MONEY:ma_cash').income, 750) && near(row(m, 'MONEY:ma_cash').expense, 300) && m.unallocated && m.unallocated.count === 0, m);
  const o = all.length ? pos(db, 'ORDER') : {}, w = all.length ? pos(db, 'WALLET') : {};
  ck('FB3303 d: Orders by the CURRENT supplier allocations: PO-101 income 1,000.00 expense 570.00, PO-201 expense 130.00; Wallets: Supplier One rest 100.00, Supplier Two refund -50.00, Beta Ltd general 150.00',
    near(row(o, 'ORDER:o1').income, 1000) && near(row(o, 'ORDER:o1').expense, 570) && near(row(o, 'ORDER:o3').expense, 130) && near(row(w, 'PARTY:supplier:su1').expense, 100) && near(row(w, 'PARTY:supplier:su2').expense, -50) && near(row(w, 'PARTY:customer:cu2').income, 150), [o.rows, w.rows]);
  const s = all.length ? pos(db, 'SUPPLIER', { slice: 'PROJECT:cu1:Tower' }) : {};
  ck('FB3303 e: slice project Tower grouped by supplier: Supplier One expense 570.00 (800.00 x 570/800), Unallocated income 1,500.00, Total net 930.00', near(row(s, 'SUPPLIER:su1').expense, 570) && near(s.unallocated && s.unallocated.income, 1500) && near(s.totals && s.totals.net, 930) && s.reconcile && s.reconcile.equal, s);
  const z = all.length ? pos(db, 'CUSTOMER', { includeZero: true }) : {};
  ck('FB3303 f: show values with no movement lists every customer (Alpha Co, Beta Ltd) and Ledger accounts lists Office Rent / Utilities / Misc Income at 0.00, Fuel 200.00', (z.rows || []).length === 2 && (pos(db, 'LEDGER', { includeZero: true }).rows || []).map(r => r.name + ':' + r.expense).join(',') === 'Fuel:200,Misc Income:0,Office Rent:0,Utilities:0', [z.rows, all.length && pos(db, 'LEDGER', { includeZero: true }).rows]);
}
// ---- FB3304 dry run on a sandbox COPY (live path refused) ----
{
  const dir = `${OUT}/dry-${V}`; fs.mkdirSync(dir, { recursive: true });
  const copy = `${dir}/db-copy.json`; fs.writeFileSync(copy, JSON.stringify(mkDb()));
  const md5 = () => execFileSync('md5sum', [copy]).toString().split(' ')[0];
  const m0 = md5();
  let refused = '';
  try { execFileSync(process.execPath, [path.join(APP, 'scripts', 'cnp_dryrun.cjs'), copy], { env: { PATH: '/usr/bin:/bin', DB_PATH: copy }, stdio: 'pipe' }); } catch (e) { refused = String(e.stderr || ''); }
  ck('FB3304 a: the dry run refuses the database file the server uses (DB_PATH) and writes nothing', /Refused: this is the database file the server uses/.test(refused) && md5() === m0, refused);
  let outp = ''; try { outp = execFileSync(process.execPath, [path.join(APP, 'scripts', 'cnp_dryrun.cjs'), copy], { env: { PATH: '/usr/bin:/bin' } }).toString(); } catch (e) { outp = String(e.stderr || e); }
  let j = {}; try { j = JSON.parse(outp); } catch {}
  ck('FB3304 b: on a copy it prints counts per kind (customers 4 events, money 9, tax 1, user 1), totals equal for all kinds, written false, copy unchanged', j.r48 && j.r48.perKind.CUSTOMER.events === 4 && j.r48.perKind.MONEY.events === 9 && j.r48.perKind.TAX.events === 1 && j.r48.perKind.USER.events === 1 && j.r48.totalsEqualForAllKinds === true && j.written === false && md5() === m0, outp.slice(0, 400));
}
// ---- FB3305 the R47 answer without kind is unchanged (legacy path) ----
{
  const db = mkDb();
  db.ledger.push({ id: 'L8', date: D, type: 'COST', amount: 400, fromAccount: 'Main Cash', toAccount: 'Office Rent', moneyAccount: 'ma_cash', nature: 'EXPENSE', cnp: [{ cnpId: 'cnp_tr', amount: 240, pct: 60 }, { cnpId: 'ORDER:o2', amount: 160, pct: 40 }], cnpVersion: 1 });
  const p = cnp.computeCnpPositions(db, {});
  const want = { tr: [0, 240], o1: [1000, 570], o2: [0, 160], o3: [0, 130] };
  ck('FB3305 a: no-kind positions as R47: Transport 240.00, PO-102 160.00, PO-101 income 1,000.00 (derived ORDER of the payment; the supplier payment row names no order), totals = counted money (net -150.00)', near(row(p, 'cnp_tr').expense, 240) && near(row(p, 'ORDER:o2').expense, 160) && near(row(p, 'ORDER:o1').income, 1000) && near(row(p, 'ORDER:o1').expense, 0) && near(p.totals.net, -150), p);
  const e = cnp.cnpEntriesOf(db, { cnpId: 'ORDER:o1' });
  ck('FB3305 b: no-kind drill-down keeps its R47 fields (payer, receiver, lineAmount) and the Receive Payment row', e.length >= 1 && e.every(r => 'payerLabel' in r && 'lineAmount' in r && !('tags' in r)), e);
  fs.writeFileSync(`${OUT}/legacy-${V}.json`, JSON.stringify({ p, e: e.map(({ ledgerId, ...x }) => x) }));
}
done();
