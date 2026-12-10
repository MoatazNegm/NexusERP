// FB3320-FB3328 (R48 WP-B server stamps and API) against one private server (BASE, SBFILE, VARIANT, OUT_DIR from the launcher).
import fs from 'node:fs';
import { call, sbDb, ck, done, near } from './lib.mjs';
const V = process.env.VARIANT || 'app', OUT = process.env.OUT_DIR || process.env.DATA || '.';
const P = (k, extra = '') => call('GET', `/api/v1/finance/cnp/positions?kind=${k}${extra}`);
const row = (p, id) => ((p.j && p.j.rows) || []).find(r => r.cnpId === id) || { income: 0, expense: 0, net: 0, count: 0 };
const E = (k, id) => call('GET', `/api/v1/finance/cnp/entries?kind=${k}&cnpId=${encodeURIComponent(id)}`);
const lastLedger = () => { const d = sbDb(); return d.ledger[d.ledger.length - 1]; };
const ids = (t) => (t && t.tags ? t.tags.map(x => x.id).join('|') : '-');
const rp = (o, amount, ma = 'ma_bank') => call('POST', `/api/v1/orders/${o}/dispatch-action`, { action: 'record-payment', payload: { amount, moneyAccount: ma, memo: 'made-up' } });
const norm = (j) => JSON.stringify(j, (k, v) => (['id', 'ledgerId', 'date', 'createdAt', 'timestamp', 'receiptNumber', 'payId', 'eventId', 'from', 'to'].includes(k) ? undefined : v));

// ---- FB3320 Receive Payment carries customer / order / project / money (stamp), bookings unchanged ----
const r1 = await rp('o1', 1000);
const L1 = lastLedger();
ck('FB3320 a: Receive Payment 1,000.00 on PO-101 into Bank A is recorded (200) and its cash row carries the stamp customer Alpha Co + PO-101 + project Tower + Bank A', r1.s === 200 && ids(L1.cnpAuto) === 'CUSTOMER:cu1|ORDER:o1|PROJECT:cu1:Tower|MONEY:ma_bank', [r1.s, ids(L1.cnpAuto)]);
const book = (() => { const d = sbDb(); const o = d.orders.find(x => x.id === 'o1'); const { cnpAuto, ...l } = L1; return { pay: o.payments.map(p => [p.amount, p.moneyAccount]), l: norm(l), n: d.ledger.length }; })();
fs.writeFileSync(`${OUT}/wpb-book-${V}.json`, JSON.stringify(book));
const pc = await P('CUSTOMER'), po = await P('ORDER'), pp = await P('PROJECT'), pm = await P('MONEY');
ck('FB3320 b: kinds Customers / Orders / Projects / Cash boxes and banks each show the payment: Alpha Co 1,000.00, PO-101 1,000.00, Alpha Co / Project Tower 1,000.00, Bank A 1,000.00', [[pc, 'CUSTOMER:cu1'], [po, 'ORDER:o1'], [pp, 'PROJECT:cu1:Tower'], [pm, 'MONEY:ma_bank']].every(([p, id]) => p.s === 200 && near(row(p, id).income, 1000)), [pc.s, pc.j && pc.j.rows]);
const e1 = await E('MONEY', 'MONEY:ma_bank');
const er = e1.j && e1.j.rows && e1.j.rows[0];
ck('FB3320 c: drill-down of Bank A shows the row with its ledger id, money account Bank A, counter account Alpha Co, order PO-101, project Tower and 4 automatic tags', er && er.ledgerId === L1.id && er.moneyAccount.name === 'Bank A' && /Alpha Co/.test(er.counterAccount.name) && er.order && er.order.name === 'PO-101' && er.project && /Tower/.test(er.project.name) && er.tags.filter(t => t.source === 'auto').length === 4, er || e1);
ck('FB3320 d: every kind reconciles with the operations log (Total = counted money 1,000.00 in)', pc.j && pc.j.reconcile && pc.j.reconcile.equal && near(pc.j.totals.income, 1000), pc.j && pc.j.reconcile);

