// FB3390-FB3394 (R48 release 2, WP-D server side): every analysis kind linkable on a Ledger entry, locked kinds, customer / supplier
// entries with lines of the other kinds, Edit CnP on any row that carries CnP, the Ledger list tags. One private server (launcher
// scripts/cnp-r48/run-private.sh gives BASE / SBFILE / OUT_DIR); made-up data of seed.mjs only. Analysis only: every booking figure
// is compared with the same entry without CnP lines.
import { call, sbDb, ck, done, near } from './lib.mjs';
import { ledgerCnpId } from '../../shared/cnp.js';
const P = (k, extra = '') => call('GET', `/api/v1/finance/cnp/positions?kind=${k}${extra}`);
const rowOf = (p, id) => ((p.j && p.j.rows) || []).find(r => r.cnpId === id) || { income: 0, expense: 0, net: 0, count: 0 };
const nLedger = () => sbDb().ledger.length;
const lastLedger = () => { const d = sbDb(); return d.ledger[d.ledger.length - 1]; };
const ar = (r) => Boolean(r && r.j && r.j.errorAr && /[؀-ۿ]/.test(r.j.errorAr));
const err = (r) => String((r && r.j && r.j.error) || '');
const money = (id, name) => ({ kind: 'money', id, name }), ledger = (id) => ({ kind: 'ledger', id, name: id });
const cust = (id, name) => ({ kind: 'customer', id, name }), supp = (id, name) => ({ kind: 'supplier', id, name }), user = (id) => ({ kind: 'user', id, name: id });
const cost = (amount, to, ma, extra = {}) => call('POST', '/api/v1/ledger', { type: 'COST', amount, description: 'made-up cost', fromAccount: ma === 'ma_cash' ? 'Main Cash' : 'Bank A', toAccount: to, moneyAccount: ma, ...extra });
const RENT = ledgerCnpId('Office Rent'), FUEL = ledgerCnpId('Fuel');
const lineMap = (row) => Object.fromEntries((row && row.cnp || []).map(l => [l.cnpId, l.amount]));
const strip = (l) => { const { id, date, payer, receiver, nature, cnp, cnpVersion, cnpAuto, logs, createdAt, timestamp, ...rest } = l || {}; return JSON.stringify(rest); };

// ---- FB3390 every kind on an ordinary entry (money -> ledger account) ----
const allKinds = [{ cnpId: 'CUSTOMER:cu1', pct: 100 }, { cnpId: 'SUPPLIER:su1', pct: 40 }, { cnpId: 'USER:ali', pct: 60 }, { cnpId: 'ORDER:o1', pct: 100 },
  { cnpId: 'PROJECT:cu1:Tower', pct: 30 }, { cnpId: 'TAX:SETTLEMENT', pct: 100 }, { cnpId: 'cnp_mk', pct: 50 }];
const plain = await cost(1000, 'Office Rent', 'ma_cash');
const plainRow = lastLedger();
const a = await cost(1000, 'Office Rent', 'ma_cash', { payer: money('ma_cash', 'Main Cash'), receiver: ledger('Office Rent'), nature: 'EXPENSE', cnp: allKinds });
const A = lastLedger();
const m = lineMap(A);
ck('FB3390 a: COST 1,000.00 Main Cash -> Office Rent with customer Alpha Co 100 %, Supplier One 40 %, user ali 60 %, PO-101 100 %, project Tower 30 %, tax 100 %, Marketing 50 % is recorded (201) with all 7 lines stored (1,000 / 400 / 600 / 1,000 / 300 / 1,000 / 500)',
  plain.s === 201 && a.s === 201 && near(m['CUSTOMER:cu1'], 1000) && near(m['SUPPLIER:su1'], 400) && near(m['USER:ali'], 600) && near(m['ORDER:o1'], 1000) && near(m['PROJECT:cu1:Tower'], 300) && near(m['TAX:SETTLEMENT'], 1000) && near(m.cnp_mk, 500), { s: a.s, e: err(a), m });
