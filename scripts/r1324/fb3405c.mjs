// Round 1324 round 2 own runner: FB3405 steps 8-14 (a sent copy of a part id never takes the stored exemption fields; alter newQty
// decimal strings only). Runs on a private server (run-private.sh: made-up data, Turso / Dropbox / mail off, loopback only).
import { call, ord, disp, save, alter, ck, done, refused, short, whole, sbDb } from './lib.mjs';
const F = ['allocatedQty', 'isExtension', 'forStock', 'originalQuantity', 'splitFromExtensionPo'];
const fl = (c) => F.filter(f => c && Object.prototype.hasOwnProperty.call(c, f)).map(f => `${f}=${c[f]}`).join(',');
const L = (oid, n) => ((ord(oid).items || [])[n] || { components: [] }).components.filter(c => c && typeof c === 'object');
const show = (oid) => (ord(oid).items || []).map((it, i) => `L${i}[${(it.components || []).map(c => `${c.id || '-'}:${c.description}:${c.quantity}:${fl(c)}`).join(' ; ')}]`).join(' ');
const real = (oid, n, id, qty) => L(oid, n).find(c => c.id === id && (qty === undefined || c.quantity === qty));
const ones = (oid) => (ord(oid).items || []).flatMap((_, i) => L(oid, i)).filter(c => c.quantity === 1 || c.quantity === 0);
const noFlags = (c) => !!c && fl(c) === '';
const clone = (x) => JSON.parse(JSON.stringify(x));
const V = process.env.SHOW === '1';
const log = (s) => { if (V) console.log('  ' + s); };
const sumAlloc = (oid) => L(oid, 0).concat(...(ord(oid).items || []).slice(1).map((_, i) => L(oid, i + 1))).reduce((a, c) => a + (Number(c.allocatedQty) || 0), 0);

// Step 8 [FB3409c] stock order saved with a NEW line placed first holding a copy of the stock part id
{ const r1 = await disp('C1', 'allocate-stock-component', { itemId: 'it-C1-0', stockOrderId: 'GC1', stockCompId: 'GC1C', allocateQty: 3, remainderQty: 7 });
  const it = clone(ord('GC1').items);
  it.unshift({ id: 'it-GC1-new', description: 'extra', quantity: 1, unit: 'pcs', pricePerUnit: 10, taxPercent: 14, productionType: 'TRADING', isAccepted: true,
      components: [{ id: 'GC1C', description: 'copy', status: 'PENDING_OFFER', quantity: 1, supplierId: 's1', unitCost: 5, taxPercent: 14, source: 'PROCUREMENT' }] });
  const r2 = await save('GC1', it, 'mu_adm'); log('s8 save ' + JSON.stringify(short(r2)) + ' ' + show('GC1'));
  const rp = real('GC1', 1, 'GC1C'), cp = real('GC1', 0, 'GC1C');
  const r3 = await disp('C1M', 'allocate-stock-component', { itemId: 'it-C1M-0', stockOrderId: 'GC1', stockCompId: 'GC1C', allocateQty: 10 });
  log('s8 alloc10 ' + JSON.stringify(short(r3)) + ' ' + show('GC1'));
  ck('FB3405 s8 allocate 3 HTTP 200', r1.s === 200, short(r1));
  ck('FB3405 s8 save with copy line first HTTP 200', r2.s === 200, short(r2));
  ck('FB3405 s8 real GC1C keeps allocatedQty 3 / originalQuantity 10', rp && rp.allocatedQty === 3 && rp.originalQuantity === 10, show('GC1'));
  ck('FB3405 s8 copy gets none of the five fields', !cp || noFlags(cp), show('GC1'));
  // FB3405 step 8 text since v1.0001325 round 2: the copy holding the PO gives the base, so the allocation of 10 gives the 7 the PO still
  // holds (SPO-GC1) and a remainder of 3; what the allocations of all orders hold from GC1 never passes 10 (3 + 7)
  const c1m = (ord('C1M').items[0].components || []).filter(c => c); const ap = c1m.find(c => c.allocatedFromStockOrderId === 'GC1'), rem = c1m.find(c => c.id !== 'C1MX' && !c.allocatedFromStockOrderId && c.source === 'PROCUREMENT' && c.status !== 'NEW');
  let lk = 0; sbDb().orders.forEach(o => { if (o.status === 'REJECTED') return; (o.items || []).forEach(x => (x.components || []).forEach(c => { if (c && c.allocatedFromStockOrderId === 'GC1') lk += Number(c.quantity) || 0; })); });
  ck('FB3405 s8 allocate 10 more: 200, 7 from the real part (SPO-GC1) + remainder 3', r3.s === 200 && ap && ap.quantity === 7 && ap.poNumber === 'SPO-GC1' && rem && rem.quantity === 3, JSON.stringify({ r3: short(r3), ap: ap && ap.quantity, rem: rem && rem.quantity }));
  ck('FB3405 s8 what the allocations hold from GC1 never passes 10 (3 + 7)', lk === 10, `linked ${lk} ${show('GC1')}`); }

