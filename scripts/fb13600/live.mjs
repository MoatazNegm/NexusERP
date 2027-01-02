// FB13600 to FB13607 and FB13609: node live.mjs <app tree with npm packages> [port] [S: | K:]   S = what must be kept, K = what must stay as it is.
// Ends with ALL OK, or exit 1.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { line, order, part, rec, start, T } from '../fb13590/server.mjs';
const sheets = () => ({ costSheetFile: 'uploads/cost_sheets/b.csv', costSheetFileName: 'b.csv', costSheetText: 'typed 1', costSheets: [rec('a'), rec('b')], costSheetEditableCells: ['B2'], costSheetCellColors: { B2: 'red' }, workingResourceCount: 3, realCost: 77, invoiceTotal: 88 });
const gone = { ...rec('gone'), removedAt: '2026-01-03T00:00:00.000Z', removedBy: 'kim' };
const PF = { costSheetFile: 'uploads/cost_sheets/p.csv', costSheetFileName: 'p.csv', costSheets: [rec('prec')] };
const orders = [], cases = [];
const add = (name, make, run) => { const id = 'o' + orders.length; orders.push(make(id)); cases.push({ id, name, run }); };
const two = (l = sheets(), p = {}, over = {}) => id => order(id, [line(id + '_l1', l, part(id + '_p1', p), part(id + '_p2')), line(id + '_l2', {}, part(id + '_q1'))], over);
const kept = h => h.removedCostSheets || [];
const files = h => kept(h).map(e => e.fileData).filter(Boolean);
const put = (x, o) => x.http('PUT', '/api/v1/orders/' + x.id, o);
const text = (x, t) => x.act('update-cost-sheet-text', { itemId: x.id + '_l1', costSheetText: t });
const now = (x, e) => { x.is(e?.removedBy, 'adm1', 'by'); x.yes(Date.now() - Date.parse(e?.removedAt) < 60000, 'at'); };
const wholeLine = (x, o, more = 0) => {
  x.same(files(o), [...(more ? ['uploads/cost_sheets/gone.csv'] : []), 'uploads/cost_sheets/a.csv', 'uploads/cost_sheets/b.csv']);
  const st = kept(o).filter(e => !e.fileData); x.is(st.length, 1, 'state entries'); const s = sheets(); for (const f of Object.keys(s)) if (f !== 'costSheets') x.same(st[0]?.[f], s[f], f);
  kept(o).forEach(e => { x.is(e.fromItemId, x.id + '_l1'); x.is(e.fromItemDescription, 'thing ' + x.id + '_l1'); if (e.id !== 'cs_gone') now(x, e); });
  if (more) x.same([kept(o)[0].removedBy, kept(o)[0].removedAt], ['kim', gone.removedAt], 'own marks stay');
  x.is(kept(o).find(e => e.id === 'cs_a')?.realCost, 77, 'figures of the record');
};

