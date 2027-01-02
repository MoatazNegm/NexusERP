import test from 'node:test';
import assert from 'node:assert/strict';
import { costSheetRecords, keepRemovedCostSheets, markCostSheetsRemoved, unrecordedFileOf } from '../shared/removedCostSheets.js';

const rec = (id) => ({ id, fileName: id + '.csv', fileData: 'f/' + id + '.csv', realCost: 20 });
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