// ---- FB3321 advances (project / general) and refund ----
const a1 = await call('POST', '/api/v1/customers/cu1/advance-payment', { amount: 500, memo: 'made-up', moneyAccount: 'ma_cash', projectName: 'Tower' });
const A1 = lastLedger();
const a2 = await call('POST', '/api/v1/customers/cu2/advance-payment', { amount: 250, memo: 'made-up', moneyAccount: 'ma_cash' });
const A2 = lastLedger();
ck('FB3321 a: advance 500.00 of Alpha Co to project Tower into Main Cash: stamp customer + project Tower + Main Cash', a1.s === 200 && ids(A1.cnpAuto) === 'CUSTOMER:cu1|PROJECT:cu1:Tower|MONEY:ma_cash', [a1.s, ids(A1.cnpAuto)]);
ck('FB3321 b: advance 250.00 of Beta Ltd with no project: stamp customer + Beta Ltd general wallet + Main Cash', a2.s === 200 && ids(A2.cnpAuto) === 'CUSTOMER:cu2|PARTY:customer:cu2|MONEY:ma_cash', [a2.s, ids(A2.cnpAuto)]);
const f1 = await call('POST', '/api/v1/customers/cu2/refund', { amount: 100, memo: 'made-up', moneyAccount: 'ma_bank' });
const F1 = lastLedger();
ck('FB3321 c: refund 100.00 to Beta Ltd from Bank A: stamp customer + general wallet + Bank A; Wallets kind shows Beta Ltd general wallet income 150.00', f1.s === 200 && ids(F1.cnpAuto) === 'CUSTOMER:cu2|PARTY:customer:cu2|MONEY:ma_bank' && near(row(await P('WALLET'), 'PARTY:customer:cu2').income, 150), [f1.s, ids(F1.cnpAuto)]);
const pw = await call('GET', '/api/v1/finance/cnp/positions?kind=WALLET&slice=MONEY:ma_cash');
ck('FB3321 d: slice Main Cash grouped by wallet: Beta Ltd general wallet 250.00, Unallocated 500.00 (the Tower advance), refund from Bank A left out', pw.s === 200 && near(row(pw, 'PARTY:customer:cu2').income, 250) && near(pw.j.unallocated.income, 500), pw.j);

// ---- FB3322 void nets to zero, including a manual custom line ----
const ed = await call('PUT', `/api/v1/finance/cnp/entries/${L1.id}`, { nature: 'INCOME', reason: 'made-up campaign', cnp: [{ cnpId: 'cnp_mk', pct: 30 }] });
ck('FB3322 a: Edit CnP on the Receive Payment row adds custom Marketing 30 % (300.00); the automatic tags stay', ed.s === 200 && near(row(await P('CUSTOM'), 'cnp_mk').income, 300) && near(row(await P('ORDER'), 'ORDER:o1').income, 1000), [ed.s, ed.j]);
const v1 = await call('POST', '/api/v1/orders/o1/dispatch-action', { action: 'cancel-payment', payload: { index: 0, reason: 'made-up void' } });
const after = await Promise.all(['CUSTOM', 'CUSTOMER', 'ORDER', 'PROJECT', 'MONEY'].map(k => P(k)));
ck('FB3322 b: voiding the payment nets Marketing and PO-101 to 0.00 and leaves Alpha Co 500.00 (its advance) and Bank A -100.00 (the refund only): the void mirrors the payment tags', v1.s === 200 && near(row(after[0], 'cnp_mk').net, 0) && near(row(after[2], 'ORDER:o1').net, 0) && near(row(after[4], 'MONEY:ma_bank').net, -100) && near(row(after[1], 'CUSTOMER:cu1').net, 500), [v1.s, after.map(p => p.j && p.j.rows)]);
ck('FB3322 c: after the void every kind still reconciles', after.every(p => p.j && p.j.reconcile && p.j.reconcile.equal), after.map(p => p.j && p.j.reconcile));

