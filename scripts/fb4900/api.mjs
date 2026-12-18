// FB4900 checks (R49 ERP-DELIVERY-OVERRIDE; API, made-up data of seed.mjs). Env: BASE (server), SECTION (A..H|all). Prints one
// 'PASS FBnnnn name' or 'FAIL FBnnnn name: detail' line per check. Every check works on its own orders of the seed.
const B = process.env.BASE; const SEC = process.env.SECTION || 'all';
const req = async (m, p, b, u = 'adm1') => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-user': u }, ...(b === undefined ? {} : { body: JSON.stringify(b) }) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = null; } return { s: r.status, j, t, h: r.headers }; };
const J = (x) => String(JSON.stringify(x));
const n2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
let seq = 0; const rid = () => `fb4900-${Date.now()}-${++seq}`;
const act = (oid, action, payload, u = 'inv1') => req('POST', `/api/v1/orders/${oid}/dispatch-action`, { action, payload }, u);
const getO = async (oid) => { const r = await req('GET', `/api/v1/orders/${oid}`); return (r.j && r.j.data) || r.j || {}; };
const item = async (oid) => ((await getO(oid)).items || [])[0] || {};
const rcv = (k, qty, u = 'inv1') => act('o' + k, 'receive-component', { itemId: 'i' + k, compId: 'p' + k, qty }, u);
const kd = (k, qty, u = 'inv1', r = rid()) => act('o' + k, 'keeper-deliver', { items: [{ itemId: 'i' + k, qty }], requestId: r }, u);
const krd = (k, qty, u = 'inv1', r = rid()) => act('o' + k, 'keeper-receive-deliver', { itemId: 'i' + k, compId: 'p' + k, qty, requestId: r }, u);
const appr = (k, qty, u = 'fin1') => act('o' + k, 'approve-dispatch-receipt', { items: [{ itemId: 'i' + k, qty }] }, u);
const rel = (k, qty, u = 'inv1') => act('o' + k, 'release-delivery', { items: [{ itemId: 'i' + k, qty }] }, u);
const ship = (k, qty, u = 'inv1') => act('o' + k, 'ship-items', { items: [{ itemId: 'i' + k, qty }] }, u);
// NC7 (ERP-NC7-1): confirm-delivery files only the upload-route shape uploads/pod/pod-<time>-<n>.<ext>; one made-up number per order key
const podOf = (k) => 'uploads/pod/pod-1700000000000-' + [...String(k)].map(c => c.charCodeAt(0)).join('') + '.pdf';
const conf = (k, qty, pod = podOf(k), u = 'inv1') => act('o' + k, 'confirm-delivery', { items: [{ itemId: 'i' + k, qty }], ...(pod ? { podFilePath: pod } : {}) }, u);
const normal = async (ok, k, qty) => { for (const [n, r] of [['approve', await appr(k, qty)], ['release', await rel(k, qty)], ['ship', await ship(k, qty)], ['confirm', await conf(k, qty)]]) ok(r.s === 200, `normal ${n} ${k} ${r.s} ${J(r.j && r.j.error)}`); };
const invRows = async () => { const r = await req('GET', '/api/v1/inventory'); return (r.j && (r.j.data || r.j)) || []; };
const stock = async (pid) => { const row = (await invRows()).find(x => x.sku === 'CMP-' + pid); return row ? [n2(row.quantityInStock), n2(row.quantityReserved)] : [0, 0]; };
const snap = async (oid) => { const o = await getO(oid); return J({ items: o.items, status: o.status, deliveries: o.deliveries || [], logs: (o.logs || []).length, req: o.keeperDeliveryRequests || [] }); };
const unchanged = async (ok, oid, before, what) => ok((await snap(oid)) === before, `${what}: order ${oid} changed`);
const lineOf = (it) => [it.hubReceivedQty || 0, it.approvedForDispatchQty || 0, it.dispatchedQty || 0, it.shippedQty || 0, it.deliveredQty || 0];
const lastDel = (o) => (o.deliveries || [])[(o.deliveries || []).length - 1] || {};
const r49Logs = (o) => (o.logs || []).filter(l => String(l.message || '').startsWith('Delivered under inventory-keeper delegation (finance approval waived)'));
const settingsRow = async () => { const r = await req('GET', '/api/v1/settings'); const l = (r.j && (r.j.data || r.j)) || []; return Array.isArray(l) ? l[0] || {} : l; };
const setSwitch = async (on, u = 'adm1') => { const s = await settingsRow(); const { emailConfig, openaiConfig, aiProvider, ledgerAccounts, ...rest } = s; return req('PUT', '/api/v1/settings/' + (s.id || 'system_settings'), { ...rest, inventoryDeliveryOverrideEnabled: on }, u); };
const pos = async () => ((await req('GET', '/api/v1/finance/position', undefined, 'fin1')).j || {}).accounts || [];
const accst = async () => ((await req('GET', '/api/v1/finance/account-status?from=2026-01-01&to=2027-12-31', undefined, 'fin1')).j || {}).accounts || [];
const nums = (o) => { const r = {}; Object.keys(o || {}).sort().forEach(k => { if (typeof o[k] === 'number') r[k] = n2(o[k]); }); return r; };
const note = (oid, did, u = 'inv1') => req('GET', `/api/v1/orders/${oid}/delivery-note/${encodeURIComponent(did)}`, undefined, u);
const R49 = 'Delivered under inventory-keeper delegation (finance approval waived)';
const R49AR = 'تم التسليم بتفويض أمين المخزن (تم التنازل عن اعتماد المالية)';
let failed = 0;
const check = async (id, name, fn) => {
  const errs = [];
  const ok = (cond, msg) => { if (!cond) errs.push(msg); };
  try { await fn(ok); } catch (e) { errs.push('exception ' + (e && e.message)); }
  if (errs.length) { failed++; console.log(`FAIL ${id} ${name}: ${errs.slice(0, 4).join(' | ').slice(0, 700)}`); }
  else console.log(`PASS ${id} ${name}`);
};
const on = (s) => SEC === 'all' || SEC.split(',').includes(s);

