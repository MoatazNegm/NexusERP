// FB4750 checks (API, made-up data of seed.mjs). Env: BASE (server), SECTION (A|B|all). Prints one 'PASS FBnnnn name' or
// 'FAIL FBnnnn name: detail' line per check and detail lines starting with '  '. Each check uses its own orders / payments.
const B = process.env.BASE; const SEC = process.env.SECTION || 'all';
const H = (u) => ({ 'content-type': 'application/json', ...(u ? { 'x-user': u } : {}) });
const req = async (m, p, b, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: H(u), ...(b === undefined ? {} : { body: JSON.stringify(b) }) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u) => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const sps = async () => { const r = await req('GET', '/api/v1/supplierPayments', undefined, 'fin1'); return Array.isArray(r.j) ? r.j : (r.j && r.j.payments) || []; };
const orders = async () => ((await req('GET', '/api/v1/orders')).j || []);
const exists = async (id) => (await orders()).some(o => o.id === id);
const sp = async (id) => (await sps()).find(p => p.id === id);
const J = (x) => JSON.stringify(x);
const n2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const spShape = (p) => p ? [n2(p.amount), n2(p.unallocatedAdvance), (p.allocations || []).map(a => `${a.componentId}:${n2(a.amount)}`).join(',')] : null;
let failed = 0;
const check = async (id, name, fn) => {
  const errs = [];
  const ok = (cond, msg) => { if (!cond) errs.push(msg); };
  try { await fn(ok); } catch (e) { errs.push('exception ' + (e && e.message)); }
  if (errs.length) { failed++; console.log(`FAIL ${id} ${name}: ${errs.slice(0, 4).join(' | ').slice(0, 600)}`); }
  else console.log(`PASS ${id} ${name}`);
};
const on = (s) => SEC === 'all' || SEC.split(',').includes(s);
const apSupa = async () => { const r = await req('GET', '/api/v1/ap?supplierId=supa', undefined, 'fin1'); return r.j || {}; };
const apRowsOf = (ap, po) => (ap.byOrderSupplier || []).filter(r => r && (r.orderNumber === po || r.internalOrderNumber === po || r.orderId === po));

