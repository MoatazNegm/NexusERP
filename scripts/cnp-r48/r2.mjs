// Sheet FB3390 extended, sections R2-1 + R2-2 a-e (API part) - R48 release 2 round 2: Correct keeps / accepts lines of every analysis kind (R2-1); the Ledger
// tags of supplier refund rows, voided Receive Payment rows and the payment void row, date range and compact form (R2-2).
// One private server (launcher scripts/cnp-r48/run-private.sh gives BASE / SBFILE); made-up data of seed.mjs only.
import { call, sbDb, ck, done, near } from './lib.mjs';
const money = (id, name) => ({ kind: 'money', id, name }), ledger = (id) => ({ kind: 'ledger', id, name: id }), supp = (id, name) => ({ kind: 'supplier', id, name });
const ar = (r) => Boolean(r && r.j && r.j.errorAr && /[؀-ۿ]/.test(r.j.errorAr));
const err = (r) => String((r && r.j && r.j.error) || '');
const last = () => { const d = sbDb(); return d.ledger[d.ledger.length - 1]; };
const byId = (id) => sbDb().ledger.find(l => l.id === id);
const lm = (row) => Object.fromEntries(((row && row.cnp) || []).map(l => [l.cnpId, l.amount]));
const cost = (amount, desc, cnp, ma = 'ma_cash') => call('POST', '/api/v1/ledger', { type: 'COST', amount, description: desc, fromAccount: ma === 'ma_cash' ? 'Main Cash' : 'Bank A', toAccount: 'Office Rent', moneyAccount: ma,
  ...(cnp ? { payer: money(ma, ma === 'ma_cash' ? 'Main Cash' : 'Bank A'), receiver: ledger('Office Rent'), nature: 'EXPENSE', cnp } : {}) });
const correct = (id, amount, extra = {}) => call('POST', `/api/v1/ledger/${id}/correct`, { reason: 'made-up correction', type: 'COST', amount, description: 'made-up corrected', fromAccount: 'Main Cash', toAccount: 'Office Rent', ...extra });
const pos = async (kind, id) => { const p = await call('GET', `/api/v1/finance/cnp/positions?kind=${kind}`); const x = ((p.j && p.j.rows) || []).find(r => r.cnpId === id); return x ? Number(x.net) : 0; };
const strip = (l) => { const { id, date, payer, receiver, nature, cnp, cnpVersion, cnpAuto, logs, createdAt, timestamp, correctionOf, description, ...rest } = l || {}; return JSON.stringify(rest); };
const d0 = sbDb();
if (!(d0.orders.length >= 3 && d0.customers.length >= 2 && d0.users.every(u => u.username === u.username.toLowerCase()))) { console.log('EMPTY OR WRONG SANDBOX: stop'); process.exit(2); }

// ---------------- R2-1 Correct with lines of every kind ----------------
const L5 = [{ cnpId: 'CUSTOMER:cu2', pct: 50 }, { cnpId: 'SUPPLIER:su1', pct: 100 }, { cnpId: 'USER:ali', amount: 250 }, { cnpId: 'TAX:SETTLEMENT', pct: 100 }, { cnpId: 'cnp_tr', pct: 40 }];
const e1 = await cost(1000, 'made-up r48 five kinds', L5); const E1 = last();
const plain = await cost(1000, 'made-up plain'); const PL = last();
const n0 = sbDb().ledger.length;
const c1 = await correct(E1.id, 800); // the screen's Correct sends no CnP keys
const d1 = sbDb(); const C1 = d1.ledger.find(l => l.correctionOf === E1.id); const R1 = d1.ledger.find(l => l.reversalOf === E1.id);
const m1 = lm(C1), r1 = lm(R1);
ck('R2-1 a: Correct (as the screen sends it: no CnP keys) of COST 1,000.00 Main Cash -> Office Rent carrying Beta Ltd 50 %, Supplier One 100 %, ali 250.00, tax 100 %, Transport 40 % to 800.00 is done (201): the correction keeps every line re-scaled (Beta Ltd 400.00, Supplier One 800.00, ali 200.00, tax 800.00, Transport 320.00) and the reversal carries the original 500.00 / 1,000.00 / 250.00 / 1,000.00 / 400.00',
  e1.s === 201 && c1.s === 201 && C1 && R1 && near(m1['CUSTOMER:cu2'], 400) && near(m1['SUPPLIER:su1'], 800) && near(m1['USER:ali'], 200) && near(m1['TAX:SETTLEMENT'], 800) && near(m1['cnp_tr'], 320)
  && near(r1['CUSTOMER:cu2'], 500) && near(r1['SUPPLIER:su1'], 1000) && near(r1['USER:ali'], 250) && near(r1['TAX:SETTLEMENT'], 1000) && near(r1['cnp_tr'], 400) && sbDb().ledger.length === n0 + 2, [e1.s, c1.s, err(c1), m1, r1]);
