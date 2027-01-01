import test from 'node:test'; import assert from 'node:assert/strict';
import { oldCopies, saveMain } from '../shared/mainRow.js'; import { makeClient } from './mainRow-standin.js';
const save = (c, text, o = {}) => saveMain(c, { table: 't', text, ...o });
const now = (c) => c.rows('live')[0];

test('first row, then a save with the right revision keeps a copy of the old text', async () => {
    const c = makeClient(), a = await save(c, '{"n":1}');
    assert.deepEqual(a, { ok: true, revision: 1, copy: null, dropped: [], dropError: null });
    const was = now(c), b = await save(c, '{"n":2}', { base: 1 });
    assert.equal(b.ok, true); assert.equal(b.revision, 2); assert.match(b.copy, /^live\.\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/);
    assert.equal(now(c).json_data, '{"n":2}'); assert.deepEqual(c.rows('live.%'), [{ ...was, id: b.copy }]);
});
test('a save over another revision is refused', async () => {
    const c = makeClient(); await save(c, '{"n":1}'); await save(c, '{"n":2}', { base: 1 });
    assert.deepEqual(await save(c, '{"n":3}', { base: 1 }), { ok: false, conflict: true }); assert.equal(now(c).json_data, '{"n":2}');
});
test('keep 0 makes no copies', async () => {
    const c = makeClient(); await save(c, '{"n":1}'); const r = await save(c, '{"n":2}', { base: 1, keep: 0 });
    assert.equal(r.ok, true); assert.equal(r.copy, null); assert.equal(c.rows('live.%').length, 0);
});
test('ten copies of one day: none may go', () => {
    assert.deepEqual(oldCopies(Array.from({ length: 10 }, (_, i) => ({ id: `live.2026-03-02T10-00-0${i}-000Z` })), 10), []);
});
