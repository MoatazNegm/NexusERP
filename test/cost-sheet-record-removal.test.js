import test from 'node:test';
import assert from 'node:assert/strict';
import { actionRefusal, STAGES } from '../shared/orderStatusRules.js';

const who = { roles: ['admin'] };
const closed = ['IN_HOLD', 'REJECTED'];
const run = (action, from, w = who) => actionRefusal(w, action, {}, from, {});

test('removing a cost sheet record is refused on a held or rejected order', () => {
  for (const from of closed) {
    const r = run('delete-cost-sheet-record', from);
    assert.equal(r?.status, 400, from);
    assert.equal(r.error, `Refused: delete-cost-sheet-record is not possible in status ${from}. Nothing was changed.`);
    assert.ok(r.errorAr.includes('delete-cost-sheet-record') && r.errorAr.includes(from));
  }
});

test('a stored status in another spelling is refused the same way', () => {
  assert.equal(run('delete-cost-sheet-record', ' in hold ')?.status, 400);
  assert.equal(run('delete-cost-sheet-record', 'rejected')?.status, 400);
});

test('every other status still passes, for any role', () => {
  for (const from of [...STAGES.filter(s => !closed.includes(s)), undefined, '', 'SOMETHING_ELSE']) {
    for (const w of [who, { roles: ['sales'] }, { roles: [], noRole: 'x' }]) {
      assert.equal(run('delete-cost-sheet-record', from, w), null, `${from} ${w.roles}`);
    }
  }
});

test('other actions behave as before', () => {
  for (const from of closed) {
    assert.equal(run('upload-cost-sheet', from)?.status, 400);
    assert.equal(run('add-component', from), null);
    assert.equal(run('some-other-action', from), null);
  }
});