// ---- FB3323 supplier payment by current allocations, then allocate the rest ----
const s1 = await call('POST', '/api/v1/supplierPayments', { supplierId: 'su1', amount: 800, memo: 'made-up', moneyAccount: 'ma_bank' });
const sp = sbDb().supplierPayments.slice(-1)[0];
ck('FB3323 a: supplier payment 800.00 to Supplier One with no PO: the record carries supplier + Bank A; the whole 800.00 shows on the Supplier One wallet', s1.s === 200 && ids(sp.cnpAuto) === 'SUPPLIER:su1|MONEY:ma_bank' && near(row(await P('WALLET'), 'PARTY:supplier:su1').expense, 800), [s1.s, ids(sp.cnpAuto), sp.allocations]);
const al = await call('POST', `/api/v1/supplierPayments/${sp.id}/allocate`, { orderId: 'o1', amount: 300 });
const ow = await P('ORDER'), ww = await P('WALLET');
ck('FB3323 b: after allocating 300.00 to PO-101 the same payment shows PO-101 300.00 and the wallet 500.00 (orders follow the allocations, R48-D4), stored record unchanged apart from the allocation', al.s === 200 && near(row(ow, 'ORDER:o1').expense, 300) && near(row(ww, 'PARTY:supplier:su1').expense, 500) && ids(sbDb().supplierPayments.slice(-1)[0].cnpAuto) === 'SUPPLIER:su1|MONEY:ma_bank', [al.s, al.j, ow.j && ow.j.rows, ww.j && ww.j.rows]);
const sr = await call('POST', '/api/v1/supplierRefunds', { supplierId: 'su1', amount: 50, memo: 'made-up', moneyAccount: 'ma_cash' });
const srr = sbDb().supplierPayments.slice(-1)[0];
ck('FB3323 c: supplier refund 50.00 of Supplier One (out of its 500.00 rest) into Main Cash: supplier + supplier wallet + Main Cash; Suppliers kind Supplier One expense 750.00, wallet 450.00', sr.s < 300 && ids(srr.cnpAuto) === 'SUPPLIER:su1|PARTY:supplier:su1|MONEY:ma_cash' && near(row(await P('SUPPLIER'), 'SUPPLIER:su1').expense, 750) && near(row(await P('WALLET'), 'PARTY:supplier:su1').expense, 450), [sr.s, sr.j, ids(srr.cnpAuto)]);

// ---- FB3324 tax settlement, ledger-account cost, user custody ----
const tx = await call('POST', '/api/v1/ledger', { type: 'COST', amount: 300, category: 'Tax Settlement', description: 'Tax Authority Settlement: made-up', fromAccount: 'Bank A', toAccount: 'Tax Authority / مصلحة الضرائب', moneyAccount: 'ma_bank' });
const TX = lastLedger();
const fu = await call('POST', '/api/v1/ledger', { type: 'COST', amount: 200, description: 'fuel made-up', fromAccount: 'Main Cash', toAccount: 'Fuel', moneyAccount: 'ma_cash' });
const FU = lastLedger();
const us = await call('POST', '/api/v1/ledger', { type: 'COST', amount: 150, description: 'custody made-up', fromAccount: 'Main Cash', toAccount: 'User ali', moneyAccount: 'ma_cash' });
const US = lastLedger();
ck('FB3324 a: tax settlement 300.00 from Bank A: stamp Tax authority + Bank A; Tax kind 300.00', tx.s < 300 && ids(TX.cnpAuto) === 'TAX:SETTLEMENT|MONEY:ma_bank' && near(row(await P('TAX'), 'TAX:SETTLEMENT').expense, 300), [tx.s, ids(TX.cnpAuto)]);
ck('FB3324 b: Fuel cost 200.00: stamp ledger account Fuel + Main Cash; Ledger accounts kind Fuel 200.00', fu.s < 300 && ids(FU.cnpAuto) === 'LEDGER:fuel|MONEY:ma_cash' && near(row(await P('LEDGER'), 'LEDGER:fuel').expense, 200), [fu.s, ids(FU.cnpAuto)]);
ck('FB3324 c: cost 150.00 to "User ali": stamp system user ali + Main Cash; Users kind ali 150.00', us.s < 300 && ids(US.cnpAuto) === 'USER:ali|MONEY:ma_cash' && near(row(await P('USER'), 'USER:ali').expense, 150), [us.s, us.j, ids(US.cnpAuto)]);