if (on('A')) {
  await check('FB4900', 'A1 keeper delivers 4 of 10 at the hub (no finance approval): delivered 4, approved 4 of which 4 delegated, stock row 10 -> 6, one delegated delivery record without a signed note', async (ok) => {
    ok((await rcv('a1', 10)).s === 200, 'receive');
    ok(n2((await stock('pa1'))[0]) === 10, 'stock after receipt ' + J(await stock('pa1')));
    const r = await kd('a1', 4); ok(r.s === 200, 'keeper-deliver ' + r.s + ' ' + J(r.j && r.j.error));
    const o = await getO('oa1'); const it = o.items[0];
    ok(J(lineOf(it)) === J([10, 4, 4, 4, 4]), 'line hub/approved/dispatched/shipped/delivered ' + J(lineOf(it)));
    ok(it.delegatedDispatchQty === 4, 'delegated ' + it.delegatedDispatchQty);
    ok(J(await stock('pa1')) === J([6, 6]) || (await stock('pa1'))[0] === 6, 'stock ' + J(await stock('pa1')));
    const d = lastDel(o); ok((o.deliveries || []).length === 1 && d.delegated === true && d.keeper === 'inv1' && d.mode === 'from-stock' && !d.podFilePath, 'record ' + J(d));
    ok(J(d.items) === J([{ itemId: 'ia1', qty: 4 }]), 'record lines ' + J(d.items));
    ok(o.status !== 'DELIVERED', 'partial must not be DELIVERED: ' + o.status);
  });
  await check('FB4901', 'A2 second press with a new request delivers the other 6: delivered 10, delegated 10, stock 0, status DELIVERED (not paid)', async (ok) => {
    const r = await kd('a1', 6); ok(r.s === 200, 'keeper-deliver ' + r.s + ' ' + J(r.j && r.j.error));
    const o = await getO('oa1'); const it = o.items[0];
    ok(J(lineOf(it)) === J([10, 10, 10, 10, 10]) && it.delegatedDispatchQty === 10, 'line ' + J(lineOf(it)) + ' delegated ' + it.delegatedDispatchQty);
    ok((await stock('pa1'))[0] === 0, 'stock ' + J(await stock('pa1')));
    ok(o.status === 'DELIVERED', 'status ' + o.status); ok((o.deliveries || []).length === 2, 'records ' + (o.deliveries || []).length);
  });
  await check('FB4902', 'A3 finance approved 3, keeper delivers 5: approved 5 of which 2 delegated (finance approval used first), log names the 2', async (ok) => {
    ok((await rcv('a2', 10)).s === 200, 'receive'); ok((await appr('a2', 3)).s === 200, 'finance approve 3');
    const r = await kd('a2', 5); ok(r.s === 200, 'keeper-deliver ' + r.s + ' ' + J(r.j && r.j.error));
    const o = await getO('oa2'); const it = o.items[0];
    ok(J(lineOf(it)) === J([10, 5, 5, 5, 5]) && it.delegatedDispatchQty === 2, 'line ' + J(lineOf(it)) + ' delegated ' + it.delegatedDispatchQty);
    const l = r49Logs(o); ok(l.length === 1 && /5 pcs of widget a2 \(2 approved under the delegation\)/.test(l[0].message) && /finance approval delegated for 2 unit/.test(l[0].message), 'log ' + J(l.map(x => x.message)));
  });
  await check('FB4903', 'A4 an admin may use it too (adm1 delivers 5 of 5 received)', async (ok) => {
    ok((await rcv('a3', 5)).s === 200, 'receive');
    const r = await kd('a3', 5, 'adm1'); ok(r.s === 200, 'admin keeper-deliver ' + r.s + ' ' + J(r.j && r.j.error));
    const it = await item('oa3'); ok(it.deliveredQty === 5, 'delivered ' + it.deliveredQty);
  });
}
if (on('B')) {
  await check('FB4910', 'B1 more than in stock for the order (6 with 5 at the hub): 400 English and Arabic, nothing changed', async (ok) => {
    ok((await rcv('b1', 5)).s === 200, 'receive'); const b = await snap('ob1'); const s0 = J(await stock('pb1'));
    const r = await kd('b1', 6); ok(r.s === 400 && /more than the 5 in stock/.test(r.j && r.j.error) && /المتاح بالمخزن/.test(r.j && r.j.errorAr), 'refusal ' + r.s + ' ' + J(r.j));
    await unchanged(ok, 'ob1', b, 'refused'); ok(J(await stock('pb1')) === s0, 'stock changed');
  });
  await check('FB4911', 'B2 more than the order still needs (older line of 3 with 5 at the hub, 4 asked): 400, nothing changed; 3 then passes', async (ok) => {
    const b = await snap('ob2');
    const r = await kd('b2', 4); ok(r.s === 400 && /more than the order still needs \(3\)/.test(r.j && r.j.error), 'refusal ' + r.s + ' ' + J(r.j));
    await unchanged(ok, 'ob2', b, 'refused');
    const r2 = await kd('b2', 3); ok(r2.s === 200, '3 ' + r2.s + ' ' + J(r2.j && r2.j.error)); ok((await item('ob2')).deliveredQty === 3, 'delivered');
  });
  await check('FB4912', 'B3 roles without the right (sales, finance, management, CRM, order management): 403 each, nothing changed', async (ok) => {
    ok((await rcv('b4', 5)).s === 200, 'receive'); const b = await snap('ob4');
    for (const u of ['sales1', 'fin1', 'mgr1', 'crm1', 'om1']) { const r = await kd('b4', 1, u); ok(r.s === 403 && /inventory roles/.test(r.j && r.j.error) && (r.j && r.j.errorAr), `${u} ${r.s} ${J(r.j && r.j.error)}`); }
    await unchanged(ok, 'ob4', b, 'refused roles');
  });
  await check('FB4913', 'B4 Settings switch off: keeper-deliver 403 (switched off), nothing changed', async (ok) => {
    const b = await snap('ob4'); const w = await setSwitch(false); ok(w.s === 200, 'switch off ' + w.s + ' ' + J(w.j && w.j.error));
    const r = await kd('b4', 1); ok(r.s === 403 && /switched off in Settings/.test(r.j && r.j.error), 'refusal ' + r.s + ' ' + J(r.j));
    await unchanged(ok, 'ob4', b, 'switch off'); await setSwitch(true);
  });
  await check('FB4914', 'B5 repeat press (same request id) is refused 409: delivered stays 2, one delivery record', async (ok) => {
    ok((await rcv('b5', 5)).s === 200, 'receive'); const R = rid();
    const r1 = await kd('b5', 2, 'inv1', R); ok(r1.s === 200, 'first ' + r1.s + ' ' + J(r1.j && r1.j.error));
    const b = await snap('ob5');
    const r2 = await kd('b5', 2, 'inv1', R); ok(r2.s === 409 && /already recorded/.test(r2.j && r2.j.error), 'repeat ' + r2.s + ' ' + J(r2.j));
    await unchanged(ok, 'ob5', b, 'repeat'); const o = await getO('ob5'); ok(o.items[0].deliveredQty === 2 && (o.deliveries || []).length === 1, 'delivered ' + o.items[0].deliveredQty);
  });
  await check('FB4915', 'B6 bad requests refused 400 with nothing changed: fraction, 0, no request id, unknown line, order on hold', async (ok) => {
    const b = await snap('ob5');
    for (const [n, p] of [['1.5', { items: [{ itemId: 'ib5', qty: 1.5 }], requestId: rid() }], ['0', { items: [{ itemId: 'ib5', qty: 0 }], requestId: rid() }],
      ['no id', { items: [{ itemId: 'ib5', qty: 1 }] }], ['unknown line', { items: [{ itemId: 'nope', qty: 1 }], requestId: rid() }]]) {
      const r = await act('ob5', 'keeper-deliver', p); ok(r.s === 400, `${n} ${r.s} ${J(r.j && r.j.error)}`);
    }
    await unchanged(ok, 'ob5', b, 'bad requests');
    const bh = await snap('ob3'); const r = await kd('b3', 1); ok(r.s === 400 && /IN_HOLD/.test(r.j && r.j.error), 'hold ' + r.s + ' ' + J(r.j)); await unchanged(ok, 'ob3', bh, 'hold');
  });
}
if (on('C')) {
  await check('FB4920', 'C1 receive and deliver 4 of 10 in one step: part received 4, hub 4, approved 4 (delegated), delivered 4, stock row in 4 out 4 = 0, record mode receive-and-deliver', async (ok) => {
    const r = await krd('c1', 4); ok(r.s === 200, 'keeper-receive-deliver ' + r.s + ' ' + J(r.j && r.j.error));
    const o = await getO('oc1'); const it = o.items[0]; const p = it.components[0];
    ok(p.receivedQty === 4, 'part received ' + p.receivedQty); ok(J(lineOf(it)) === J([4, 4, 4, 4, 4]) && it.delegatedDispatchQty === 4, 'line ' + J(lineOf(it)) + ' delegated ' + it.delegatedDispatchQty);
    ok((await stock('pc1'))[0] === 0, 'stock ' + J(await stock('pc1')));
    const d = lastDel(o); ok(d.delegated === true && d.mode === 'receive-and-deliver' && d.keeper === 'inv1' && !d.podFilePath, 'record ' + J(d));
    const l = r49Logs(o); ok(l.length === 1 && /received from the supplier and delivered in one step, by inv1/.test(l[0].message), 'log ' + J(l.map(x => x.message)));
    ok((o.logs || []).some(x => /Trading Component Receipt: 4/.test(x.message)), 'normal receipt log missing'); ok(o.status !== 'DELIVERED', 'status ' + o.status);
  });
  await check('FB4921', 'C2 the other 6 in one step: part 10 of 10, delivered 10, status DELIVERED, stock 0', async (ok) => {
    const r = await krd('c1', 6); ok(r.s === 200, 'second ' + r.s + ' ' + J(r.j && r.j.error));
    const o = await getO('oc1'); const it = o.items[0];
    ok(it.components[0].receivedQty === 10 && it.deliveredQty === 10, 'line ' + J(lineOf(it))); ok(o.status === 'DELIVERED', 'status ' + o.status); ok((await stock('pc1'))[0] === 0, 'stock');
  });
  await check('FB4922', 'C3 an admin receives and delivers the whole order of 6 (Beta Co): DELIVERED', async (ok) => {
    const r = await krd('c2', 6, 'adm1'); ok(r.s === 200, 'admin ' + r.s + ' ' + J(r.j && r.j.error));
    const o = await getO('oc2'); ok(o.items[0].deliveredQty === 6 && o.status === 'DELIVERED', 'line ' + J(lineOf(o.items[0])) + ' ' + o.status);
  });
}
if (on('D')) {
  await check('FB4930', 'D1 more than still expected from the supplier (9 of 8): 400, nothing received or delivered', async (ok) => {
    const b = await snap('od2'); const r = await krd('d2', 9); ok(r.s === 400 && /still expected from the supplier/.test(r.j && r.j.error) && (r.j && r.j.errorAr), 'refusal ' + r.s + ' ' + J(r.j));
    await unchanged(ok, 'od2', b, 'refused');
  });
  await check('FB4931', 'D2 more than the order still needs (6 for a line of 5 with a part of 8): 400, nothing changed', async (ok) => {
    const b = await snap('od2'); const r = await krd('d2', 6); ok(r.s === 400 && /order still needs \(5\)/.test(r.j && r.j.error), 'refusal ' + r.s + ' ' + J(r.j));
    await unchanged(ok, 'od2', b, 'refused');
  });
  await check('FB4932', 'D3 all or nothing: the delivery step is refused after the receipt step passed (older line, 2 delivered, none shipped): 400 and no receipt, no stock, no log stored', async (ok) => {
    const b = await snap('od3'); const s0 = J(await stock('pd3'));
    const r = await krd('d3', 3); ok(r.s === 400 && /Cannot deliver 3 units/.test(r.j && r.j.error), 'refusal ' + r.s + ' ' + J(r.j));
    await unchanged(ok, 'od3', b, 'atomic'); ok(J(await stock('pd3')) === s0, 'stock changed ' + J(await stock('pd3')));
    ok(((await item('od3')).components[0].receivedQty || 0) === 0, 'receipt stored');
  });
  await check('FB4933', 'D4 a kit line (two supplier parts) and a manufacturing line are refused 400, nothing changed', async (ok) => {
    const b4 = await snap('od4'); const r4 = await act('od4', 'keeper-receive-deliver', { itemId: 'id4', compId: 'pd4a', qty: 1, requestId: rid() });
    ok(r4.s === 400 && /several supplier parts/.test(r4.j && r4.j.error), 'kit ' + r4.s + ' ' + J(r4.j)); await unchanged(ok, 'od4', b4, 'kit');
    const b5 = await snap('od5'); const r5 = await krd('d5', 1); ok(r5.s === 400 && /only for trading lines/.test(r5.j && r5.j.error), 'mfg ' + r5.s + ' ' + J(r5.j)); await unchanged(ok, 'od5', b5, 'mfg');
  });
  await check('FB4934', 'D5 roles (sales, finance, management) 403; repeat request 409; switch off 403; each with nothing changed', async (ok) => {
    let b = await snap('od6');
    for (const u of ['sales1', 'fin1', 'mgr1']) { const r = await krd('d6', 1, u); ok(r.s === 403, `${u} ${r.s} ${J(r.j && r.j.error)}`); }
    await unchanged(ok, 'od6', b, 'roles');
    const R = rid(); ok((await krd('d6', 2, 'inv1', R)).s === 200, 'first'); b = await snap('od6');
    const r2 = await krd('d6', 2, 'inv1', R); ok(r2.s === 409, 'repeat ' + r2.s); await unchanged(ok, 'od6', b, 'repeat');
    ok((await setSwitch(false)).s === 200, 'switch off'); const r3 = await krd('d6', 1); ok(r3.s === 403 && /switched off/.test(r3.j && r3.j.error), 'off ' + r3.s + ' ' + J(r3.j));
    await unchanged(ok, 'od6', b, 'off'); await setSwitch(true);
    ok((await item('od6')).components[0].receivedQty === 2, 'received ' + (await item('od6')).components[0].receivedQty);
  });
}
if (on('E')) {
  let d1 = null;
  await check('FB4940', 'E1 delivery note of a keeper delivery (button 1): HTML file, English and Arabic, company, customer, customer PO, order, line and quantity 4, keeper, delegation text', async (ok) => {
    ok((await rcv('e1', 10)).s === 200, 'receive'); ok((await kd('e1', 4)).s === 200, 'deliver');
    d1 = lastDel(await getO('oe1')); const r = await note('oe1', d1.id);
    ok(r.s === 200 && /text\/html/.test(r.h.get('content-type') || ''), 'status ' + r.s + ' ' + r.h.get('content-type'));
    ok(/attachment; filename="DeliveryNote-ORD-E1-DEL-/.test(r.h.get('content-disposition') || ''), 'disposition ' + r.h.get('content-disposition'));
    const t = r.t; for (const want of ['Delivery Note', 'إذن تسليم', 'Made Up Trading', '<b data-k="customer">Alpha Trading</b>', '<b data-k="customer-po">CPO-ORD-E1</b>', '<b data-k="order">ORD-E1</b>',
      '<td>widget e1</td><td class="c">pcs</td><td class="n">4</td>', '<b data-k="keeper">inv1</b>', R49, R49AR, `<b data-k="note-no">${d1.id}</b>`, 'Received by (customer)']) ok(t.includes(want), 'missing ' + want);
  });
  await check('FB4941', 'E2 delivery note of a receive-and-deliver (button 2): line widget e2 quantity 3 and the delegation text', async (ok) => {
    ok((await krd('e2', 3)).s === 200, 'receive-deliver'); const d = lastDel(await getO('oe2')); const r = await note('oe2', d.id);
    ok(r.s === 200 && r.t.includes('<td>widget e2</td><td class="c">pcs</td><td class="n">3</td>') && r.t.includes(R49) && r.t.includes('<b data-k="customer-po">CPO-ORD-E2</b>'), 'note ' + r.s + ' ' + r.t.slice(0, 200));
  });
  await check('FB4942', 'E3 who may download: finance and sales 200, CRM 403; unknown delivery or order 404', async (ok) => {
    ok((await note('oe1', d1.id, 'fin1')).s === 200, 'finance'); ok((await note('oe1', d1.id, 'sales1')).s === 200, 'sales');
    const c = await note('oe1', d1.id, 'crm1'); ok(c.s === 403 && c.j && c.j.errorAr, 'crm ' + c.s);
    ok((await note('oe1', 'DEL-nope')).s === 404, 'unknown delivery'); ok((await note('onope', d1.id)).s === 404, 'unknown order');
  });
  await check('FB4943', 'E4 a normal (finance approved, signed note) delivery also gets a note: quantity 6, no delegation text; re-download of the first note is the same file', async (ok) => {
    await normal(ok, 'e1', 6); const d = lastDel(await getO('oe1')); ok(d.podFilePath === podOf('e1') && !d.delegated, 'record ' + J(d));
    const r = await note('oe1', d.id); ok(r.s === 200 && r.t.includes('<td class="n">6</td>') && !r.t.includes('data-k="delegation"'), 'note ' + r.s);
    const again = await note('oe1', d1.id); const first = await note('oe1', d1.id); ok(again.t === first.t && again.t.includes('<td class="n">4</td>'), 're-download differs');
  });
}
if (on('F')) {
  await check('FB4950', 'F1 normal path unchanged: the keeper cannot approve (finance only, 403) and cannot release before finance approves (400)', async (ok) => {
    ok((await rcv('f1', 10)).s === 200, 'receive');
    const a = await appr('f1', 5, 'inv1'); ok(a.s === 403, 'keeper approve ' + a.s + ' ' + J(a.j && a.j.error));
    const r = await rel('f1', 5); ok(r.s === 400 && /Finance receipt required/.test(r.j && r.j.error), 'release ' + r.s + ' ' + J(r.j && r.j.error));
  });
  await check('FB4951', 'F2 finance approves 5; sales cannot release (403); 6 refused (400); keeper releases 5', async (ok) => {
    ok((await appr('f1', 5)).s === 200, 'approve'); ok((await rel('f1', 5, 'sales1')).s === 403, 'sales release');
    ok((await rel('f1', 6)).s === 400, 'release 6'); const r = await rel('f1', 5); ok(r.s === 200, 'release 5 ' + r.s);
    ok(J(lineOf(await item('of1'))) === J([10, 5, 5, 0, 0]), 'line ' + J(lineOf(await item('of1'))));
  });
  await check('FB4952', 'F3 ship 5; confirm without the signed note refused (400); with it delivered 5, record with the note, nothing delegated', async (ok) => {
    ok((await ship('f1', 5)).s === 200, 'ship'); const c0 = await conf('f1', 5, null); ok(c0.s === 400 && /Signed Delivery Note is required/.test(c0.j && c0.j.error), 'no pod ' + c0.s);
    ok((await conf('f1', 5)).s === 200, 'confirm'); const o = await getO('of1'); const d = lastDel(o);
    ok(o.items[0].deliveredQty === 5 && !o.items[0].delegatedDispatchQty && d.podFilePath === podOf('f1') && !d.delegated, 'state ' + J(lineOf(o.items[0])) + J(d));
    ok(r49Logs(o).length === 0 && !o.keeperDeliveryRequests, 'R49 traces on a normal delivery');
  });
  await check('FB4953', 'F4 whole normal path for 10: DELIVERED, stock row 0, no keeper traces', async (ok) => {
    ok((await rcv('f2', 10)).s === 200, 'receive'); await normal(ok, 'f2', 10);
    const o = await getO('of2'); ok(o.status === 'DELIVERED' && o.items[0].deliveredQty === 10, 'state ' + o.status); ok((await stock('pf2'))[0] === 0, 'stock');
    ok(r49Logs(o).length === 0 && !o.items[0].delegatedDispatchQty, 'traces');
  });
}
if (on('G')) {
  await check('FB4960', 'G1 the switch is on by default (not stored): keeper delivers 2 of og1', async (ok) => {
    const s = await settingsRow(); ok(s.inventoryDeliveryOverrideEnabled === undefined || s.inventoryDeliveryOverrideEnabled === true, 'stored ' + J(s.inventoryDeliveryOverrideEnabled));
    ok((await rcv('g1', 10)).s === 200, 'receive'); const r = await kd('g1', 2); ok(r.s === 200, 'deliver ' + r.s + ' ' + J(r.j && r.j.error));
  });
  await check('FB4961', 'G2 admin switches it off: stored false; both actions 403 (English and Arabic), nothing changed', async (ok) => {
    const w = await setSwitch(false); ok(w.s === 200, 'save ' + w.s); ok((await settingsRow()).inventoryDeliveryOverrideEnabled === false, 'stored');
    const b1 = await snap('og1'); const r1 = await kd('g1', 1); ok(r1.s === 403 && /switched off/.test(r1.j && r1.j.error) && /غير مفعّل/.test(r1.j && r1.j.errorAr), 'deliver ' + r1.s + ' ' + J(r1.j));
    const b2 = await snap('og2'); const r2 = await krd('g2', 1); ok(r2.s === 403, 'receive-deliver ' + r2.s);
    await unchanged(ok, 'og1', b1, 'off'); await unchanged(ok, 'og2', b2, 'off');
  });
  await check('FB4962', 'G3 with the switch off the normal finance path still delivers 3 of og1', async (ok) => {
    await normal(ok, 'g1', 3); ok((await item('og1')).deliveredQty === 5, 'delivered ' + (await item('og1')).deliveredQty);
  });
  await check('FB4963', 'G4 admin switches it on again: keeper delivers 1 more (6)', async (ok) => {
    ok((await setSwitch(true)).s === 200, 'save'); const r = await kd('g1', 1); ok(r.s === 200, 'deliver ' + r.s + ' ' + J(r.j && r.j.error));
    ok((await item('og1')).deliveredQty === 6, 'delivered ' + (await item('og1')).deliveredQty);
  });
}
if (on('H')) {
  const twin = async (ok, a, b) => {
    const oa = await getO('o' + a), ob = await getO('o' + b);
    ok(oa.status === ob.status, `status ${oa.status} vs ${ob.status}`);
    ok(J(lineOf(oa.items[0])) === J(lineOf(ob.items[0])), `line ${J(lineOf(oa.items[0]))} vs ${J(lineOf(ob.items[0]))}`);
    ok(J(await stock('p' + a)) === J(await stock('p' + b)), `stock ${J(await stock('p' + a))} vs ${J(await stock('p' + b))}`);
    const P = await pos(); const pa = nums(P.find(x => x.key === 'PO:o' + a)), pb = nums(P.find(x => x.key === 'PO:o' + b));
    ok(Object.keys(pa).length > 0 && J(pa) === J(pb), `position ${J(pa)} vs ${J(pb)}`);
    const S = await accst(); const sa = nums(S.find(x => x.key === 'PO:o' + a)), sb = nums(S.find(x => x.key === 'PO:o' + b));
    ok(J(sa) === J(sb), `account status ${J(sa)} vs ${J(sb)}`);
  };
  await check('FB4970', 'H1 keeper delivery of 4 (h1) gives the same status, line counts, stock row, Finance Position and Account Status figures as the normal finance path (h2)', async (ok) => {
    ok((await rcv('h1', 4)).s === 200, 'receive h1'); ok((await kd('h1', 4)).s === 200, 'keeper h1');
    ok((await rcv('h2', 4)).s === 200, 'receive h2'); await normal(ok, 'h2', 4); await twin(ok, 'h1', 'h2');
  });
  await check('FB4971', 'H2 receive and deliver of 3 in one step (h3) gives the same figures as receipt then the normal path (h4)', async (ok) => {
    ok((await krd('h3', 3)).s === 200, 'keeper h3'); ok((await rcv('h4', 3)).s === 200, 'receive h4'); await normal(ok, 'h4', 3); await twin(ok, 'h3', 'h4');
  });
  await check('FB4972', 'H3 the order log of h1: one delegation line (who, quantity, delegated units, note number) besides the normal step lines', async (ok) => {
    const o = await getO('oh1'); const l = r49Logs(o); const d = lastDel(o);
    ok(l.length === 1 && /4 pcs of widget h1 \(4 approved under the delegation\) from the stock at the hub, by inv1; finance approval delegated for 4 unit\(s\); delivery note DEL-/.test(l[0].message) && l[0].message.endsWith(d.id), 'log ' + J(l.map(x => x.message)));
    ok(l.length === 1 && l[0].user === 'inv1', 'log user ' + J(l[0] && l[0].user));
    for (const re of [/Delivery Authorization Receipt: 4 pcs of widget h1 - delegated to the inventory keeper/, /Shipment Released from Hub: 4/, /Items transitioned to IN TRANSIT: 4/, /Customer Delivery Confirmed \(Complete\)/]) ok((o.logs || []).some(x => re.test(x.message)), 'missing log ' + re);
    ok(o.items[0].delegatedDispatchQty === 4 && o.items[0].approvedForDispatchQty === 4, 'approval shown as delegated ' + J([o.items[0].approvedForDispatchQty, o.items[0].delegatedDispatchQty]));
  });
  await check('FB4973', 'H4 paying both twins in full (456 each) gives the same status and figures (customer AR follows the delivery the same way)', async (ok) => {
    for (const k of ['h1', 'h2']) { const r = await act('o' + k, 'record-payment', { amount: 456, moneyAccount: 'ma_bank' }, 'fin1'); ok(r.s === 200, 'pay ' + k + ' ' + r.s + ' ' + J(r.j && r.j.error)); }
    await twin(ok, 'h1', 'h2');
  });
  await check('FB4974', 'H5 customer Beta Co AR row holds both payments (912) and both twin pairs keep equal Finance Position figures after the payments', async (ok) => {
    const rows = ((await req('GET', '/api/v1/ar', undefined, 'fin1')).j || {}).byCustomer || []; const a = rows.find(x => x.customerName === 'Beta Co') || {};
    const P = await pos(); const ids = ['oh1', 'oh2', 'oh3', 'oh4'].map(k => nums(P.find(x => x.key === 'PO:' + k)));
    ok(n2(a.paid) === 912, 'paid ' + J(a.paid)); ok(J(ids[0]) === J(ids[1]) && J(ids[2]) === J(ids[3]), 'twins ' + J(ids));
    ok(Object.keys(a).length > 0, 'no AR row ' + J(rows.map(x => x.customerName)));
  });
}
process.exit(failed ? 1 : 0);
