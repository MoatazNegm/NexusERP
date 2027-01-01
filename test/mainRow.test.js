import test from 'node:test'; import assert from 'node:assert/strict';
import { oldCopies, saveMain } from '../shared/mainRow.js'; import { makeClient } from './mainRow-standin.js';

const save = (c, text, o = {}) => saveMain(c, { table: 't', text, ...o });
const idAt = (day, n = 0) => `live.${day}T10-${String(Math.floor(n / 60)).padStart(2, '0')}-${String(n % 60).padStart(2, '0')}-000Z`;
const dayRows = (day, count, rev = 0) => Array.from({ length: count }, (_, i) => ({ id: idAt(day, i), revision: rev + i }));
const ids = (rows) => rows.map(r => r.id);
const put = (c, id, revision = 0, json = '{}') => c.db.prepare('INSERT INTO t (id, json_data, revision) VALUES (?, ?, ?)').run(id, json, revision);
const live = (c) => c.rows('live')[0];
const deletes = (c) => c.log.filter(s => /^\s*DELETE/i.test(s.sql));
const clock = (t, iso) => { t.mock.timers.enable({ apis: ['Date'], now: Date.parse(iso) }); return (next) => t.mock.timers.setTime(Date.parse(next)); };
// a table that already holds `rows` as copies and a main row of revision `revision`
const filled = (rows, revision = 1000) => {
    const c = makeClient();
    for (const r of rows) put(c, r.id, r.revision);
    put(c, 'live', revision, 'was');
    return c;
};

test('many saves in one day keep the newest 10', async (t) => {
    const set = clock(t, '2026-03-02T10:00:00.000Z'), c = makeClient();
    await save(c, '0');
    const made = [], gone = [];
    for (let i = 1; i <= 25; i++) {
        set(`2026-03-02T10:00:${String(i).padStart(2, '0')}.000Z`);
        const r = await save(c, String(i), { base: i });
        assert.equal(r.ok, true); assert.equal(r.dropError, null);
        made.push(r.copy); gone.push(...r.dropped);
    }
    assert.deepEqual(ids(c.rows('live.%')), made.slice(-10));
    assert.deepEqual(gone, made.slice(0, -10));
});

test('several days: the last copy of every day stays', () => {
    const rows = [...dayRows('2026-03-01', 3, 0), ...dayRows('2026-03-02', 3, 10), ...dayRows('2026-03-03', 10, 20)];
    assert.deepEqual(oldCopies(rows, 10), [idAt('2026-03-01', 0), idAt('2026-03-01', 1), idAt('2026-03-02', 0), idAt('2026-03-02', 1)]);
});

test('sample of the contract: a day with one copy stays', () => {
    const rows = [...dayRows('2026-03-02', 11, 5), { id: idAt('2026-03-01'), revision: 1 }];
    assert.deepEqual(oldCopies(rows, 10), [idAt('2026-03-02', 0)]);
});

test('a day is a UTC day', () => {
    const rows = [{ id: 'live.2026-03-01T23-59-59-999Z' }, { id: 'live.2026-03-02T00-00-00-000Z' }, ...dayRows('2026-03-03', 10)];
    assert.deepEqual(oldCopies(rows), []);
});

test('ids that cannot be read and rows of others never go and do not count', () => {
    const others = ['live', 'live.before-move', 'live.2026-12-31', 'LIVE.2026-12-31T22-13-12-345Z', 'team.a',
        'kept.live.2026-03-02T10-00-00-000Z.0b8e', 'kept.team.a.2026-12-31T22-13-12-345Z.0b8e', 'live.2026-02-31T10-00-00-000Z',
        'live.2026-13-01T10-00-00-000Z', 'live.2026-03-02T24-00-00-000Z', 'live.2026-03-02T10-60-00-000Z', 'live.2026-00-10T10-00-00-000Z',
        'live.2025-02-29T10-00-00-000Z', 'live.2026-03-02T10-00-00-000Z ', 'live.2026-03-02T10-00-00-000Z\n', ' live.2026-03-02T10-00-00-000Z',
        'live.2026-03-02T10:00:00.000Z', 'live.2026-03-02T10-00-00Z'].map(id => ({ id, revision: 9999 }));
    const odd = [null, undefined, 5, 'live', {}, { id: 7 }, { id: null }, { revision: 1 }];
    const rows = [...others, ...odd, ...dayRows('2026-03-02', 11)];
    const before = structuredClone(rows);
    assert.deepEqual(oldCopies(rows), [idAt('2026-03-02', 0)]);
    assert.deepEqual(oldCopies([...others, ...odd, ...dayRows('2026-03-02', 10)]), []);
    assert.deepEqual(rows, before);
});

