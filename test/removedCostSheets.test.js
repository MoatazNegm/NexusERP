import test from 'node:test';
import assert from 'node:assert/strict';
import { costSheetRecords, keepDroppedCostSheets, keepRemovedCostSheets, markCostSheetsRemoved, unrecordedFileOf } from '../shared/removedCostSheets.js';

const rec = (id) => ({ id, fileName: id + '.csv', fileData: 'f/' + id + '.csv', realCost: 20 });
const line = (more = {}) => ({ id: 'l1', costSheets: [rec('a'), rec('b')], costSheetFile: 'f/old.csv', costSheetFileName: 'old.csv', ...more });
const gone = (l) => (Array.isArray(l.removedCostSheets) ? l.removedCostSheets : []).map(r => r?.fileData).filter(Boolean);

test('t249: what is taken out of use stays, marked with who and when, after what was there', () => {
  const l = { removedCostSheets: [rec('x')] };
  markCostSheetsRemoved(l, [rec('a'), null, 'f/plain.csv'], 'sam');
  assert.deepEqual(gone(l), ['f/x.csv', 'f/a.csv', 'f/plain.csv']);
  const { removedAt, removedBy, ...kept } = l.removedCostSheets[1];
  assert.deepEqual(kept, rec('a')); assert.equal(removedBy, 'sam'); assert.equal(new Date(removedAt).toISOString(), removedAt);
});
test('t249: a current file that no record holds gets a record, odd entries never stop it', () => {
  for (const odd of [undefined, null, [null], 'x', { a: 1 }]) assert.equal(unrecordedFileOf({ costSheets: odd, costSheetFile: 'f/o.csv', costSheetFileName: 'o.csv' }, 'f/n.csv').fileData, 'f/o.csv');
  assert.equal(unrecordedFileOf({ costSheets: [null, rec('a')], costSheetFile: 'f/a.csv' }, 'f/n.csv'), null);
  assert.equal(unrecordedFileOf({ costSheets: ['f/a.csv'], costSheetFile: 'f/a.csv' }, 'f/n.csv'), null);
});
test('t249: empty entries of a history are no records', () => {
  assert.deepEqual(costSheetRecords([null, rec('a'), undefined, '']), [rec('a')]);
  for (const odd of [undefined, null, 'x', {}]) assert.deepEqual(costSheetRecords(odd), []);
});
test('t249: a save finds the line also when its id comes back as text', () => {
  const sent = [{ id: 'new' }, { id: '5' }];
  keepRemovedCostSheets([{ id: 5, removedCostSheets: [rec('a')] }], sent);
  assert.deepEqual(sent.map(gone), [[], ['f/a.csv']]);
});
test('t252: an unnamed current file is kept once it is replaced or cleared, with who and when', () => {
  for (const costSheetFile of ['f/a.csv', '', null, undefined]) {
    const l = line({ costSheetFile });
    keepDroppedCostSheets(line(), l, 'sam');
    assert.deepEqual(gone(l), ['f/old.csv']);
    const [r] = l.removedCostSheets;
    assert.equal(r.fileName, 'old.csv'); assert.equal(r.removedBy, 'sam'); assert.ok(r.id);
    assert.equal(new Date(r.removedAt).toISOString(), r.removedAt);
  }
});
test('t252: records that left the history are kept as they were, in their order, before the file', () => {
  const l = line({ costSheets: [], costSheetFile: null });
  keepDroppedCostSheets(line(), l, 'sam');
  assert.deepEqual(gone(l), ['f/a.csv', 'f/b.csv', 'f/old.csv']);
  const { removedAt, removedBy, ...kept } = l.removedCostSheets[0];
  assert.deepEqual(kept, rec('a'));
});
test('t252: nothing lost: no entry and no key; a named file is not kept twice', () => {
  const same = line(); keepDroppedCostSheets(line(), same, 'sam');
  assert.equal('removedCostSheets' in same, false);
  const named = line({ costSheetFile: null }); keepDroppedCostSheets(line({ costSheetFile: 'f/b.csv' }), named, 'sam');
  assert.equal('removedCostSheets' in named, false);
  const again = line({ costSheets: [rec('a')], removedCostSheets: [rec('b')] }); keepDroppedCostSheets(line(), again, 'sam');
  assert.deepEqual(gone(again), ['f/b.csv']);
});
test('t252: odd lists never stop it', () => {
  for (const odd of [undefined, null, 'x', [null], {}]) {
    const l = line({ costSheets: odd, removedCostSheets: odd, costSheetFile: null });
    keepDroppedCostSheets(line({ costSheets: odd }), l, 'sam');
    assert.deepEqual(gone(l), ['f/old.csv']);
  }
});
test('t252: a save: by id, else by position with equal counts, never to another line; the sent list is ignored', () => {
  const stored = [line({ removedCostSheets: [rec('x')] }), { id: 'l2', costSheetFile: 'f/two.csv' }];
  const was = structuredClone(stored);
  const save = (...ids) => { const sent = ids.map(id => ({ id, removedCostSheets: [rec('z')] })); keepRemovedCostSheets(stored, sent, 'sam'); return sent.map(gone); };
  const one = ['f/x.csv', 'f/a.csv', 'f/b.csv', 'f/old.csv'];
  assert.deepEqual(save('l2', 'l1'), [['f/two.csv'], one]);
  assert.deepEqual(save('l2'), [['f/two.csv']]);
  assert.deepEqual(save('n', 'l2'), [one, ['f/two.csv']]);
  assert.deepEqual(save('l2', 'n'), [['f/two.csv'], []]);
  assert.deepEqual(stored, was);
});
test('t252: an odd history that a save takes away stays stored too, once', () => {
  for (const [odd, kept] of [['f/x.csv', { fileData: 'f/x.csv' }], [{ old: 'by hand' }, { old: 'by hand' }], [[null, 'f/x.csv'], { fileData: 'f/x.csv' }]]) {
    const l = { costSheets: [] };
    keepDroppedCostSheets({ costSheets: odd }, l, 'sam'); keepDroppedCostSheets({ costSheets: odd }, l, 'sam');
    const [{ removedAt, removedBy, ...rest }, ...more] = l.removedCostSheets;
    assert.deepEqual([rest, more], [kept, []]);
  }
  const two = { costSheets: [] };
  keepDroppedCostSheets({ costSheets: [{ note: 1 }, { note: 2 }, {}] }, two, 'sam');
  assert.deepEqual(two.removedCostSheets.map(r => r.note), [1, 2]);
});
test('t252: an odd removed list survives a save', () => {
  const sent = [{ id: 'l1' }];
  keepRemovedCostSheets([{ id: 'l1', removedCostSheets: { old: 1 } }], sent, 'sam');
  assert.deepEqual(sent[0].removedCostSheets, { old: 1 });
});
test('t256: lines that share an id keep their files in their order, records with empty ids are compared whole', () => {
  const stored = ['1', '2', '3'].map(k => ({ id: 'same', costSheetFile: `f/${k}.csv`, costSheets: [] }));
  const sent = [{ id: 'same', costSheetFile: 'f/1.csv' }, { id: 'same', costSheetFile: 'f/new.csv' }];
  keepRemovedCostSheets(stored, sent, 'sam');
  assert.deepEqual(sent.map(gone), [[], ['f/2.csv']]);
  const l = { costSheets: [] };
  keepDroppedCostSheets({ costSheets: [{ id: '', fileData: '', note: 1 }, { id: '', fileData: '', note: 2 }] }, l, 'sam');
  assert.deepEqual(l.removedCostSheets.map(r => r.note), [1, 2]);
});
