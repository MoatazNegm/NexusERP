// FB4800 checks (API, made-up data of seed.mjs). Env: BASE (server), SECTION (A..H|all). Prints one 'PASS FBnnnn name' or
// 'FAIL FBnnnn name: detail' line per check. Each check uses its own orders / payments; money checks compare before / after (deltas).
const B = process.env.BASE; const SEC = process.env.SECTION || 'all';
const req = async (m, p, b, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-user': u }, ...(b === undefined ? {} : { body: JSON.stringify(b) }) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const J = (x) => String(JSON.stringify(x));
const n2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const line = (id, q = 2, p = 100) => ({ id, description: 'Widget', quantity: q, pricePerUnit: p, unit: 'pcs', productionType: 'TRADING', components: [] });
const mk = (id, name, o = {}) => req('POST', '/api/v1/orders', { id, customerName: name, customerReferenceNumber: 'REF-' + id, orderDate: '2026-12-10', items: [line('l' + id, o.q || 2, o.p || 100)], currency: 'L.E.', conversionRate: 1, ...(o.extra || {}) }, 'om1');
const pay = (id, amount) => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action: 'record-payment', payload: { amount, moneyAccount: 'ma_bank' } }, 'fin1');
const getO = async (id) => { const r = await req('GET', `/api/v1/orders/${id}`); return (r.j && r.j.data) || r.j || {}; };
const ar = async () => ((await req('GET', '/api/v1/ar', undefined, 'fin1')).j || {}).byCustomer || [];
const arOf = (rows, name) => rows.find(x => x.customerName === name) || {};
const pos = async () => ((await req('GET', '/api/v1/finance/position', undefined, 'fin1')).j || {}).accounts || [];
const accst = async () => ((await req('GET', '/api/v1/finance/account-status?from=2026-12-01&to=2026-12-31', undefined, 'fin1')).j || {}).accounts || [];
const stmt = async (cid) => ((await req('GET', `/api/v1/finance/statement?kind=customer&id=${cid}&from=2026-12-01&to=2026-12-31`, undefined, 'fin1')).j || {}).rows || [];
const stRefs = (rows) => rows.map(x => x.orderId || x.ref);
const stCredit = (rows) => n2(rows.reduce((a, x) => a + (Number(x.credit) || 0), 0));
const wallet = async (cid) => { const r = await req('GET', '/api/v1/customers', undefined, 'fin1'); const l = (r.j && (r.j.data || r.j)) || []; const c = l.find(x => x.id === cid); return c ? n2(c.walletBalance) : null; };
const custs = async () => { const r = await req('GET', '/api/v1/customers', undefined, 'fin1'); return (r.j && (r.j.data || r.j)) || []; };
const pwOf = async (cid) => { const r = await req('GET', '/api/v1/project-wallets', undefined, 'fin1'); let t = 0; ((r.j && (r.j.data || r.j)) || []).forEach(p => (p.allocations || []).forEach(a => { if (a.customerId === cid && p.projectName === '(No Project)') t += Number(a.balance) || 0; })); return n2(t); };
// the order is in customer cid's books: stored name, AR row with that customer id, position PO account, Account Status PO account, statement
const linked = async (ok, oid, cid, cname) => {
  const o = await getO(oid); ok(o.customerName === cname, `${oid} stored ${J(o.customerName)} (want ${J(cname)})`);
  const a = arOf(await ar(), cname); ok(a.customerId === cid, `AR row ${J(cname)} customerId ${J(a.customerId)}`);
  const p = (await pos()).find(x => x.key === 'PO:' + oid); ok(p && p.customerId === cid, `position PO:${oid} ${J(p && [p.customerId, p.customerName])}`);
  const s = (await accst()).find(x => x.key === 'PO:' + oid); ok(Boolean(s) && s.customerName === cname, `account status PO:${oid} ${J(s && s.customerName)}`);
  ok(stRefs(await stmt(cid)).includes(oid), `statement ${cid} has no ${oid}`);
};
// the seed's old split order ORD-OLD1 (2 x 100) stays under 'ALPHA TRADING' until it is edited: that row may hold exactly its 200
const OLD = { 'ALPHA TRADING': 200 };
const noStray = async (ok, names) => { const rows = await ar(); const st = rows.filter(x => names.includes(x.customerName) && n2(x.committed) !== (OLD[x.customerName] || 0)); ok(st.length === 0, 'AR rows with the typed name: ' + J(st.map(x => [x.customerName, x.customerId, x.committed]))); };
let failed = 0;
const check = async (id, name, fn) => {
  const errs = [];
  const ok = (cond, msg) => { if (!cond) errs.push(msg); };
  try { await fn(ok); } catch (e) { errs.push('exception ' + (e && e.message)); }
  if (errs.length) { failed++; console.log(`FAIL ${id} ${name}: ${errs.slice(0, 4).join(' | ').slice(0, 600)}`); }
  else console.log(`PASS ${id} ${name}`);
};
const on = (s) => SEC === 'all' || SEC.split(',').includes(s);