add('S: a deleted line leaves all its sheets on the order', two({ ...sheets(), removedCostSheets: [gone] }), async x => { x.ok(await x.http('DELETE', `/api/v1/orders/${x.id}/items/${x.id}_l1`)); x.is(x.o().items.length, 1); wholeLine(x, x.o(), 1); x.yes(fs.existsSync(path.join(x.dir, 'up/cost_sheets/a.csv')), 'the uploaded file stays'); });
add('S: a save without the line', two({ ...sheets(), removedCostSheets: [gone] }), async x => { const o = x.o(); o.items.shift(); x.ok(await put(x, o)); wholeLine(x, x.o(), 1); x.is('removedCostSheets' in x.o().items[0], false); });
add('S: the deleted line has a file no record holds', two({ costSheetFile: 'uploads/cost_sheets/old.csv', costSheetFileName: 'old.csv' }), async x => { x.ok(await x.http('DELETE', `/api/v1/orders/${x.id}/items/${x.id}_l1`)); x.same(files(x.o()), ['uploads/cost_sheets/old.csv']); x.is(kept(x.o())[0]?.fileName, 'old.csv'); });
add('S: a new text keeps the old one, an unchanged one is not stored again', two(), async x => { for (const t of ['typed 1', 'typed 2', 'typed 2', 'typed 1', 'typed 2', '']) x.ok(await text(x, t)); const l = x.o().items[0]; x.same(kept(l).map(e => e.costSheetText), ['typed 1', 'typed 2']); now(x, kept(l)[0]); x.is('costSheetText' in l, false); });
add('S: a new upload keeps the old cell marks, with their file', two(), async x => { x.ok(await x.act('upload-cost-sheet', { itemId: x.id + '_l1', costSheetFile: 'uploads/cost_sheets/old.csv', costSheetFileName: 'old.csv', costSheetEditableCells: ['C3'] })); const l = x.o().items[0], e = kept(l); x.is(e.length, 1); x.same([e[0]?.costSheetEditableCells, e[0]?.costSheetCellColors, e[0]?.costSheetFile], [['B2'], { B2: 'red' }, 'uploads/cost_sheets/b.csv']); now(x, e[0]); x.same(l.costSheetEditableCells, ['C3']); x.is(l.costSheets.length, 3); });
add('S: replace all: the records (t249) and the marks, each once', two(), async x => { x.ok(await x.act('upload-cost-sheet', { itemId: x.id + '_l1', costSheetFile: 'uploads/cost_sheets/old.csv', costSheetFileName: 'old.csv', replaceWrongData: true })); const l = x.o().items[0]; x.same(files(l), ['uploads/cost_sheets/a.csv', 'uploads/cost_sheets/b.csv']); x.is(kept(l).length, 3); });
add('S: an order save that sends another or no text and no marks', two(), async x => { const o = x.o(); delete o.items[0].costSheetText; delete o.items[0].costSheetCellColors; delete o.items[0].costSheetEditableCells; x.ok(await put(x, o)); const e = kept(x.o().items[0]); x.is(e.length, 1); x.is(e[0]?.costSheetText, 'typed 1'); x.same(e[0]?.costSheetCellColors, { B2: 'red' }); });
add('S: a line save with another text', two(), async x => { x.ok(await x.http('PUT', `/api/v1/orders/${x.id}/items/${x.id}_l1`, { costSheetText: 'by line save' })); x.same(kept(x.o().items[0]).map(e => e.costSheetText), ['typed 1']); });
const partKept = (x, n = 2) => { const e = kept(x.o().items[0]).filter(r => r.fromPartId); x.same(e.map(r => r.fileData).sort(), ['uploads/cost_sheets/p.csv', 'uploads/cost_sheets/prec.csv'].slice(0, n)); e.forEach(r => { x.is(r.fromPartId, x.id + '_p1'); x.is(r.fromPartDescription, 'part ' + x.id + '_p1'); now(x, r); }); };
for (const [t, go] of [['an order save', x => { const o = x.o(); o.items[0].components.shift(); return put(x, o); }], ['a line save', x => { const l = x.o().items[0]; l.components.shift(); return x.http('PUT', `/api/v1/orders/${x.id}/items/${x.id}_l1`, l); }],
  ['the remove action', x => x.act('remove-component', { itemId: x.id + '_l1', compId: x.id + '_p1' })], ['a roll back to Logged', x => x.act('rollback-to-logged', { reason: 'r' })]])
  add('S: the files of a part that goes by ' + t, two({}, PF), async x => { x.ok(await go(x)); partKept(x); });
