// t225: a row that a whole save replaces is kept. The client here is an in-memory SQLite; made-up data only.
import test from 'node:test'; import assert from 'node:assert/strict'; import { DatabaseSync } from 'node:sqlite';
import { replaceRow, versionOf } from '../shared/keptRows.js';
const makeClient = (table = 't') => {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE ${table} (id TEXT PRIMARY KEY, json_data TEXT, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, revision INTEGER DEFAULT 0)`);
    const run = ({ sql, args = [] }) => {
        c.log.push({ sql, args });
        const st = db.prepare(sql);
        if (st.columns().length) { const rows = st.all(...args); return { rows, rowsAffected: rows.length }; }
        return { rows: [], rowsAffected: Number(st.run(...args).changes) };
    };
    const c = {
        db, log: [], batches: [], loseAnswer: false,
        rows: (like = '%') => db.prepare(`SELECT * FROM ${table} WHERE id LIKE ? ORDER BY id`).all(like).map(r => ({ ...r })),
        execute: async (s) => { const r = run(typeof s === 'string' ? { sql: s } : s); if (c.loseAnswer) { c.loseAnswer = false; throw new Error('connection lost'); } return r; },
        batch: async (list, mode) => {
            c.batches.push({ mode, n: list.length });
            db.exec('BEGIN IMMEDIATE');
            let out;
            try { out = list.map(run); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
            if (c.loseAnswer) { c.loseAnswer = false; throw new Error('connection lost'); }
            return out;
        },
    };
    return c;
};
const put = (c, text, o = {}) => replaceRow(c, { table: 't', id: 'team.a', text, ...o });
const now = (c) => c.rows('team.a')[0], kept = (c) => c.rows('kept.%').sort((a, b) => a.revision - b.revision);

test('a whole save sent again after a lost answer: the confirmed save in between is kept, once', async () => {
    const c = makeClient(), a = await put(c, '{"n":"old"}'), first = now(c); c.loseAnswer = true;
    await assert.rejects(put(c, '{"n":"restored"}', { whole: true, expected: a.version }));
    const other = await put(c, '{"n":"confirmed"}', { expected: versionOf(now(c)) }), was = now(c); assert.equal(other.ok, true);
    const again = await put(c, '{"n":"restored"}', { whole: true, expected: a.version });
    assert.equal(now(c).json_data, '{"n":"restored"}'); assert.equal(again.kept.version, other.version); assert.match(again.kept.id, /^kept\.team\.a\../);
    const all = kept(c); assert.deepEqual(all, [{ ...first, id: all[0].id }, { ...was, id: again.kept.id }]);
});
test('100 normal saves add 0 copies', async () => {
    const c = makeClient(); let v = (await put(c, '{"n":0}')).version;
    for (let i = 1; i <= 100; i++) { const r = await put(c, `{"n":${i}}`, { expected: v }); assert.equal(r.ok, true); assert.equal(r.kept, null); v = r.version; }
    assert.equal(now(c).revision, 101); assert.equal(kept(c).length, 0);
});
test('every whole save over other content adds exactly 1, seen or not', async () => {
    const c = makeClient(), a = await put(c, '{"n":1}'); await put(c, '{"n":2}', { expected: a.version });
    const r = await put(c, '{"n":3}', { whole: true, expected: a.version }); assert.deepEqual(kept(c).map(k => k.json_data), ['{"n":2}']);
    const s = await put(c, '{"n":4}', { whole: true, expected: r.version }); assert.equal(s.kept.version, r.version);
    await put(c, '{"n":5}', { whole: true }); assert.deepEqual(kept(c).map(k => k.json_data), ['{"n":2}', '{"n":3}', '{"n":4}']);
});
test('a whole save of the same content, also sent again after a lost answer, adds none', async () => {
    const c = makeClient(), a = await put(c, '{"n":1}'); c.loseAnswer = true; await assert.rejects(put(c, '{"n":2}', { whole: true, expected: a.version }));
    assert.deepEqual(kept(c).map(k => k.json_data), ['{"n":1}']); const r = await put(c, '{"n":2}', { whole: true, expected: a.version });
    assert.equal(r.ok, true); assert.equal(r.kept, null); assert.equal(r.version, versionOf(now(c))); assert.equal(kept(c).length, 1); assert.equal(now(c).json_data, '{"n":2}');
});
test('first row and refused saves keep nothing', async () => {
    const c = makeClient(); assert.equal((await put(c, '{"n":1}')).kept, null);
    assert.equal((await replaceRow(c, { table: 't', id: 'team.b', text: '{}', whole: true, expected: '4|x' })).kept, null);
    assert.equal((await put(c, '{"n":2}', { expected: '9|x' })).conflict, true); assert.equal((await put(c, '{"n":2}')).conflict, true);
    assert.equal(kept(c).length, 0);
});
test('200 whole saves at once: every replaced one is kept, none among the normal rows; no text fetched, the new one sent once', async () => {
    const c = makeClient(); await put(c, '{"n":0}'); c.log.length = 0;
    await Promise.all(Array.from({ length: 200 }, (_, i) => put(c, `{"n":${i + 1}}`, { whole: true })));
    assert.equal(kept(c).length, 200); assert.equal(new Set(kept(c).map(r => r.json_data)).size, 200);
    assert.deepEqual(c.rows('team.%').map(r => r.id), ['team.a']); assert.equal(c.log.some(s => s.args.includes('{"n":0}')), false);
    assert.ok(c.log.flatMap(s => s.args).filter(x => x === '{"n":7}').length === 1);
});
test('one part fails: nothing saved, nothing kept', async () => {
    for (const when of ["INSERT ON t WHEN NEW.id LIKE 'kept.%'", "UPDATE ON t WHEN NEW.id = 'team.a'"]) {
        const c = makeClient(); await put(c, '{"n":1}'); c.db.exec(`CREATE TRIGGER no BEFORE ${when} BEGIN SELECT RAISE(ABORT, 'full'); END`);
        await assert.rejects(put(c, '{"n":2}', { whole: true })); assert.equal(now(c).json_data, '{"n":1}'); assert.equal(kept(c).length, 0);
    }
});
test('a row of old times without revision and time', async () => {
    const c = makeClient(), old = () => c.db.exec("INSERT OR REPLACE INTO t VALUES ('team.a', '{\"n\":1}', NULL, NULL)");
    old(); assert.equal((await put(c, '{"n":2}', { expected: '0|' })).ok, true); assert.equal(now(c).revision, 1); assert.equal(kept(c).length, 0);
    old(); const r = await put(c, '{"n":2}', { whole: true, expected: '0|' }); assert.equal(r.kept.version, '0|'); assert.equal(now(c).revision, 1); assert.deepEqual(kept(c), [{ id: r.kept.id, json_data: '{"n":1}', updated_at: null, revision: null }]);
    c.db.exec("UPDATE t SET json_data = NULL WHERE id = 'team.a'"); assert.equal((await put(c, '{"n":3}', { whole: true })).ok, true); assert.equal(now(c).json_data, '{"n":3}');
});