const cp = await correct(PL.id, 800); const CP = sbDb().ledger.find(l => l.correctionOf === PL.id);
ck('R2-1 b: the booking is the same as the correction of the same entry without CnP (type, amount, From, To, cash box Main Cash, category); CnP is analysis only',
  cp.s === 201 && C1 && CP && strip(C1) === strip(CP) && C1.moneyAccount === 'ma_cash', [strip(C1), strip(CP)]);
const pv = { cu2: await pos('CUSTOMER', 'CUSTOMER:cu2'), su1: await pos('SUPPLIER', 'SUPPLIER:su1'), ali: await pos('USER', 'USER:ali'), tax: await pos('TAX', 'TAX:SETTLEMENT'), tr: await pos('CUSTOM', 'cnp_tr') };
ck('R2-1 c: the analysis views after the correction show only the corrected amounts (the reversal nets the original to zero): Beta Ltd -400.00, Supplier One -800.00, ali -200.00, tax -800.00, Transport -320.00',
  near(pv.cu2, -400) && near(pv.su1, -800) && near(pv.ali, -200) && near(pv.tax, -800) && near(pv.tr, -320), pv);
const e2 = await cost(600, 'made-up r48 resend', [{ cnpId: 'CUSTOMER:cu2', pct: 100 }]); const E2 = last();
const c2 = await correct(E2.id, 600, { nature: 'EXPENSE', cnp: [{ cnpId: 'CUSTOMER:cu1', pct: 100 }, { cnpId: 'USER:ali', pct: 50 }, { cnpId: 'MONEY:ma_cash', pct: 100 }, { cnpId: 'cnp_mk', amount: 60 }] });
const C2 = sbDb().ledger.find(l => l.correctionOf === E2.id); const m2 = lm(C2);
ck('R2-1 d: Correct sending new lines of the new kinds (Alpha Co 100 %, ali 50 %, Marketing 60.00) plus the entry\'s own cash box Main Cash 100 % is done (201): the lines replace the old ones, Main Cash is not stored twice (it is the automatic tag)',
  e2.s === 201 && c2.s === 201 && C2 && near(m2['CUSTOMER:cu1'], 600) && near(m2['USER:ali'], 300) && near(m2['cnp_mk'], 60) && !('MONEY:ma_cash' in m2) && !('CUSTOMER:cu2' in m2) && C2.cnpAuto && C2.cnpAuto.tags.some(t => t.id === 'MONEY:ma_cash'), [c2.s, err(c2), m2]);
const e3 = await cost(500, 'made-up r48 refused', [{ cnpId: 'USER:ali', pct: 100 }]); const E3 = last();
const n3 = sbDb().ledger.length;
const c3a = await correct(E3.id, 500, { cnp: [{ cnpId: 'MONEY:ma_bank', pct: 100 }] });
const c3b = await correct(E3.id, 500, { cnp: [{ cnpId: 'CUSTOMER:cu1', pct: 60 }, { cnpId: 'CUSTOMER:cu2', pct: 50 }] });
const c3c = await correct(E3.id, 500, { cnp: [{ cnpId: 'CUSTOMER:nobody', pct: 10 }] });
const E3b = byId(E3.id);
ck('R2-1 e: refusals, nothing written: another cash box (Bank A) on a Main Cash entry (the cash box comes from the document), Alpha Co 60 % + Beta Ltd 50 % (Customers over 100 %), an unknown customer value; English and Arabic; the original is not reversed',
  c3a.s === 400 && /Cash boxes/i.test(err(c3a)) && ar(c3a) && c3b.s === 400 && /Customers/.test(err(c3b)) && ar(c3b) && c3c.s === 400 && /does not exist/.test(err(c3c)) && sbDb().ledger.length === n3 && !E3b.reversedBy && !E3b.correctedBy,
  [c3a.s, err(c3a), c3b.s, err(c3b), c3c.s, err(c3c)]);
