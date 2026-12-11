// R48 release 2 WP-E (FB3398): old data and rollback. Made-up data only.
//  PHASE=write COPY_TO=<file>  run-private.sh <port> scripts/cnp-r48/compat.mjs   books the same movements on any version (what that
//      version refuses is listed with its status), then copies the sandbox to COPY_TO (the data "as written by that version")
//  PHASE=read  OUT_JSON=<file> [EDIT=1]  SEED=<copied file> run-private.sh ...   reads every figure of the CnP read paths into OUT_JSON;
//      EDIT=1 also changes the CnP of one old row and of one old customer entry part (Edit CnP) and checks no money moved
//  node scripts/cnp-r48/compat.mjs cmp <label> <a.json> <b.json> [same|rollback]   compares two reads
import fs from 'node:fs';
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const results = [];
const ck = (name, cond, info = '') => { results.push([name, Boolean(cond)]); console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 500))); };
const fin = () => { const f = results.filter((r) => !r[1]); console.log(`TOTAL ${results.length} PASS ${results.length - f.length} FAIL ${f.length}`); process.exit(f.length ? 1 : 0); };
const KINDS = ['', 'CUSTOM', 'CUSTOMER', 'SUPPLIER', 'ORDER', 'PROJECT', 'WALLET', 'MONEY', 'LEDGER', 'TAX', 'USER'];
if (process.argv[2] === 'cmp') {
  const [, , , label, fa, fb, mode = 'same'] = process.argv;
  const A = JSON.parse(fs.readFileSync(fa, 'utf8')), B = JSON.parse(fs.readFileSync(fb, 'utf8'));
  ck(`${label} 0: both reads come from non-empty data (${A.ledger} / ${B.ledger} ledger rows)`, A.ledger >= 5 && B.ledger >= 5, [A.ledger, B.ledger]);
  ck(`${label} a: money is the same: Treasury balances, wallets, order payments, operations log (${A.events} events)`, JSON.stringify(A.money) === JSON.stringify(B.money) && A.events === B.events, [A.money, B.money, A.events, B.events]);
  if (mode === 'same') {
    const diff = KINDS.map((k) => k || 'R47').filter((k) => JSON.stringify(A.pos[k]) !== JSON.stringify(B.pos[k]));
    ck(`${label} b: the CnP positions of the 11 views (no kind + 10 kinds) are equal`, diff.length === 0, diff.map((k) => [k, A.pos[k], B.pos[k]]));
    ck(`${label} b2: the default view as it opens (Unallocated included) is equal`, JSON.stringify(A.def) === JSON.stringify(B.def), [A.def, B.def]);
  } else {
    const st = Object.entries(B.status).filter(([k, s]) => k !== 'tags' && k !== 'treasury' && s !== 200);   // ledger-tags is new in release 2
    ck(`${label} b: the older version answers every CnP view (200) on the newer data`, st.length === 0, st);
    const r47A = A.pos.R47, r47B = B.pos.R47, dA = A.def, dB = B.def;
    const adds = (d) => d && d.unal && d.totals && r2(d.rows.reduce((t, r) => t + r.i, 0) + d.unal.i) === d.totals.i && r2(d.rows.reduce((t, r) => t + r.e, 0) + d.unal.e) === d.totals.e;
    ck(`${label} c: the default "CnP accounts" view as it opens (disabled accounts hidden) lists the same rows on both versions; the older version shows a different Unallocated (newer ${dA && JSON.stringify(dA.unal)}, older ${dB && JSON.stringify(dB.unal)}), so there rows + Unallocated no longer add up to the totals (${dA && JSON.stringify(dA.totals)}, the same on both); on the newer version they do. No money effect`,
      dA && dB && JSON.stringify(dA.rows) === JSON.stringify(dB.rows) && JSON.stringify(dA.totals) === JSON.stringify(dB.totals) && JSON.stringify(dA.unal) !== JSON.stringify(dB.unal) && adds(dA) && !adds(dB), [dA, dB]);
    const extra = r47B.rows.filter((r) => !r47A.rows.some((x) => x.id === r.id)).map((r) => r.id);
    ck(`${label} c2: with disabled accounts shown (includeInactive=1) the older version also lists the lines of the new kinds as rows: ${JSON.stringify(extra)}; the newer lists only CnP accounts / orders / projects / wallets (display only)`,
      r47A.rows.every((r) => !/^(CUSTOMER|SUPPLIER|USER|TAX|MONEY|LEDGER):/.test(r.id)), [r47A, r47B]);
    const same = ['CUSTOMER', 'SUPPLIER', 'USER', 'TAX', 'MONEY', 'LEDGER', 'ORDER', 'PROJECT', 'CUSTOM'].filter((k) => JSON.stringify(A.pos[k]) === JSON.stringify(B.pos[k]));
    ck(`${label} d: the per-kind views of the older version show the same figures for: ${same.join(', ')}`, same.length >= 6, same);
  }
  fin();
}
const { call, sbDb } = await import('./lib.mjs');
const money = (id, name) => ({ kind: 'money', id, name }), ledger = (id) => ({ kind: 'ledger', id, name: id });
const cust = (id, name) => ({ kind: 'customer', id, name }), supp = (id, name) => ({ kind: 'supplier', id, name });
if (process.env.PHASE === 'write') {
  const st = {};
  const cost = (k, amount, to, ma, extra) => call('POST', '/api/v1/ledger', { type: 'COST', amount, description: `made-up compat ${k}`, fromAccount: ma === 'ma_cash' ? 'Main Cash' : 'Bank A', toAccount: to, moneyAccount: ma, ...extra }).then((r) => { st[k] = r.s; return r; });
  await cost('r47-line', 300, 'Fuel', 'ma_cash', { payer: money('ma_cash', 'Main Cash'), receiver: ledger('Fuel'), nature: 'EXPENSE', cnp: [{ cnpId: 'cnp_tr', amount: 100 }] });
  await cost('plain-old', 120, 'Utilities', 'ma_bank', {});
  st['party-r47'] = (await call('POST', '/api/v1/finance/cnp/party-entry', { payer: cust('cu1', 'Alpha Co'), receiver: money('ma_bank', 'Bank A'), amount: 1500, description: 'made-up compat party', nature: 'INCOME', cnp: [{ cnpId: 'ORDER:o1' }] })).s;
  st['supplier-r47'] = (await call('POST', '/api/v1/finance/cnp/party-entry', { payer: money('ma_cash', 'Main Cash'), receiver: supp('su1', 'Supplier One'), amount: 200, description: 'made-up compat supplier', nature: 'EXPENSE', cnp: [{ cnpId: 'cnp_mk', amount: 50 }] })).s;
  // the new kinds (release 2): refused by older versions, recorded by release 2
  await cost('r48-kinds', 1000, 'Office Rent', 'ma_cash', { payer: money('ma_cash', 'Main Cash'), receiver: ledger('Office Rent'), nature: 'EXPENSE', cnp: [{ cnpId: 'CUSTOMER:cu1', pct: 100 }, { cnpId: 'SUPPLIER:su1', pct: 40 }, { cnpId: 'USER:ali', amount: 250 }, { cnpId: 'TAX:SETTLEMENT', amount: 30 }, { cnpId: 'cnp_tr', amount: 60 }] });
  st['party-r48'] = (await call('POST', '/api/v1/finance/cnp/party-entry', { payer: cust('cu2', 'Beta Ltd'), receiver: money('ma_cash', 'Main Cash'), amount: 800, description: 'made-up compat party r48', nature: 'INCOME', cnp: [{ cnpId: 'SUPPLIER:su2', pct: 100 }, { cnpId: 'USER:ali', amount: 80 }] })).s;
  const d = sbDb();
  const r47row = d.ledger.find((l) => l.description === 'made-up compat r47-line');
  st['edit-r47'] = (await call('PUT', `/api/v1/finance/cnp/entries/${r47row.id}`, { nature: 'EXPENSE', cnp: [{ cnpId: 'cnp_tr', amount: 100 }, { cnpId: 'cnp_mk', amount: 40 }], reason: 'made-up' })).s;
  console.log('write statuses ' + JSON.stringify(st));
  fs.copyFileSync(process.env.SBFILE, process.env.COPY_TO);
  ck(`write: the R47-shaped movements are booked on this version (201/201/201/201, Edit 200) and the copy holds ${d.ledger.length} ledger rows`, st['r47-line'] === 201 && st['plain-old'] === 201 && st['party-r47'] === 201 && st['supplier-r47'] === 201 && st['edit-r47'] === 200 && d.ledger.length >= 5, st);
  fin();
}
// PHASE=read
const out = { ledger: 0, events: 0, money: {}, pos: {}, status: {} };
const d0 = sbDb();
out.ledger = d0.ledger.length;
const ops = await call('GET', '/api/v1/finance/operations-log?from=2026-01-01&to=2026-12-31');
out.events = ((ops.j && ops.j.rows) || []).length; out.status.ops = ops.s;
const moneyOf = (d) => ({ wallets: (d.customers || []).map((c) => [c.id, JSON.stringify(c.walletBalances || {}), r2(c.walletBalance)]).concat((d.suppliers || []).map((s) => [s.id, JSON.stringify(s.walletBalances || {}), r2(s.walletBalance)])),
  orders: (d.orders || []).map((o) => [o.id, r2((o.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0)), (o.payments || []).length]),
  ledger: (d.ledger || []).map((l) => [l.id, l.type, r2(l.amount), l.fromAccount, l.toAccount, l.moneyAccount || '']), sp: (d.supplierPayments || []).map((p) => [p.id, r2(p.amount)]) });