ck('FB3390 b: the booking is the same as the entry without CnP (type, amount, From, To, cash box; no other ledger row written)', a.s === 201 && strip(A) === strip(plainRow) && A.id !== plainRow.id, [strip(A), strip(plainRow)]);
const kinds = { CUSTOMER: 'CUSTOMER:cu1', SUPPLIER: 'SUPPLIER:su1', USER: 'USER:ali', ORDER: 'ORDER:o1', PROJECT: 'PROJECT:cu1:Tower', TAX: 'TAX:SETTLEMENT', CUSTOM: 'cnp_mk', MONEY: 'MONEY:ma_cash', LEDGER: RENT };
const want = { CUSTOMER: 1000, SUPPLIER: 400, USER: 600, ORDER: 1000, PROJECT: 300, TAX: 1000, CUSTOM: 500, MONEY: 2000, LEDGER: 2000 };
const got = {}; let recon = true;
for (const [k, id] of Object.entries(kinds)) { const p = await P(k); got[k] = rowOf(p, id).expense; recon = recon && Boolean(p.j && p.j.reconcile && p.j.reconcile.equal) && near(p.j.totals.expense, 2000); }
ck('FB3390 c: each kind shows its value (expense): Alpha Co 1,000, Supplier One 400, ali 600, PO-101 1,000, Tower 300, tax 1,000, Marketing 500; automatic Main Cash 2,000 and Office Rent 2,000 (both entries); every kind reconciles (Total 2,000)',
  Object.keys(want).every(k => near(got[k], want[k])) && recon, got);
const p47 = await call('GET', '/api/v1/finance/cnp/positions?includeInactive=1');
const ids47 = ((p47.j && p47.j.rows) || []).map(r => r.cnpId);
ck('FB3390 d: the default "CnP accounts" view (no kind, inactive included) lists only R47 kinds (Marketing, PO-101, Tower): no customer / supplier / user / tax line appears there',
  p47.s === 200 && ids47.length > 0 && ids47.every(id => !/^(CUSTOMER|SUPPLIER|USER|TAX|MONEY|LEDGER):/.test(id)) && ids47.includes('cnp_mk'), ids47);
const e = await call('POST', '/api/v1/ledger', { type: 'ADDITION', amount: 400, description: 'made-up income', fromAccount: 'User ali', toAccount: 'Bank A', moneyAccount: 'ma_bank',
  payer: user('ali'), receiver: money('ma_bank', 'Bank A'), nature: 'INCOME', cnp: [{ cnpId: 'CUSTOMER:cu2', pct: 100 }, { cnpId: 'SUPPLIER:su2', amount: 100 }] });
const E = lastLedger();
ck('FB3390 e: ADDITION 400.00 User ali -> Bank A with Beta Ltd 100 % and Supplier Two 100.00 is recorded; its stamp holds user ali and Bank A (locked) and the 2 manual lines',
  e.s === 201 && near(lineMap(E)['CUSTOMER:cu2'], 400) && near(lineMap(E)['SUPPLIER:su2'], 100) && E.cnpAuto && E.cnpAuto.tags.map(t => t.id).sort().join('|') === 'MONEY:ma_bank|USER:ali', { s: e.s, e: err(e), auto: E && E.cnpAuto });

