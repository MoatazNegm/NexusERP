// Round 1324 own runner for sheets FB3400 (alter-line-item-qty) and FB3405 (id-less PO parts, client exemption flags).
// Runs on a private server (run-private.sh: made-up data, Turso / Dropbox / mail off, loopback only). ONLY=FB3400|FB3405 limits it.
import { call, sbDb, ord, ln, pt, disp, lineEdit, save, alter, ck, done, refused, whole, short, isAr } from './lib.mjs';
const ONLY = process.env.ONLY || '';
const FLAGS = ['allocatedQty', 'isExtension', 'forStock', 'originalQuantity', 'splitFromExtensionPo'];
const has = (o, f) => o && Object.prototype.hasOwnProperty.call(o, f);
const anyFlag = (o) => FLAGS.filter(f => has(o, f));
const q = (c) => c ? c.quantity : undefined;
const idless = (id) => (ln(id).components || []).filter(c => c && typeof c === 'object' && c.poNumber);

// sandbox sanity: the requests write to the sandbox copy (owner tag lowercase), which is not empty
{ const d = sbDb(); ck('SANDBOX non-empty, owner tag lowercase', Array.isArray(d.orders) && d.orders.length > 10 && /db\.sandbox\.mu_adm\.json$/.test(process.env.SBFILE), d.orders && d.orders.length); }

