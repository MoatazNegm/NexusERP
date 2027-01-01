// node edits.mjs <tree> <port> [filter]: t157-g1, edits of units taken from a contract that must go on working (notes, quantity, moves between lines, removal, replacement,
// an older browser copy) and look-alike units of two stock orders. CH=k/n runs one part, V=1 prints every case. Judged: the answer, the units (5 in all per stock order), what is owed, the mark and the link.
import path from 'node:path'; import fs from 'node:fs'; import { mk, part, line, order, J } from './srv.mjs';
const S = await mk(path.resolve(process.argv[2]), Number(process.argv[3])), only = new RegExp(process.argv[4] || '.');
const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const NO = { supplierId: undefined, supplierName: undefined }, drop = (e) => LINK.forEach(f => { delete e[f]; });
const fresh = (i, x) => part('n' + Math.random(), { ...NO, description: 'thing' + i, status: 'PENDING_OFFER', ...x });
// each: (o, l, e, i, h) changes the sent copy; multi: how many allocations; two: second stock order
const E = {
 notes: { f: (o, l, e) => { e.notes = 'hello'; } }, cost: { f: (o, l, e) => { e.unitCost = 60; } },
 qtyUp: { f: (o, l, e) => { e.quantity = 3; } }, qtyDown: { f: (o, l, e) => { e.quantity = 1; } }, qtyOver: { f: (o, l, e) => { e.quantity = 9; } }, qtyText: { f: (o, l, e) => { e.quantity = '2'; } },
 remove: { f: (o, l, e) => { l.components = l.components.filter(c => c !== e); } },
 replNew: { f: (o, l, e, i) => { l.components[l.components.indexOf(e)] = fresh(i); } },
 replNewNoId: { f: (o, l, e, i) => { const n = fresh(i); delete n.id; l.components[l.components.indexOf(e)] = n; } },
 replStock: { f: (o, l, e, i) => { l.components[l.components.indexOf(e)] = fresh(i, { source: 'STOCK', status: 'RESERVED', inventoryItemId: 'inv1', quantity: 1 }); } },
 replStockNoId: { f: (o, l, e, i) => { const n = fresh(i, { source: 'STOCK', status: 'RESERVED', inventoryItemId: 'inv1', quantity: 1 }); delete n.id; l.components[l.components.indexOf(e)] = n; } },
 addSame: { f: (o, l, e, i) => { l.components.push(fresh(i)); } }, addSameFirst: { f: (o, l, e, i) => { l.components.unshift(fresh(i)); } },
 addStockSame: { f: (o, l, e, i) => { l.components.unshift(fresh(i, { source: 'STOCK', status: 'RESERVED', inventoryItemId: 'inv1', quantity: 1 })); } },
 copyNewId: { f: (o, l, e) => { l.components.unshift({ ...e, id: 'cp' + Math.random() }); } }, copyNoLink: { f: (o, l, e) => { const c = { ...e, id: 'cp' + Math.random() }; drop(c); l.components.unshift(c); } }, copySame: { f: (o, l, e) => { l.components.unshift({ ...e }); } },
 moveQty: { f: (o, l, e) => { l.components = l.components.filter(c => c !== e); e.quantity = 1; o.items[1].components.unshift(e); }, order: 1 },
 moveLine: { f: (o, l, e) => { l.components = l.components.filter(c => c !== e); o.items[1].components.unshift(e); }, order: 1 },
 linkQty: { f: (o, l, e) => { drop(e); e.quantity = 1; } }, linkQtyUp: { f: (o, l, e) => { drop(e); e.quantity = 3; } },
 two1gone: { multi: 2, f: (o, l, e) => { l.components = l.components.filter(c => c !== e); } }, two2gone: { multi: 2, f: (o, l, e, i, es) => { l.components = l.components.filter(c => c !== es[1]); } },
 two1goneQty: { multi: 2, f: (o, l, e, i, es) => { l.components = l.components.filter(c => c !== e); es[1].quantity = 2; } },
 dbl1gone: { two: 1, f: (o, l, e) => { l.components = l.components.filter(c => c !== e); } }, dbl2gone: { two: 1, f: (o, l, e, i, es) => { l.components = l.components.filter(c => c !== es[1]); } },
 dbl1goneLink: { two: 1, f: (o, l, e, i, es) => { l.components = l.components.filter(c => c !== e); drop(es[1]); } }, dbl2goneLink: { two: 1, f: (o, l, e, i, es) => { l.components = l.components.filter(c => c !== es[1]); drop(e); } },
 dblSwapLink: { two: 1, f: (o, l, e, i, es) => { es.forEach(drop); l.components.reverse(); } }, dblSwapLinks: { two: 1, f: (o, l, e, i, es) => { const a = es.map(x => LINK.map(f => x[f])); LINK.forEach((f, k) => { es[0][f] = a[1][k]; es[1][f] = a[0][k]; }); } },
 dblSwap: { two: 1, f: (o, l) => { l.components.reverse(); } }, dblMove: { two: 1, order: 1, f: (o, l, e, i, es) => { l.components = l.components.filter(c => c !== es[1]); o.items[1].components.unshift(es[1]); } },
 stale: { stale: 1, f: (o, l, e) => { e.notes = 'late'; } }, staleSame: { stale: 1, f: () => {} },
 stalePo: { stalePo: 1, f: (o, l, e) => { e.notes = 'late'; } }, statusCancel: { f: (o, l, e) => { e.status = 'CANCELLED'; } }, statusOrdered: { f: (o, l, e) => { e.status = 'ORDERED'; } }, po: { f: (o, l, e) => { e.poNumber = 'PO-X'; } }, sup: { f: (o, l, e) => { e.supplierId = 's2'; e.supplierName = 'Beta'; } },
 moveSup: { order: 1, f: (o, l, e) => { l.components = l.components.filter(c => c !== e); e.supplierId = 's1'; e.supplierName = 'Alpha'; o.items[1].components.unshift(e); } }, moveNoMark: { order: 1, f: (o, l, e) => { l.components = l.components.filter(c => c !== e); delete e.issuedPoNumber; delete e.issuedToId; o.items[1].components.unshift(e); } }, moveLink: { order: 1, f: (o, l, e) => { l.components = l.components.filter(c => c !== e); drop(e); o.items[1].components.unshift(e); } }, moveStale: { order: 1, stale: 1, f: (o, l, e) => { l.components = l.components.filter(c => c !== e); o.items[1].components.unshift(e); } }, moveNewId: { order: 1, f: (o, l, e) => { l.components = l.components.filter(c => c !== e); e.id = 'mv' + Math.random(); o.items[1].components.unshift(e); } },
 lineGone: { order: 1, f: (o, l, e) => { o.items.shift(); o.items[0].components.push(e); } }, twoMoveOne: { multi: 2, order: 1, f: (o, l, e, i, es) => { l.components = l.components.filter(c => c !== es[1]); o.items[1].components.unshift(es[1]); } }, unsure: { two: 1, f: (o, l, e, i, es) => { l.components = l.components.filter(c => c !== e); drop(es[1]); delete es[1].sendPoId; es[1].quantity = 1; } },
 lineQty: { f: (o, l) => { l.quantity = 3; } },
};
const NO400 = /^(po|statusCancel|qtyOver|dblSwapLinks|unsure)$/, ID400 = /^(po|statusCancel|statusOrdered|stale|staleSame|moveStale|qtyOver|copySame)$/; let n = 0, bad = 0;
const jobs = []; for (const mt of ['same', 'diff']) for (const t of ['OUTSOURCING', 'MANUFACTURING', 'TRADING']) for (const id of ['id', 'noid']) for (const way of ['order', 'line']) for (const e in E) {
 if (E[e].order && way === 'line') continue; if (!E[e].two && mt === 'diff') continue; const k = `${t.slice(0, 3)} ${id} ${way} ${e}${E[e].two ? ' po-' + mt : ''}`; if (only.test(k)) jobs.push({ t, id, way, e, k, mt, ...E[e] }); }
{ const [k, m] = (process.env.CH || '0/1').split('/').map(Number); jobs.splice(0, jobs.length, ...jobs.filter((_, x) => x % m === k)); }
for (let a = 0; a < jobs.length; a += 40) { const js = jobs.slice(a, a + 40); await S.run(js.flatMap((j, i) => [
  ...['S', 'R'].map(s => order(s + i, [line('T', 'OUTSOURCING', [part((s === 'S' ? 'a' : 'b') + i, { status: 'AWARDED', awardId: 'aw1', quantity: 5, description: 'thing' + i, componentNumber: 'C' })], { quantity: 5 })], { isStockOrder: true, customerName: 'Internal Stock' })),
  order('W' + i, [line('L', j.t, [part('own' + i, { status: 'NEW', ...NO, description: 'own' })], { description: 'goods' }), line('L2', j.t, [part('own2' + i, { status: 'NEW', ...NO, description: 'own2' })], { description: 'goods2' })])]), [], async (h) => { for (const [i, j] of js.entries()) {
  const act = (o, c, p) => h.call('POST', `/api/v1/orders/${o}${i}/dispatch-action`, { action: c, payload: p }), U = '/api/v1/orders/W' + i, notes = [];
  const must = async (name, r) => { r = await r; if (r.code > 201) notes.push(`SETUP ${name} ${r.code} ${String(r.body.error).slice(0, 90)}`); };
  const alloc = (s, q) => { const c = (s === 'S' ? 'a' : 'b') + i; return act('W', 'allocate-stock-component', { itemId: 'L', stockOrderId: s + i, stockItemId: 'T', stockCompId: c, stockComponentId: c, quantity: q, allocateQty: q, remainderQty: 0 }); };
  const issue = (s) => act(s, 'issue-po-batch', { components: [(s === 'S' ? 'a' : 'b') + i], poNumber: j.mt === 'same' ? 'PO-' + i : 'PO-' + s + i, contractNumber: 'CN', contractStartDate: '2026-01-01' });
  if (!j.stalePo) await must('issue', issue('S')); if (j.two) await must('issue2', issue('R'));
  await must('alloc', alloc('S', 2)); if (j.multi) await must('alloc2', alloc('S', 1)); if (j.two) await must('allocR', alloc('R', 3));
  let old = structuredClone(h.order('W' + i));
  const mut = (fn) => { const d = h.db(); for (const c of d.orders.flatMap(o => ['S' + i, 'R' + i, 'W' + i].includes(o.id) ? o.items.flatMap(l => l.components) : [])) if (/^thing/.test(c.description)) fn(c); fs.writeFileSync(h.file, J(d)); return new Promise(k => setTimeout(k, 25)); };
  if (j.id === 'noid') { await mut(c => { if (c.allocatedFromStockOrderId) delete c.id; }); old = structuredClone(h.order('W' + i)); }
  if (j.stalePo) await must('issue', issue('S')); if (j.stale) await mut(c => { c.status = 'RUNNING_CONTRACT'; });
  const sh = () => { const w = h.order('W' + i).items.flatMap((l, n) => (l.components || []).filter(c => !/^own/.test(c.description)).map(c => `${n}:${c.status}/${c.poNumber ?? '-'}/${c.source === 'STOCK' ? 'ST' : ''}${c.quantity}${c.issuedPoNumber ? 'm' : ''}${c.supplierId ? '!' : ''}<${(c.allocatedFromStockOrderId || '-').replace(/\d+/, '')}`)).sort().join(' '); const q = (s) => h.order(s + i).items[0].components.reduce((t, c) => t + Number(c.quantity), 0); const d = h.db(); return `S${q('S')}${j.two ? ' R' + q('R') : ''} [${w}] owed ${Math.round(S.computePayables({ ...d, orders: d.orders.filter(o => o.id.slice(1) === String(i)) }).total)}`.replaceAll('-' + i, '').replaceAll(String(i) + '/', '/'); };
  const total = () => { const d = h.db(); return Math.round(S.computePayables({ ...d, orders: d.orders.filter(o => o.id.slice(1) === String(i)) }).total); }, was = total();
  const judge = (at) => { const units = h.order('W' + i).items.flatMap(l => l.components || []); for (const s of j.two ? ['S', 'R'] : ['S']) { const held = units.filter(c => c.allocatedFromStockOrderId === s + i).reduce((t, c) => t + Number(c.quantity), 0), free = h.order(s + i).items[0].components.reduce((t, c) => t + Number(c.quantity), 0); if (held + free !== 5) notes.push(`${at}: ${s} ${free} + ${held} is not 5`); }
   for (const c of units) if (c.poNumber && (!c.allocatedFromStockOrderId || c.issuedPoNumber !== c.poNumber || c.supplierId || c.supplierName)) notes.push(`${at}: a unit with a PO number lost its link or mark`); if (total() !== was) notes.push(`${at}: owed ${was} -> ${total()}`); };
  const o = old, l = o.items[0], es = l.components.filter(c => /^thing/.test(c.description)); if (!es[0]) { console.log(j.k, 'NO PART', notes.join()); continue; }
  j.f(o, l, es[0], i, es); const r = j.way === 'order' ? await h.call('PUT', U, o) : await h.call('PUT', U + '/items/L', l);
  const one = sh(); judge('edit'); await h.call('PUT', U, h.order('W' + i)); const two = sh(); judge('next save'); if ((r.code === 400) !== (j.id === 'id' ? ID400 : NO400).test(j.e)) notes.push('answer ' + r.code); n++; if (notes.length) bad++;
  if (process.env.V || notes.length) console.log(`${notes.length ? 'BAD ' : 'ok  '}${j.k}: ${r.code} ${one}${two !== one ? ' NEXT ' + two : ''}${notes.length ? ' ' + notes.join('; ') : ''}${r.code > 201 ? ' | ' + String(r.body.error).slice(0, 130) : ''}`); } }); } console.log(`${n - bad} of ${n} passed`); process.exit(0);