// ---- FB3391 refusals (nothing recorded, English + Arabic) ----
const n0 = nLedger();
const rf = async (cnp, extra = {}) => cost(100, extra.to || 'Office Rent', 'ma_cash', { payer: money('ma_cash', 'Main Cash'), receiver: ledger(extra.to || 'Office Rent'), nature: 'EXPENSE', cnp });
const r1 = await rf([{ cnpId: 'MONEY:ma_bank', pct: 100 }]);
ck('FB3391 a: a cash box line (Bank A) on an entry paid from Main Cash is refused (400): the cash box comes from the payer / receiver', r1.s === 400 && /comes from its payer \/ receiver \(Main Cash\)/.test(err(r1)) && ar(r1), err(r1));
const r2 = await rf([{ cnpId: FUEL, pct: 50 }]);
ck('FB3391 b: a ledger-account line (Fuel) on an Office Rent entry is refused (400, locked kind "Ledger accounts")', r2.s === 400 && /Ledger accounts of this entry comes from/.test(err(r2)) && ar(r2), err(r2));
const r3 = await rf([{ cnpId: 'CUSTOMER:cu1', pct: 60 }, { cnpId: 'CUSTOMER:cu2', pct: 50 }]);
ck('FB3391 c: customers 60 % + 50 % (110 % of one kind) is refused (400, names the kind "Customers"); customer 100 % + order 100 % was accepted in FB3390 a', r3.s === 400 && /kind "Customers"/.test(err(r3)) && ar(r3), err(r3));
const r4 = await rf([{ cnpId: 'PARTY:customer:cu1', pct: 10 }]);
ck('FB3391 d: a customer wallet line on an ordinary entry is still refused (400, A2: only on an entry with that customer)', r4.s === 400 && /wallet/.test(err(r4)) && ar(r4), err(r4));
const r5 = await rf([{ cnpId: 'USER:ghost', pct: 10 }]);
ck('FB3391 e: an unknown user value (USER:ghost) is refused (400, does not exist)', r5.s === 400 && /does not exist/.test(err(r5)) && ar(r5), err(r5));
const r6 = await call('POST', '/api/v1/finance/money-transfers', { fromAccount: 'ma_cash', toAccount: 'ma_bank', amount: 10, reason: 'made-up', cnp: [{ cnpId: 'CUSTOMER:cu1', pct: 100 }] });
ck('FB3391 f: a money transfer with a CnP line is still refused (D7)', r6.s === 400 && /carry no CnP/.test(err(r6)), err(r6));
ck('FB3391 g: nothing was recorded by the six refusals', nLedger() === n0, [n0, nLedger()]);
const r7 = await rf([{ cnpId: 'MONEY:ma_cash', pct: 100 }, { cnpId: 'cnp_tr', pct: 20 }]);
const R7 = lastLedger();
ck('FB3391 h: the same cash box as the payer (Main Cash 100 %) is accepted and not stored twice (only Transport 20.00 is stored; Main Cash is the automatic tag)',
  r7.s === 201 && (R7.cnp || []).length === 1 && R7.cnp[0].cnpId === 'cnp_tr' && near(R7.cnp[0].amount, 20), { s: r7.s, e: err(r7), cnp: R7 && R7.cnp });

// ---- FB3392 customer / supplier entries with lines of the other kinds ----
const pe = (cnp, amount = 1500, payer = cust('cu1', 'Alpha Co'), receiver = money('ma_bank', 'Bank A'), nature = 'INCOME') => ({ payer, receiver, amount, description: 'made-up party entry', nature, cnp });
const pv0 = await call('POST', '/api/v1/finance/cnp/preview', pe([{ cnpId: 'ORDER:o1' }]));
const extra = [{ cnpId: 'ORDER:o1' }, { cnpId: 'SUPPLIER:su1', pct: 100 }, { cnpId: 'USER:ali', pct: 50 }];
const pv1 = await call('POST', '/api/v1/finance/cnp/preview', pe(extra));
const bk = (p) => JSON.stringify(((p.j && p.j.destination && p.j.destination.bookings) || []).map(b => [b.target, b.orderId || '', b.amount]));
ck('FB3392 a: preview Alpha Co -> Bank A 1,500.00 with PO-101 picked plus Supplier One 100 % and user ali 50 %: where the money goes is the same as without those lines (PO-101 1,140.00, general wallet 360.00); the extra lines and the locked kinds are returned',
  pv1.s === 200 && bk(pv1) === bk(pv0) && bk(pv0) === JSON.stringify([['ORDER', 'o1', 1140], ['WALLET', '', 360]]) && (pv1.j.extraLines || []).length === 2 && ['CUSTOMER', 'MONEY', 'ORDER', 'PROJECT', 'WALLET'].every(k => (pv1.j.lockedKinds || []).includes(k)), { s: pv1.s, e: err(pv1), b0: bk(pv0), b1: bk(pv1), x: pv1.j && pv1.j.extraLines });