test('always a new array, never throws', () => {
    for (const rows of [[], undefined, null, 'x', {}]) assert.deepEqual(oldCopies(rows), []);
    const rows = [];
    assert.notEqual(oldCopies(rows), rows);
    assert.deepEqual(oldCopies(dayRows('2024-02-29', 11)), [idAt('2024-02-29', 0)]);
});

test('keep: above 10 counts, everything else means 10', () => {
    const rows = dayRows('2026-03-02', 25);
    for (const keep of [undefined, 10, 9, 1, 0, -5, NaN, null, '20', -Infinity]) assert.equal(oldCopies(rows, keep).length, 15, String(keep));
    assert.equal(oldCopies(rows, 20).length, 5);
    assert.equal(oldCopies(rows, 10.5).length, 14);
    assert.equal(oldCopies(rows, Infinity).length, 0);
});

test('an id twice counts once, with its highest revision; no number is 0', () => {
    const rows = dayRows('2026-03-02', 11, 1);
    assert.deepEqual(oldCopies([...rows, rows[0]]), [rows[0].id]);
    assert.deepEqual(oldCopies([...rows, { id: rows[0].id, revision: 100 }, { id: rows[0].id }]), []);
    const odd = rows.map((r, i) => ({ id: r.id, revision: [undefined, 'x', NaN, null][i % 4] }));
    assert.deepEqual(oldCopies(odd), [rows[0].id]);
});

test('a clock that goes back: a copy that stays by time or by revision stays', () => {
    // the copy with the oldest time has the highest revision
    const late = [{ id: idAt('2026-03-02', 0), revision: 500 }, ...dayRows('2026-03-02', 12).slice(1).map((r, i) => ({ ...r, revision: i + 1 }))];
    assert.deepEqual(oldCopies(late), [idAt('2026-03-02', 1)]);
    // the last of a day by revision is not the last by time
    const rows = [{ id: idAt('2026-03-01', 0), revision: 9 }, { id: idAt('2026-03-01', 1), revision: 2 }, { id: idAt('2026-03-01', 2), revision: 3 }, ...dayRows('2026-03-03', 10, 20)];
    assert.deepEqual(oldCopies(rows), [idAt('2026-03-01', 1)]);
});

test('a save after the clock went back keeps its own copy, also when its revision is low', async (t) => {
    clock(t, '2020-01-01T00:00:00.000Z');
    const rows = [...dayRows('2020-01-01', 1, 900).map(r => ({ ...r, id: 'live.2020-01-01T09-00-00-000Z' })), ...dayRows('2026-03-02', 11, 100)];
    const c = filled(rows, 5), r = await save(c, 'new', { base: 5 });
    assert.equal(r.copy, 'live.2020-01-01T00-00-00-000Z');
    assert.ok(!r.dropped.includes(r.copy));
    assert.equal(c.rows(r.copy)[0].json_data, 'was');
});

test('rows of others survive a save that cleans up; the delete is one execute with full ids', async () => {
    const c = filled(dayRows('2026-03-02', 12));
    const others = ['LIVE.2026-03-02T09-00-00-000Z', 'Live.x', 'live.before-move', 'live.2026-02-31T10-00-00-000Z', 'kept.live.2026-03-02T09-00-00-000Z.a', 'team.a'];
    for (const id of others) put(c, id);
    const r = await save(c, 'new', { base: 1000 });
    assert.deepEqual(r.dropped, [0, 1, 2].map(i => idAt('2026-03-02', i)));
    for (const id of others) assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM t WHERE id = ?').get(id).n, 1, id);
    assert.equal(deletes(c).length, 1);
    assert.deepEqual(deletes(c)[0].args, r.dropped);
    assert.deepEqual(c.batches, [{ mode: 'write', n: 3 }]);
    const read = c.log.find(s => s.sql.startsWith('SELECT id'));
    assert.ok(!read.sql.includes('json_data'));
    assert.equal(c.log.filter(s => s.args.includes('new')).length, 1);
});

test('at most 500 in one save, the oldest first, the next save takes the rest', async (t) => {
    const set = clock(t, '2026-03-03T10:00:00.000Z'), rows = dayRows('2026-03-02', 520), c = filled(rows);
    const a = await save(c, 'a', { base: 1000 });
    assert.deepEqual(a.dropped, ids(rows).slice(0, 500));
    set('2026-03-03T10:00:01.000Z');
    const b = await save(c, 'b', { base: 1001 });
    assert.deepEqual(b.dropped, ids(rows).slice(500, 512)); // two new copies are among the newest 10
});

test('two servers saving at once: one wins, the other leaves nothing behind', async () => {
    const c = filled(dayRows('2026-03-02', 12));
    const [a, b] = await Promise.all([save(c, 'a', { base: 1000 }), save(c, 'b', { base: 1000 })]);
    assert.equal(a.ok, true); assert.deepEqual(b, { ok: false, conflict: true });
    assert.equal(live(c).json_data, 'a');
    assert.equal(c.rows('%').filter(r => r.json_data === 'was').length, 1);
    assert.equal(c.rows('kept.%').length, 0);
});