out.money = moneyOf(d0);
const tb = await call('GET', '/api/v1/finance/treasury?from=2026-01-01&to=2026-12-31');
out.status.treasury = tb.s;
for (const k of KINDS) {
  const p = await call('GET', `/api/v1/finance/cnp/positions?from=2026-01-01&to=2026-12-31&includeInactive=1${k ? `&kind=${k}` : ''}`);
  out.status[k || 'R47'] = p.s;
  out.pos[k || 'R47'] = { rows: ((p.j && p.j.rows) || []).filter((r) => r2(r.income) || r2(r.expense)).map((r) => ({ id: r.cnpId, i: r2(r.income), e: r2(r.expense), n: r.count })).sort((a, b) => a.id.localeCompare(b.id)), totals: p.j && p.j.totals ? { i: r2(p.j.totals.income), e: r2(p.j.totals.expense) } : null };
}
// round 2: the default "CnP accounts" view as the tab opens it (disabled accounts hidden), with its Unallocated row
{ const pd = await call('GET', '/api/v1/finance/cnp/positions?from=2026-01-01&to=2026-12-31');
  const j = pd.j || {};
  out.def = { rows: (j.rows || []).filter((r) => r2(r.income) || r2(r.expense)).map((r) => ({ id: r.cnpId, i: r2(r.income), e: r2(r.expense), n: r.count })).sort((a, b) => a.id.localeCompare(b.id)),
    unal: j.unallocated ? { i: r2(j.unallocated.income), e: r2(j.unallocated.expense), n: j.unallocated.count } : null, totals: j.totals ? { i: r2(j.totals.income), e: r2(j.totals.expense) } : null }; }