if (on('A')) {
  const del = (id, u = 'adm1') => act(id, 'hard-delete-order', {}, u);
  await check('FB4750', 'hard delete of an order whose PO is paid (228) but not delivered: 200, order gone, the 228 stays as supplier general wallet money', async (ok) => {
    const r = await del('oh1'); ok(r.s === 200, 'delete ' + r.s + J(r.j && r.j.error));
    ok(!(await exists('oh1')), 'order still there');
    const p = await sp('sp_h1'); ok(J(spShape(p)) === J([228, 228, '']), 'payment ' + J(spShape(p)));
    const mv = ((p && p.allocationMoves) || []).filter(m => m.kind === 'RELEASE' && n2(m.du) === 228 && m.orderId === 'oh1');
    ok(mv.length === 1, 'release move ' + J((p && p.allocationMoves) || []));
  });
  await check('FB4751', 'after that delete the AP has no row for ORD-H1 and the supplier ledger still shows the 228 payment', async (ok) => {
    const ap = await apSupa(); ok(apRowsOf(ap, 'ORD-H1').length === 0, 'AP rows ' + J(apRowsOf(ap, 'ORD-H1')).slice(0, 200));
    const r = await req('GET', '/api/v1/supplier-ledger/supa', undefined, 'fin1');
    const txt = J(r.j || {}); ok(r.s === 200 && txt.includes('sp_h1'), 'ledger ' + r.s + ' has sp_h1: ' + txt.includes('sp_h1'));
  });
  await check('FB4752', 'one payment for two orders (114 + 114): delete of ORD-H2 keeps 228, 114 on ORD-H3, 114 to the supplier general wallet', async (ok) => {
    const r = await del('oh2'); ok(r.s === 200, 'delete ' + r.s + J(r.j && r.j.error));
    const p = await sp('sp_h23'); ok(J(spShape(p)) === J([228, 114, 'h3:114']), 'payment ' + J(spShape(p)));
    ok(await exists('oh3'), 'ORD-H3 gone');
  });
  await check('FB4753', 'payment that already holds 50 in the supplier general wallet: delete of ORD-H4 makes it 164, amount 164 unchanged', async (ok) => {
    const r = await del('oh4'); ok(r.s === 200, 'delete ' + r.s + J(r.j && r.j.error));
    const p = await sp('sp_h4'); ok(J(spShape(p)) === J([164, 164, '']), 'payment ' + J(spShape(p)));
  });
  await check('FB4754', 'order with one delivered paid PO and one undelivered paid PO: delete refused (N3, names PO-H5A-1: 114.00), nothing changed', async (ok) => {
    const r = await del('oh5'); const e = String(r.j && r.j.error);
    ok(r.s === 400 && /PO-H5A-1: 114\.00/.test(e) && /Cancel the order instead/.test(e), 'delete ' + r.s + ' ' + e.slice(0, 200));
    ok(await exists('oh5'), 'order gone');
    const p = await sp('sp_h5'); ok(J(spShape(p)) === J([228, 0, 'h5a:114,h5b:114']), 'payment ' + J(spShape(p)));
  });
  await check('FB4755', 'already cancelled order with a paid kept delivered PO: refused, text says already cancelled (not "Cancel the order instead"), Arabic too', async (ok) => {
    const r = await del('oh6'); const e = String(r.j && r.j.error), a = String(r.j && r.j.errorAr);
    ok(r.s === 400 && /PO-H6-1: 114\.00/.test(e) && /already cancelled/.test(e) && !/Cancel the order instead/.test(e), 'delete ' + r.s + ' ' + e.slice(0, 220));
    ok(/ملغى بالفعل/.test(a) && !/قم بإلغاء الطلب بدلاً من ذلك/.test(a), 'Arabic ' + a.slice(0, 160));
    ok(await exists('oh6'), 'order gone'); const p = await sp('sp_h6'); ok(J(spShape(p)) === J([114, 0, 'h6:114']), 'payment ' + J(spShape(p)));
  });
  await check('FB4756', 'unpaid undelivered order: admin delete works, no payment made or changed; finance still gets the admin-only refusal', async (ok) => {
    const before = J((await sps()).map(spShape));
    let r = await del('oh7', 'fin1'); ok(r.s === 403 && /only an admin/i.test(String(r.j && r.j.error)), 'fin1 ' + r.s);
    r = await del('oh7'); ok(r.s === 200, 'delete ' + r.s + J(r.j && r.j.error));
    ok(!(await exists('oh7')), 'order still there'); ok(J((await sps()).map(spShape)) === before, 'payments changed');
  });
  await check('FB4757', 'cancel and hard delete of the same shape end the same: 228 in the supplier general wallet on both payments', async (ok) => {
    let r = await act('oh8', 'reject-order', { reason: 'made-up cancel' }, 'adm1'); ok(r.s === 200, 'cancel ' + r.s + J(r.j && r.j.error));
    r = await del('oh9'); ok(r.s === 200, 'delete ' + r.s + J(r.j && r.j.error));
    const a = await sp('sp_h8'), b = await sp('sp_h9');
    ok(J(spShape(a)) === J([228, 228, '']) && J(spShape(b)) === J([228, 228, '']), 'cancel ' + J(spShape(a)) + ' delete ' + J(spShape(b)));
  });
}

