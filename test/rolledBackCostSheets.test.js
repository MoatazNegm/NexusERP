import test from 'node:test';
import assert from 'node:assert/strict';
import { takeCostSheetsOutOfUse, COST_SHEET_FIELDS } from '../shared/rolledBackCostSheets.js';

const NO_VALUES = [undefined, null, '', 0, [], {}];
const last = holder => holder.removedCostSheets.at(-1);

test('fields with no value make no entry and are still removed', () => {
    for (const value of NO_VALUES) {
        const holder = { id: 'w1' };
        for (const field of COST_SHEET_FIELDS) holder[field] = value;
        takeCostSheetsOutOfUse(holder, 'sam', 'again');
        assert.deepEqual(holder, { id: 'w1' });
    }
});

test('C: a name without a file is enough, and empty keys are left out', () => {
    const holder = { costSheetFile: {}, costSheetFileName: 'n.csv', realCost: 0, costSheetEditableCells: [] };
    takeCostSheetsOutOfUse(holder, 'sam', 'again');
    const { id, removedAt, ...rest } = last(holder);
    assert.deepEqual(rest, { costSheetFileName: 'n.csv', removedBy: 'sam', removedReason: 'again' });
    assert.equal(holder.removedCostSheets.length, 1);
});

test('C: state ids are unique across holders', () => {
    const holders = Array.from({ length: 500 }, () => ({ costSheetText: 'typed' }));
    holders.forEach(holder => takeCostSheetsOutOfUse(holder, 'sam', 'again'));
    assert.equal(new Set(holders.map(holder => last(holder).id)).size, 500);
});

test('D: every older form of the history is stored whole', () => {
    const forms = ['old text', 7, true, false, { old: 'x' }, [null], ['a'], [['a']], [{ id: 'a' }, null], [, { id: 'a' }]];
    for (const value of forms) {
        const holder = { costSheets: value, costSheetFile: 'files/o.csv', costSheetFileName: 'o.csv' };
        takeCostSheetsOutOfUse(holder, 'sam', 'again');
        assert.equal(holder.removedCostSheets.length, 2);
        assert.equal(holder.removedCostSheets[0].fileData, 'files/o.csv');
        assert.equal(last(holder).costSheets, value);
        assert.equal(last(holder).costSheetFile, 'files/o.csv');
    }
});

const unmarked = holder => holder.removedCostSheets.map(({ removedAt, removedBy, removedReason, ...rest }) => rest);

test('B: records that share id and fileData but differ are all stored', () => {
    const lists = [
        [{ id: 'a', fileData: 'files/a.csv', realCost: 10 }, { id: 'a', fileData: 'files/a.csv', realCost: 99 }],
        [{ monthLabel: 'Jan' }, { monthLabel: 'Feb' }],
        [{ fileData: 'files/a.csv', fileName: 'one' }, { fileData: 'files/a.csv', fileName: 'two' }],
        [{ id: 'a', realCost: 1 }, { id: 'a', realCost: 2 }],
    ];
    for (const list of lists) {
        const holder = { costSheets: list };
        takeCostSheetsOutOfUse(holder, 'sam', 'again');
        assert.deepEqual(unmarked(holder), list);
        for (const entry of holder.removedCostSheets) {
            assert.equal(entry.removedBy, 'sam');
            assert.equal(entry.removedReason, 'again');
            assert.equal(new Date(entry.removedAt).toISOString(), entry.removedAt);
        }
    }
});

test('B and E: later calls store what differs and do not store the same record twice', () => {
    const old = { id: 'a', fileData: 'files/a.csv', realCost: 1, removedAt: '2026-01-01T00:00:00.000Z', removedBy: 'kim' };
    const edited = { id: 'a', fileData: 'files/a.csv', realCost: 2 };
    const holder = { removedCostSheets: [old], costSheets: [edited, { ...edited }, { id: 'a', fileData: 'files/a.csv', realCost: 1 }] };
    takeCostSheetsOutOfUse(holder, 'sam', 'again');
    assert.equal(holder.removedCostSheets[0], old);
    assert.deepEqual(unmarked(holder).slice(1), [edited]);

    const stored = holder.removedCostSheets;
    holder.costSheets = [{ ...edited }];
    takeCostSheetsOutOfUse(holder, 'sam', 'again');
    assert.equal(holder.removedCostSheets, stored);

    holder.costSheets = [{ monthLabel: 'Jan' }];
    takeCostSheetsOutOfUse(holder, 'sam', 'again');
    holder.costSheets = [{ monthLabel: 'Feb' }];
    takeCostSheetsOutOfUse(holder, 'sam', 'again');
    assert.deepEqual(unmarked(holder).slice(2), [{ monthLabel: 'Jan' }, { monthLabel: 'Feb' }]);
});

test('E: old entries and the old list stay as they were', () => {
    const old = { id: 'x', fileData: 'files/x.csv', removedAt: '2026-01-01T00:00:00.000Z', removedBy: 'kim' };
    const list = [old];
    const holder = { removedCostSheets: list, costSheets: [{ id: 'x', fileData: 'files/x.csv' }], costSheetFile: 'files/x.csv' };
    takeCostSheetsOutOfUse(holder, 'sam', 'again');
    assert.equal(holder.removedCostSheets, list);
    assert.deepEqual(list, [old]);
    assert.equal('removedReason' in old, false);

    holder.costSheetText = 'typed';
    takeCostSheetsOutOfUse(holder, 'sam', 'again');
    assert.deepEqual(list, [old]);
    assert.equal(holder.removedCostSheets[0], old);
    assert.equal(holder.removedCostSheets.length, 2);
});

test('merge: a name given to a file by a save is kept, once', () => {
    const roll = holder => takeCostSheetsOutOfUse(Object.assign(holder, { costSheets: [{ id: 'a', fileName: 'a.csv', fileData: 'files/a.csv' }], costSheetFile: 'files/a.csv', costSheetFileName: 'renamed.csv' }), 'sam', 'again');
    const holder = {};
    roll(holder);
    assert.equal(holder.removedCostSheets.length, 2);
    assert.equal(last(holder).costSheetFile, 'files/a.csv');
    assert.equal(last(holder).costSheetFileName, 'renamed.csv');
    roll(holder);
    assert.equal(holder.removedCostSheets.length, 2);
});

test('merge: an empty or odd entry in the kept list hides nothing', () => {
    for (const odd of [null, [null], [null, null, { id: 'x' }], 'x', { old: 1 }]) {
        const holder = { removedCostSheets: odd, costSheetText: 'typed', costSheets: [{ id: 'a', fileData: 'files/a.csv' }] };
        takeCostSheetsOutOfUse(holder, 'sam', 'again');
        assert.deepEqual(holder.removedCostSheets.slice(-2).map(e => [e.id === 'a' ? 'files/a.csv' : e.costSheetText, e.removedReason]), [['files/a.csv', 'again'], ['typed', 'again']]);
        if (odd === 'x') assert.equal(holder.removedCostSheets[0], 'x');
    }
});