add('S: an order save that drops only the file fields of a part', two({}, PF), async x => { const o = x.o(); delete o.items[0].components[0].costSheetFile; delete o.items[0].components[0].costSheets; x.ok(await put(x, o)); partKept(x); });
add('S: another file on the part', two({}, PF), async x => { x.ok(await x.act('update-component', { itemId: x.id + '_l1', compId: x.id + '_p1', updates: { costSheetFile: 'uploads/cost_sheets/new.csv' } })); partKept(x, 1); });
add('S: another line type empties the parts', id => order(id, [line(id + '_l1', { productionType: 'TRADING' }, part(id + '_p1', PF))]), async x => { x.ok(await x.act('set-production-type', { itemId: x.id + '_l1', type: 'MANUFACTURING' })); partKept(x); });
add('S: a deleted line with a part that holds a file', two({}, PF), async x => { x.ok(await x.http('DELETE', `/api/v1/orders/${x.id}/items/${x.id}_l1`)); x.same(kept(x.o()).map(e => [e.fromItemId, e.fromPartId]), [[x.id + '_l1', x.id + '_p1'], [x.id + '_l1', x.id + '_p1']]); });
add('S: a roll back stores each thing once (with and without t254)', two(sheets(), PF), async x => { x.ok(await x.act('rollback-to-logged', { reason: 'r' })); const l = x.o().items[0]; x.is(kept(l).filter(e => e.costSheetText === 'typed 1').length, 1, 'text'); x.is(kept(l).filter(e => e.costSheetEditableCells).length, 1, 'marks'); x.is(files(l).length, new Set(files(l)).size); partKept(x); });
add('S: an old copy brings the line back, it is deleted again: nothing lost or doubled', two(), async x => { const old = x.o(); delete old.recordRev; x.ok(await x.http('DELETE', `/api/v1/orders/${x.id}/items/${x.id}_l1`)); const one = kept(x.o()); x.ok(await put(x, old)); x.is(x.o().items.length, 2); x.same(kept(x.o()), one, 'after the old copy'); x.ok(await x.http('DELETE', `/api/v1/orders/${x.id}/items/${x.id}_l1`)); x.same(kept(x.o()), one, 'after the second delete'); x.is(one.length, 3); });
for (const [t, v] of [['empty', []], ['null', null], ['made up', [{ id: 'z' }]], ['left out', 'OUT']]) add('S: a later save cannot change the order\'s own list: ' + t, two(), async x => { x.ok(await x.http('DELETE', `/api/v1/orders/${x.id}/items/${x.id}_l1`)); const o = x.o(), was = kept(o); if (v === 'OUT') delete o.removedCostSheets; else o.removedCostSheets = v; x.ok(await put(x, o)); x.same(kept(x.o()), was); x.is(was.length, 3); });
add('S: 20 saves of two old copies do not let the list grow', two(), async x => { const a = x.o(), b = x.o(); b.items[0].costSheetText = 'other'; b.items[0].costSheetEditableCells = ['Z9']; for (let i = 0; i < 10; i++) { x.ok(await put(x, b)); x.ok(await put(x, a)); } x.is(kept(x.o().items[0]).length, 2); });
add('S: three old copies saved in turn, again and again, do not let the lists grow', two({ costSheetFile: 'uploads/cost_sheets/old.csv', costSheetFileName: 'old.csv', costSheetText: 'one', costSheetEditableCells: ['B2'] }), async x => { const a = x.o(), b = x.o(), z = x.o(), n = []; Object.assign(b.items[0], { costSheetFile: 'uploads/cost_sheets/a.csv', costSheetText: 'two' }); z.items.shift();
  for (let i = 0; i < 6; i++) { for (const c of [b, z, a]) { const q = structuredClone(c); delete q.recordRev; x.ok(await put(x, q)); } n.push([x.o(), ...x.o().items].map(h => kept(h).length).join('/')); } x.same(n, n.map(() => n[0]), 'sizes'); const k = kept(x.o());
  x.same(files(x.o()).sort(), ['uploads/cost_sheets/a.csv', 'uploads/cost_sheets/old.csv']); x.same([...new Set(k.map(e => e.costSheetText).filter(Boolean))].sort(), ['one', 'two']); x.is(new Set(k.map(e => e.id)).size, k.length, 'ids'); });
const own = { costSheetText: 'order text', costSheetEditableCells: ['B2'], costSheetCellColors: { B2: 'red' } };
add('S: another text and other marks on the order itself', two({}, {}, own), async x => { const o = x.o(); Object.assign(o, { costSheetText: 'new', costSheetEditableCells: ['Z9'], costSheetCellColors: null }); x.ok(await put(x, o)); const e = kept(x.o()); x.is(e.length, 1); for (const f of Object.keys(own)) x.same(e[0]?.[f], own[f], f); now(x, e[0]); x.is('fromItemId' in (e[0] || {}), false); x.is(x.o().costSheetText, 'new'); });
add('S: 20 saves in turn of two texts of the order itself: two entries', two({}, {}, own), async x => { const a = x.o(), b = { ...x.o(), costSheetText: 'new' }; for (let i = 0; i < 10; i++) for (const c of [b, a]) { const q = structuredClone(c); delete q.recordRev; x.ok(await put(x, q)); } x.same(kept(x.o()).map(e => e.costSheetText), ['order text', 'new']); });
add('S: a roll back stores the text of the order itself once (with and without t254)', two({}, {}, own), async x => { x.ok(await x.act('rollback-to-logged', { reason: 'r' })); const e = kept(x.o()); x.same(e.map(r => r.costSheetText), ['order text']); x.same(e[0]?.costSheetCellColors, { B2: 'red' }); x.is('costSheetText' in x.o(), false); });