if (on('B')) {
  const body = (ref, o = {}) => ({ customerName: 'Bravo Co', customerReferenceNumber: ref, orderDate: '2026-12-10T09:00:00.000Z', items: [{ id: 'pl-' + ref, orderNumber: '1', description: 'made-up line', quantity: 3, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: 'TRADING', components: [] }], ...o });
  const create = (u, ref, o) => req('POST', '/api/v1/orders', body(ref, o), u);
  const DENIED = ['wh1', 'crm1', 'shp1', 'fac1', 'gov1', 'sup1', 'inv1'];
  const ALLOWED = ['om1', 'sales1', 'pln1', 'proc1', 'src1', 'fin1', 'adm1', 'mgr1'];
  const arBravo = async () => { const r = await req('GET', '/api/v1/ar?customerName=Bravo%20Co', undefined, 'fin1'); return J((r.j && (r.j.byOrder || [])).map(x => [x.orderId || x.orderNumber, x.outstanding ?? x.balance ?? x.amount])); };
  await check('FB4760', 'warehouse, crm, shipment, factory, Gov.EInvoice, suppliers, inventory: order create refused 403 with English and Arabic text, nothing created', async (ok) => {
    const n0 = (await orders()).length;
    for (const u of DENIED) {
      const r = await create(u, 'REF-DN-' + u); const e = String(r.j && r.j.error), a = String(r.j && r.j.errorAr);
      ok(r.s === 403 && /may not create orders/.test(e) && /بإنشاء الطلبات/.test(a), `${u}: ${r.s} ${e.slice(0, 120)}`);
    }
    ok((await orders()).length === n0, 'orders ' + n0 + ' -> ' + (await orders()).length);
  });
  await check('FB4761', 'a user with no role is refused (403, no-role text), nothing created', async (ok) => {
    const n0 = (await orders()).length;
    const r = await create('norole', 'REF-NR-1'); ok(r.s === 403 && /has no role assigned/.test(String(r.j && r.j.error)), 'norole ' + r.s + ' ' + String(J(r.j && r.j.error)).slice(0, 160));
    ok((await orders()).length === n0, 'orders changed');
  });
  await check('FB4762', 'order management, sales, planning, procurement, sourcing, finance, admin, management create a LOGGED order (201)', async (ok) => {
    for (const u of ALLOWED) {
      const r = await create(u, 'REF-OK-' + u); ok(r.s === 201 && r.j && r.j.status === 'LOGGED', `${u}: ${r.s} ${J(r.j && (r.j.error || r.j.status))}`);
    }
  });
  await check('FB4763', 'a role mapped to Order Management in Settings (clerk) and a sales + factory user create orders (201)', async (ok) => {
    for (const u of ['clerk1', 'salfac']) { const r = await create(u, 'REF-OK-' + u); ok(r.s === 201 && r.j && r.j.status === 'LOGGED', `${u}: ${r.s} ${J(r.j && (r.j.error || r.j.status))}`); }
  });
  await check('FB4764', 'a refused create leaves the receivables (AR) of the customer unchanged; an allowed one adds its order', async (ok) => {
    const a0 = await arBravo();
    const r = await create('wh1', 'REF-AR-wh1'); ok(r.s === 403, 'wh1 ' + r.s);
    ok(await arBravo() === a0, 'AR changed after refused create');
    const r2 = await create('om1', 'REF-AR-om1'); ok(r2.s === 201, 'om1 ' + r2.s);
    const a2 = await arBravo(); ok(a2 !== a0 && a2.includes(String(r2.j && r2.j.id)), 'AR after allowed create ' + a2.slice(0, 200));
  });
  await check('FB4765', 'blanket call-off create: order management creates it (201, linked to ORD-BR1), warehouse is refused', async (ok) => {
    let r = await create('wh1', 'REF-CO-wh1', { blanketContractId: 'ORD-BR1' }); ok(r.s === 403 && /may not create orders/.test(String(r.j && r.j.error)), 'wh1 ' + r.s);
    r = await create('om1', 'REF-CO-om1', { blanketContractId: 'ORD-BR1' }); ok(r.s === 201 && r.j && r.j.blanketContractId === 'ORD-BR1', 'om1 ' + r.s + ' ' + J(r.j && (r.j.error || r.j.blanketContractId)));
  });
  await check('FB4766', 'stock order create (Internal Stock): procurement creates it (201), inventory is refused', async (ok) => {
    const st = (u) => req('POST', '/api/v1/orders', { ...body('STOCK-' + u), customerName: 'Internal Stock' }, u);
    let r = await st('inv1'); ok(r.s === 403 && /may not create orders/.test(String(r.j && r.j.error)), 'inv1 ' + r.s);
    r = await st('proc1'); ok(r.s === 201, 'proc1 ' + r.s + ' ' + J(r.j && r.j.error));
  });
  await check('FB4767', 'the order lock still answers order management for a create in a locked status; warehouse gets the role text', async (ok) => {
    let r = await create('om1', 'REF-LK-om1', { status: 'MANUFACTURING' }); ok(r.s === 403 && /locked/.test(String(r.j && r.j.error)), 'om1 ' + r.s + ' ' + J(r.j && r.j.error));
    r = await create('wh1', 'REF-LK-wh1', { status: 'MANUFACTURING' }); ok(r.s === 403 && /may not create orders/.test(String(r.j && r.j.error)), 'wh1 ' + r.s + ' ' + J(r.j && r.j.error));
  });
}
process.exit(failed ? 1 : 0);