// Step 9 [FB3409d] copies of the amended-PO part and its leftover on an EARLIER line; then a line edit of the real line
{ const it = clone(ord('C2').items); const cp = clone(it[1].components[0]);
  Object.assign(cp, { status: 'PENDING_OFFER', quantity: 1, receivedQty: 0 }); delete cp.poNumber; delete cp.isExtension; delete cp.splitFromExtensionPo;
  it[0].components.push(cp); const r1 = await save('C2', it); log('s9a ' + JSON.stringify(short(r1)) + ' ' + show('C2'));
  const it2 = clone(ord('C2').items); it2[0].components.push({ id: 'C2L', description: 'copy', status: 'PENDING_OFFER', quantity: 1, supplierId: 's1', unitCost: 0, source: 'PROCUREMENT' });
  const r2 = await save('C2', it2); log('s9b ' + JSON.stringify(short(r2)) + ' ' + show('C2'));
  const x = real('C2', 1, 'C2X'), l = real('C2', 1, 'C2L');
  ck('FB3405 s9 both saves HTTP 200', r1.s === 200 && r2.s === 200, [short(r1), short(r2)]);
  ck('FB3405 s9 real C2X keeps isExtension, C2L keeps splitFromExtensionPo SPO-C2', x && x.isExtension === true && l && l.splitFromExtensionPo === 'SPO-C2' && l.quantity === 7, show('C2'));
  ck('FB3405 s9 parts kept on line 0 hold none of the five fields', L('C2', 0).every(noFlags), show('C2'));
  const r3 = await call('PUT', '/api/v1/orders/C2/items/it-C2-1', { quantity: 12 }, 'mu_proc'); log('s9c ' + JSON.stringify(short(r3)) + ' ' + show('C2'));
  const l2 = real('C2', 1, 'C2L');
  ck('FB3405 s9 line edit 12: C2L (7, splitFromExtensionPo) still on line 1, C2X 3 with isExtension', !!l2 && l2.splitFromExtensionPo === 'SPO-C2' && (real('C2', 1, 'C2X') || {}).isExtension === true && (real('C2', 1, 'C2X') || {}).quantity === 3, [short(r3), show('C2')]); }

// Step 10 [FB3409e] a same-line copy placed BEFORE the amended-PO part: order save and line edit route
{ const it = clone(ord('C3').items);
  it[1].components.unshift({ id: 'C3X', description: 'dup', status: 'PENDING_OFFER', quantity: 1, supplierId: 's1', unitCost: 5, source: 'PROCUREMENT' });
  const r1 = await save('C3', it); log('s10a ' + JSON.stringify(short(r1)) + ' ' + show('C3'));
  const x = real('C3', 1, 'C3X', 3), d = real('C3', 1, 'C3X', 1);
  ck('FB3405 s10 save HTTP 200, real C3X keeps isExtension, the copy none', r1.s === 200 && x && x.isExtension === true && x.quantity === 3 && (!d || noFlags(d)) && (real('C3', 1, 'C3L') || {}).splitFromExtensionPo === 'SPO-C3', [short(r1), show('C3')]);
  const comps = clone(ord('C3E').items[1].components);
  comps.unshift({ id: 'C3EL', description: 'dup', status: 'PENDING_OFFER', quantity: 1, supplierId: 's1', unitCost: 0, source: 'PROCUREMENT' });
  comps.unshift({ id: 'C3EX', description: 'dup', status: 'PENDING_OFFER', quantity: 1, supplierId: 's1', unitCost: 5, source: 'PROCUREMENT' });
  const r2 = await call('PUT', '/api/v1/orders/C3E/items/it-C3E-1', { components: comps }, 'mu_proc'); log('s10b ' + JSON.stringify(short(r2)) + ' ' + show('C3E'));
  const x2 = real('C3E', 1, 'C3EX', 3), l2 = real('C3E', 1, 'C3EL', 7);
  ck('FB3405 s10 line edit with copies first: real parts keep isExtension / splitFromExtensionPo, copies none', r2.s === 200 && x2 && x2.isExtension === true && l2 && l2.splitFromExtensionPo === 'SPO-C3E' && ones('C3E').length === 2 && ones('C3E').every(noFlags), [short(r2), show('C3E')]); }

// Step 11 [FB3409f] copy AFTER the real part on its own line, and a copy on a NEW last line
{ const it = clone(ord('C4').items); const cp = clone(it[1].components[0]); Object.assign(cp, { description: 'copy after', status: 'PENDING_OFFER', quantity: 1, receivedQty: 0 }); delete cp.poNumber;
  it[1].components.push(cp);
  it.push({ id: 'it-C4-new', description: 'added', quantity: 1, unit: 'pcs', pricePerUnit: 10, taxPercent: 14, productionType: 'TRADING', isAccepted: true,
      components: [{ id: 'C4L', description: 'copy new line', status: 'PENDING_OFFER', quantity: 1, supplierId: 's1', unitCost: 0, source: 'PROCUREMENT', splitFromExtensionPo: 'SPO-C4' }] });
  const r1 = await save('C4', it); log('s11 ' + JSON.stringify(short(r1)) + ' ' + show('C4'));
  const x = real('C4', 1, 'C4X', 3), l = real('C4', 1, 'C4L', 7);
  ck('FB3405 s11 save HTTP 200, real C4X / C4L keep their fields', r1.s === 200 && x && x.isExtension === true && l && l.splitFromExtensionPo === 'SPO-C4' && l.quantity === 7, [short(r1), show('C4')]);
  ck('FB3405 s11 the copy after and the copy on the new line hold none', ones('C4').length === 2 && ones('C4').every(noFlags), show('C4')); }

