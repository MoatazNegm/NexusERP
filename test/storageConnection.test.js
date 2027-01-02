// t301: the state of a storage connection (shared/storageConnection.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createConnectionStates, connectionPage, CONNECTION_MS, CONNECTION_TEXT } from '../shared/storageConnection.js';

const lima = { provider: 'dropbox', sandbox: 'lima', user: 'lima', ofLive: true };

test('a state gives back its place and user once, for its own provider', async () => {
    const s = createConnectionStates(), a = s.issue(lima), b = s.issue(lima);
    assert.notEqual(a, b);
    assert.equal(await s.take('google-drive', a), null);
    assert.deepEqual(await s.take('dropbox', a), { sandbox: 'lima', user: 'lima', ofLive: true });
    assert.equal(await s.take('dropbox', a), null);
    assert.deepEqual(await s.take('dropbox', b), { sandbox: 'lima', user: 'lima', ofLive: true });
});

test('two returns at the same moment: one of them gets the place', async () => {
    const s = createConnectionStates(), a = s.issue(lima);
    assert.equal((await Promise.all([s.take('dropbox', a), s.take('dropbox', a)])).filter(Boolean).length, 1);
});

test('a state ends after its time', async () => {
    let t = 1e12;
    const s = createConnectionStates({ now: () => t }), a = s.issue(lima), b = s.issue(lima);
    t += CONNECTION_MS;
    assert.ok(await s.take('dropbox', a));
    t += 1;
    assert.equal(await s.take('dropbox', b), null);
    assert.equal(await s.take('dropbox', a), null);
});

test('every changed or cut state, and everything that is none, is refused', async () => {
    const s = createConnectionStates(), a = s.issue(lima), raw = Buffer.from(a, 'base64url');
    for (let i = 0; i < raw.length; i++) {
        const other = Buffer.from(raw);
        other[i] ^= 1;
        assert.equal(await s.take('dropbox', other.toString('base64url')), null, `byte ${i}`);
        assert.equal(await s.take('dropbox', raw.subarray(0, i).toString('base64url')), null, `cut at ${i}`);
    }
    for (const x of [undefined, null, '', [], ['a', 'b'], {}, 'a'.repeat(48), '..', 5]) assert.equal(await s.take('dropbox', x), null);
    assert.ok(await s.take('dropbox', a));
});

test('the state does not show its content', () => {
    const a = createConnectionStates().issue(lima);
    assert.ok(!Buffer.from(a, 'base64url').toString('latin1').includes('lima'));
});

test('servers with the same secret open the states of each other, others do not', async () => {
    const one = createConnectionStates({ secret: 'made-up' }), two = createConnectionStates({ secret: 'made-up' });
    assert.ok(await two.take('dropbox', one.issue(lima)));
    assert.equal(await createConnectionStates({ secret: 'another' }).take('dropbox', one.issue(lima)), null);
    assert.equal(await createConnectionStates().take('dropbox', createConnectionStates().issue(lima)), null);
});

test('servers that share a store: a state is used at one of them only; a store that does not answer is no yes', async () => {
    const store = new Set(), claim = async (id) => !store.has(id) && !!store.add(id);
    const one = createConnectionStates({ secret: 'made-up', claim }), two = createConnectionStates({ secret: 'made-up', claim }), a = one.issue(lima);
    assert.ok(await two.take('dropbox', a));
    assert.equal(await one.take('dropbox', a), null);
    const away = createConnectionStates({ claim: async () => { throw new Error('away'); } });
    await assert.rejects(away.take('dropbox', away.issue(lima)), /away/);
});

test('the page shows both languages, and a reason as text only', () => {
    const res = { status(c) { this.code = c; return this; }, send(t) { this.text = t; return this; } };
    connectionPage(res, 400, CONNECTION_TEXT.refusedBy('Google', '<script>"x"</script>'));
    assert.equal(res.code, 400);
    assert.ok(!res.text.includes('<script>') && /[\u0600-\u06ff]{3}/.test(res.text) && res.text.includes('Google authorization failed'));
});