test('a refused or failing save deletes and changes nothing', async () => {
    const c = filled(dayRows('2026-03-02', 15)), before = c.rows();
    for (const o of [{ base: 1 }, { base: 1, whole: true }, {}]) assert.deepEqual(await save(c, 'x', o), { ok: false, conflict: true });
    assert.deepEqual(c.rows(), before);
    c.db.exec("CREATE TRIGGER no BEFORE UPDATE ON t BEGIN SELECT RAISE(ABORT, 'no room'); END");
    await assert.rejects(save(c, 'x', { base: 1000 }), /no room/);
    assert.deepEqual(c.rows(), before);
    assert.equal(deletes(c).length, 0);
});

test('a delete that fails: the save counts, the next one tries again', async (t) => {
    const set = clock(t, '2026-03-03T10:00:00.000Z');
    const c = filled(dayRows('2026-03-02', 12)), real = c.execute;
    c.execute = async () => { throw new Error('disk busy'); };
    const a = await save(c, 'a', { base: 1000 });
    assert.deepEqual(a, { ok: true, revision: 1001, copy: a.copy, dropped: [], dropError: 'disk busy' });
    assert.equal(live(c).json_data, 'a'); assert.equal(c.rows('live.%').length, 13);
    c.execute = real;
    set('2026-03-03T10:00:01.000Z');
    const b = await save(c, 'b', { base: 1001 });
    assert.equal(b.dropError, null); assert.equal(b.dropped.length, 4); assert.equal(c.rows('live.%').length, 10);
});

test('a delete that another server did first is not reported', async () => {
    const c = filled(dayRows('2026-03-02', 12));
    c.execute = async () => ({ rows: [], rowsAffected: 0 });
    const r = await save(c, 'a', { base: 1000 });
    assert.deepEqual(r.dropped, []); assert.equal(r.dropError, null);
});

for (const keep of [undefined, 0]) {
    test(`a restore with keep ${keep}: what it replaces stays for ever, nothing is deleted`, async () => {
        const c = filled(dayRows('2026-03-02', 15)), was = live(c);
        const r = await save(c, 'old text', { base: 1000, whole: true, keep });
        assert.deepEqual(r, { ok: true, revision: 1001, copy: r.copy, dropped: [], dropError: null });
        assert.match(r.copy, /^kept\.live\.\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.[0-9a-f-]{36}$/);
        assert.deepEqual(c.rows(r.copy), [{ ...was, id: r.copy }]);
        assert.equal(c.rows('live.%').length, 15); assert.equal(deletes(c).length, 0);
    });
}

test('keep 0 deletes nothing', async () => {
    const c = filled(dayRows('2026-03-02', 15)), r = await save(c, 'a', { base: 1000, keep: 0 });
    assert.deepEqual(r, { ok: true, revision: 1001, copy: null, dropped: [], dropError: null });
    assert.equal(c.rows('live.%').length, 15); assert.equal(deletes(c).length, 0);
});

test('a keep that is not 0 and not above 10 still makes a copy and keeps 10', async () => {
    for (const keep of [1, -1, NaN, null]) {
        const c = filled(dayRows('2026-03-02', 12)), r = await save(c, 'a', { base: 1000, keep });
        assert.equal(c.rows(r.copy)[0].json_data, 'was'); assert.equal(c.rows('live.%').length, 10);
    }
});

test('two saves in the same millisecond: no copy is replaced', async (t) => {
    clock(t, '2026-03-02T10:00:00.000Z');
    const c = makeClient(); await save(c, '1');
    const a = await save(c, '2', { base: 1 }), b = await save(c, '3', { base: 2 });
    assert.equal(a.copy, 'live.2026-03-02T10-00-00-000Z');
    assert.match(b.copy, /^kept\.live\.2026-03-02T10-00-00-000Z\.[0-9a-f-]{36}$/);
    assert.equal(c.rows(a.copy)[0].json_data, '1'); assert.equal(c.rows(b.copy)[0].json_data, '2');
});

test('no main row: no copy and nothing deleted, whatever the base says', async () => {
    for (const o of [{}, { base: 7 }, { base: 7, whole: true }]) {
        const c = makeClient();
        for (const r of dayRows('2026-03-02', 15)) put(c, r.id);
        const r = await save(c, 'a', o);
        assert.equal(r.ok, true); assert.equal(r.copy, null); assert.deepEqual(r.dropped, []);
        assert.equal(c.rows('%').length, 16);
    }
});

test('a main row of revision 0 or without one is copied before it is replaced', async () => {
    for (const revision of [0, null]) {
        const c = filled([], revision), r = await save(c, 'a');
        assert.equal(r.revision, 1); assert.equal(c.rows(r.copy)[0].json_data, 'was');
    }
});