if (!ONLY || ONLY === 'FB3400') {
    // Step 1 [FB3400 normal] issued PO part on a single trade line
    { const r = alter('A1', 8); const rr = await r;
      ck('FB3400 s1 alter A1 10->8 refused 400 EN/AR', refused(rr, 'PO Extension & Amendment', 'Cancel PO', 'SPO-A1'), short(rr));
      ck('FB3400 s1 A1P stays 10, no alteredQty', q(pt('A1', 'A1P')) === 10 && ln('A1').alteredQty === undefined, { p: q(pt('A1', 'A1P')), a: ln('A1').alteredQty });
      const r2 = await alter('A1', 8, 'mu_adm'); ck('FB3400 s1 same as mu_adm refused', refused(r2, 'PO Extension & Amendment'), short(r2)); }
    // Step 2 [FB3401 stock allocation on a trade line]
    { const a = await disp('A2', 'allocate-stock-component', { itemId: 'it-A2-0', stockOrderId: 'GA2', stockCompId: 'GA2C', allocateQty: 3, remainderQty: 7 });
      const cs = ln('A2').components; const al = cs.find(c => c && c.allocatedFromStockOrderId); const rm = cs.find(c => c && !c.allocatedFromStockOrderId);
      ck('FB3401 s2 setup: allocation 3 + remainder 7', a.s === 200 && q(al) === 3 && q(rm) === 7, { s: a.s, qs: cs.map(q) });
      const r = await alter('A2', 8); const cs2 = ln('A2').components; const al2 = cs2.find(c => c && c.allocatedFromStockOrderId); const rm2 = cs2.find(c => c && !c.allocatedFromStockOrderId);
      const gs = pt('GA2', 'GA2C');
      ck('FB3401 s2 alter 10->8 200, allocation stays 3, remainder 7->5', r.s === 200 && q(al2) === 3 && q(rm2) === 5 && ln('A2').alteredQty === 8, { r: short(r), qs: cs2.map(q) });
      ck('FB3401 s2 stock part GA2C stays (7, 3), no fractions', gs.quantity === 7 && gs.allocatedQty === 3 && whole(ord('A2')).length === 0, { gs: [gs.quantity, gs.allocatedQty], fr: whole(ord('A2')) });
      const r3 = await alter('A2', 1); const cs3 = ln('A2').components;
      ck('FB3401 s2 alter 10->1 refused (allocation would change), names Remove', refused(r3, 'remove-component') && ln('A2').alteredQty === 8 && cs3.map(q).join() === cs2.map(q).join(), { r: short(r3), qs: cs3.map(q) }); }
    // Step 2b [FB3401 mirrored first part + allocation]
    { const a = await disp('A2W', 'allocate-stock-component', { itemId: 'it-A2W-0', stockOrderId: 'GA2W', stockCompId: 'GA2WC', allocateQty: 5 });
      const qs = () => ln('A2W').components.map(c => c && [c.allocatedFromStockOrderId ? 'A' : (c.id === 'A2WP' ? 'W' : 'R'), c.quantity].join(':')).join(',');
      ck('FB3401 s2b setup: [W 5, allocation 2, remainder 3]', a.s === 200 && qs() === 'W:5,A:2,R:3', { s: short(a), qs: qs() });
      const r = await alter('A2W', 4);
      ck('FB3401 s2b alter 5->4 200: first part follows 4, allocation 2 and remainder 3 kept whole (base 1.6 / 2.4)', r.s === 200 && qs() === 'W:4,A:2,R:3', { r: short(r), qs: qs() });
      const r2 = await alter('A2W', 1);
      ck('FB3401 s2b alter 5->1 refused (allocation 2 -> 1), names Remove, nothing changed', refused(r2, 'remove-component', 'STOCK-GA2W') && qs() === 'W:4,A:2,R:3' && ln('A2W').alteredQty === 4, { r: short(r2), qs: qs() }); }
    // Step 3 [FB3402 stock allocation on a manufacturing line, the 9.98 case]
    { const a = await disp('A3', 'allocate-stock-component', { itemId: 'it-A3-0', stockOrderId: 'GA3', stockCompId: 'GA3C', allocateQty: 10 });
      const al = () => ln('A3').components.find(c => c && c.allocatedFromStockOrderId);
      ck('FB3402 s3 setup: allocation of 10', a.s === 200 && q(al()) === 10, { s: a.s, qs: ln('A3').components.map(q) });
      const r = await alter('A3', 499);
      ck('FB3402 s3 alter 500->499 200, allocation stays 10 (no 9.98), Bolt A3 499', r.s === 200 && q(al()) === 10 && q(pt('A3', 'A3X')) === 499 && whole(ord('A3')).length === 0, { r: short(r), qs: ln('A3').components.map(q) });
      const r2 = await alter('A3', 250);
      ck('FB3402 s3 alter 500->250 refused (allocation 10 -> 5), names Remove, nothing changed', refused(r2, 'remove-component', 'STOCK-GA3') && q(al()) === 10 && ln('A3').alteredQty === 499, { r: short(r2), qs: ln('A3').components.map(q) });
      const g = pt('GA3', 'GA3C'); ck('FB3402 s3 GA3C stays (0, 10)', g.quantity === 0 && g.allocatedQty === 10, [g.quantity, g.allocatedQty]); }
    // Step 4 [FB3403 neighbour regression: lines without PO or allocation parts]
    { const r = await alter('A4', 7);
      ck('FB3403 s4 manufacturing 10->7 200: Plate 20->14, Screw 3->3 (2.1 rounded up to whole units)', r.s === 200 && q(pt('A4', 'A4P1')) === 14 && q(pt('A4', 'A4P2')) === 3 && ln('A4').alteredQty === 7, { r: short(r), qs: ln('A4').components.map(q) });
      const r2 = await alter('A4', 6, 'mu_plan', 1);
      ck('FB3403 s4 trade line 10->6 200: part follows 6', r2.s === 200 && q(pt('A4', 'A4T', 1)) === 6 && ln('A4', 1).alteredQty === 6, { r: short(r2), p: q(pt('A4', 'A4T', 1)) });
      ck('FB3403 s4 no fractions on A4', whole(ord('A4')).length === 0, whole(ord('A4')));
      const r3 = await alter('A4O', 2); const c3 = ln('A4O').components;
      ck('FB3403 s4 capped trade line with odd entries 3->2 200: first part 2, odd entries and the part without id (3) as stored', r3.s === 200 && q(pt('A4O', 'A4OA')) === 2 && JSON.stringify(c3.slice(1, 4)) === JSON.stringify([['l'], 7, 'note']) && q(c3[4]) === 3, { r: short(r3), c: JSON.stringify(c3.map(c => (c && c.quantity) || c)).slice(0, 120) });
      const r4 = await alter('A4M', 1);
      ck('FB3403 s4 manufacturing line with a text entry 2->1 200: part 1, "note" kept', r4.s === 200 && q(pt('A4M', 'A4MA')) === 1 && ln('A4M').components[1] === 'note', { r: short(r4) }); }
    // Step 5 [FB3404a way out: Cancel PO, then alter; older amended PO line]
    { const r = await alter('A5', 8); ck('FB3404a s5 A5 alter refused first', refused(r, 'PO Extension & Amendment'), short(r));
      const c = await disp('A5', 'cancel-component-po', { itemId: 'it-A5-0', compId: 'A5P', reason: 'made-up test' }, 'mu_proc');
      ck('FB3404a s5 Cancel PO 200, part back before the PO', c.s === 200 && !pt('A5', 'A5P').poNumber, { c: short(c), p: pt('A5', 'A5P') && [pt('A5', 'A5P').status, pt('A5', 'A5P').poNumber] });
      const r2 = await alter('A5', 8); ck('FB3404a s5 alter 10->8 then 200, part 8', r2.s === 200 && q(pt('A5', 'A5P')) === 8, { r: short(r2), p: q(pt('A5', 'A5P')) });
      const r3 = await alter('A5X', 8);
      ck('FB3404a s5 amended older line 10->8 200: PO part A5E stays 3, leftover A5L 7->5', r3.s === 200 && q(pt('A5X', 'A5E')) === 3 && q(pt('A5X', 'A5L')) === 5 && pt('A5X', 'A5E').isExtension === true, { r: short(r3), qs: ln('A5X').components.map(q) });
      const r4 = await alter('A5X', 2);
      ck('FB3404a s5 amended line 10->2 refused (only 5 units without a PO), nothing changed', refused(r4, 'SPO-A5X') && q(pt('A5X', 'A5E')) === 3 && q(pt('A5X', 'A5L')) === 5 && ln('A5X').alteredQty === 8, { r: short(r4), qs: ln('A5X').components.map(q) }); }
    // Step 6 [FB3404b refusals: whole numbers; manufacturing PO part; restore]
    { const r = await alter('A6', 7.5); const r2 = await alter('A6', 'abc');
      ck('FB3404b s6 7.5 and "abc" refused 400 EN/AR whole units, nothing changed', refused(r, 'whole units') && refused(r2, 'whole units') && q(pt('A6', 'A6P')) === 10 && ln('A6').alteredQty === undefined, { r: short(r), r2: short(r2), p: q(pt('A6', 'A6P')) });
      const r3 = await alter('A6', 6); const r4 = await alter('A6', 10);
      ck('FB3404b s6 10->6 then restore 10: 200, part 6 then 10, alteredQty gone', r3.s === 200 && r4.s === 200 && q(pt('A6', 'A6P')) === 10 && ln('A6').alteredQty === undefined, { r3: short(r3), r4: short(r4), p: q(pt('A6', 'A6P')) });
      const r5 = await alter('A6M', 8);
      ck('FB3404b s6 manufacturing line with PO part Frame 20 refused 10->8, nothing changed', refused(r5, 'SPO-A6M', 'PO Extension & Amendment') && q(pt('A6M', 'A6MP')) === 20 && q(pt('A6M', 'A6MF')) === 5 && ln('A6M').alteredQty === undefined, { r: short(r5), qs: ln('A6M').components.map(q) }); }
    // Step 7 [FB3404c blanket call-off, role variant]
    { const r = await alter('CO1', 3, 'mu_om');
      ck('FB3404c s7 call-off of open blanket 5->3 as mu_om 200, part 3', r.s === 200 && q(pt('CO1', 'CO1P')) === 3 && ln('CO1').alteredQty === 3, { r: short(r), p: q(pt('CO1', 'CO1P')) });
      const r2 = await alter('A1', 9, 'mu_sales');
      ck('FB3404c s7 A1 as mu_sales refused the same way', refused(r2, 'PO Extension & Amendment', 'SPO-A1') && q(pt('A1', 'A1P')) === 10, short(r2)); }
}