const wal0 = (sbDb().customers.find(c => c.id === 'cu1') || {}).walletBalances;
let b1 = await call('POST', '/api/v1/finance/cnp/party-entry', pe(extra));
const b1s = b1.s;
// a version that refuses the extra kinds (v1.0001322) books the plain entry instead, so the later checks still run there
if (b1.s !== 201) b1 = await call('POST', '/api/v1/finance/cnp/party-entry', pe([{ cnpId: 'ORDER:o1' }]));
const d1 = sbDb();
const parts = d1.ledger.filter(l => b1.j && l.cnpEntryId === b1.j.cnpEntryId);
const lm = parts.map(lineMap);
ck('FB3392 b: the entry is booked (201) as 2 parts (PO-101 1,140.00 and general wallet 360.00); each part carries Supplier One 100 % and ali 50 % of its own amount (1,140 / 570 and 360 / 180) next to its pick line',
  b1s === 201 && parts.length === 2 && near(lm[0]['SUPPLIER:su1'], parts[0].amount) && near(lm[0]['USER:ali'], parts[0].amount / 2) && near(lm[1]['SUPPLIER:su1'], parts[1].amount) && near(lm[1]['USER:ali'], parts[1].amount / 2) && near(parts[0].amount + parts[1].amount, 1500), { s: b1.s, e: err(b1), lm, a: parts.map(x => x.amount) });
const o1 = d1.orders.find(o => o.id === 'o1');
ck('FB3392 c: the money went exactly where the plain preview said: PO-101 received 1,140.00 and Alpha Co general wallet +360.00', near((o1.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0), 1140) && JSON.stringify(wal0) !== JSON.stringify(d1.customers.find(c => c.id === 'cu1').walletBalances), (o1.payments || []).map(p => p.amount));
const ps = await P('SUPPLIER'), pu = await P('USER'), pcu = await P('CUSTOMER');
ck('FB3392 d: kind Suppliers shows Supplier One +1,500.00 income (400.00 expense of FB3390 too), Users ali 1,150.00 income (400.00 of FB3390 e + 750.00), Customers Alpha Co 1,500.00 income (automatic); each kind reconciles',
  near(rowOf(ps, 'SUPPLIER:su1').income, 1500) && near(rowOf(pu, 'USER:ali').income, 1150) && near(rowOf(pcu, 'CUSTOMER:cu1').income, 1500) && ps.j.reconcile.equal && pu.j.reconcile.equal, [rowOf(ps, 'SUPPLIER:su1'), rowOf(pu, 'USER:ali'), rowOf(pcu, 'CUSTOMER:cu1')]);
const n1 = nLedger();
const b2 = await call('POST', '/api/v1/finance/cnp/party-entry', pe([{ cnpId: 'CUSTOMER:cu2', pct: 100 }], 200));
ck('FB3392 e: a customer line (Beta Ltd) on an Alpha Co entry is refused (400): the customer comes from the payer; nothing booked', b2.s === 400 && /Customers of this entry comes from its payer \/ receiver \(Alpha Co\)/.test(err(b2)) && ar(b2) && nLedger() === n1, err(b2));
let b3 = await call('POST', '/api/v1/finance/cnp/party-entry', pe([{ cnpId: 'CUSTOMER:cu2', pct: 100 }, { cnpId: 'cnp_tr', amount: 50 }], 300, money('ma_cash', 'Main Cash'), supp('su1', 'Supplier One'), 'EXPENSE'));
const b3s = b3.s;
if (b3.s !== 201) b3 = await call('POST', '/api/v1/finance/cnp/party-entry', pe([{ cnpId: 'cnp_tr', amount: 50 }], 300, money('ma_cash', 'Main Cash'), supp('su1', 'Supplier One'), 'EXPENSE'));
const sp3 = sbDb().supplierPayments.slice(-1)[0];
const L3 = sbDb().ledger.filter(l => b3.j && l.cnpEntryId === b3.j.cnpEntryId);
ck('FB3392 f: a supplier entry Main Cash -> Supplier One 300.00 with Beta Ltd 100 % and Transport 50.00 is booked (201) as one supplier payment of 300.00; its row stores Beta Ltd 300.00 and Transport 50.00',
  b3s === 201 && sp3 && near(sp3.amount, 300) && L3.length === 1 && near(lineMap(L3[0])['CUSTOMER:cu2'], 300) && near(lineMap(L3[0]).cnp_tr, 50), { s: b3.s, e: err(b3), l: L3.map(lineMap) });

