// t158: shared/readGuard.js, which file may not be overwritten because it could not be read.   node --test test/readGuard.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGuard } from '../shared/readGuard.js';

const boom = () => { throw new Error('bad'); };

test('read returns fresh; failed read returns older(error) and refuses writes until read well again', () => {
  const g = createGuard(() => 's');
  assert.equal(g.read('f', () => 1, boom), 1);
  assert.equal(g.failedSince('f'), null);
  assert.equal(g.mayWrite('f', false), true);
  let seen;
  assert.equal(g.read('f', boom, (e) => { seen = e; return 'old'; }), 'old');
  assert.equal(seen.message, 'bad');
  assert.ok(g.failedSince('f'));
  assert.equal(g.mayWrite('f', false), false);
  assert.equal(g.mayWrite('f', true), true);
  assert.equal(g.read('f', () => 2, boom), 2);
  assert.equal(g.failedSince('f'), null);
  assert.equal(g.mayWrite('f', false), true);
});

test('a second failed read keeps the time of the first', async () => {
  const g = createGuard(() => 's');
  g.read('f', boom, () => 0);
  const first = g.failedSince('f');
  await new Promise((r) => setTimeout(r, 15));
  g.read('f', boom, () => 0);
  assert.equal(g.failedSince('f'), first);
});

test('files are remembered on their own', () => {
  const g = createGuard(() => 's');
  g.read('a', boom, () => 0);
  assert.equal(g.mayWrite('a', false), false);
  assert.equal(g.mayWrite('b', false), true);
  g.read('b', () => 1, boom);
  assert.equal(g.mayWrite('b', false), true);
  assert.equal(g.failedSince('b'), null);
});

test('writes are allowed while fresh of the same file runs, also in the first good read after a failed one', () => {
  const g = createGuard(() => 's');
  g.read('f', boom, () => 0);
  const inside = [];
  g.read('f', () => { inside.push(g.mayWrite('f', false), g.mayWrite('other', false)); g.read('other', boom, () => 0); inside.push(g.mayWrite('other', false)); return 1; }, boom);
  assert.deepEqual(inside, [true, true, false]);
  assert.equal(g.mayWrite('f', false), true);
});

test('after a nested read of the same file has ended, the outer fresh may still write; no exception in older', () => {
  const g = createGuard(() => 's');
  const seen = [];
  g.read('f', () => {
    g.read('f', () => 1, boom);
    seen.push(g.mayWrite('f', false));
    return 1;
  }, boom);
  g.read('f', () => {
    g.read('f', boom, () => 0);
    seen.push(g.mayWrite('f', false));
    return 1;
  }, boom);
  g.read('f', boom, () => { seen.push(g.mayWrite('f', false)); return 0; });
  assert.deepEqual(seen, [true, true, false]);
  assert.equal(g.mayWrite('f', false), false);
});

test('a failed read in older does not open a window: after fresh ended, writes are refused again', () => {
  const g = createGuard(() => 's');
  g.read('f', () => { g.read('f', boom, () => 0); return 1; }, boom);
  assert.equal(g.failedSince('f'), null);
  g.read('f', boom, () => 0);
  g.read('f', () => { g.read('f', () => 1, boom); return 2; }, boom);
  g.read('f', boom, () => 0);
  assert.equal(g.mayWrite('f', false), false);
});

test('replaced forgets the failure and the stamp', () => {
  let stamp = 'a';
  const g = createGuard(() => stamp);
  g.read('f', boom, () => 0);
  g.replaced('f');
  assert.equal(g.failedSince('f'), null);
  assert.equal(g.mayWrite('f', false), true);
  let reads = 0;
  g.check('f', () => { reads++; g.read('f', () => 1, boom); });
  assert.equal(reads, 1);
  g.check('f', () => { reads++; });
  assert.equal(reads, 1);
  g.replaced('f');
  g.check('f', () => { reads++; });
  assert.equal(reads, 2);
});

test('check reads unless the last read was good and the stamp is unchanged; a failed file is always read again', () => {
  let stamp = 'a';
  const g = createGuard(() => stamp);
  let ok = true;
  let reads = 0;
  const load = (f) => { reads++; g.read(f, () => { if (!ok) throw new Error('x'); }, () => 0); };
  assert.equal(g.check('f', load), null);
  assert.equal(reads, 1);
  assert.equal(g.check('f', load), null);
  assert.equal(reads, 1);
  stamp = 'b';
  assert.equal(g.check('f', load), null);
  assert.equal(reads, 2);
  ok = false; stamp = 'c';
  const since = g.check('f', load);
  assert.ok(since);
  assert.equal(reads, 3);
  assert.equal(g.check('f', load), since);
  assert.equal(reads, 4);
  ok = true;
  assert.equal(g.check('f', load), null);
  assert.equal(reads, 5);
  assert.equal(g.check('f', load), null);
  assert.equal(reads, 5);
});

test('the stamp is taken when the read ended (saves inside fresh are included)', () => {
  let stamp = 'a';
  const g = createGuard(() => stamp);
  g.read('f', () => { stamp = 'saved-by-load'; return 1; }, boom);
  let reads = 0;
  g.check('f', () => { reads++; });
  assert.equal(reads, 0);
});

test('an unreadable file that is gone may be written again, without a read between the saves', () => {
  let stamp = 'there', calls = 0;
  const g = createGuard(() => { calls++; return stamp; });
  g.read('f', boom, () => 0); g.read('other', boom, () => 0);
  for (const s of ['there', 'repaired, not read yet']) { stamp = s; assert.equal(g.mayWrite('f', false), false, s); }
  stamp = 'missing';
  assert.ok(g.failedSince('f'), 'failedSince alone does not look');
  assert.equal(g.mayWrite('f', false), true);
  assert.equal(g.failedSince('f'), null);
  assert.ok(g.failedSince('other'), 'another file is not touched');
  stamp = 'new'; calls = 0;
  assert.equal(g.mayWrite('f', false), true);
  assert.equal(g.mayWrite('never read', false), true);
  assert.equal(g.mayWrite('other', true), true);
  assert.equal(calls, 0, 'the file is not looked at when the answer is known');
  let reads = 0; g.check('f', (f) => { reads++; g.read(f, () => 1, boom); });
  assert.equal(reads, 1, 'the next check reads it');
});

test('nobody knows whether the file is there: still refused, and no exception', () => {
  for (const s of ['error:EACCES', 'error:EIO', 'Missing', 'missing ', '', null, undefined]) {
    const g = createGuard(() => s); g.read('f', boom, () => 0);
    assert.equal(g.mayWrite('f', false), false, String(s)); assert.ok(g.failedSince('f'));
  }
  const g = createGuard(() => { throw new Error('x'); }); g.read('f', boom, () => 0);
  assert.equal(g.mayWrite('f', false), false);
});