if (!ONLY || ONLY === 'FB3405') {
    // Step 1 [FB3405 normal] id-less issued PO part: line edit and save of a quantity change
    { const r = await lineEdit('B1', { quantity: 5 });
      ck('FB3405 s1 line edit {quantity:5} refused 400 EN/AR', refused(r, 'PO Extension & Amendment', 'SPO-B1'), short(r));
      const items = JSON.parse(JSON.stringify(ord('B1').items)); items[0].quantity = 4; const r2 = await save('B1', items);
      ck('FB3405 s1 save with line quantity 4 refused', refused(r2, 'SPO-B1'), short(r2));
      ck('FB3405 s1 B1 line 2, PO part 2', ln('B1').quantity === 2 && q(idless('B1')[0]) === 2, { l: ln('B1').quantity, p: q(idless('B1')[0]) }); }
    // Step 2 [FB3406 older data line 3 / id-less PO part 2: unchanged writes keep the part]
    { const r = await save('B2', JSON.parse(JSON.stringify(ord('B2').items)));
      ck('FB3406 s2 unchanged save 200, PO part stays 2', r.s === 200 && q(idless('B2')[0]) === 2 && ln('B2').quantity === 3, { r: short(r), p: q(idless('B2')[0]) });
      const h = await disp('B2H', 'toggle-hold', { hold: true, reason: 'made-up test' });
      ck('FB3406 s2 toggle-hold 200, PO part stays 2', h.s === 200 && q(idless('B2H')[0]) === 2, { r: short(h), p: q(idless('B2H')[0]) }); }
    // Step 3 [FB3407 neighbour regression on id-less part]
    { const r = await lineEdit('B3', { description: 'Line 0 renamed' });
      const p1 = q(idless('B3')[0]);
      const r2 = await lineEdit('B3', { quantity: 2 });
      ck('FB3407 s3 rename 200 and line set to the PO quantity 2 200, PO part 2', r.s === 200 && p1 === 2 && r2.s === 200 && ln('B3').quantity === 2 && q(idless('B3')[0]) === 2, { r: short(r), r2: short(r2), p1, p: q(idless('B3')[0]) });
      const r3 = await save('B8', JSON.parse(JSON.stringify(ord('B8').items)));
      ck('FB3407 s3 B8 two id-less PO parts: unchanged save 200, parts 2 and 4', r3.s === 200 && idless('B8').map(q).join() === '2,4', { r: short(r3), qs: idless('B8').map(q) });
      const r4 = await lineEdit('B8', { quantity: 5 });
      ck('FB3407 s3 B8 line edit {quantity:5} refused, parts 2 and 4', refused(r4, 'SPO-B8') && idless('B8').map(q).join() === '2,4', { r: short(r4), qs: idless('B8').map(q) }); }
    // Step 4 [FB3408a update-component exemption flags]
    { const r = await disp('B4', 'update-component', { itemId: 'it-B4-0', compId: 'B4P', updates: { isExtension: true, allocatedQty: 1, forStock: true, originalQuantity: 9, splitFromExtensionPo: 'SPO-X', notes: 'made-up note' } }, 'mu_proc');
      const p = pt('B4', 'B4P');
      ck('FB3408a s4 update-component 200: note stored, no exemption flag stored', r.s === 200 && p.notes === 'made-up note' && anyFlag(p).length === 0, { r: short(r), flags: anyFlag(p) });
      const r2 = await lineEdit('B4', { quantity: 5 });
      ck('FB3408a s4 later line edit {quantity:5} refused, line 2, PO 2', refused(r2, 'SPO-B4') && ln('B4').quantity === 2 && q(pt('B4', 'B4P')) === 2, { r: short(r2), l: ln('B4').quantity }); }
    // Step 5 [FB3408b line edit, save and add-component flags]
    { const r = await lineEdit('B5', { allocatedQty: 3, originalQuantity: 9 });
      ck('FB3408b s5 line edit {allocatedQty:3, originalQuantity:9} 200, nothing of it stored', r.s === 200 && anyFlag(ln('B5')).length === 0, { r: short(r), flags: anyFlag(ln('B5')) });
      const r2 = await lineEdit('B5', { quantity: 5 }); ck('FB3408b s5 B5 later {quantity:5} refused', refused(r2, 'SPO-B5') && ln('B5').quantity === 2, short(r2));
      const items = JSON.parse(JSON.stringify(ord('B5S').items)); items[0].allocatedQty = 2; Object.assign(items[0].components[0], { originalQuantity: 9, splitFromExtensionPo: 'SPO-X', forStock: true });
      const r3 = await save('B5S', items);
      ck('FB3408b s5 save with line allocatedQty and part flags 200, none stored', r3.s === 200 && anyFlag(ln('B5S')).length === 0 && anyFlag(pt('B5S', 'B5SP')).length === 0, { r: short(r3), l: anyFlag(ln('B5S')), p: anyFlag(pt('B5S', 'B5SP')) });
      const r4 = await lineEdit('B5S', { quantity: 5 }); ck('FB3408b s5 B5S later {quantity:5} refused', refused(r4, 'SPO-B5S'), short(r4));
      const r5 = await disp('B5A', 'add-component', { itemId: 'it-B5A-0', component: { description: 'Extra part', source: 'PROCUREMENT', status: 'NEW', quantity: 1, unit: 'pcs', unitCost: 0, isExtension: true, forStock: true, allocatedQty: 1 } }, 'mu_proc');
      const flagged = ln('B5A').components.filter(c => c && anyFlag(c).length);
      ck('FB3408b s5 add-component 200, no stored part carries a client flag', r5.s === 200 && flagged.length === 0, { r: short(r5), flagged: flagged.map(anyFlag) });
      const r6 = await lineEdit('B5A', { quantity: 5 }); ck('FB3408b s5 B5A later {quantity:5} refused', refused(r6, 'SPO-B5A') && q(pt('B5A', 'B5AP')) === 2, short(r6)); }
    // Step 6 [FB3409a neighbour regression: server-written flags are kept]
    { const r = await save('B6', JSON.parse(JSON.stringify(ord('B6').items)));
      ck('FB3409a s6 save as read 200, isExtension / splitFromExtensionPo kept', r.s === 200 && pt('B6', 'B6E')?.isExtension === true && pt('B6', 'B6L')?.splitFromExtensionPo === 'SPO-B6', short(r));
      const items = JSON.parse(JSON.stringify(ord('B6').items)); delete items[0].components[0].isExtension; items[0].components[1].splitFromExtensionPo = '';
      const r2 = await save('B6', items);
      ck('FB3409a s6 save dropping the flags 200, stored flags kept', r2.s === 200 && pt('B6', 'B6E')?.isExtension === true && pt('B6', 'B6L')?.splitFromExtensionPo === 'SPO-B6', { r: short(r2), e: pt('B6', 'B6E')?.isExtension, l: pt('B6', 'B6L')?.splitFromExtensionPo });
      const a = await disp('B6N', 'allocate-stock-component', { itemId: 'it-B6N-0', stockOrderId: 'GB6', stockCompId: 'GB6C', allocateQty: 3 });
      const g0 = pt('GB6', 'GB6C') || {}; ck('FB3409a s6 setup: GB6C (7, 3) after allocating 3', a.s === 200 && g0.quantity === 7 && g0.allocatedQty === 3, { a: short(a), g: [g0.quantity, g0.allocatedQty] });
      const gi = JSON.parse(JSON.stringify(ord('GB6').items)); Object.assign(gi[0].components[0], { allocatedQty: 0, originalQuantity: 99 }); gi[0].originalQuantity = 99; gi[0].allocatedQty = 0;
      const r3 = await save('GB6', gi, 'mu_adm'); const g = pt('GB6', 'GB6C') || {};
      ck('FB3409a s6 stock order save sending allocatedQty 0 / originalQuantity 99: 200, GB6C stays (7, 3), base 10', r3.s === 200 && g.quantity === 7 && g.allocatedQty === 3 && g.originalQuantity === 10, { r: short(r3), g: [g.quantity, g.allocatedQty, g.originalQuantity] }); }
    // Step 7 [FB3409b new order and new line]
    { const body = { customerName: 'Made Up Co', customerReferenceNumber: 'REF-B7', orderDate: '2026-11-02T09:00:00.000Z', currency: 'L.E.', paymentSlaDays: 30, items: [{ description: 'New line', quantity: 2, unit: 'pcs', pricePerUnit: 1000, taxPercent: 14, productionType: 'TRADING',
        components: [{ description: 'New line', source: 'PROCUREMENT', status: 'NEW', quantity: 2, unit: 'pcs', unitCost: 100, isExtension: true, forStock: true, originalQuantity: 9, allocatedQty: 1, splitFromExtensionPo: 'SPO-X' }], allocatedQty: 1, originalQuantity: 9 }] };
      const r = await call('POST', '/api/v1/orders', body, 'mu_adm'); const o = sbDb().orders.find(x => x.customerReferenceNumber === 'REF-B7');
      const fl = o ? [...anyFlag(o.items[0]), ...o.items[0].components.flatMap(c => anyFlag(c))] : ['no order'];
      ck('FB3409b s7 new order 2xx, no client flag stored on its line or part', r.s >= 200 && r.s < 300 && fl.length === 0, { r: short(r), fl });
      const r2 = await call('POST', '/api/v1/orders/B6N/items', { description: 'Added line', quantity: 1, unit: 'pcs', pricePerUnit: 10, productionType: 'TRADING', allocatedQty: 1,
        components: [{ description: 'Added line', source: 'PROCUREMENT', status: 'NEW', quantity: 1, unit: 'pcs', unitCost: 0, isExtension: true, forStock: true }] }, 'mu_adm');
      const nl = (ord('B6N').items || []).find(i => i.description === 'Added line');
      const fl2 = nl ? [...anyFlag(nl), ...(nl.components || []).flatMap(c => anyFlag(c))] : ['no line'];
      ck('FB3409b s7 line add 201, no client flag stored', r2.s === 201 && fl2.length === 0, { r: short(r2), fl2 }); }
}
done();
