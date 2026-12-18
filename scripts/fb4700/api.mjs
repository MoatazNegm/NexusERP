// FB4700 checks (API, made-up data of seed.mjs). Env: BASE (server), SECTION (A|B|C|D|E|all). Prints one 'PASS FBnnnn name' or
// 'FAIL FBnnnn name: detail' line per check and detail lines starting with '  '. Each check is judged alone (its own orders / rows).
const B = process.env.BASE; const SEC = process.env.SECTION || 'all';
const H = (u) => ({ 'content-type': 'application/json', ...(u ? { 'x-user': u } : {}) });
const req = async (m, p, b, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: H(u), ...(b === undefined ? {} : { body: JSON.stringify(b) }) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = (id, action, payload, u) => req('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, u);
const O = async (id) => (await req('GET', `/api/v1/orders/${id}`)).j;
const I = async (id) => { const r = await req('GET', '/api/v1/inventory'); const x = (r.j || []).find(i => i.id === id); return x ? [Number(x.quantityInStock), Number(x.quantityReserved) || 0] : null; };
const part = (o, id) => { for (const it of (o && o.items) || []) for (const c of it.components || []) if (c && c.id === id) return c; return null; };
const cust = async (name) => { const r = await req('GET', '/api/v1/customers'); const c = (r.j || []).find(x => x.name === name); return c ? Number((c.walletBalances || {})['(General Advance / Future Orders)']) || 0 : null; }; // the customer GENERAL wallet
const ledger = async () => ((await req('GET', '/api/v1/ledger')).j || []);
const sps = async () => { const r = await req('GET', '/api/v1/supplierPayments'); return Array.isArray(r.j) ? r.j : (r.j && r.j.payments) || []; };
const J = (x) => JSON.stringify(x);
let failed = 0;
const check = async (id, name, fn) => {
  const errs = [];
  const ok = (cond, msg) => { if (!cond) errs.push(msg); };
  try { await fn(ok); } catch (e) { errs.push('exception ' + (e && e.message)); }
  if (errs.length) { failed++; console.log(`FAIL ${id} ${name}: ${errs.slice(0, 4).join(' | ').slice(0, 600)}`); }
  else console.log(`PASS ${id} ${name}`);
};
const on = (s) => SEC === 'all' || SEC.split(',').includes(s);
const NONFACTORY = ['fin1', 'sales1', 'om1', 'wh1', 'inv1', 'shp1', 'crm1', 'gov1', 'pln1', 'proc1', 'src1', 'sup1'];
const LINE_DENIED = ['wh1', 'inv1', 'shp1', 'crm1', 'fac1', 'gov1', 'sup1'];

if (on('A')) {
  await check('FB4700', 'consume-factory-component refused for the 12 non-factory roles, stock unchanged', async (ok) => {
    for (const u of NONFACTORY) {
      const r = await act('oa1', 'consume-factory-component', { itemId: 'ia1', compId: 'fa1', qty: 2 }, u);
      ok(r.s === 403 && /factory role required/.test(String(r.j && r.j.error)) && /factory/.test(String(r.j && r.j.errorAr)), `${u}: ${r.s} ${J(r.j && [r.j.error, r.j.errorAr])}`);
    }
    ok(J(await I('inA')) === J([10, 4]), 'inA ' + J(await I('inA')));
    const p = part(await O('oa1'), 'fa1'); ok(!(Number(p.consumedQty) > 0), 'consumed ' + p.consumedQty);
  });
  await check('FB4701', 'factory, admin and management consume (200), stock moves exactly', async (ok) => {
    let r = await act('oa1', 'consume-factory-component', { itemId: 'ia1', compId: 'fa1', qty: 2 }, 'fac1'); ok(r.s === 200, 'fac1 ' + r.s + J(r.j && r.j.error));
    ok(J(await I('inA')) === J([8, 2]), 'after fac1 inA ' + J(await I('inA')));
    r = await act('oa1', 'consume-factory-component', { itemId: 'ia1', compId: 'fa1', qty: 1 }, 'adm1'); ok(r.s === 200, 'adm1 ' + r.s);
    r = await act('oa1', 'consume-factory-component', { itemId: 'ia1', compId: 'fa1', qty: 1 }, 'mgr1'); ok(r.s === 200, 'mgr1 ' + r.s);
    ok(J(await I('inA')) === J([6, 0]), 'end inA ' + J(await I('inA')));
    ok(Number(part(await O('oa1'), 'fa1').consumedQty) === 4, 'consumed ' + part(await O('oa1'), 'fa1').consumedQty);
  });
  await check('FB4702', 'start-production: non-factory roles refused, status stays; factory starts it', async (ok) => {
    for (const u of ['sales1', 'fin1', 'wh1', 'pln1']) { const r = await act('oa2', 'start-production', {}, u); ok(r.s === 403, `${u}: ${r.s}`); }
    ok((await O('oa2')).status === 'WAITING_FACTORY', 'status ' + (await O('oa2')).status);
    const r = await act('oa2', 'start-production', {}, 'fac1'); ok(r.s === 200, 'fac1 ' + r.s + J(r.j && r.j.error));
    ok((await O('oa2')).status === 'MANUFACTURING', 'after fac1 ' + (await O('oa2')).status);
  });
  await check('FB4703', 'register-manufacturing and finish-production: refused for crm / finance / inventory, allowed for factory', async (ok) => {
    for (const u of ['crm1', 'fin1', 'inv1']) { const r = await act('oa3', 'register-manufacturing', { itemId: 'ia3', qty: 1 }, u); ok(r.s === 403, `register ${u}: ${r.s}`); }
    ok(!(Number((await O('oa3')).items[0].manufacturedQty) > 0), 'manufactured moved');
    let r = await act('oa3', 'register-manufacturing', { itemId: 'ia3', qty: 1 }, 'fac1'); ok(r.s === 200, 'register fac1 ' + r.s + J(r.j && r.j.error));
    ok(Number((await O('oa3')).items[0].manufacturedQty) === 1, 'manufactured ' + (await O('oa3')).items[0].manufacturedQty);
    for (const u of ['wh1', 'shp1']) { r = await act('oa3', 'finish-production', {}, u); ok(r.s === 403, `finish ${u}: ${r.s}`); }
    ok((await O('oa3')).status === 'MANUFACTURING', 'status ' + (await O('oa3')).status);
    r = await act('oa3', 'finish-production', {}, 'fac1'); ok(r.s === 200, 'finish fac1 ' + r.s + J(r.j && r.j.error));
  });
  await check('FB4704', 'no-role user gets the ask-an-admin text; a sales + factory user may consume', async (ok) => {
    let r = await act('oa1', 'consume-factory-component', { itemId: 'ia1', compId: 'fa1', qty: 0 }, 'norole');
    ok(r.s === 403 && /no role assigned/.test(String(r.j && r.j.error)), 'norole ' + r.s + J(r.j && r.j.error));
    const before = await I('inA');
    r = await act('oa1', 'register-manufacturing', { itemId: 'ia1', qty: 1 }, 'salfac'); ok(r.s === 200, 'salfac register ' + r.s + J(r.j && r.j.error));
    ok(J(await I('inA')) === J(before), 'inA moved on register ' + J(await I('inA')));
  });
}

if (on('B')) {
  const B1 = async () => (await O('ob1')).items;
  await check('FB4710', 'order save with lines refused for warehouse, inventory, shipment, crm, factory, Gov.EInvoice, suppliers (FULFILLED order unchanged)', async (ok) => {
    const it = (await B1())[0];
    for (const u of LINE_DENIED) {
      const r = await req('PUT', '/api/v1/orders/ob1', { items: [{ ...it, quantity: 3, pricePerUnit: 1 }] }, u);
      ok(r.s === 403 && /may not change the lines or prices/.test(String(r.j && r.j.error)) && /إدارة الطلبات/.test(String(r.j && r.j.errorAr)), `${u}: ${r.s} ${J(r.j && [r.j.error, r.j.errorAr])}`);
    }
    const a = (await B1())[0]; ok(a.quantity === 2 && a.pricePerUnit === 100, 'line now ' + a.quantity + ' x ' + a.pricePerUnit);
  });
  await check('FB4711', 'order save with lines allowed for order management, sales, planning, procurement, sourcing, finance, admin, management (LOGGED order)', async (ok) => {
    let price = 50;
    for (const u of ['om1', 'sales1', 'pln1', 'proc1', 'src1', 'fin1', 'adm1', 'mgr1']) {
      price += 1; const it = (await O('ob2')).items[0];
      const r = await req('PUT', '/api/v1/orders/ob2', { items: [{ ...it, pricePerUnit: price }] }, u);
      ok(r.s === 200, `${u}: ${r.s} ${J(r.j && r.j.error)}`);
      ok((await O('ob2')).items[0].pricePerUnit === price, `${u}: price ${(await O('ob2')).items[0].pricePerUnit} not ${price}`);
    }
  });
  await check('FB4712', 'order lock unchanged: order management on the FULFILLED order gets the lock text, no line change', async (ok) => {
    const it = (await B1())[0];
    for (const u of ['om1', 'sales1']) {
      const r = await req('PUT', '/api/v1/orders/ob1', { items: [{ ...it, quantity: 3 }] }, u);
      ok(r.s === 403 && /This order is locked/.test(String(r.j && r.j.error)), `${u}: ${r.s} ${J(r.j && r.j.error)}`);
    }
    ok((await B1())[0].quantity === 2, 'qty ' + (await B1())[0].quantity);
  });
  await check('FB4713', 'line routes (add / change / delete a line) refused for warehouse, crm, factory; allowed for order management', async (ok) => {
    let r = await req('POST', '/api/v1/orders/ob2/items', { description: 'extra line', unit: 'pcs', quantity: 1, pricePerUnit: 10, taxPercent: 14, productionType: 'TRADING' }, 'wh1');
    ok(r.s === 403, 'add wh1 ' + r.s + J(r.j && r.j.error));
    r = await req('PUT', '/api/v1/orders/ob2/items/ib2', { pricePerUnit: 1 }, 'crm1'); ok(r.s === 403, 'edit crm1 ' + r.s + J(r.j && r.j.error));
    r = await req('DELETE', '/api/v1/orders/ob2/items/ib2', undefined, 'fac1'); ok(r.s === 403, 'delete fac1 ' + r.s + J(r.j && r.j.error));
    let o = await O('ob2'); ok(o.items.length === 1 && o.items[0].pricePerUnit !== 1, 'lines ' + o.items.length + ' price ' + o.items[0].pricePerUnit);
    r = await req('PUT', '/api/v1/orders/ob2/items/ib2', { pricePerUnit: 70 }, 'om1'); ok(r.s === 200, 'edit om1 ' + r.s + J(r.j && r.j.error));
    o = await O('ob2'); ok(o.items[0].pricePerUnit === 70, 'om1 price ' + o.items[0].pricePerUnit);
  });
  await check('FB4714', 'role mapped to Order Management in Settings may save lines; no-role refused; a save without lines is not role-gated', async (ok) => {
    const it = (await O('ob2')).items[0];
    let r = await req('PUT', '/api/v1/orders/ob2', { items: [{ ...it, pricePerUnit: 77 }] }, 'clerk1'); ok(r.s === 200, 'clerk1 ' + r.s + J(r.j && r.j.error));
    r = await req('PUT', '/api/v1/orders/ob2', { items: [{ ...it, pricePerUnit: 5 }] }, 'norole');
    ok(r.s === 403 && /no role assigned/.test(String(r.j && r.j.error)), 'norole ' + r.s + J(r.j && r.j.error));
    ok((await O('ob2')).items[0].pricePerUnit === 77, 'price ' + (await O('ob2')).items[0].pricePerUnit);
    r = await req('PUT', '/api/v1/orders/ob2', { notes: 'made-up note' }, 'wh1');
    ok(!/may not change the lines or prices/.test(String(r.j && r.j.error)), 'wh1 note save hit the line gate: ' + r.s);
  });
}

if (on('C')) {
  const close = (id) => act(id, 'close-blanket-order', {}, 'fin1');
  const transfers = async (po) => (await ledger()).filter(l => l.type === 'TRANSFER' && String(l.description || '').includes(po));
  const lastLog = (o) => String(((o.logs || []).slice(-1)[0] || {}).action || J((o.logs || []).slice(-1)[0] || ''));
  await check('FB4720', 'two lines 1 x 1.004 at 14%, AR 2.29 paid in full: close stores 2.29, no wallet money, no ledger row', async (ok) => {
    const r = await close('or1'); ok(r.s === 200, 'close ' + r.s + J(r.j && r.j.error));
    const o = await O('or1'); ok(Number(o.closedDeliveredGross) === 2.29, 'closedDeliveredGross ' + o.closedDeliveredGross);
    ok(await cust('Cust R1') === 0, 'wallet ' + await cust('Cust R1')); ok((await transfers('ORD-R1')).length === 0, 'TRANSFER rows ' + (await transfers('ORD-R1')).length);
    ok(!/overpayment|underpayment/.test(lastLog(o)), 'log ' + lastLog(o).slice(0, 160));
  });
  await check('FB4721', 'call-off 5 x 2.449 at 14%, AR 13.96 paid in full: close stores 13.96 with no underpayment', async (ok) => {
    const r = await close('or2'); ok(r.s === 200, 'close ' + r.s + J(r.j && r.j.error));
    const o = await O('or2'); ok(Number(o.closedDeliveredGross) === 13.96, 'closedDeliveredGross ' + o.closedDeliveredGross);
    ok(!/overpayment|underpayment/.test(lastLog(o)), 'log ' + lastLog(o).slice(0, 160)); ok(await cust('Cust R2') === 0, 'wallet ' + await cust('Cust R2'));
  });
  await check('FB4722', 'two call-offs 1 x 1.004 each (AR 1.14 each) paid 1.14 each: close stores 2.28, nothing to the wallet', async (ok) => {
    const r = await close('or3'); ok(r.s === 200, 'close ' + r.s + J(r.j && r.j.error));
    const o = await O('or3'); ok(Number(o.closedDeliveredGross) === 2.28, 'closedDeliveredGross ' + o.closedDeliveredGross);
    ok(await cust('Cust R3') === 0, 'wallet ' + await cust('Cust R3')); ok((await transfers('ORD-R3')).length === 0, 'TRANSFER rows');
  });
  await check('FB4723', 'real overpayment kept: AR 2.29 paid 3.00 -> 0.71 to the customer general wallet with one TRANSFER row of 0.71', async (ok) => {
    const r = await close('or4'); ok(r.s === 200, 'close ' + r.s + J(r.j && r.j.error));
    const o = await O('or4'); ok(Number(o.closedDeliveredGross) === 2.29, 'closedDeliveredGross ' + o.closedDeliveredGross);
    ok(await cust('Cust R4') === 0.71, 'wallet ' + await cust('Cust R4'));
    const t = await transfers('ORD-R4'); ok(t.length === 1 && Number(t[0].amount) === 0.71, 'TRANSFER ' + J(t.map(x => x.amount)));
  });
  await check('FB4724', 'USD call-off at rate 50 (AR 2.29 USD) paid 2.29 USD: close stores 2.29, no L.E. to the wallet; underpaid call-off (2.00 of 2.29) leaves the wallet alone', async (ok) => {
    let r = await close('or5'); ok(r.s === 200, 'close USD ' + r.s + J(r.j && r.j.error));
    let o = await O('or5'); ok(Number(o.closedDeliveredGross) === 2.29, 'USD closedDeliveredGross ' + o.closedDeliveredGross);
    ok(await cust('Cust R5') === 0, 'USD wallet ' + await cust('Cust R5')); ok((await transfers('ORD-R5')).length === 0, 'USD TRANSFER rows');
    r = await close('or6'); ok(r.s === 200, 'close under ' + r.s + J(r.j && r.j.error));
    o = await O('or6'); ok(Number(o.closedDeliveredGross) === 2.29, 'under closedDeliveredGross ' + o.closedDeliveredGross);
    ok(/underpayment 0\.29/.test(lastLog(o)), 'under log ' + lastLog(o).slice(0, 160)); ok(await cust('Cust R6') === 0, 'under wallet ' + await cust('Cust R6'));
  });
}

if (on('D')) {
  const release = async (n, ok) => {
    let r = await act('od' + n, 'consume-factory-component', { itemId: 'iD' + n, compId: 'd' + n, qty: 2 }, 'fac1'); ok(r.s === 200, `D${n} consume ${r.s} ${J(r.j && r.j.error)}`);
    r = await act('od' + n, 'register-manufacturing', { itemId: 'iD' + n, qty: 2, confirmRelease: true }, 'fac1'); ok(r.s === 200, `D${n} register ${r.s} ${J(r.j && r.j.error)}`);
    const p = part(await O('od' + n), 'd' + n); ok(p.quantity === 2 && Number(p.poReleasedQty) === 2, `D${n} after release q ${p.quantity} rel ${p.poReleasedQty}`);
    ok(J(await I('inD' + n)) === J([2, 0]), `D${n} after release stock ${J(await I('inD' + n))}`);
  };
  const raise = async (n, q, u = 'adm1') => { const o = await O('od' + n); const it = o.items[0]; return req('PUT', `/api/v1/orders/od${n}/items/${it.id}`, { components: it.components.map(c => c.id === 'd' + n ? { ...c, quantity: q } : c) }, u); };
  const st = async (n) => { const p = part(await O('od' + n), 'd' + n); return { q: p.quantity, rel: Number(p.poReleasedQty) || 0, inv: await I('inD' + n) }; };
  await check('FB4730', 'released PO lot (2 used, 2 released) raised back to 4 by the line edit: the 2 units leave free stock (2 on hand / 2 reserved)', async (ok) => {
    await release(1, ok);
    const r = await raise(1, 4); ok(r.s === 200, 'raise ' + r.s + J(r.j && r.j.error));
    const s = await st(1); ok(s.q === 4 && s.rel === 0, 'part ' + J(s)); ok(J(s.inv) === J([2, 2]), 'stock ' + J(s.inv));
  });
  await check('FB4731', 'raise by one through the order save: 1 unit reserved again, 1 stays released', async (ok) => {
    await release(2, ok);
    const o = await O('od2'); const items = o.items.map(it => ({ ...it, components: it.components.map(c => c.id === 'd2' ? { ...c, quantity: 3 } : c) }));
    const r = await req('PUT', '/api/v1/orders/od2', { items }, 'adm1'); ok(r.s === 200, 'save ' + r.s + J(r.j && r.j.error));
    const s = await st(2); ok(s.q === 3 && s.rel === 1, 'part ' + J(s)); ok(J(s.inv) === J([2, 1]), 'stock ' + J(s.inv));
  });
  await check('FB4732', 'raise to 4 then lower to 3 then 2: reservations follow (2, 1, 0), released units back (0, 1, 2)', async (ok) => {
    await release(3, ok);
    let r = await raise(3, 4); ok(r.s === 200, 'raise ' + r.s + J(r.j && r.j.error)); let s = await st(3); ok(s.rel === 0 && J(s.inv) === J([2, 2]), 'at 4 ' + J(s));
    r = await raise(3, 3); ok(r.s === 200, 'lower 3 ' + r.s + J(r.j && r.j.error)); s = await st(3); ok(s.rel === 1 && J(s.inv) === J([2, 1]), 'at 3 ' + J(s));
    r = await raise(3, 2); ok(r.s === 200, 'lower 2 ' + r.s + J(r.j && r.j.error)); s = await st(3); ok(s.rel === 2 && J(s.inv) === J([2, 0]), 'at 2 ' + J(s));
  });
  await check('FB4733', 'released units no longer all free (stock counted down to 1): raise to 4 refused, nothing changed; raise to 3 takes the 1 free unit', async (ok) => {
    await release(4, ok);
    let r = await req('PUT', '/api/v1/inventory/inD4', { quantityInStock: 1 }, 'adm1'); ok(r.s === 200, 'stock count ' + r.s + J(r.j && r.j.error));
    r = await raise(4, 4); ok(r.s === 400 && /no longer all free/.test(String(r.j && r.j.error)), 'raise 4 ' + r.s + J(r.j && r.j.error));
    let s = await st(4); ok(s.q === 2 && s.rel === 2 && J(s.inv) === J([1, 0]), 'after refusal ' + J(s));
    r = await raise(4, 3); ok(r.s === 200, 'raise 3 ' + r.s + J(r.j && r.j.error)); s = await st(4); ok(s.q === 3 && s.rel === 1 && J(s.inv) === J([1, 1]), 'after raise 3 ' + J(s));
  });
  await check('FB4734', 'neighbours: Alpha Parts AP of the PO lot stays 1,140 through release and raise; a raise above the PO lot is still refused (stock 2 / 2 kept)', async (ok) => {
    const ap = async () => Number((await req('GET', '/api/v1/ap?supplierId=supa')).j?.byOrderSupplier?.filter(x => String(x.orderNumber || x.poNumber || x.orderId || '').includes('D5') || x.orderId === 'od5').reduce((t, x) => t + Number(x.amount ?? x.total ?? x.payable ?? 0), 0));
    const a0 = await ap(); await release(5, ok); const a1 = await ap();
    let r = await raise(5, 4); ok(r.s === 200, 'raise ' + r.s + J(r.j && r.j.error)); const a2 = await ap();
    ok(a0 === 1140 && a1 === 1140 && a2 === 1140, `AP ${a0} / ${a1} / ${a2}`);
    ok(J(await I('inD5')) === J([2, 2]), 'inD5 ' + J(await I('inD5')));
    r = await raise(5, 5); ok(r.s === 400 && /above that PO/.test(String(r.j && r.j.error)), 'raise above the lot ' + r.s + J(r.j && r.j.error));
    const s5 = await st(5); ok(s5.q === 4 && s5.rel === 0 && J(s5.inv) === J([2, 2]), 'after refused raise ' + J(s5));
    ok(Number((await ap())) === 1140, 'AP after refused raise ' + (await ap()));
  });
}

if (on('E')) {
  const del = (id, u = 'adm1') => act(id, 'hard-delete-order', {}, u);
  const exists = async (id) => (await req('GET', '/api/v1/orders')).j.some(o => o.id === id);
  const sp = async (id) => (await sps()).find(p => p.id === id);
  await check('FB4740', 'admin hard delete of an order whose delivered PO is paid (228) is refused; order, payment and stock unchanged', async (ok) => {
    const r = await del('oe1'); ok(r.s === 400 && /cannot be hard deleted while supplier payments/.test(String(r.j && r.j.error)) && /PO-E1-1: 228\.00/.test(String(r.j && r.j.error)), 'delete ' + r.s + J(r.j && r.j.error));
    ok(r.j && typeof r.j.errorAr === 'string' && r.j.errorAr.length > 10, 'no Arabic text');
    ok(await exists('oe1'), 'order gone'); const p = await sp('sp_e1'); ok(p && Number(p.amount) === 228 && p.allocations.length === 1, 'payment ' + J(p && p.amount));
    ok(J(await I('inE1')) === J([2, 2]), 'stock ' + J(await I('inE1')));
  });
  // changed in the NC6 batch (ERP-HARDDEL-UNPAID-DELIVERED, ruling 2026-12-17 (5)): before, 200 and the order was deleted
  await check('FB4741', 'same order shape with no supplier payment (delivered, unpaid): the admin hard delete is refused, nothing changed', async (ok) => {
    const r = await del('oe2'); ok(r.s === 400 && /not paid yet \(PO-E2-1\)/.test(String(r.j && r.j.error)) && Boolean(r.j && r.j.errorAr), 'delete ' + r.s + J(r.j && r.j.error));
    ok(await exists('oe2'), 'order gone'); ok(J(await I('inE2')) === J([2, 2]), 'stock ' + J(await I('inE2')));
  });
  await check('FB4742', 'cancelled order with a paid kept delivered PO (114): hard delete refused, payment kept', async (ok) => {
    const r = await del('oe3'); ok(r.s === 400 && /PO-E3-1: 114\.00/.test(String(r.j && r.j.error)), 'delete ' + r.s + J(r.j && r.j.error));
    ok(await exists('oe3'), 'order gone'); const p = await sp('sp_e3'); ok(p && Number(p.amount) === 114, 'payment ' + J(p && p.amount));
  });
  await check('FB4743', 'payment shared by two orders (50 + 64): delete of either refused, the payment keeps 114 and both allocations', async (ok) => {
    let r = await del('oe4'); ok(r.s === 400 && /PO-E4-1: 50\.00/.test(String(r.j && r.j.error)), 'delete E4 ' + r.s + J(r.j && r.j.error));
    r = await del('oe5'); ok(r.s === 400 && /PO-E5-1: 64\.00/.test(String(r.j && r.j.error)), 'delete E5 ' + r.s + J(r.j && r.j.error));
    const p = await sp('sp_e45'); ok(p && Number(p.amount) === 114 && p.allocations.length === 2, 'payment ' + J(p && [p.amount, p.allocations.length]));
  });
  await check('FB4744', 'non-admin roles (management, finance, order management) still get the admin-only refusal first; nothing changed', async (ok) => {
    for (const u of ['mgr1', 'fin1', 'om1']) { const r = await del('oe1', u); ok(r.s === 403 && /only an admin/i.test(String(r.j && r.j.error)), `${u}: ${r.s} ${J(r.j && r.j.error)}`); }
    ok(await exists('oe1'), 'order gone'); ok(Number((await sp('sp_e1'))?.amount) === 228, 'payment changed');
  });
}
process.exit(failed ? 1 : 0);
