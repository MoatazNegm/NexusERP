import test from 'node:test';
import assert from 'node:assert/strict';
import { createNoRfpToggles } from '../utils/noRfpToggles.js';

const THREE = [
  { lineId: 'l1', partId: 'p1' },
  { lineId: 'l1', partId: 'p2' },
  { lineId: 'l2', partId: 'p3' },
];

const refusal = name => Object.assign(new Error(`refused ${name}`), { errorAr: name });

// refuse: { partId: error to reject with }; during: runs while a part is being saved
function setup({ flags = {}, parts = THREE, refuse = {}, during, refresh, later = false, twice = false } = {}) {
  const s = { flags, saved: [], log: [], shown: [], queue: [] };
  const apply = u => {
    const next = u(s.flags);
    if (twice) assert.deepEqual(u(s.flags), next);
    s.flags = next;
  };
  s.run = () => { while (s.queue.length) apply(s.queue.shift()); };
  s.t = createNoRfpToggles({
    listParts: () => parts,
    savePart: async (recordId, lineId, partId, val) => {
      s.saved.push([recordId, lineId, partId, val]);
      s.log.push(`save ${partId}`);
      if (during) during(s, partId);
      if (Object.hasOwn(refuse, partId)) throw refuse[partId];
    },
    setFlags: u => {
      // a deferred updater must not change the map it is given
      const frozen = prev => u(Object.freeze(prev));
      if (later) s.queue.push(frozen); else apply(frozen);
    },
    refresh: async () => {
      s.log.push('refresh');
      if (refresh) await refresh();
    },
    showError: err => { s.log.push('show'); s.shown.push(err); },
  });
  return s;
}

function assertShownOnce(s, err) {
  assert.equal(s.shown.length, 1);
  assert.equal(s.shown[0], err);
  assert.deepEqual(s.log.slice(-2), ['refresh', 'show']);
  assert.equal(s.log.filter(x => x === 'refresh').length, 1);
}

test('refused single tick: the entry goes away again and the reason is shown', async () => {
  const err = refusal('p1');
  const s = setup({ flags: { r2: true }, refuse: { p1: err } });
  await s.t.toggleSingle('r1', 'l1', 'p1', true);
  assert.deepEqual(s.flags, { r2: true });
  assertShownOnce(s, err);
});

test('refused single untick: the entry gets its old value back', async () => {
  const err = refusal('p1');
  const s = setup({ flags: { r1_l1_p1: true, r1_l1_p2: false }, refuse: { p1: err } });
  await s.t.toggleSingle('r1', 'l1', 'p1', false);
  assert.deepEqual(s.flags, { r1_l1_p1: true, r1_l1_p2: false });
  assertShownOnce(s, err);
});

test('refused single tick: an old entry holding undefined stays an entry', async () => {
  const s = setup({ flags: { r1_l1_p1: undefined }, refuse: { p1: refusal('p1') } });
  await s.t.toggleSingle('r1', 'l1', 'p1', true);
  assert.deepEqual(s.flags, { r1_l1_p1: undefined });
});

test('refused single tick: other entries changed during the save are kept', async () => {
  const s = setup({
    flags: { r1_l1_p2: true },
    refuse: { p1: refusal('p1') },
    during: x => { x.flags = { ...x.flags, r1: false, r1_l1_p2: false, r2: true }; },
  });
  await s.t.toggleSingle('r1', 'l1', 'p1', true);
  assert.deepEqual(s.flags, { r1: false, r1_l1_p2: false, r2: true });
});

test('record tick, one of three refused: record entries go back, saved parts are set', async () => {
  const err = refusal('p2');
  const before = { r1: false, r1_l1_p2: false, r1_old: true, r10: true, r2_l1_p1: true };
  const s = setup({ flags: { ...before }, refuse: { p2: err } });
  await s.t.toggleRecord('r1', true);
  assert.deepEqual(s.flags, { ...before, r1_l1_p1: true, r1_l2_p3: true });
  assert.deepEqual(s.saved.map(a => a[2]), ['p1', 'p2', 'p3']);
  assertShownOnce(s, err);
});