// Older orders: lines, and parts, that share an id. Each goes in turn; the address always takes the first one, so the lines are put in turn in its place.
const S = 'uploads/cost_sheets/', twinPart = k => part('P', { description: 'part ' + k, costSheetFile: `${S}${k}.csv`, costSheetFileName: k + '.csv', costSheets: [rec(k + 'r')] });
const twin = (k, id = 'L') => line(id, { description: 'line ' + k, costSheetFile: `${S}${k}.csv`, costSheetFileName: k + '.csv', costSheetText: 'text ' + k, costSheetEditableCells: ['MARK' + k], costSheets: [rec(k + 'h')], removedCostSheets: [{ ...rec(k + 'old'), removedAt: T, removedBy: 'kim' }] }, twinPart(k + '1'), twinPart(k + '2'));
const turned = (ids, i) => ids.map((id, n) => twin('abc'[n], id)).map((_, n, l) => l[(n + i) % l.length]);
const things = v => [...new Set(JSON.stringify(v).match(/(uploads\/cost_sheets\/|text |MARK)[^"]+/g))].sort();
const twinGone = (x, was, k) => { const o = x.o(), l = was.items[k], e = kept(o); x.same(things({ ...o, logs: [] }), things({ ...was, logs: [] }), 'all found again'); x.is(o.items.length, was.items.length - 1);
  const own = i => [i.id, i.description, i.costSheetFile, i.costSheetText, i.costSheets, i.removedCostSheets, i.components.map(p => [p.description, p.costSheetFile, p.costSheets])]; x.same(o.items.map(own), was.items.filter((_, n) => n !== k).map(own), 'the lines left');
  x.same(things(e), things(l), 'on the order'); e.forEach(r => x.same([r.fromItemId, r.fromItemDescription], [l.id, l.description], 'origin')); x.is(e.filter(r => r.costSheetText === l.costSheetText).length, 1, 'state'); };
for (const ids of [['L', 'L'], ['L', 'L', 'L'], [5, '5']]) for (let i = 0; i < ids.length; i++) {
  const t = `of ${ids.length} lines with the id ${[...new Set(ids.map(v => JSON.stringify(v)))].join(' and ')}, number ${i + 1}`;
  add(`S: ${t}, goes by its address`, id => order(id, turned(ids, i)), async x => { const was = x.o(); x.ok(await x.http('DELETE', `/api/v1/orders/${x.id}/items/${was.items[0].id}`)); twinGone(x, was, ids[0] === 5 ? was.items.findIndex(l => !x.o().items.some(n => n.description === l.description)) : 0); });
  add(`S: ${t}, goes by an order save`, id => order(id, turned(ids, 0)), async x => { const was = x.o(), o = x.o(); o.items.splice(i, 1); x.ok(await put(x, o)); twinGone(x, was, i); });
  add(`S: ${t}, goes by an order save that changes the others`, id => order(id, turned(ids, 0)), async x => { const was = x.o(), o = x.o(); o.items.splice(i, 1); o.items.forEach((l, n) => { l.costSheetText = 'text new ' + n; delete l.removedCostSheets; }); x.ok(await put(x, o)); const all = things({ ...x.o(), logs: [] }); x.same(things({ ...was, logs: [] }).filter(v => !all.includes(v)), [], 'lost'); });
}
for (const ids of [['L'], ['L', 'L']]) for (const k of [0, 1]) for (const [t, go] of [['an order save', (x, o) => { o.items[0].components.splice(k, 1); return put(x, o); }], ['a line save', (x, o) => { const l = o.items[0]; l.components.splice(k, 1); return x.http('PUT', `/api/v1/orders/${x.id}/items/L`, l); }]])
  add(`S: of two parts with one id on ${ids.length === 1 ? 'a line' : 'the first of two lines with one id'}, number ${k + 1} goes by ${t}`, id => order(id, turned(ids, 0)), async x => { const was = x.o(); x.ok(await go(x, x.o())); const o = x.o(), p = was.items[0].components[k], e = kept(o.items[0]).filter(r => r.fromPartId === 'P');
    x.same(things({ ...o, logs: [] }), things({ ...was, logs: [] }), 'all found again'); x.same(things(e), things(p), 'on the line'); e.forEach(r => x.is(r.fromPartDescription, p.description)); x.same(o.items[0].components.map(c => c.description), [was.items[0].components[1 - k].description]); });
add('K: unchanged and turned saves of lines with one id add nothing', id => order(id, turned(['L', 'L', 'L'], 0)), async x => { const was = things(x.o().items.map(kept)), n = x.o().items.map(l => kept(l).length); for (let i = 0; i < 4; i++) { const o = x.o(); if (i % 2) o.items.reverse(); x.ok(await put(x, o)); } x.same(x.o().items.map(l => [l.description, kept(l).map(r => r.id)]), ['a', 'b', 'c'].map(c => ['line ' + c, [`cs_${c}old`]])); x.same(things(x.o().items.map(kept)), was); x.same(x.o().items.map(l => kept(l).length), n); x.is(kept(x.o()).length, 0); });

add('K: saves that lose nothing add no list', two(sheets(), PF), async x => { x.ok(await put(x, x.o())); x.ok(await x.http('PUT', `/api/v1/orders/${x.id}/items/${x.id}_l1`, { description: 'other' })); x.ok(await x.http('POST', `/api/v1/orders/${x.id}/items`, line('n1', {}))); x.is(JSON.stringify(x.o()).includes('removedCostSheets'), false); });
add('K: a save of an order with a text of its own that stays', two({}, {}, own), async x => { const o = x.o(); o.items[0].description = 'other'; x.ok(await put(x, o)); x.is(x.o().costSheetText, 'order text'); x.is(JSON.stringify(x.o()).includes('removedCostSheets'), false); });
add('K: a part moved to another line keeps its file there', two({}, PF), async x => { const o = x.o(); o.items[1].components.push(o.items[0].components.shift()); x.ok(await put(x, o)); x.is(x.o().items[1].components.some(p => p.costSheetFile === PF.costSheetFile), true); x.is(JSON.stringify(x.o()).includes('removedCostSheets'), false); });
add('K: a line that gets another id', two({ costSheetText: 't', costSheetEditableCells: ['B2'] }), async x => { x.ok(await x.http('PUT', `/api/v1/orders/${x.id}/items/${x.id}_l1`, { id: x.id + '_l9' })); x.is(x.o().items[0].id, x.id + '_l9'); x.is(JSON.stringify(x.o()).includes('removedCostSheets'), false); });
add('K: a refused delete changes nothing', two(sheets(), { status: 'ORDERED', poNumber: 'PO-7', supplierId: 's1', supplierName: 'Alpha' }), async x => { const was = x.o(); x.is((await x.http('DELETE', `/api/v1/orders/${x.id}/items/${x.id}_l1`)).s, 400); x.same(x.o(), was); });
add('K: the history texts are as before', two(), async x => { x.ok(await text(x, 'n')); x.ok(await x.http('DELETE', `/api/v1/orders/${x.id}/items/${x.id}_l2`)); const t = x.o().logs.map(l => l.message); x.is(t.includes(`Line item removed: thing ${x.id}_l2`), true); x.is(t.includes(`Item INT-${x.id}-1: Cost sheet text updated`), true); x.is(t.some(m => /kept|removedCost/i.test(m)), false); });
add('K: odd older data: no crash', id => order(id, [line(id + '_l1', { costSheets: 'by hand', costSheetText: 5 }, null, part(id + '_p1', { costSheets: 'x' })), line(id + '_l2', {})]), async x => { x.ok(await x.http('DELETE', `/api/v1/orders/${x.id}/items/${x.id}_l1`)); x.is(x.o().items.length, 1); });
cases.push({ id: 'o0', name: 'S: backup and restore', run: async x => { const was = kept(x.o()); const b = await x.http('GET', '/api/v1/backup'); x.ok(b); x.is(was.length, 4); x.ok(await x.http('POST', '/api/v1/restore', b.j)); x.same(kept(x.o()), was); } });
const only = process.argv[4] || '';
const s = await start(process.argv[2], Number(process.argv[3] || 5490), orders);
let wrong = 0, n = 0;
try {
  for (const c of cases) {
    if (only && !c.name.startsWith(only)) continue;
    n++; const why = [];
    const x = { id: c.id, dir: s.dir, o: () => s.o(c.id), at: i => s.o(i), http: s.http, act: (a, p) => s.act(c.id, a, p), is: (a, b, t = '') => { if (a !== b) why.push(`got ${a}, want ${b} ${t}`); },
      same: (a, b, t = '') => { try { assert.deepEqual(a, b); } catch { why.push(`${t} got ${JSON.stringify(a)?.slice(0, 160)}, want ${JSON.stringify(b)?.slice(0, 160)}`); } }, yes: (v, t) => { if (!v) why.push(t); }, ok: r => { if (r.s > 299) why.push(`answer ${r.s} ${r.t.slice(0, 200)}`); } };
    try { await c.run(x); } catch (e) { why.push(e.message); }
    if (why.length) { wrong++; console.log('WRONG', c.name, '|', why.slice(0, 3).join(' | ')); }
  }
  console.log(`${n - wrong} of ${n} cases passed`); console.log(wrong || !n ? 'FAILED' : 'ALL OK');
  process.exitCode = wrong || !n ? 1 : 0;
} finally { s.stop(); }
