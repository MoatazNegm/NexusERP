import test from 'node:test';
import assert from 'node:assert/strict';
import { createCopySync } from '../shared/copySync.js';
import { makeStore, makeFiles } from './copySync-standins.js';

test('a server without a copy loads the shared one', async () => {
    const store = makeStore(), files = makeFiles(), sync = createCopySync({ store, files });
    store.set('a', '{"n":1}');
    assert.deepEqual(await sync.fresh('a'), { ok: true });
    assert.deepEqual(JSON.parse(files.read('a').text), { n: 1 });
});
test('no copy anywhere: nothing is written', async () => {
    const store = makeStore(), files = makeFiles(), sync = createCopySync({ store, files });
    assert.deepEqual(await sync.fresh('a'), { ok: true });
    assert.equal(files.read('a'), null);
});
test('a save reaches the store', async () => {
    const store = makeStore(), files = makeFiles(), sync = createCopySync({ store, files });
    files.write('a', '{"n":1}');
    assert.deepEqual(await sync.changed('a', { whole: true }), { ok: true });
    assert.deepEqual(JSON.parse(store.rows.get('a').text), { n: 1 });
    assert.equal(sync.unsent('a'), false);
});