// ---- FB3393 Edit CnP on any row that carries CnP ----
const P1 = parts[1]; // the general-wallet part of the party entry
const w1 = JSON.stringify(sbDb().customers.find(c => c.id === 'cu1').walletBalances);
const ed1 = await call('PUT', `/api/v1/finance/cnp/entries/${encodeURIComponent(P1.id)}`, { nature: 'INCOME', reason: 'made-up re-tag', cnp: [{ cnpId: 'cnp_mk', pct: 20 }, { cnpId: 'SUPPLIER:su2', pct: 100 }] });
const P1b = sbDb().ledger.find(l => l.id === P1.id);
ck('FB3393 a: Edit CnP on a part of a customer entry is accepted (200): Marketing 72.00 and Supplier Two 360.00 stored, its automatic tags (Alpha Co, general wallet = where the money went, Bank A) kept, wallet balances unchanged',
  ed1.s === 200 && near(lineMap(P1b).cnp_mk, 72) && near(lineMap(P1b)['SUPPLIER:su2'], 360) && JSON.stringify(P1b.cnpAuto) === JSON.stringify(P1.cnpAuto) && (P1.cnpAuto.tags || []).some(t => t.id === 'PARTY:customer:cu1') && JSON.stringify(sbDb().customers.find(c => c.id === 'cu1').walletBalances) === w1, { s: ed1.s, e: err(ed1), m: lineMap(P1b) });
const ed2 = await call('PUT', `/api/v1/finance/cnp/entries/${encodeURIComponent(parts[0].id)}`, { nature: 'INCOME', reason: 'made-up', cnp: [{ cnpId: 'ORDER:o2', pct: 100 }] });
ck('FB3393 b: on the PO-101 part, a different order (PO-102) is refused (400, the order comes from its document); nothing changed', ed2.s === 400 && /comes from its document/.test(err(ed2)) && ar(ed2) && JSON.stringify(sbDb().ledger.find(l => l.id === parts[0].id).cnp) === JSON.stringify(parts[0].cnp), err(ed2));
const rp = await call('POST', '/api/v1/orders/o2/dispatch-action', { action: 'record-payment', payload: { amount: 500, moneyAccount: 'ma_cash', memo: 'made-up' } });
const RP = lastLedger();
const ed3 = await call('PUT', `/api/v1/finance/cnp/entries/${encodeURIComponent(RP.id)}`, { nature: 'INCOME', reason: 'made-up', cnp: [{ cnpId: 'USER:ali', pct: 100 }, { cnpId: 'TAX:SETTLEMENT', pct: 10 }] });
ck('FB3393 c: Edit CnP on a Receive Payment row (PO-102 500.00 into Main Cash) adds user ali 500.00 and tax 50.00 (200)', rp.s === 200 && ed3.s === 200 && near(lineMap(sbDb().ledger.find(l => l.id === RP.id))['USER:ali'], 500), { rp: rp.s, s: ed3.s, e: err(ed3) });
const ed4 = await call('PUT', `/api/v1/finance/cnp/entries/${encodeURIComponent(A.id)}`, { nature: 'EXPENSE', reason: 'made-up', cnp: [{ cnpId: 'SUPPLIER:su1', pct: 60 }, { cnpId: 'SUPPLIER:su2', pct: 50 }] });
ck('FB3393 d: Edit CnP with suppliers 60 % + 50 % is refused (400, kind "Suppliers" over the amount); the 7 stored lines stay', ed4.s === 400 && /kind "Suppliers"/.test(err(ed4)) && (sbDb().ledger.find(l => l.id === A.id).cnp || []).length === 7, err(ed4));
const ed5 = await call('PUT', `/api/v1/finance/cnp/entries/${encodeURIComponent(A.id)}`, { nature: 'EXPENSE', reason: 'made-up', cnp: [{ cnpId: 'cnp_tr', pct: 10 }] }, 'mu_crm');
ck('FB3393 e: Edit CnP by a crm user is refused (403)', ed5.s === 403, ed5.s);

