import test from 'node:test';
import assert from 'node:assert/strict';
import { createCopySync } from '../shared/copySync.js';
import { makeStore, makeFiles } from './copySync-standins.js';

const OK = { ok: true };
const CONFLICT = { ok: false, reason: 'conflict' };
const UNREADABLE = { ok: false, reason: 'unreadable' };
const two = () => {
    const store = makeStore(), f1 = makeFiles(), f2 = makeFiles(), lines = [];
    const log = (l) => lines.push(l);
    return { store, f1, f2, lines, log, s1: createCopySync({ store, files: f1, log }), s2: createCopySync({ store, files: f2, log }) };
};
const both = async (text = '{"n":0}') => {
    const t = two();
    t.store.set('a', text);
    await t.s1.fresh('a');
    await t.s2.fresh('a');
    return t;
};
const local = (files, key = 'a') => JSON.parse(files.read(key).text);
const shared = (store, key = 'a') => JSON.parse(store.rows.get(key).text);
const save = (sync, files, value, opts, key = 'a') => {
    files.write(key, JSON.stringify(value));
    return sync.changed(key, opts);
};
// Holds the next call of `name` until released; `waiting` settles once the call is there.
const hold = (store, name) => {
    let release, fail, arrived;
    const waiting = new Promise((r) => { arrived = r; });
    store.gate[name] = () => new Promise((ok, no) => { delete store.gate[name]; release = ok; fail = no; arrived(); });
    return { waiting, release: () => release(), fail: () => fail(new Error('down')) };
};
const down = (store, ...names) => names.forEach((n) => { store.gate[n] = () => { throw new Error('down'); }; });
const up = (store) => Object.keys(store.gate).forEach((n) => delete store.gate[n]);
const unreachableOf = (r) => { assert.equal(r.ok, false); assert.equal(r.reason, 'unreachable'); assert.equal(typeof r.error, 'string'); };

