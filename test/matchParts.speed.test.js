import test from 'node:test';
import assert from 'node:assert/strict';
import { matchParts } from '../shared/matchParts.js';

const GROUPS = 10;
const SIZE = 100;
const partOf = (g, n) => ({
  description: `d${g}-${n}`, quantity: 1 + (n % 7), unitCost: 10 + n, source: 'BOUGHT', status: 'OPEN',
  supplierId: `s${n % 5}`, supplierName: `Name ${n % 5}`,
});
const all = (fn) => Array.from({ length: GROUPS * SIZE }, (_, i) => fn(Math.floor(i / SIZE), i % SIZE));

test('ten calls of 1000 stored with 1000 sent parts under one key take less than two seconds of processor time', { timeout: 60000 }, () => {
  // Call c is about group c; the groups before it have already lost their supplier on the sent side.
  const stored = all((g, n) => ({ g, n, part: partOf(g, n) }));
  const sent = all((g, n) => ({ g, n, part: partOf(g, n) }));
  const start = process.cpuUsage();
  for (let c = 0; c < GROUPS; c += 1) {
    const mark = (withKeep) => (e) => ({ ...e, key: '', here: e.g === c, at: e.n, ...(withKeep ? { keep: false } : {}) });
    const from = stored.map(mark(true));
    const to = sent.map(mark(false));
    const pairs = matchParts(from, to);
    assert.equal(pairs.size, to.length);
    for (const t of to) {
      const s = pairs.get(t);
      assert.ok(s.g === t.g && s.n === t.n);
    }
    for (const e of sent) if (e.g === c) { delete e.part.supplierId; delete e.part.supplierName; }
  }
  const { user, system } = process.cpuUsage(start);
  const ms = Math.round((user + system) / 1000);
  assert.ok(ms < 2000, `${ms} ms`);
});
