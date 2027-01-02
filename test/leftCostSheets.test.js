import test from 'node:test';
import assert from 'node:assert/strict';
import { keepLeftCostSheets } from '../shared/leftCostSheets.js';

const card = (...rows) => ({ id: 'c1', items: rows });

test('older data: missing and odd lists and list members are passed over', () => {
    for (const odd of [undefined, null, 'x', 7, {}, [null, 1, 'a', []]]) {
        const was = { id: 'c1', items: [{ id: 'r', components: odd, removedCostSheets: odd }, null, 3], costSheets: odd };
        const now = { id: 'c1', items: odd, removedCostSheets: odd };
        keepLeftCostSheets(was, now, 'sam');
        assert.deepEqual(now, { id: 'c1', items: odd, removedCostSheets: odd });
    }
    keepLeftCostSheets(undefined, card(), 'sam');
    keepLeftCostSheets({}, card(), 'sam');
});

test('C: costSheets that are no list are kept in the state entry, once', () => {
    const was = card({ id: 'r', costSheets: 'old text' });
    const now = card();
    keepLeftCostSheets(was, now, 'sam');
    keepLeftCostSheets(was, now, 'sam');
    assert.deepEqual(now.removedCostSheets.map(e => [e.costSheets, e.fromItemId]), [['old text', 'r']]);
    const renamed = card({ id: 's', costSheets: 'old text' });
    keepLeftCostSheets(was, renamed, 'sam');
    assert.equal('removedCostSheets' in renamed, false);
});

test('ids: rows with the same id pair in order, rows without an id have no partner', () => {
    const was = card({ id: 'r', costSheetText: '1' }, { id: 'r', costSheetText: '2' }, { id: '', costSheetText: '3' });
    const now = card({ id: 'r', costSheetText: '1' }, { id: '', costSheetText: '4' });
    keepLeftCostSheets(was, now, 'sam');
    assert.deepEqual(now.removedCostSheets.map(e => [e.costSheetText, e.fromItemId]), [['2', 'r'], ['3', '']]);
});

test('B, E: one file of two gone rows or components is stored once', () => {
    const piece = { id: 'p', costSheetFile: 'files/a' };
    const now = card();
    keepLeftCostSheets(card({ id: 'r', costSheetFile: 'files/a', components: [piece] }, { id: 's', costSheetFile: 'files/a', components: [piece] }), now, 'sam');
    assert.equal(now.removedCostSheets.filter(e => e.fileData === 'files/a' && !e.fromItemDescription && e.id.startsWith('cs_')).length, 1);
});

test('before is not changed, also when after shares its lists', () => {
    const list = [{ id: 'x', costSheetText: 'old' }];
    const was = { id: 'c1', costSheetText: 'a', removedCostSheets: list, items: [{ id: 'r', costSheetText: 'b', removedCostSheets: list }] };
    const copy = structuredClone(was);
    const now = { id: 'c1', costSheetText: 'c', removedCostSheets: list, items: [{ id: 'r', costSheetText: 'd', removedCostSheets: list }] };
    keepLeftCostSheets(was, now, 'sam');
    assert.deepEqual(was, copy);
    assert.equal(now.removedCostSheets.length, 2);
    assert.equal(now.items[0].removedCostSheets.length, 2);
});