// ---- FB3325 reverse and correct ----
const rv = await call('POST', `/api/v1/ledger/${FU.id}/reverse`, { reason: 'made-up mistake' });
const RV = lastLedger();
ck('FB3325 a: reversing the Fuel cost copies its tags (Fuel + Main Cash) to the reversal; Fuel nets to 0.00', rv.s < 300 && ids(RV.cnpAuto) === 'LEDGER:fuel|MONEY:ma_cash' && near(row(await P('LEDGER'), 'LEDGER:fuel').net, 0), [rv.s, rv.j, ids(RV.cnpAuto)]);
const cr = await call('POST', `/api/v1/ledger/${US.id}/correct`, { reason: 'made-up wrong account', type: 'COST', amount: 120, description: 'utilities made-up', fromAccount: 'Main Cash', toAccount: 'Utilities', moneyAccount: 'ma_cash' });
const lg = await P('LEDGER'), uu = await P('USER');
ck('FB3325 b: correcting the "User ali" cost to Utilities 120.00: ali nets to 0.00, Utilities 120.00 (the correction is stamped from its own fields)', cr.s < 300 && near(row(uu, 'USER:ali').net, 0) && near(row(lg, 'LEDGER:utilities').expense, 120), [cr.s, cr.j, lg.j && lg.j.rows]);
const allK = await Promise.all(['CUSTOM', 'CUSTOMER', 'SUPPLIER', 'ORDER', 'PROJECT', 'WALLET', 'MONEY', 'LEDGER', 'TAX', 'USER'].map(k => P(k)));
ck('FB3325 c: after all movements the 10 kinds have one Total and every reconcile line is equal', allK.every(p => p.j && p.j.reconcile && p.j.reconcile.equal && near(p.j.totals.net, allK[0].j.totals.net)), allK.map(p => [p.s, p.j && p.j.totals]));

// ---- FB3326 Edit CnP on a Receive Payment row, locked kinds ----
const r2p = await rp('o2', 400, 'ma_cash');
const L2 = lastLedger();
const lockA = await call('PUT', `/api/v1/finance/cnp/entries/${L2.id}`, { nature: 'INCOME', reason: 'made-up', cnp: [{ cnpId: 'ORDER:o1', pct: 100 }] });
ck('FB3326 a: Edit CnP that moves the Receive Payment of PO-102 to PO-101 is refused (400) in English and Arabic with the way out (void / reverse / correct)', r2p.s === 200 && lockA.s === 400 && /fixed in CnP/.test(lockA.j.error) && /void the payment/.test(lockA.j.error) && /ثابت/.test(lockA.j.errorAr), [r2p.s, lockA]);
const okA = await call('PUT', `/api/v1/finance/cnp/entries/${L2.id}`, { nature: 'INCOME', reason: 'made-up', cnp: [{ cnpId: 'ORDER:o2', pct: 100 }, { cnpId: 'cnp_tr', pct: 100 }] });
ck('FB3326 b: sending the entry\'s own order (PO-102) with custom Transport 100 % is accepted; Transport 400.00, PO-102 400.00 once', okA.s === 200 && near(row(await P('CUSTOM'), 'cnp_tr').income, 400) && near(row(await P('ORDER'), 'ORDER:o2').income, 400), [okA.s, okA.j]);
const over = await call('PUT', `/api/v1/finance/cnp/entries/${L2.id}`, { nature: 'INCOME', reason: 'made-up', cnp: [{ cnpId: 'cnp_tr', pct: 70 }, { cnpId: 'cnp_mk', pct: 40 }] });
ck('FB3326 c: custom lines 70 % + 40 % refused per kind (Custom CnP accounts over the amount), nothing changed', over.s === 400 && /Custom CnP accounts/.test(over.j.error) && near(row(await P('CUSTOM'), 'cnp_tr').income, 400), over);
const stored = sbDb().ledger.find(e => e.id === L2.id);
ck('FB3326 d: the stored row keeps its stamp unchanged (customer + PO-102 + Main Cash) and the log names the change', ids(stored.cnpAuto) === 'CUSTOMER:cu1|ORDER:o2|MONEY:ma_cash' && (stored.logs || []).some(l => /CnP changed/.test(l.message)), [ids(stored.cnpAuto), stored.logs]);