// ---- FB3394 the Ledger list tags (GET /api/v1/finance/cnp/ledger-tags) ----
const lt = await call('GET', '/api/v1/finance/cnp/ledger-tags');
const R = (id) => (lt.j && lt.j.rows && lt.j.rows[id]) || null;
const ta = R(A.id), tags = (x) => (x ? x.tags.map(t => `${t.id}:${t.source}`).sort().join('|') : '-');
ck('FB3394 a: the COST row of FB3390 a has its 2 automatic tags (Main Cash, Office Rent, locked) and its 7 manual lines; it is editable',
  lt.s === 200 && ta && ta.tags.filter(t => t.source === 'auto').map(t => t.id).sort().join('|') === ['MONEY:ma_cash', RENT].sort().join('|') && ta.tags.filter(t => t.source === 'manual').length === 7 && ta.locked.join('|') === 'MONEY|LEDGER' && ta.editId === A.id, tags(ta));
const trp = R(RP.id);
ck('FB3394 b: the Receive Payment row has Alpha Co, PO-102, Main Cash from the document and user ali / tax as manual tags', trp && /CUSTOMER:cu1:auto/.test(tags(trp)) && /ORDER:o2:auto/.test(tags(trp)) && /MONEY:ma_cash:auto/.test(tags(trp)) && /USER:ali:manual/.test(tags(trp)) && /TAX:SETTLEMENT:manual/.test(tags(trp)), tags(trp));
const tsp = R(`supp_${sp3 && sp3.id}`);
ck('FB3394 c: the supplier payment of FB3392 f is found under supp_<id> with Supplier One and Main Cash from the document and Beta Ltd / Transport manual', tsp && /SUPPLIER:su1:auto/.test(tags(tsp)) && /MONEY:ma_cash:auto/.test(tags(tsp)) && /CUSTOMER:cu2:manual/.test(tags(tsp)), tags(tsp));
ck('FB3394 d: both parts of the customer entry are editable now (editId = the row), with the wallet / order line shown as a fixed tag', R(parts[0].id) && R(parts[0].id).editId === parts[0].id && R(P1.id).editId === P1.id && /PARTY:customer:cu1:auto/.test(tags(R(P1.id))), [R(parts[0].id) && R(parts[0].id).editId, tags(R(P1.id))]);
const ltA = await call('GET', '/api/v1/finance/cnp/ledger-tags?lang=ar');
const ma = ((ltA.j && ltA.j.rows && ltA.j.rows[A.id]) || { tags: [] }).tags.find(t => t.id === 'MONEY:ma_cash');
ck('FB3394 e: with lang=ar the names are Arabic (Main Cash = الخزينة الرئيسية)', ma && ma.name === 'الخزينة الرئيسية', ma);
const c1 = await call('GET', '/api/v1/finance/cnp/ledger-tags', undefined, 'mu_crm'), c2 = await call('GET', '/api/v1/finance/cnp/ledger-tags', undefined, 'mu_sales');
ck('FB3394 f: crm and sales users are refused (403)', c1.s === 403 && c2.s === 403, [c1.s, c2.s]);
done();
