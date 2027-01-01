import test from 'node:test'; import assert from 'node:assert/strict';
import { replaceRow, versionOf } from '../shared/keptRows.js'; import { makeClient } from './keptRows-standin.js';

const put = (c, text, o = {}, id = 'team.a') => replaceRow(c, { table: 't', id, text, ...o });
const all = (c) => c.rows('%');
const row = (c, id) => all(c).find((r) => r.id === id);
const copies = (c) => all(c).filter((r) => r.id.startsWith('kept.'));
const seed = (c, id, text, updated_at, revision) =>
    c.db.prepare('INSERT INTO t (id, json_data, updated_at, revision) VALUES (?, ?, ?, ?)').run(id, text, updated_at, revision);

test('1: a whole save over other content keeps the old row unchanged, seen or not', async () => {
    for (const expected of [null, '2|2026-01-02 03:04:07', '1|2026-01-02 03:04:05']) {
        const c = makeClient();
        seed(c, 'team.a', '{"n":1}', '2026-01-02 03:04:07', 2);
        const a = await put(c, '{"n":2}', { whole: true, expected });
        assert.equal(copies(c).length, 1);
        assert.deepEqual(copies(c)[0], { id: a.kept.id, json_data: '{"n":1}', updated_at: '2026-01-02 03:04:07', revision: 2 });
        assert.equal(row(c, 'team.a').json_data, '{"n":2}');
        assert.equal(row(c, 'team.a').revision, 3);
        assert.equal(a.version, versionOf(row(c, 'team.a')));
    }
});

test('2: first row, the same text again (also after a lost answer) and 100 normal saves keep nothing', async () => {
    const c = makeClient();
    const first = await put(c, '{"n":0}', { whole: true });
    assert.equal(first.kept, null);
    let version = first.version;
    for (let n = 1; n <= 100; n++) {
        const a = await put(c, `{"n":${n}}`, { expected: version });
        assert.equal(a.kept, null);
        version = a.version;
    }
    assert.equal(all(c).length, 1);
    c.loseAnswer = true;
    await assert.rejects(put(c, '{"w":1}', { whole: true }), /connection lost/);
    assert.equal(copies(c).length, 1);
    const again = await put(c, '{"w":1}', { whole: true });
    assert.equal(again.ok, true);
    assert.equal(again.kept, null);
    assert.equal(again.version, versionOf(row(c, 'team.a')));
    assert.equal(row(c, 'team.a').revision, 103);
    assert.equal(copies(c).length, 1);
});

test('3: kept ids are unique within one millisecond and never start with a normal id', async (t) => {
    t.mock.method(Date, 'now', () => 1700000000000);
    const c = makeClient(), ids = ['team.a', 'team', 'a', 'team.a.b'];
    for (const id of ids) await put(c, '0', { whole: true }, id);
    const kept = [];
    for (let n = 1; n <= 20; n++) kept.push((await put(c, String(n), { whole: true })).kept.id);
    assert.equal(new Set(kept).size, 20);
    for (const k of kept) {
        assert.ok(k.startsWith('kept.team.a.1700000000000.'), k);
        for (const id of ids) assert.ok(!k.startsWith(id));
    }
});

test('4: one write transaction, decided in the store: a save in between is the one that is kept', async () => {
    const c = makeClient();
    await put(c, 'one', { whole: true });
    const batch = c.batch;
    c.batch = async (list, mode) => {
        c.db.exec("UPDATE t SET json_data='between', revision=7 WHERE id='team.a'");
        return batch(list, mode);
    };
    c.log.length = 0; c.batches.length = 0;
    const a = await put(c, 'two', { whole: true });
    assert.deepEqual(c.batches, [{ mode: 'write', n: 1 }]);
    assert.equal(c.log.length, 1);
    assert.equal(row(c, a.kept.id).json_data, 'between');
    assert.equal(row(c, a.kept.id).revision, 7);
});