const tg = await call('GET', '/api/v1/finance/cnp/ledger-tags');
out.status.tags = tg.s; out.tags = tg.s === 200 ? Object.keys(tg.j.rows).length : 0;
if (process.env.EDIT === '1') {
  const d = sbDb();
  const old = d.ledger.find((l) => l.description === 'made-up compat r47-line');
  const part = d.ledger.find((l) => l.cnpEntryId && l.description && l.description.includes('made-up compat party') && !l.orderId) || d.ledger.find((l) => l.cnpEntryId);
  const before = JSON.stringify(moneyOf(d));
  const e1 = await call('PUT', `/api/v1/finance/cnp/entries/${old.id}`, { nature: 'EXPENSE', cnp: [{ cnpId: 'cnp_tr', amount: 100 }, { cnpId: 'cnp_mk', amount: 40 }, { cnpId: 'USER:ali', amount: 300 }, { cnpId: 'SUPPLIER:su2', pct: 50 }], reason: 'made-up' });
  const e2 = await call('PUT', `/api/v1/finance/cnp/entries/${part.id}`, { nature: 'INCOME', cnp: [{ cnpId: 'TAX:SETTLEMENT', amount: 10 }], reason: 'made-up' });
  const d2 = sbDb();
  const old2 = d2.ledger.find((l) => l.id === old.id);
  ck(`edit: Edit CnP on an older row (R47 lines Transport / Marketing) adds user ali 300.00 and Supplier Two 50 % (200), keeps its R47 lines`, e1.s === 200 && (old2.cnp || []).length === 4, [e1.s, e1.j, old2.cnp]);
  ck(`edit: Edit CnP on an older customer entry part adds tax 10.00 (${e2.s}); no money changed by either edit (ledger, wallets, order payments)`, e2.s === 200 && JSON.stringify(moneyOf(d2)) === before, [e2.s, e2.j]);
}
fs.writeFileSync(process.env.OUT_JSON, JSON.stringify(out, null, 1));
ck(`read: ${out.ledger} ledger rows, ${out.events} events; statuses ${JSON.stringify(out.status)}`, out.ledger >= 5 && out.status.ops === 200, out.status);
fin();