// Step 12 [FB3409g] an id-less leftover with a copy without id placed before it, and a copy of the PO part id on line 0
{ const it = clone(ord('C5').items);
  it[1].components.splice(1, 0, { description: 'copy no id', status: 'PENDING_OFFER', quantity: 1, supplierId: 's1', unitCost: 0, source: 'PROCUREMENT' });
  it[0].components.push({ id: 'C5X', description: 'copy', status: 'PENDING_OFFER', quantity: 1, supplierId: 's1', unitCost: 5, source: 'PROCUREMENT' });
  const r1 = await save('C5', it); log('s12 ' + JSON.stringify(short(r1)) + ' ' + show('C5'));
  const lo = L('C5', 1).find(c => c.description === 'Leftover C5'), x = real('C5', 1, 'C5X', 3);
  ck('FB3405 s12 save HTTP 200, the id-less leftover keeps splitFromExtensionPo, C5X isExtension', r1.s === 200 && lo && lo.splitFromExtensionPo === 'SPO-C5' && lo.quantity === 7 && x && x.isExtension === true, [short(r1), show('C5')]);
  ck('FB3405 s12 the copies kept hold none', ones('C5').length >= 1 && ones('C5').every(noFlags), show('C5')); }

// Step 13 [FB3409h] no-change saves keep every stored field (stock order after an allocation, amended-PO order, demand order)
{ const r0 = await disp('C6N', 'allocate-stock-component', { itemId: 'it-C6N-0', stockOrderId: 'GC6', stockCompId: 'GC6C', allocateQty: 4, remainderQty: 6 });
  const proj = (o) => JSON.stringify((ord(o).items || []).map(it => [it.id, it.quantity, fl(it), (it.components || []).map(c => [c.id, c.quantity, c.status, c.poNumber, fl(c)])]));
  const b = ['GC6', 'C6', 'C6N'].map(proj);
  const rs = []; for (const o of ['GC6', 'C6', 'C6N']) rs.push(await save(o, clone(ord(o).items), o === 'GC6' ? 'mu_adm' : 'mu_proc'));
  const a = ['GC6', 'C6', 'C6N'].map(proj);
  log('s13 ' + JSON.stringify(rs.map(short)) + ' ' + show('GC6') + ' | ' + show('C6'));
  ck('FB3405 s13 allocate 4 HTTP 200', r0.s === 200, short(r0));
  ck('FB3405 s13 three unchanged saves HTTP 200', rs.every(r => r.s === 200), rs.map(short));
  ck('FB3405 s13 lines and parts kept as before (quantity, status, PO, all five fields)', a.every((x, i) => x === b[i]), a.map((x, i) => x === b[i] ? '=' : b[i] + ' => ' + x).join(' | '));
  ck('FB3405 s13 GC6C (10, 4) originalQuantity 10', (() => { const p = real('GC6', 0, 'GC6C'); return p && p.allocatedQty === 4 && p.originalQuantity === 10; })(), show('GC6')); }

// Step 14 [FB3409i] alter newQty: only decimal whole numbers
{ const rh = await alter('C8', '0x10'); const re = await alter('C8', '1e1'); const rb = await alter('C8', '0b11');
  log('s14 ' + JSON.stringify([short(rh), short(re), short(rb)]) + ' ' + show('C8'));
  ck('FB3405 s14 "0x10" refused 400 EN/AR, nothing changed', refused(rh, 'whole number') && L('C8', 0)[0].quantity === 10 && ord('C8').items[0].alteredQty === undefined, [short(rh), show('C8')]);
  ck('FB3405 s14 "1e1" and "0b11" refused 400 EN/AR', refused(re, 'whole number') && refused(rb, 'whole number'), [short(re), short(rb)]);
  const r8 = await alter('C8', '8');
  ck('FB3405 s14 "8" accepted: C8P 8, alteredQty 8', r8.s === 200 && L('C8', 0)[0].quantity === 8 && Number(ord('C8').items[0].alteredQty) === 8, [short(r8), show('C8')]);
  ck('FB3405 s8-14 no fraction stored', ['GC1', 'C1', 'C1M', 'C2', 'C3', 'C3E', 'C4', 'C5', 'C6', 'GC6', 'C6N', 'C8'].every(o => whole(ord(o)).length === 0)); }
done();
