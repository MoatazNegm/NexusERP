// FB13590 to FB13597: node live.mjs <app tree with npm packages> [port] [S: | K:]   S = what a roll back to Logged must keep, K = what must stay as it is.
// Ends with ALL OK, or exit 1.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { line, order, part, rec, start, T } from './server.mjs';
// The checks. Each case has its own order(s); `sec` S = must be kept, K = must stay as it is.
const sheets = (p = '') => ({ costSheetFile: `uploads/cost_sheets/${p}b.csv`, costSheetFileName: p + 'b.csv', costSheetText: `TEXT-${p}1`, costSheets: [rec(p + 'a'), rec(p + 'b')], costSheetEditableCells: ['B2'], costSheetCellColors: { B2: 'red' }, workingResourceCount: 3, realCost: 77, invoiceTotal: 88 });
const LIVE = ['costSheetFile', 'costSheetFileName', 'costSheetText', 'costSheets', 'costSheetEditableCells', 'costSheetCellColors', 'workingResourceCount', 'realCost', 'invoiceTotal'];
const orders = [], cases = [];
const add = (name, make, run) => { const id = 'o' + orders.length; orders.push(make(id)); cases.push({ id, name, run }); };
const plain = (over = {}, l = {}) => id => order(id, [line(id + '_l1', l, part(id + '_p1'))], over);
const files = h => (h.removedCostSheets || []).map(e => e.fileData).filter(Boolean);
const state = h => (h.removedCostSheets || []).filter(e => !e.fileData);
const back = (x, reason = 'made-up reason', more = {}) => x.act('rollback-to-logged', { reason, ...more });
const marked = (x, e, why = 'made-up reason') => { x.is(e.removedBy, 'adm1', 'by'); x.is(e.removedReason, why, 'reason'); x.is(new Date(e.removedAt).toISOString(), e.removedAt, 'at'); };
const wholeState = (x, h, p = '') => { x.is(state(h).length, 1, 'state entries'); const e = state(h)[0] || {}; const s = sheets(p); for (const f of LIVE) if (f !== 'costSheets') x.same(e[f], s[f], f); marked(x, e); };

add('S: line: records, text, marks, figures', plain({}, sheets()), async x => { x.ok(await back(x)); const l = x.o().items[0]; x.same(files(l), ['uploads/cost_sheets/a.csv', 'uploads/cost_sheets/b.csv']); x.is(l.removedCostSheets[0]?.realCost, 77); x.is(l.removedCostSheets[0]?.uploadedAt, T); marked(x, l.removedCostSheets[0]); wholeState(x, l); });
add('S: the order itself', plain(sheets('ord')), async x => { x.ok(await back(x)); const o = x.o(); x.same(files(o), ['uploads/cost_sheets/orda.csv', 'uploads/cost_sheets/ordb.csv']); wholeState(x, o, 'ord'); });
add('S: older line, a file no record holds', plain({}, { costSheetFile: 'uploads/cost_sheets/old.csv', costSheetFileName: 'old.csv' }), async x => { x.ok(await back(x)); const l = x.o().items[0]; x.same(files(l), ['uploads/cost_sheets/old.csv']); x.is(l.removedCostSheets[0]?.fileName, 'old.csv'); marked(x, l.removedCostSheets[0] || {}); x.yes(fs.existsSync(path.join(x.dir, 'up/cost_sheets/old.csv')), 'the uploaded file stays'); });
add('S: no reason given', plain({}, { costSheetText: 'typed' }), async x => { x.ok(await x.act('rollback-to-logged', {})); x.is(x.o().items[0].removedCostSheets?.[0]?.removedReason, 'Manual rollback'); });
add('S: as a blanket order', plain({}, sheets()), async x => { x.ok(await back(x, 'made-up reason', { isBlanket: true })); wholeState(x, x.o().items[0]); });
add('S: a second roll back keeps the first one\'s records', plain(sheets('ord'), sheets()), async x => {
  x.ok(await back(x)); const one = x.o(); const first = one.items[0].removedCostSheets || [], firstO = one.removedCostSheets || [];
  x.ok(await x.http('PUT', '/api/v1/orders/' + x.id, { ...one, status: 'TECHNICAL_REVIEW' })); // Order Management updates it
  x.ok(await x.act('update-cost-sheet-text', { itemId: x.id + '_l1', costSheetText: 'typed later' }));
  x.ok(await x.act('upload-cost-sheet', { itemId: x.id + '_l1', costSheetFile: 'uploads/cost_sheets/p.csv', costSheetFileName: 'p.csv' }));
  x.ok(await back(x, 'second')); const l = x.o().items[0], rest = (l.removedCostSheets || []).slice(first.length);
  x.same((l.removedCostSheets || []).slice(0, first.length), first); x.yes(first.length === 3, 'first ' + first.length); x.same(x.o().removedCostSheets, firstO);
  x.same(rest.map(e => e.fileData || e.costSheetText), ['uploads/cost_sheets/p.csv', 'typed later']); rest.forEach(e => marked(x, e, 'second'));
});
for (const [t, v] of [['as read', undefined], ['empty list', []], ['null', null], ['made-up entries', [{ id: 'z', fileData: 'made-up.csv' }]], ['left out (older browser)', 'OUT']])
  add('S: later saves cannot lose or change them: ' + t, plain(sheets('ord'), sheets()), async x => {
    x.ok(await back(x)); const was = x.o(), set = h => { if (v === 'OUT') delete h.removedCostSheets; else if (v !== undefined) h.removedCostSheets = v; return h; };
    const copy = structuredClone(was); set(copy); set(copy.items[0]); x.ok(await x.http('PUT', '/api/v1/orders/' + x.id, copy));
    x.ok(await x.http('PUT', `/api/v1/orders/${x.id}/items/${x.id}_l1`, set(structuredClone(x.o().items[0]))));
    x.same(x.o().removedCostSheets, was.removedCostSheets, 'order'); x.same(x.o().items[0].removedCostSheets, was.items[0].removedCostSheets, 'line'); x.is((was.items[0].removedCostSheets || []).length, 3); x.is((was.removedCostSheets || []).length, 3);
  });
