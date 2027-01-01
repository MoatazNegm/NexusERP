import test from 'node:test';
import assert from 'node:assert/strict';
import { createCopySync } from '../shared/copySync.js';
import { makeStore, makeFiles } from './copySync-standins.js';

const two = () => {
    const store = makeStore(), f1 = makeFiles(), f2 = makeFiles();
    return { store, f1, f2, s1: createCopySync({ store, files: f1 }), s2: createCopySync({ store, files: f2 }) };
};

test('a whole replacement on server 1 is seen by server 2 and not undone by its next save', async () => {
    const { store, f1, f2, s1, s2 } = two();
    store.set('a', '{"data":"old"}');
    await s1.fresh('a');
    await s2.fresh('a');
    f1.write('a', '{"data":"restored"}');
    await s1.changed('a', { whole: true });
    await s2.fresh('a');
    assert.deepEqual(JSON.parse(f2.read('a').text), { data: 'restored' });
    f2.write('a', JSON.stringify({ ...JSON.parse(f2.read('a').text), note: 'x' }));
    await s2.changed('a');
    assert.equal(JSON.parse(store.rows.get('a').text).data, 'restored');
});