if (on('A')) {
  await check('FB4800', 'order typed ALPHA TRADING (customer Alpha Trading) is stored with the customer spelling', async (ok) => {
    const r = await mk('oa1', 'ALPHA TRADING'); ok(r.s === 201, 'create ' + r.s + J(r.j && r.j.error));
    ok((await getO('oa1')).customerName === 'Alpha Trading', 'stored ' + J((await getO('oa1')).customerName));
  });
  await check('FB4801', 'its AR is in the Alpha Trading row (customer c1); no AR row with the typed name', async (ok) => {
    const a = arOf(await ar(), 'Alpha Trading'); ok(a.customerId === 'c1', 'row ' + J(a)); await noStray(ok, ['ALPHA TRADING']);
  });
  await check('FB4802', 'Finance Position and Account Status list PO:oa1 under Alpha Trading', async (ok) => {
    const p = (await pos()).find(x => x.key === 'PO:oa1'); ok(p && p.customerId === 'c1', 'position ' + J(p && [p.customerId, p.customerName]));
    const s = (await accst()).find(x => x.key === 'PO:oa1'); ok(s && s.customerName === 'Alpha Trading', 'account status ' + J(s && s.customerName));
  });
  await check('FB4803', 'customer statement of c1 lists order oa1', async (ok) => { ok(stRefs(await stmt('c1')).includes('oa1'), 'statement ' + J(stRefs(await stmt('c1')))); });
}
if (on('B')) {
  await check('FB4810', "order typed '  alpha   TRADING ' (case and spaces) is stored as 'Alpha Trading' and linked to c1", async (ok) => {
    const r = await mk('ob1', '  alpha   TRADING '); ok(r.s === 201, 'create ' + r.s + J(r.j && r.j.error)); await linked(ok, 'ob1', 'c1', 'Alpha Trading');
  });
  await check('FB4811', "order typed 'beta  CO' is stored as 'Beta Co' and linked to c2", async (ok) => {
    const r = await mk('ob2', 'beta  CO'); ok(r.s === 201, 'create ' + r.s + J(r.j && r.j.error)); await linked(ok, 'ob2', 'c2', 'Beta Co');
  });
  await check('FB4812', 'no AR row carries the typed spellings', async (ok) => { await noStray(ok, ['alpha TRADING', 'alpha   TRADING', '  alpha   TRADING ', 'beta CO', 'beta  CO']); });
}
if (on('C')) {
  await check('FB4820', "old order ORD-OLD1 stored as 'ALPHA TRADING': edit (PUT) of its name to 'alpha trading' relinks it to Alpha Trading", async (ok) => {
    const r = await req('PUT', '/api/v1/orders/oold1', { customerName: 'alpha trading' }, 'om1'); ok(r.s === 200, 'put ' + r.s + J(r.j && r.j.error));
    await linked(ok, 'oold1', 'c1', 'Alpha Trading');
  });
  await check('FB4821', "order created as 'Alpha Trading', then edited to 'ALPHA TRADING': stays 'Alpha Trading' and linked", async (ok) => {
    const r = await mk('oc1', 'Alpha Trading'); ok(r.s === 201, 'create ' + r.s);
    const p = await req('PUT', '/api/v1/orders/oc1', { customerName: 'ALPHA TRADING' }, 'om1'); ok(p.s === 200, 'put ' + p.s + J(p.j && p.j.error));
    await linked(ok, 'oc1', 'c1', 'Alpha Trading');
  });
  await check('FB4822', "order of Beta Co edited to 'ALPHA trading' moves to Alpha Trading (stored spelling), not to a new name", async (ok) => {
    const p = await req('PUT', '/api/v1/orders/ob9', { customerName: 'ALPHA trading' }, 'om1'); ok(p.s === 200, 'put ' + p.s + J(p.j && p.j.error));
    await linked(ok, 'ob9', 'c1', 'Alpha Trading'); ok(!stRefs(await stmt('c2')).includes('ob9'), 'still in the Beta Co statement');
  });
}
if (on('D')) {
  await check('FB4830', "old case twins Acme / ACME: an order typed 'acme' is kept as typed (not merged into either twin)", async (ok) => {
    const r = await mk('od1', 'acme'); ok(r.s === 201, 'create ' + r.s + J(r.j && r.j.error));
    const n = (await getO('od1')).customerName; ok(n === 'acme', 'stored ' + J(n));
  });
  await check('FB4831', "'ACME ' (trailing space) links to ACME (c4) and 'Acme' links to Acme (c3)", async (ok) => {
    const r1 = await mk('od2', 'ACME '); const r2 = await mk('od3', 'Acme'); ok(r1.s === 201 && r2.s === 201, 'create ' + r1.s + '/' + r2.s);
    await linked(ok, 'od2', 'c4', 'ACME'); await linked(ok, 'od3', 'c3', 'Acme');
  });
  await check('FB4832', 'twins stay apart: payments 10 on the ACME order and 20 on the Acme order land on their own wallets and AR rows', async (ok) => {
    const w3 = await wallet('c3'), w4 = await wallet('c4');
    ok((await pay('od2', 10)).s === 200, 'pay od2'); ok((await pay('od3', 20)).s === 200, 'pay od3');
    ok(n2((await wallet('c4')) - w4) === 10, 'ACME wallet delta ' + n2((await wallet('c4')) - w4));
    ok(n2((await wallet('c3')) - w3) === 20, 'Acme wallet delta ' + n2((await wallet('c3')) - w3));
    const rows = await ar(); const a3 = arOf(rows, 'Acme'), a4 = arOf(rows, 'ACME');
    ok(a3.customerId === 'c3' && a4.customerId === 'c4' && n2(a3.paid) === 20 && n2(a4.paid) === 10, 'AR ' + J([a3, a4].map(x => [x.customerName, x.customerId, x.committed, x.paid])));
    const cl = await custs(); ok(cl.filter(c => c.name === 'Acme' || c.name === 'ACME').length === 2, 'customers ' + J(cl.map(c => c.name)));
  });
}
if (on('E')) {
  await check('FB4840', "exact name 'Alpha Trading' (regression): stored as typed and linked to c1", async (ok) => {
    const r = await mk('oe1', 'Alpha Trading'); ok(r.s === 201, 'create ' + r.s); await linked(ok, 'oe1', 'c1', 'Alpha Trading');
  });
  await check('FB4841', "exact name 'Beta Co' with a payment of 20: the 20 is on Beta Co's wallet and AR", async (ok) => {
    const w = await wallet('c2'); const a0 = n2(arOf(await ar(), 'Beta Co').paid);
    ok((await mk('oe2', 'Beta Co')).s === 201, 'create'); ok((await pay('oe2', 20)).s === 200, 'pay');
    ok(n2((await wallet('c2')) - w) === 20, 'wallet delta ' + n2((await wallet('c2')) - w));
    ok(n2(arOf(await ar(), 'Beta Co').paid) - a0 === 20, 'AR paid delta'); await linked(ok, 'oe2', 'c2', 'Beta Co');
  });
  await check('FB4842', "a name of no customer ('Zeta New') is stored as typed, with an AR row of its own (no customer id)", async (ok) => {
    ok((await mk('oe3', 'Zeta New')).s === 201, 'create'); ok((await getO('oe3')).customerName === 'Zeta New', 'stored ' + J((await getO('oe3')).customerName));
    const a = arOf(await ar(), 'Zeta New'); ok(n2(a.committed) === 200 && !a.customerId, 'AR ' + J(a));
  });
}
if (on('F')) {
  // runs first in F: no customer Gamma exists yet (seed: ORD-G1 / ORD-G2 'GAMMA CO', ORD-G3 'gamma co')
  await check('FB4853', "an order typed 'gamma CO' BEFORE customer Gamma exists is stored as 'GAMMA CO' (the spelling most orders use)", async (ok) => {
    const r = await mk('of0', 'gamma CO'); ok(r.s === 201, 'create ' + r.s);
    ok((await getO('of0')).customerName === 'GAMMA CO', 'stored ' + J((await getO('of0')).customerName));
    ok(!(await ar()).some(x => x.customerName === 'gamma CO'), 'AR row with the typed name exists');
  });
  await check('FB4850', "customer 'Gamma Co' created after orders typed 'GAMMA CO' (3) and 'gamma co' (1) takes the spelling most orders use", async (ok) => {
    const r = await req('POST', '/api/v1/customers', { id: 'c5', name: 'Gamma Co', email: '', phone: '' }, 'adm1'); ok(r.s === 201, 'create ' + r.s + J(r.j && r.j.error));
    ok(r.j && r.j.name === 'GAMMA CO', 'stored ' + J(r.j && r.j.name));
  });
  await check('FB4851', 'ORD-G1, ORD-G2 and the order of FB4853 are now in that customer (AR row c5 with 400, position PO accounts, statement)', async (ok) => {
    const a = arOf(await ar(), 'GAMMA CO'); ok(a.customerId === 'c5' && n2(a.committed) === 400, 'AR ' + J([a.customerId, a.committed]) + ' (want c5, 400)');
    for (const oid of ['og1', 'og2', 'of0']) { const p = (await pos()).find(x => x.key === 'PO:' + oid); ok(p && p.customerId === 'c5', 'position ' + oid + ' ' + J(p && p.customerId)); }
    const refs = stRefs(await stmt('c5')); ok(['og1', 'og2', 'of0'].every(x => refs.includes(x)), 'statement ' + J(refs));
  });
  await check('FB4852', "a new order typed 'gamma CO' after that is stored as 'GAMMA CO' and linked to c5", async (ok) => {
    ok((await mk('of1', 'gamma CO')).s === 201, 'create'); await linked(ok, 'of1', 'c5', 'GAMMA CO');
  });
  await check('FB4854', "old split seed order ORD-G3 stored 'gamma co' stays as stored (no case-folded reads); an edit of its name relinks it to c5", async (ok) => {
    ok((await getO('og3')).customerName === 'gamma co', 'og3 stored ' + J((await getO('og3')).customerName));
    const a = arOf(await ar(), 'gamma co'); ok(n2(a.committed) === 100 && !a.customerId, 'old split AR row ' + J([a.customerId, a.committed]) + ' (want no id, 100)');
    ok(!stRefs(await stmt('c5')).includes('og3'), 'og3 in the c5 statement before the edit');
    const p = await req('PUT', '/api/v1/orders/og3', { customerName: 'Gamma Co' }, 'om1'); ok(p.s === 200, 'put ' + p.s + J(p.j && p.j.error));
    await linked(ok, 'og3', 'c5', 'GAMMA CO');
    ok(!(await ar()).some(x => x.customerName === 'gamma co'), 'gamma co AR row left after the edit');
  });
  await check('FB4855', "orders 'Delta Ltd' then 'DELTA LTD' typed before the customer exists share one spelling; customer 'Delta Ltd' created later has both (one AR row, 200)", async (ok) => {
    ok((await mk('pd1', 'Delta Ltd', { q: 1 })).s === 201, 'create pd1'); ok((await mk('pd2', 'DELTA LTD', { q: 1 })).s === 201, 'create pd2');
    ok((await getO('pd2')).customerName === 'Delta Ltd', 'pd2 stored ' + J((await getO('pd2')).customerName));
    const r = await req('POST', '/api/v1/customers', { id: 'c6', name: 'Delta Ltd', email: '', phone: '' }, 'adm1'); ok(r.s === 201 && r.j && r.j.name === 'Delta Ltd', 'customer ' + r.s + J(r.j && (r.j.name || r.j.error)));
    const rows = (await ar()).filter(x => String(x.customerName).toLowerCase() === 'delta ltd'); ok(rows.length === 1 && rows[0].customerId === 'c6' && n2(rows[0].committed) === 200, 'AR rows ' + J(rows.map(x => [x.customerName, x.customerId, x.committed])));
    for (const oid of ['pd1', 'pd2']) await linked(ok, oid, 'c6', 'Delta Ltd');
  });
  await check('FB4856', "reverse: orders 'EPSILON LLC' then 'Epsilon Llc' before the customer exists; customer 'Epsilon Llc' created later is stored 'EPSILON LLC' with both (one AR row, 200)", async (ok) => {
    ok((await mk('pe1', 'EPSILON LLC', { q: 1 })).s === 201, 'create pe1'); ok((await mk('pe2', 'Epsilon Llc', { q: 1 })).s === 201, 'create pe2');
    ok((await getO('pe2')).customerName === 'EPSILON LLC', 'pe2 stored ' + J((await getO('pe2')).customerName));
    const r = await req('POST', '/api/v1/customers', { id: 'c7', name: 'Epsilon Llc', email: '', phone: '' }, 'adm1'); ok(r.s === 201 && r.j && r.j.name === 'EPSILON LLC', 'customer ' + r.s + J(r.j && (r.j.name || r.j.error)));
    const rows = (await ar()).filter(x => String(x.customerName).toLowerCase() === 'epsilon llc'); ok(rows.length === 1 && rows[0].customerId === 'c7' && n2(rows[0].committed) === 200, 'AR rows ' + J(rows.map(x => [x.customerName, x.customerId, x.committed])));
    for (const oid of ['pe1', 'pe2']) await linked(ok, oid, 'c7', 'EPSILON LLC');
  });
}
if (on('G')) {
  const G0 = {}; // Alpha Trading AR row before og9 (FB4860), for the deltas of FB4861
  await check('FB4860', "payment of 50 on an order typed 'ALPHA TRADING' lands on Alpha Trading's wallet (plus an advance of 60)", async (ok) => {
    const w = await wallet('c1'); const a = arOf(await ar(), 'Alpha Trading'); G0.committed = n2(a.committed); G0.paid = n2(a.paid); G0.receivable = n2(a.receivable); G0.credit = stCredit(await stmt('c1'));
    ok((await mk('og9', 'ALPHA TRADING')).s === 201, 'create'); ok((await pay('og9', 50)).s === 200, 'pay');
    const adv = await req('POST', '/api/v1/customers/c1/advance-payment', { amount: 60, moneyAccount: 'ma_bank', date: '2026-12-11' }, 'fin1'); ok(adv.s === 200, 'advance ' + adv.s);
    ok(n2((await wallet('c1')) - w) === 110, 'wallet delta ' + n2((await wallet('c1')) - w) + ' (want 110)');
  });
  await check('FB4861', 'Alpha Trading AR row: paid +50, receivable +150 for that order; Finance Position PO:og9 balance 50 under c1', async (ok) => {
    const a = arOf(await ar(), 'Alpha Trading'); const d = [n2(a.committed - G0.committed), n2(a.paid - G0.paid), n2(a.receivable - G0.receivable)];
    ok(a.customerId === 'c1' && d[0] === 200 && d[1] === 50 && d[2] === 150, 'AR c1 deltas committed/paid/receivable ' + J(d) + ' (want [200,50,150]) id ' + J(a.customerId));
    const p = (await pos()).find(x => x.key === 'PO:og9'); ok(p && p.customerId === 'c1' && n2(p.balance) === 50, 'position ' + J(p && [p.customerId, p.balance]));
    await noStray(ok, ['ALPHA TRADING']);
  });
  await check('FB4862', 'statement of c1 shows the 50 received; (No Project) wallet of c1 holds the 50', async (ok) => {
    const st = await stmt('c1'); const o9 = st.filter(x => (x.orderId || x.ref) === 'og9' || String(x.description || '').includes('(REF-og9)')); // order row + its payment row
    ok(stCredit(o9) === 50 && n2(o9.reduce((t, x) => t + (Number(x.debit) || 0), 0)) === 200, 'statement og9 rows debit/credit ' + J(o9.map(x => [x.orderId || x.ref, x.debit, x.credit])).slice(0, 300) + ' (want debit 200, credit 50)');
    ok(n2(stCredit(st) - G0.credit) === 50, 'statement credit delta ' + n2(stCredit(st) - G0.credit) + ' (want 50, the payment)');
    ok((await pwOf('c1')) === 50, 'project wallet ' + (await pwOf('c1')));
  });
}
if (on('H')) {
  await check('FB4870', "contract typed 'ALPHA TRADING' is stored as 'Alpha Trading'; one typed 'acme' (twins) is kept as typed", async (ok) => {
    const r = await req('POST', '/api/v1/contracts', { id: 'k1', customerName: 'ALPHA TRADING', title: 'K1' }); ok(r.s === 201, 'create ' + r.s + J(r.j && r.j.error));
    ok(r.j && r.j.customerName === 'Alpha Trading', 'stored ' + J(r.j && r.j.customerName));
    const r2 = await req('POST', '/api/v1/contracts', { id: 'k2', customerName: 'acme', title: 'K2' }); ok(r2.s === 201 && r2.j && r2.j.customerName === 'acme', 'twin ' + r2.s + J(r2.j && r2.j.customerName));
  });
  await check('FB4871', "call-off on blanket ORD-AB1 (Alpha Trading) typed 'alpha TRADING' is linked to the blanket and stored as 'Alpha Trading'", async (ok) => {
    const r = await mk('oh1', 'alpha TRADING', { q: 5, p: 10, extra: { blanketContractId: 'ORD-AB1' } }); ok(r.s === 201, 'create ' + r.s + J(r.j && r.j.error));
    const o = await getO('oh1'); ok(o.isSettlingOrder === true && o.blanketContractId === 'ORD-AB1', 'link ' + J([o.isSettlingOrder, o.blanketContractId]));
    await linked(ok, 'oh1', 'c1', 'Alpha Trading');
  });
  await check('FB4872', 'payment of 30 on that call-off lands on Alpha Trading (wallet +30, AR paid +30, no stray AR row)', async (ok) => {
    const w = await wallet('c1'); const a0 = n2(arOf(await ar(), 'Alpha Trading').paid);
    ok((await pay('oh1', 30)).s === 200, 'pay'); ok(n2((await wallet('c1')) - w) === 30, 'wallet delta ' + n2((await wallet('c1')) - w));
    ok(n2(arOf(await ar(), 'Alpha Trading').paid) - a0 === 30, 'AR paid delta'); await noStray(ok, ['alpha TRADING']);
  });
}
process.exit(failed ? 1 : 0);