test('1: same version is answered without get, another version is loaded', async () => {
    const { store, f2, s1, s2, f1 } = await both();
    const gets = store.calls.get;
    assert.deepEqual(await s2.fresh('a'), OK);
    assert.equal(store.calls.get, gets);
    await save(s1, f1, { n: 1 });
    assert.deepEqual(await s2.fresh('a'), OK);
    assert.deepEqual(local(f2), { n: 1 });
});
test('1: what is unsent is sent first', async () => {
    const { store, f1, s1 } = await both();
    down(store, 'put');
    unreachableOf(await save(s1, f1, { n: 1 }));
    up(store);
    assert.deepEqual(await s1.fresh('a'), OK);
    assert.deepEqual(shared(store), { n: 1 });
    assert.equal(s1.unsent('a'), false);
});
test('2: without a record the local copy becomes the first one', async () => {
    const { store, f1, s1 } = two();
    f1.write('a', '{"n":1}');
    assert.deepEqual(await s1.fresh('a'), OK);
    assert.deepEqual(shared(store), { n: 1 });
    assert.equal(store.calls.head, 1);
});
test('2: two first copies: the second one loads the first', async () => {
    const { store, f1, f2, s1, s2 } = two();
    f1.write('a', '{"n":1}');
    f2.write('a', '{"n":2}');
    const put = hold(store, 'put');
    const later = s2.fresh('a');
    await put.waiting;
    await s1.fresh('a');
    put.release();
    assert.deepEqual(await later, OK);
    assert.deepEqual(shared(store), { n: 1 });
    assert.deepEqual(local(f2), { n: 1 });
});
test('3: an old copy with the same content only gets its version', async () => {
    const { store, f1, s1 } = two();
    store.set('a', '{"a":1,"b":2}', 1000);
    f1.write('a', '{ "b": 2, "a": 1 }', 9000000);
    assert.deepEqual(await s1.fresh('a'), OK);
    assert.equal(f1.read('a').text, '{ "b": 2, "a": 1 }');
    assert.equal(f1.note('a').v, store.rows.get('a').version);
    assert.equal(store.calls.put, 0);
});
test('3: an old copy stays only when more than 1000 ms newer', async () => {
    for (const [later, sent] of [[1000, false], [1001, true]]) {
        const { store, f1, s1 } = two();
        store.set('a', '{"n":1}', 5000);
        f1.write('a', '{"n":2}', 5000 + later);
        assert.deepEqual(await s1.fresh('a'), OK);
        assert.deepEqual(shared(store), { n: sent ? 2 : 1 });
        assert.deepEqual(local(f1), { n: sent ? 2 : 1 });
    }
});
test('3: a damaged old copy never replaces the shared one', async () => {
    const { store, f1, s1 } = two();
    store.set('a', '{"n":1}', 1000);
    f1.write('a', '{"n"', 9000000);
    assert.deepEqual(await s1.fresh('a'), OK);
    assert.deepEqual(local(f1), { n: 1 });
    assert.equal(store.calls.put, 0);
});
test('4: a silent store and a damaged record leave the copy alone', async () => {
    const { store, f2, s2 } = await both();
    for (const name of ['head', 'get']) {
        store.set('a', '{"n":5}');
        down(store, name);
        unreachableOf(await s2.fresh('a'));
        up(store);
        assert.deepEqual(local(f2), { n: 0 });
    }
    for (const text of ['{"n"', '[1]', '7', 'null', null]) {
        store.set('a', text);
        assert.deepEqual(await s2.fresh('a'), UNREADABLE);
        assert.deepEqual(local(f2), { n: 0 });
    }
});
test('5: 100 calls at once make at most 2 checks', async () => {
    for (const has of [true, false]) {
        const { store, f1, s1 } = two();
        if (has) store.set('a', '{"n":1}');
        else f1.write('a', '{"n":1}');
        const all = await Promise.all(Array.from({ length: 100 }, () => s1.fresh('a')));
        assert.ok(all.every((r) => r.ok));
        assert.ok(store.calls.head <= 2);
    }
});
test('5: a call does not share a check that has started', async () => {
    const { store, f2, s2 } = await both();
    const head = hold(store, 'head');
    const first = s2.fresh('a');
    await head.waiting;
    const heads = store.calls.head;
    const second = s2.fresh('a');
    head.release();
    await first;
    await second;
    assert.equal(store.calls.head, heads + 1);
});
test('6: a normal save expects its version, a whole one always wins', async () => {
    const { store, f1, f2, s1, s2, lines } = await both();
    assert.deepEqual(await save(s1, f1, { n: 1 }), OK);
    assert.deepEqual(await save(s2, f2, { n: 2 }), CONFLICT);
    assert.deepEqual(shared(store), { n: 1 });
    assert.deepEqual(local(f2), { n: 1 });
    assert.equal(lines.length, 1);
    assert.equal(s2.unsent('a'), false);
    store.set('a', '{"n":3}');
    assert.deepEqual(await save(s2, f2, { n: 4 }, { whole: true }), OK);
    assert.deepEqual(shared(store), { n: 4 });
});
test('7: saves during a save are sent together with the newest text', async () => {
    const { store, f1, s1 } = await both();
    const put = hold(store, 'put');
    const first = save(s1, f1, { n: 1 });
    await put.waiting;
    const puts = store.calls.put;
    const rest = [save(s1, f1, { n: 2 }), save(s1, f1, { n: 3 }, { whole: true }), save(s1, f1, { n: 4 })];
    let whole;
    store.gate.put = () => { whole = f1.note('a').sent.whole; };
    put.release();
    assert.deepEqual(await Promise.all([first, ...rest]), [OK, OK, OK, OK]);
    assert.equal(store.calls.put, puts + 1);
    assert.equal(whole, true);
    assert.deepEqual(shared(store), { n: 4 });
    assert.equal(s1.unsent('a'), false);
    store.gate.put = () => { whole = f1.note('a').sent.whole; };
    await save(s1, f1, { n: 5 });
    assert.equal(whole, false);
});
test('7: a normal save after an unsent whole replacement is sent as whole', async () => {
    const { store, f1, s1 } = await both();
    down(store, 'put');
    unreachableOf(await save(s1, f1, { n: 1 }, { whole: true }));
    store.set('a', '{"n":9}');
    up(store);
    assert.deepEqual(await save(s1, f1, { n: 2 }), OK);
    assert.deepEqual(shared(store), { n: 2 });
});
test('8: refused save drops the saves that wait, too', async () => {
    const { store, f2, s2, lines } = await both();
    store.set('a', '{"n":9}');
    const get = hold(store, 'get');
    const first = save(s2, f2, { n: 1 });
    await get.waiting;
    const second = save(s2, f2, { n: 2 });
    get.release();
    assert.deepEqual(await Promise.all([first, second]), [CONFLICT, CONFLICT]);
    assert.deepEqual(local(f2), { n: 9 });
    assert.deepEqual(shared(store), { n: 9 });
    assert.equal(lines.length, 1);
});
test('8: a whole replacement during the refused save wins', async () => {
    for (const at of ['put', 'get']) {
        const { store, f2, s2, lines } = await both();
        store.set('a', '{"n":9}');
        const held = hold(store, at);
        const first = save(s2, f2, { n: 1 });
        await held.waiting;
        const second = save(s2, f2, { n: 2 }, { whole: true });
        held.release();
        assert.deepEqual(await Promise.all([first, second]), [OK, OK]);
        assert.deepEqual(shared(store), { n: 2 });
        assert.deepEqual(local(f2), { n: 2 });
        assert.equal(lines.length, 0);
    }
});
test('8: refused save with a damaged or silent shared copy keeps the local one', async () => {
    const { store, f2, s2 } = await both();
    store.set('a', 'no json');
    assert.deepEqual(await save(s2, f2, { n: 1 }), UNREADABLE);
    assert.deepEqual(local(f2), { n: 1 });
    assert.equal(s2.unsent('a'), true);
    store.set('a', '{"n":9}');
    down(store, 'get');
    unreachableOf(await s2.fresh('a'));
    assert.deepEqual(local(f2), { n: 1 });
    up(store);
    assert.deepEqual(await s2.fresh('a'), OK);
    assert.deepEqual(local(f2), { n: 9 });
    assert.equal(s2.unsent('a'), false);
});
test('9: an unsent save is noted before changed returns and survives a restart', async () => {
    for (const opts of [undefined, { whole: true }]) {
        const { store, f1, s1 } = await both();
        down(store, 'put');
        const result = save(s1, f1, { n: 1 }, opts);
        assert.equal(f1.note('a').dirty, true);
        assert.equal(s1.unsent('a'), true);
        unreachableOf(await result);
        store.set('a', '{"n":9}');
        up(store);
        const again = createCopySync({ store, files: f1 });
        assert.equal(again.unsent('a'), true);
        assert.deepEqual(await again.fresh('a'), OK);
        assert.deepEqual(shared(store), { n: opts ? 1 : 9 });
        assert.deepEqual(local(f1), { n: opts ? 1 : 9 });
        assert.equal(again.unsent('a'), false);
    }
});
test('10: a put that saved and then threw is not taken for somebody else', async () => {
    for (const restart of [false, true]) {
        const { store, f1, s1, lines } = await both();
        down(store, 'afterPut');
        unreachableOf(await save(s1, f1, { n: 1 }));
        up(store);
        const sync = restart ? createCopySync({ store, files: f1 }) : s1;
        assert.deepEqual(await save(sync, f1, { n: 2 }), OK);
        assert.deepEqual(shared(store), { n: 2 });
        assert.equal(lines.length, 0);
    }
});
test('10: saves waiting behind a put that saved and threw are kept', async () => {
    const { store, f1, s1 } = await both();
    let fail, arrived;
    const waiting = new Promise((r) => { arrived = r; });
    store.gate.afterPut = () => new Promise((_, no) => { delete store.gate.afterPut; fail = no; arrived(); });
    const first = save(s1, f1, { n: 1 });
    await waiting;
    const second = save(s1, f1, { n: 2 });
    fail(new Error('down'));
    unreachableOf(await first);
    assert.deepEqual(await second, OK);
    assert.deepEqual(shared(store), { n: 2 });
});
test('10: nothing is put again when the put had saved; a later save by another still wins', async () => {
    const { store, f1, s1 } = await both();
    down(store, 'afterPut');
    unreachableOf(await save(s1, f1, { n: 1 }));
    up(store);
    const puts = store.calls.put;
    assert.deepEqual(await s1.fresh('a'), OK);
    assert.equal(store.calls.put, puts);
    assert.equal(s1.unsent('a'), false);
    down(store, 'put');
    unreachableOf(await save(s1, f1, { n: 2 }));
    up(store);
    store.set('a', '{"n":9}');
    assert.deepEqual(await s1.fresh('a'), OK);
    assert.deepEqual(local(f1), { n: 9 });
});
test('11: a save while fresh is loading is judged first', async () => {
    for (const [whole, result, end] of [[false, CONFLICT, 9], [true, OK, 1]]) {
        const { store, f2, s2 } = await both();
        store.set('a', '{"n":9}');
        const get = hold(store, 'get');
        const loading = s2.fresh('a');
        await get.waiting;
        const saved = save(s2, f2, { n: 1 }, { whole });
        get.release();
        assert.deepEqual(await saved, result);
        assert.deepEqual(await loading, OK);
        assert.deepEqual(local(f2), { n: end });
        assert.deepEqual(shared(store), { n: end });
    }
});
test('11: a save on an old copy equal to the shared one is kept; on an older one refused', async () => {
    for (const [text, result, end] of [['{"n":0}', OK, 1], ['{"n":5}', CONFLICT, 0]]) {
        const { store, f1, s1 } = two();
        store.set('a', '{"n":0}', 9000000);
        f1.write('a', text, 1000);
        const get = hold(store, 'get');
        const loading = s1.fresh('a');
        await get.waiting;
        const saved = save(s1, f1, { n: 1 });
        get.release();
        assert.deepEqual(await saved, result);
        assert.deepEqual(await loading, OK);
        assert.deepEqual(shared(store), { n: end });
        assert.deepEqual(local(f1), { n: end });
    }
});
test('11: a save while head is failing still gets its own attempt', async () => {
    const { store, f1, s1 } = await both();
    const head = hold(store, 'head');
    const checking = s1.fresh('a');
    await head.waiting;
    const saved = save(s1, f1, { n: 1 });
    head.fail();
    unreachableOf(await checking);
    assert.deepEqual(await saved, OK);
    assert.deepEqual(shared(store), { n: 1 });
});
test('keys do not wait for each other; unsent is per key', async () => {
    const { store, f1, s1 } = await both();
    const put = hold(store, 'put');
    const slow = save(s1, f1, { n: 1 });
    await put.waiting;
    assert.deepEqual(await save(s1, f1, { n: 2 }, {}, 'b'), OK);
    assert.equal(s1.unsent('a'), true);
    assert.equal(s1.unsent('b'), false);
    assert.equal(s1.unsent('c'), false);
    put.release();
    assert.deepEqual(await slow, OK);
});