const c4 = await correct(E3.id, 400, { moneyAccount: 'ma_bank', fromAccount: 'Bank A' }); const C4 = sbDb().ledger.find(l => l.correctionOf === E3.id);
const tg4 = (await call('GET', '/api/v1/finance/cnp/ledger-tags')).j.rows[C4 && C4.id] || { tags: [] };
ck('R2-1 f: Correct to another cash box (Bank A, 400.00) carries the ali line (400.00) and the corrected row shows Bank A as its cash box tag "from the document" (Main Cash no more)',
  c4.s === 201 && C4 && near(lm(C4)['USER:ali'], 400) && C4.moneyAccount === 'ma_bank' && tg4.tags.some(t => t.id === 'MONEY:ma_bank' && t.source === 'auto') && !tg4.tags.some(t => t.id === 'MONEY:ma_cash'), [c4.s, err(c4), lm(C4), tg4.tags]);
const e5 = await cost(400, 'made-up r47 only', [{ cnpId: 'cnp_tr', amount: 100 }]); const E5 = last();
const c5 = await correct(E5.id, 200); const C5 = sbDb().ledger.find(l => l.correctionOf === E5.id);
const e6 = await cost(300, 'made-up r48 reverse', [{ cnpId: 'SUPPLIER:su2', pct: 100 }, { cnpId: 'USER:ali', amount: 30 }]); const E6 = last();
const v5 = await call('POST', `/api/v1/ledger/${E6.id}/reverse`, { reason: 'made-up reverse' }); const V5 = sbDb().ledger.find(l => l.reversalOf === E6.id);
ck('R2-1 g: older behaviour kept: an entry with an R47 line only (Transport 100.00 of 400.00) corrected to 200.00 keeps Transport 25 % = 50.00; Reverse of an entry with new-kind lines (Supplier Two 300.00, ali 30.00) is done (201) and the reversal carries them',
  e5.s === 201 && c5.s === 201 && C5 && near(lm(C5)['cnp_tr'], 50) && e6.s === 201 && v5.s === 201 && V5 && near(lm(V5)['SUPPLIER:su2'], 300) && near(lm(V5)['USER:ali'], 30), [c5.s, lm(C5), v5.s, err(v5), lm(V5)]);

// ---------------- R2-2 Ledger tags of supplier refund rows, voided payments and the void row ----------------
await call('POST', '/api/v1/supplierPayments', { supplierId: 'su1', amount: 500, memo: 'made-up advance', moneyAccount: 'ma_cash' });
const sr = await call('POST', '/api/v1/finance/cnp/party-entry', { payer: supp('su1', 'Supplier One'), receiver: money('ma_bank', 'Bank A'), amount: 300, description: 'made-up supplier refund', nature: 'INCOME', cnp: [{ cnpId: 'USER:ali', pct: 50 }] });
const SRid = sr.j && sr.j.ledgerIds && sr.j.ledgerIds[0];
const rp = await call('POST', '/api/v1/orders/o3/dispatch-action', { action: 'record-payment', payload: { amount: 400, moneyAccount: 'ma_bank', memo: 'made-up vp' } });
const PAY = sbDb().ledger.find(l => l.amount === 400 && l.payId);
const ed = await call('PUT', `/api/v1/finance/cnp/entries/${PAY.id}`, { nature: 'INCOME', cnp: [{ cnpId: 'USER:ali', pct: 50 }, { cnpId: 'cnp_tr', pct: 100 }], reason: 'made-up' });
const o3 = sbDb().orders.find(o => o.id === 'o3');
const vd = await call('POST', '/api/v1/orders/o3/dispatch-action', { action: 'cancel-payment', payload: { index: o3.payments.length - 1, reason: 'made-up void' } });
const VOID = sbDb().ledger.find(l => l.voidOfPayment && l.orderId === 'o3' && l.type === 'DEDUCTION');
const T = (await call('GET', '/api/v1/finance/cnp/ledger-tags')).j.rows || {};
const ts = (x) => (x ? x.tags.map(t => `${t.id}:${t.source}`).sort().join(',') : '');
const sre = await call('PUT', `/api/v1/finance/cnp/entries/${SRid}`, { nature: 'INCOME', cnp: [{ cnpId: 'USER:ali', pct: 100 }], reason: 'made-up' });
ck('R2-2 a: a supplier refund booked by Add entry (Supplier One -> Bank A 300.00, ali 50 %) has its tags on its ledger row (ali 150.00 manual, Supplier One / wallet / Bank A from the document) with Edit CnP (editId = that row), and Edit CnP on it is done (200)',
  sr.s === 201 && T[SRid] && T[SRid].editId === SRid && T[SRid].tags.some(t => t.id === 'USER:ali' && t.source === 'manual' && near(t.amount, 150)) && T[SRid].tags.some(t => t.id === 'SUPPLIER:su1' && t.source === 'auto') && sre.s === 200, [sr.s, T[SRid], sre.s, err(sre)]);