test('record tick, all refused: the map is as before, the first error is shown', async () => {
  const first = refusal('p1');
  const before = { r1_l1_p1: false, r2: true };
  const s = setup({ flags: { ...before }, refuse: { p1: first, p2: refusal('p2'), p3: refusal('p3') } });
  await s.t.toggleRecord('r1', true);
  assert.deepEqual(s.flags, before);
  assert.equal(s.saved.length, 3);
  assertShownOnce(s, first);
});

test('record untick, last refused: saved parts are set to false', async () => {
  const s = setup({ flags: { r1: true }, refuse: { p3: refusal('p3') } });
  await s.t.toggleRecord('r1', false);
  assert.deepEqual(s.flags, { r1: true, r1_l1_p1: false, r1_l1_p2: false });
});

test('record tick refused: entries of other records changed during the save are kept', async () => {
  const s = setup({
    flags: { r2: true },
    refuse: { p3: refusal('p3') },
    during: (x, partId) => {
      if (partId === 'p2') x.flags = { ...x.flags, r2: false, r3_l1_p1: true, r1_new: true };
    },
  });
  await s.t.toggleRecord('r1', true);
  assert.deepEqual(s.flags, { r2: false, r3_l1_p1: true, r1_l1_p1: true, r1_l1_p2: true });
});

for (const [name, call, want] of [
  ['single', t => t.toggleSingle('r1', 'l1', 'p1', true), { r1_l1_p1: false, r2: true }],
  ['record', t => t.toggleRecord('r1', true), { r1_l1_p1: false, r2: true, r1_l1_p2: true, r1_l2_p3: true }],
]) {
  test(`${name}: an updater that runs later still restores the old values`, async () => {
    const s = setup({ flags: { r1_l1_p1: false, r2: true }, refuse: { p1: refusal('p1') }, later: true, twice: true });
    await call(s.t);
    assert.deepEqual(s.flags, { r1_l1_p1: false, r2: true });
    s.run();
    assert.deepEqual(s.flags, want);
  });

  test(`${name}: the message is shown although refresh rejects`, async () => {
    const err = refusal('p1');
    const s = setup({ refuse: { p1: err }, refresh: async () => { throw new Error('offline'); } });
    await call(s.t);
    assertShownOnce(s, err);
  });

  for (const [what, err] of [['undefined', undefined], ['no message', {}]]) {
    test(`${name}: an error that is ${what} is still a refusal`, async () => {
      const s = setup({ flags: { r2: true }, parts: [THREE[0]], refuse: { p1: err } });
      await call(s.t);
      assert.deepEqual(s.flags, { r2: true });
      assertShownOnce(s, err);
    });
  }

  test(`${name}: saved but refresh rejects: no message, the tick stays, no rejection`, async () => {
    const s = setup({ parts: [THREE[0]], refresh: async () => { throw new Error('offline'); } });
    await call(s.t);
    assert.equal(s.shown.length, 0);
    assert.equal(Object.values(s.flags)[0], true);
  });
}

test('all saved: same map, same saves, one refresh, no message', async () => {
  const s = setup({ flags: { r1_l1_p1: false, r2: true }, later: true, twice: true });
  await s.t.toggleRecord('r1', true);
  s.run();
  assert.deepEqual(s.flags, { r1: true, r2: true });
  assert.deepEqual(s.log, ['save p1', 'save p2', 'save p3', 'refresh']);
});

test('unknown record: nothing saved or read; no parts: one refresh', async () => {
  const unknown = setup({ parts: null });
  await unknown.t.toggleRecord('r1', true);
  assert.deepEqual(unknown.log, []);
  assert.deepEqual(unknown.flags, { r1: true });
  const empty = setup({ parts: [] });
  await empty.t.toggleRecord('r1', true);
  assert.deepEqual(empty.log, ['refresh']);
});
test('a saved tick stays and the data is read again', async () => {
  let flags = {}; const saved = []; let reads = 0;
  const t = createNoRfpToggles({
    listParts: () => [{ lineId: 'l1', partId: 'p1' }],
    savePart: async (...a) => { saved.push(a); },
    setFlags: u => { flags = u(flags); },
    refresh: async () => { reads++; },
    showError: () => assert.fail('no error expected'),
  });
  await t.toggleRecord('r1', true);
  assert.deepEqual(flags, { r1: true });
  assert.deepEqual(saved, [['r1', 'l1', 'p1', true]]);
  assert.equal(reads, 1);
});