test('4: if either part fails, nothing is saved or kept, and the call throws', async () => {
    for (const guard of ["WHEN NEW.id LIKE 'kept.%'", "WHEN NEW.id = 'team.a'"]) {
        const c = makeClient();
        await put(c, 'one', { whole: true });
        const before = all(c);
        c.db.exec(`CREATE TRIGGER fail_insert BEFORE INSERT ON t ${guard} BEGIN SELECT RAISE(ABORT, 'broken'); END`);
        c.db.exec(`CREATE TRIGGER fail_update BEFORE UPDATE ON t ${guard} BEGIN SELECT RAISE(ABORT, 'broken'); END`);
        await assert.rejects(put(c, 'two', { whole: true }), /broken/);
        assert.deepEqual(all(c), before);
    }
});

test('4: a kept row is never overwritten: a taken id fails the whole save', async (t) => {
    t.mock.method(Date, 'now', () => 1);
    t.mock.method(globalThis.crypto, 'randomUUID', () => 'same');
    const c = makeClient();
    await put(c, 'one', { whole: true });
    await put(c, 'two', { whole: true });
    const before = all(c);
    await assert.rejects(put(c, 'three', { whole: true }), /overflow/);
    assert.deepEqual(all(c), before);
});

test('5: the old text is never fetched and the new text is sent once', async () => {
    const c = makeClient();
    await put(c, 'OLD-TEXT', { whole: true });
    c.log.length = 0;
    const batch = c.batch;
    let answer;
    c.batch = async (list, mode) => (answer = await batch(list, mode));
    await put(c, 'NEW-TEXT', { whole: true });
    const sent = c.log.flatMap((s) => [s.sql, ...s.args]);
    assert.equal(sent.filter((v) => String(v).includes('NEW-TEXT')).length, 1);
    assert.ok(!JSON.stringify(sent).includes('OLD-TEXT'));
    assert.ok(!JSON.stringify(answer).includes('OLD-TEXT'));
});

test('6: the answer names the kept row and the version it had, also with NULL revision or updated_at', async () => {
    for (const [updated_at, revision] of [[null, null], [null, 4], ['2026-01-02 03:04:05', null]]) {
        const c = makeClient();
        seed(c, 'team.a', 'one', updated_at, revision);
        const a = await put(c, 'two', { whole: true });
        assert.deepEqual(a.kept, { id: a.kept.id, version: versionOf({ revision, updated_at }) });
        assert.deepEqual(row(c, a.kept.id), { id: a.kept.id, json_data: 'one', updated_at, revision });
        assert.equal(row(c, 'team.a').revision, (revision || 0) + 1);
        assert.ok(row(c, 'team.a').updated_at);
    }
    const c = makeClient();
    seed(c, 'team.a', null, null, null);
    assert.ok((await put(c, 'x', { whole: true })).kept);
});

test('7: nothing is deleted or replaced', async () => {
    const c = makeClient();
    for (const text of ['1', '2', '3', '3', '4']) await put(c, text, { whole: true });
    assert.equal(copies(c).length, 3);
    assert.deepEqual(copies(c).map((r) => r.json_data).sort(), ['1', '2', '3']);
    for (const s of c.log) assert.doesNotMatch(s.sql, /\b(DELETE|REPLACE|DROP)\b/i);
});

test('8: another table name, and ids with dots or LIKE wildcards touch only their own row', async () => {
    const c = makeClient('shared_rows');
    const ids = ['a_c', 'abc', 'a%', 'a.b.c', "o'x", 'a'];
    const save = (id, text) => replaceRow(c, { table: 'shared_rows', id, text, whole: true });
    for (const id of ids) await save(id, `first ${id}`);
    for (const id of ids) {
        const a = await save(id, `second ${id}`);
        assert.equal(row(c, a.kept.id).json_data, `first ${id}`);
        assert.ok(a.kept.id.startsWith(`kept.${id}.`));
    }
    assert.equal(all(c).length, ids.length * 2);
    for (const id of ids) assert.equal(row(c, id).json_data, `second ${id}`);
});