// ---- FB3327 API rules: kinds=all, refusals, roles ----
const ka = await call('GET', '/api/v1/finance/cnp-accounts?kinds=all');
ck('FB3327 a: cnp-accounts?kinds=all lists the 10 kinds with English and Arabic labels and values of each (customers, suppliers, orders, projects, wallets, money accounts, ledger accounts, tax, users, custom)', ka.s === 200 && (ka.j.kinds||[]).length === 10 && (ka.j.kinds||[]).every(k => k.label.en && k.label.ar) && ['CUSTOMER:cu1', 'SUPPLIER:su1', 'ORDER:o1', 'MONEY:ma_bank', 'LEDGER:fuel', 'TAX:SETTLEMENT', 'USER:ali', 'cnp_tr'].every(id => (ka.j.values||[]).some(v => v.id === id)), ka.j && ka.j.kinds);
const bad = await P('PLANET'), same = await P('CUSTOMER', '&slice=CUSTOMER:cu1');
ck('FB3327 b: unknown kind and a slice of the same kind are refused 400 in English and Arabic with the way out', bad.s === 400 && /Pick one of the kinds/.test(bad.j.error) && bad.j.errorAr && same.s === 400 && /another kind/.test(same.j.error) && same.j.errorAr, [bad, same]);
const sales = await call('GET', '/api/v1/finance/cnp/positions?kind=CUSTOMER', undefined, 'mu_sales'), mg = await call('GET', '/api/v1/finance/cnp/positions?kind=CUSTOMER', undefined, 'mu_mgmt');
const salesPut = await call('PUT', `/api/v1/finance/cnp/entries/${L2.id}`, { nature: 'INCOME', reason: 'x', cnp: [] }, 'mu_sales');
ck('FB3327 c: roles unchanged: sales refused 403 (read and Edit CnP), management allowed 200', sales.s === 403 && salesPut.s === 403 && mg.s === 200, [sales.s, salesPut.s, mg.s]);
const z = await P('LEDGER', '&includeZero=1&q=off');
ck('FB3327 d: show values with no movement and search "off" on Ledger accounts lists Office Rent only (0.00), one page of 200', z.s === 200 && (z.j.rows||[]).length === 1 && z.j.rows[0].name === 'Office Rent' && z.j.pageSize === 200 && z.j.pages === 1, z.j);

// ---- FB3328 the no-kind answer and the operations log stay as before ----
const legacy = await call('GET', '/api/v1/finance/cnp/positions'), legE = await call('GET', '/api/v1/finance/cnp/entries?cnpId=ORDER:o2');
const ops = await call('GET', '/api/v1/finance/operations-log');
const opsRows = (ops.j && (ops.j.events || ops.j.rows || ops.j)) || [];
fs.writeFileSync(`${OUT}/wpb-legacy-${V}.json`, norm({ p: legacy.j, e: legE.j }));
fs.writeFileSync(`${OUT}/wpb-ops-${V}.json`, norm(Array.isArray(opsRows) ? opsRows.map(e => ({ type: e.type, direction: e.direction, amount: e.amount, ma: e.moneyAccount })) : opsRows));
ck('FB3328 a: positions without kind answer 200 in the R47 shape (rows, unallocated, totals; no kind field)', legacy.s === 200 && Array.isArray(legacy.j.rows) && legacy.j.unallocated && !('kind' in legacy.j), legacy.j);
ck('FB3328 b: the operations log answers 200 with the same events (compared with v1.0001321 by the launcher)', ops.s === 200, ops.s);
done();