add('S: a cancelled order that is reopened', plain({}, sheets()), async x => { x.ok(await x.act('reject-order', { reason: 'no' })); x.ok(await back(x)); const l = x.o().items[0]; x.is(x.o().status, 'LOGGED'); x.is(files(l).length, 2); wholeState(x, l); });
add('S: odd older history (no list) is kept and stops nothing', plain({}, { costSheets: { old: 'kept by hand' } }), async x => { x.ok(await back(x)); x.same(x.o().items[0].removedCostSheets?.[0]?.costSheets, { old: 'kept by hand' }); });
add('S: many lines, each its own', id => order(id, Array.from({ length: 40 }, (_, i) => line(`${id}_l${i}`, { costSheetText: 'typed ' + i }, part(`${id}_p${i}`)))), async x => { x.ok(await back(x)); const e = x.o().items.flatMap(l => l.removedCostSheets || []); x.same(e.map(r => r.costSheetText), Array.from({ length: 40 }, (_, i) => 'typed ' + i)); x.is(new Set(e.map(r => r.id)).size, 40, 'ids'); });

add('K: the live fields are gone, parts and log as before', plain(sheets('ord'), sheets()), async x => { x.ok(await back(x)); const o = x.o(); for (const f of LIVE) { x.is(f in o, false, 'order ' + f); x.is(f in o.items[0], false, 'line ' + f); } x.same(o.items[0].components, []); x.is(o.items[0].pricePerUnit, 5000); x.is(o.status, 'LOGGED'); x.same(o.logs.map(l => l.message), ['Rollback to Logged (Standard Order): SLA reset from scratch, BoM components and cost sheets cleared. Reason: made-up reason']); });
add('K: without cost sheets no list appears', plain(), async x => { x.ok(await back(x)); x.is('removedCostSheets' in x.o(), false); x.is('removedCostSheets' in x.o().items[0], false); });
add('K: a refused roll back changes nothing', plain({ status: 'LOGGED', technicalReviewFinishedAt: undefined, technicalReviewStartedAt: undefined }, sheets()), async x => { const was = x.o(); x.is((await back(x)).s, 400); x.same(x.o(), was); });
add('K: a new sheet after the roll back starts from nothing', plain({}, sheets()), async x => { x.ok(await back(x)); x.ok(await x.http('PUT', '/api/v1/orders/' + x.id, x.o())); x.ok(await x.act('upload-cost-sheet', { itemId: x.id + '_l1', costSheetFile: 'uploads/cost_sheets/p.csv', costSheetFileName: 'p.csv' })); const l = x.o().items[0]; x.is(l.costSheets.length, 1); x.is(l.costSheetFile, 'uploads/cost_sheets/p.csv'); x.is('costSheetText' in l, false); x.is(l.workingResourceCount, 1); });
add('S: a new order brings no removed list', plain(), async x => { const o = { ...order('n' + x.id, [line('nl1', { removedCostSheets: [{ id: 'z' }] })], { status: undefined, removedCostSheets: [{ id: 'z' }] }) }; const r = await x.http('POST', '/api/v1/orders', o); x.ok(r); x.is('removedCostSheets' in x.at('n' + x.id), false, 'order'); x.is('removedCostSheets' in x.at('n' + x.id).items[0], false, 'line'); });
// added at the merge (t249, t252 and t254 together)
add('S: a file renamed by a save keeps the name given last', plain({}, { ...sheets(), costSheetText: undefined, costSheetEditableCells: undefined, costSheetCellColors: undefined, workingResourceCount: undefined, realCost: undefined, invoiceTotal: undefined, costSheetFileName: 'renamed by hand.csv' }), async x => { x.ok(await back(x)); const l = x.o().items[0], e = l.removedCostSheets || []; x.is(e.length, 3); x.is(e.at(-1)?.costSheetFileName, 'renamed by hand.csv'); x.is(e.at(-1)?.costSheetFile, 'uploads/cost_sheets/b.csv'); e.forEach(r => marked(x, r)); });
add('S: empty entries in the history and in the kept list', plain({}, { ...sheets(), costSheets: [null, rec('a'), rec('b')], removedCostSheets: [null, rec('old')] }), async x => { x.ok(await back(x)); const l = x.o().items[0], e = (l.removedCostSheets || []).filter(Boolean); x.same(files(l), ['uploads/cost_sheets/old.csv', 'uploads/cost_sheets/b.csv']); x.same(e.at(-1)?.costSheets, [null, rec('a'), rec('b')]); x.is(e.at(-1)?.removedReason, 'made-up reason'); x.is(e.at(-1)?.costSheetText, 'TEXT-1'); });
add('S: removed, replaced, uploaded again, then rolled back', plain({}, { costSheetFile: 'uploads/cost_sheets/old.csv', costSheetFileName: 'old.csv', costSheets: [rec('a'), rec('b')] }), async x => {
  const it = { itemId: x.id + '_l1' }, up = (n, m) => x.act('upload-cost-sheet', { ...it, costSheetFile: `uploads/cost_sheets/${n}.csv`, costSheetFileName: n + '.csv', ...m }), older = x.o();
  x.ok(await x.act('delete-cost-sheet-record', { ...it, recordId: 'cs_b' })); x.ok(await up('p')); x.ok(await up('ord', { replaceWrongData: true })); x.ok(await back(x));
  const all = ['old', 'a', 'b', 'p', 'ord'].map(n => `uploads/cost_sheets/${n}.csv`), got = () => { const l = x.o().items[0]; return [l.costSheetFile, ...(l.costSheets || []).map(r => r.fileData), ...files(l)]; };
  x.same(all.filter(f => !got().includes(f)), []); x.ok(await x.http('PUT', '/api/v1/orders/' + x.id, { ...older, status: x.o().status })); x.same(all.filter(f => !got().includes(f)), [], 'after an older copy');
});
// last: a backup holds the kept records and a restore brings them back
cases.push({ id: 'o0', name: 'S: backup and restore', run: async x => { const was = x.o().items[0].removedCostSheets; const b = await x.http('GET', '/api/v1/backup'); x.ok(b); x.is((was || []).length, 3); x.ok(await x.http('POST', '/api/v1/restore', b.j)); x.same(x.o().items[0].removedCostSheets, was); } });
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
