import { test } from 'node:test'; import assert from 'node:assert/strict';
import { makeForm } from './stored-date-harness.js';

// Fixed clock of the harness: 2026-03-10T12:00:00Z. All data is made up.
const open = (f) => {
  const v = f.view();
  assert.equal(v.message, false);
  assert.equal(v.saveDisabled, false);
  assert.equal(v.fieldClass.includes('rose'), false);
  assert.equal(v.buttonClass.includes('cursor-not-allowed'), false);
  assert.equal(v.canSave, true);
  return v;
};
const refused = (f) => {
  const v = f.view();
  assert.equal(v.message, true);
  assert.equal(v.saveDisabled, true);
  assert.equal(v.fieldClass.includes('rose'), true);
  assert.equal(v.buttonClass.includes('cursor-not-allowed'), true);
  assert.equal(v.canSave, false);
  return v;
};

for (const stored of ['2026-03-10T09:15:00.000Z', '2026-03-10T23:59:59.999Z', '2026-03-01T09:15:00.000Z',
  '2026-03-10 08:00', '2026-03-10T23:30:00-05:00']) {
  test(`stored ${stored} shows its day, can be saved and is sent unchanged`, () => {
    const f = makeForm(stored);
    assert.equal(open(f).field, stored.slice(0, 10));
    assert.equal(f.sent(), stored);
  });
}

for (const stored of ['2026-03-11', '2026-03-11T00:00:00.000Z', '2026-03-11T01:00:00+03:00', '2027-01-01T09:15:00.000Z']) {
  test(`stored later day ${stored} is refused and not rewritten`, () => {
    const f = makeForm(stored);
    assert.equal(refused(f).field, stored.slice(0, 10));
    assert.equal(f.sent(), stored);
  });
}

test('a picked date is kept and sent as picked', () => {
  const f = makeForm('2026-03-01T09:15:00.000Z');
  f.pick('2026-03-05');
  assert.equal(open(f).field, '2026-03-05');
  assert.equal(f.sent(), '2026-03-05');
  assert.equal(f.state.targetDeliveryDate, '2026-04-04');
  f.pick('2026-03-12');
  refused(f);
  assert.equal(f.sent(), '2026-03-12');
});

test('date delivery mode still works out the days from the picked date', () => {
  const f = makeForm('2026-03-01T09:15:00.000Z', { deliveryInputMode: 'date' });
  f.pick('2026-03-10');
  assert.equal(f.state.targetDeliveryDays, 30);
});

test('a frozen record stays locked', () => {
  const v = makeForm('2026-03-01T09:15:00.000Z', { isFrozen: true }).view();
  assert.equal(v.saveDisabled, true);
  assert.equal(v.message, false);
  assert.equal(v.field, '2026-03-01');
});

test('a cleared field behaves as before', () => {
  const f = makeForm('2026-03-01T09:15:00.000Z');
  f.pick('');
  const v = f.view();
  assert.deepEqual([v.field, v.message, v.saveDisabled, v.canSave], ['', false, false, false]);
  assert.equal(f.sent(), '');
});

test('values without a leading date do not throw and leave the field empty', () => {
  for (const stored of ['not a date', 'T09:15:00Z', '10/03/2026', '2026-13-45T00:00:00Z', '2026-02-30', 20260310,
    { day: '2026-03-11' }, ['2027-01-01']]) {
    const f = makeForm(stored);
    const v = f.view();
    assert.deepEqual([v.field, v.message, v.saveDisabled, v.canSave], ['', false, false, false], JSON.stringify(stored));
    assert.equal(f.sent(), stored);
  }
});
