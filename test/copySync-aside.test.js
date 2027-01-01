// t225: saves that the shared store does not have yet are kept when a restore, or a newer shared copy, replaces them. Made-up data only.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createCopySync } from '../shared/copySync.js'; import { makeStore, makeFiles } from './copySync-standins.js';

const T = (...names) => JSON.stringify({ names });
const world = (store = makeStore(), files = makeFiles()) => {
    const waiting = []; let n = 0;
    store.kept ??= new Map();
    store.keep ??= async (key, name, text) => { if (store.gate.keep) await store.gate.keep(); store.kept.set(name, text); };
    Object.assign(files, {
        waiting, aside: (key, text) => { waiting.push({ key, name: `a${files.id ?? ''}${++n}`, text }); },
        asides: (key) => waiting.filter((w) => w.key === key).map(({ name, text }) => ({ name, text })),
        asideDone: (key, name) => { waiting.splice(waiting.findIndex((w) => w.name === name), 1); },
    });
    const sync = createCopySync({ store, files });
    const save = (text, whole = false) => { if (whole) sync.replacing('k'); files.write('k', text); return sync.changed('k', { whole }); };
    return { store, files, sync, save };
};
const everywhere = (w) => [w.store.rows.get('k')?.text, ...w.store.kept.values()].join('|');

test('saves waiting for a slow store when a restore comes are kept before the row is replaced', async () => {
    const w = world(); await w.save(T('one'));
    let open; const gate = new Promise((r) => { open = r; }); let first = true;
    w.store.gate.put = async (key, text) => { if (first) { first = false; await gate; } else if (text === T('restored')) assert.ok(everywhere(w).includes('three'), 'kept first'); };
    const all = [w.save(T('one', 'two')), w.save(T('one', 'two', 'three')), w.save(T('restored'), true)]; open();
    for (const r of await Promise.all(all)) assert.equal(r.ok, true);
    assert.equal(w.store.rows.get('k').text, T('restored')); assert.ok(everywhere(w).includes('three')); assert.equal(w.files.waiting.length, 0);
});
test('a restore with nothing unsent, 100 normal saves and a refused save set nothing aside', async () => {
    const w = world(); for (let i = 0; i < 100; i++) await w.save(T('n' + i)); await w.save(T('r'), true); assert.equal(w.store.kept.size, 0);
    w.store.set('k', T('other')); assert.equal((await w.save(T('mine'))).reason, 'conflict'); assert.equal(w.store.kept.size, 0);
});
test('store unreachable, a save, then a restore: nothing in the store is replaced and both stay unsent', async () => {
    const w = world(); await w.save(T('one')); w.store.gate.put = w.store.gate.keep = w.store.gate.get = () => { throw new Error('down'); };
    assert.equal((await w.save(T('one', 'offline'))).reason, 'unreachable'); assert.equal((await w.save(T('restored'), true)).ok, false);
    assert.equal(w.store.rows.get('k').text, T('one')); assert.equal(w.sync.unsent('k'), true);
});
test('a save while unreachable, then another server saved: the shared copy is loaded, the own save is kept once', async () => {
    const w = world(); await w.save(T('one')); let down = true; w.store.gate.put = () => { if (down) throw new Error('down'); };
    assert.equal((await w.save(T('one', 'offline'))).reason, 'unreachable'); down = false; w.store.set('k', T('one', 'other'));
    await w.sync.fresh('k'); assert.equal(w.files.read('k').text, T('one', 'other')); assert.deepEqual([...w.store.kept.values()], [T('one', 'offline')]);
    await w.sync.fresh('k'); assert.equal(w.store.kept.size, 1);
});
test('a copy from before versions that loses against a newer shared one is kept once', async () => {
    const w = world(); w.files.write('k', T('old'), 1000); w.store.set('k', T('new')); await w.sync.fresh('k'); await w.sync.fresh('k');
    assert.equal(w.files.read('k').text, T('new')); assert.deepEqual([...w.store.kept.values()], [T('old')]);
});
test('a restart before the copy is in the store: it is sent afterwards', async () => {
    const w = world(); await w.save(T('one')); w.store.gate.put = w.store.gate.keep = () => { throw new Error('down'); };
    await w.save(T('one', 'two')); await w.save(T('restored'), true); delete w.store.gate.put; delete w.store.gate.keep;
    const again = createCopySync({ store: w.store, files: w.files }); assert.equal(again.unsent('k'), true); await again.fresh('k');
    assert.ok(everywhere(w).includes('"two"')); assert.equal(w.store.rows.get('k').text, T('restored')); assert.equal(again.unsent('k'), false);
});
test('a kept copy the store never takes does not hold up later saves; it waits on the disk', async () => {
    const w = world(); await w.save(T('one')); let down = true; w.store.gate.put = () => { if (down) throw new Error('down'); };
    w.store.gate.keep = () => { throw new Error('too big'); };
    await w.save(T('one', 'offline')); await w.save(T('restored'), true); down = false;
    assert.equal((await w.save(T('restored', 'later'))).ok, true); assert.equal(w.store.rows.get('k').text, T('restored', 'later'));
    assert.equal(w.files.waiting.length, 1); assert.equal(w.sync.unsent('k'), true);
    delete w.store.gate.keep; await w.sync.fresh('k'); assert.ok(everywhere(w).includes('offline')); assert.equal(w.files.waiting.length, 0);
});
test('a copy moved away by hand: what is made in its place while the store is down never replaces the stored one', async () => {
    for (const early of [false, true]) { // early: the new copy is made while the check still waits for the store
        const w = world(), g = w.store.gate; await w.save(T('one', 'two')); assert.ok(w.files.note('k').v);
        let open; const gate = new Promise((r) => { open = r; }); if (!early) open();
        w.files.copies.delete('k'); g.head = g.get = g.put = async () => { await gate; throw new Error('down'); };
        const checked = w.sync.fresh('k'); await new Promise(setImmediate); const made = w.save(T()); open();
        assert.equal((await checked).ok, false); assert.equal((await made).ok, false); delete g.head; delete g.get; delete g.put;
        await w.sync.fresh('k'); assert.equal(w.store.rows.get('k').text, T('one', 'two')); assert.equal(w.files.read('k').text, T('one', 'two'));
        assert.deepEqual([...w.store.kept.values()], [T()]); assert.equal(w.sync.unsent('k'), false);
        assert.equal((await w.save(T('one', 'two', 'three'))).ok, true); assert.equal(w.store.rows.get('k').text, T('one', 'two', 'three'));
    }
});
test('a copy with an unsent save that is away for a while: when it is put back, neither it nor the stored one is lost', async () => {
    for (const at of [1000, Date.now() + 9000]) { // put back with an old or a new time
        const w = world(), g = w.store.gate; await w.save(T('one')); g.head = g.get = g.put = async () => { throw new Error('down'); };
        const put = w.store.put; w.store.put = async (key, text, expected, whole) => { const was = w.store.rows.get(key)?.text, r = await put(key, text, expected, whole); if (r.ok && whole && was !== text) w.store.kept.set('replaced', was); return r; }; // as replaceRow does
        assert.equal((await w.save(T('offline'))).ok, false); w.files.copies.delete('k'); await w.sync.fresh('k');
        w.files.write('k', T('offline'), at); delete g.head; delete g.get; delete g.put; assert.equal((await w.sync.fresh('k')).ok, true);
        assert.ok(everywhere(w).includes('offline')); assert.ok(everywhere(w).includes('"one"'));
    }
});