const pe = await call('PUT', `/api/v1/finance/cnp/entries/${PAY.id}`, { nature: 'INCOME', cnp: [], reason: 'made-up' });
ck('R2-2 b: a voided Receive Payment row (PO-201, 400.00, ali 50 % + Transport 100 % set before the void) keeps its tags on its ledger row (ali 200.00, Transport 400.00 manual; Beta Ltd, PO-201, project Mall, Bank A from the document) with NO Edit CnP (editId null); Edit CnP on it is refused (400, English and Arabic)',
  rp.s === 200 && ed.s === 200 && vd.s === 200 && T[PAY.id] && T[PAY.id].editId === null && /vpay_/.test(T[PAY.id].eventId) && T[PAY.id].tags.some(t => t.id === 'USER:ali' && near(t.amount, 200)) && T[PAY.id].tags.some(t => t.id === 'cnp_tr' && near(t.amount, 400)) && T[PAY.id].tags.some(t => t.id === 'CUSTOMER:cu2' && t.source === 'auto') && pe.s === 400 && ar(pe),
  [rp.s, ed.s, vd.s, T[PAY.id], pe.s]);
const ve = VOID ? await call('PUT', `/api/v1/finance/cnp/entries/${VOID.id}`, { nature: 'EXPENSE', cnp: [], reason: 'made-up' }) : { s: 0 };
ck('R2-2 c: the void row of that payment (DEDUCTION 400.00) shows the mirrored tags of the voided payment (the same values and amounts; the void nets them to zero) with NO Edit CnP (editId null); Edit CnP on it is refused (400, English and Arabic)',
  VOID && T[VOID.id] && T[VOID.id].editId === null && /^void_/.test(T[VOID.id].eventId) && ts(T[VOID.id]) === ts(T[PAY.id]) && T[VOID.id].tags.every(t => near(t.amount, (T[PAY.id].tags.find(x => x.id === t.id) || {}).amount)) && ve.s === 400 && ar(ve),
  [VOID && VOID.id, T[VOID && VOID.id], ve.s]);
const today = new Date(); const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const tz = String(today.getTimezoneOffset());
const tomorrow = day(new Date(today.getTime() + 86400000));
const rIn = (await call('GET', `/api/v1/finance/cnp/ledger-tags?from=${day(today)}&to=${day(today)}&tz=${tz}`)).j;
const rOut = (await call('GET', `/api/v1/finance/cnp/ledger-tags?from=${tomorrow}&to=${tomorrow}&tz=${tz}`)).j;
const rBad = await call('GET', '/api/v1/finance/cnp/ledger-tags?from=11/12/2026');
ck('R2-2 d: the Ledger tags follow a date range: today = every row of today (the same keys as without a range), tomorrow = none; a wrong date is refused (400, YYYY-MM-DD)',
  rIn && rIn.rows && JSON.stringify(Object.keys(rIn.rows).sort()) === JSON.stringify(Object.keys(T).sort()) && rOut && rOut.rows && Object.keys(rOut.rows).length === 0 && rBad.s === 400, [rIn && Object.keys(rIn.rows || {}).length, Object.keys(T).length, rOut, rBad.s]);
const cmp = (await call('GET', '/api/v1/finance/cnp/ledger-tags?compact=1')).j;
const exp = cmp && Array.isArray(cmp.items) && cmp.index ? Object.fromEntries(Object.entries(cmp.index).map(([k, i]) => [k, cmp.items[i]])) : null;
const full = (await call('GET', '/api/v1/finance/cnp/ledger-tags')).j;
ck('R2-2 e: the compact answer (compact=1: each row\'s tags once, keys pointing at them) expands to exactly the default answer, which is unchanged in shape ({ rows })',
  exp && JSON.stringify(exp) === JSON.stringify(full.rows) && Object.keys(full).join() === 'rows' && cmp.items.length < Object.keys(full.rows).length, [cmp && cmp.items && cmp.items.length, Object.keys(full.rows).length]);
done();