// Made-up random cards: every file, text and mark of a row of `before` is still stored, and a second run adds nothing.
test('random cards: nothing is lost and nothing is stored twice', () => {
    let seed = 1;
    const below = n => (seed = (seed * 48271) % 2147483647) % n;
    const some = values => values[below(values.length)];
    const some3 = make => Array.from({ length: below(4) }, make);
    const record = () => ({ id: some(['a', 'b', '', undefined]), fileData: some(['files/1', 'files/2', 'files/3', '', undefined]), realCost: below(3) });
    const piece = () => ({ id: some(['p', 'q']), costSheetFile: some(['files/4', 'files/1', undefined]), costSheets: some3(record) });
    const row = () => ({
        id: some(['r', 's', 't', '', undefined]), costSheetFile: some(['files/5', 'files/2', undefined]), costSheetText: some(['', 'u', 'v', undefined]),
        costSheetEditableCells: some([[], ['A1'], ['B2'], undefined]), costSheetCellColors: some([{}, { A1: 'red' }, undefined]), realCost: below(3),
        costSheets: some3(record), removedCostSheets: some3(record), components: some3(piece),
    });
    for (let k = 0; k < 2000; k++) {
        const was = card(...some3(row)), now = card(...some3(row));
        keepLeftCostSheets(was, now, 'sam');
        const once = structuredClone(now);
        keepLeftCostSheets(was, now, 'sam');
        assert.deepEqual(now, once);
        const stored = JSON.stringify(now);
        // the files of a row with a partner are not the concern of this module; those of its components are
        const left = now.items.map(r => r.id);
        for (const r of was.items) {
            const at = r.id ? left.indexOf(r.id) : -1;
            if (at >= 0) left[at] = null;
            const files = (at >= 0 ? r.components : [r, ...r.components]).flatMap(s => [s.costSheetFile, ...s.costSheets.map(x => x.fileData)]);
            for (const value of [...files, r.costSheetText]) if (value) assert.ok(stored.includes(JSON.stringify(value)), value);
            if (r.costSheetEditableCells?.length) assert.ok(stored.includes(`"costSheetEditableCells":${JSON.stringify(r.costSheetEditableCells)}`));
        }
    }
});

test('time: 3000 rows with 3 components each take well under a second', () => {
    const row = i => ({
        id: `r${i}`, description: 't', costSheetFile: `files/r${i}`, costSheetText: `text ${i}`, costSheetEditableCells: ['A1'], realCost: i + 1,
        costSheets: [{ id: `a${i}`, fileData: `files/a${i}` }], removedCostSheets: [{ id: `x${i}`, fileData: `files/x${i}` }],
        components: [0, 1, 2].map(p => ({ id: `p${i}.${p}`, costSheetFile: `files/p${i}.${p}`, costSheets: [{ id: `q${i}.${p}`, fileData: `files/q${i}.${p}` }] })),
    });
    const rows = Array.from({ length: 3000 }, (_, i) => row(i));
    const changed = rows.map(r => ({ ...r, costSheetText: 'new', costSheetEditableCells: ['B2'], components: [] }));
    // the best of up to five tries: other work on the machine is not measured
    for (const make of [() => card(), () => card(...changed.map(r => ({ ...r }))), () => card(...rows.map(r => ({ ...r, id: '' }))), () => card(...rows.map(r => ({ ...r })))]) {
        let best = Infinity;
        for (let k = 0; k < 5 && best >= 900; k++) {
            const was = card(...rows), now = make(), started = performance.now();
            keepLeftCostSheets(was, now, 'sam');
            best = Math.min(best, performance.now() - started);
        }
        assert.ok(best < 900, `${Math.round(best)} ms`);
    }
});

test('merge: a plain text in a history is a file and stays stored', () => {
    const now = card();
    keepLeftCostSheets(card({ id: 'r', costSheets: [null, 'files/plain'], removedCostSheets: 'files/old', components: [{ id: 'p', costSheets: ['files/part'] }] }), now, 'sam');
    assert.deepEqual(now.removedCostSheets.map(e => e.fileData), ['files/old', 'files/plain', 'files/part']);
});

test('merge: an odd kept list on a line that stays is not overwritten', () => {
    const now = card({ id: 'r', costSheetText: 'new', removedCostSheets: { old: 1 } });
    keepLeftCostSheets(card({ id: 'r', costSheetText: 'typed', removedCostSheets: { old: 1 } }), now, 'sam');
    assert.deepEqual([now.items[0].removedCostSheets[0], now.items[0].removedCostSheets[1].costSheetText], [{ old: 1 }, 'typed']);
});
