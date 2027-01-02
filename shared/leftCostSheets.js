// t256: runs once at the end of the order pass (every route and action), just before the order is stored. Customer data is never deleted.
// before: the order as it is stored now (null for a new one); after: the order about to be stored. In the code a row is an order line, a piece a part.
// The text and cell marks replaced on a line, and the files of its parts that go, go to the line's removedCostSheets; what a deleted line held
// (marked fromItemId, fromItemDescription) and the text and marks replaced on the order itself go to the order's own list.
// The same place and marks as t249, t252 and t254; what is held there is not stored twice. Server side only.
import { keepDroppedCostSheets, storedEntries } from './removedCostSheets.js';
import { isObject, objects, hasValue, valueKey, valuesKey, entryKey, partnersById } from './leftCostSheetValues.js';

const FIGURES = ['costSheetText', 'costSheetEditableCells', 'costSheetCellColors', 'workingResourceCount', 'realCost', 'invoiceTotal'];
const STATE = ['costSheetFile', 'costSheetFileName', ...FIGURES];
const ROW_STATE = ['fromItemId', ...STATE];
const ROW_STATE_REVISIONS = [...ROW_STATE, 'costSheets'];
const MARKS = ['fromItemId', 'fromItemDescription', 'fromPartId', 'fromPartDescription'];
const NOT_COMPARED = new Set(['id', 'removedAt', 'removedBy']);
const NOT_RECORD = new Set([...NOT_COMPARED, 'fileData', ...MARKS]);

// The records of a history or kept list. Older data: a plain text in it is a file, and a single record may stand without a list.
const recordsIn = list => storedEntries(list).filter(r => isObject(r) || typeof r === 'string').map(r => (isObject(r) ? r : { fileData: r }));
const listOnly = list => (Array.isArray(list) ? list : undefined);

const isBlank = v => v === undefined || v === null || v === '';
const recordKey = r => isBlank(r.id) && isBlank(r.fileData)
    ? `n${entryKey(r, NOT_RECORD)}`
    : `k${JSON.stringify([r.id ?? null, r.fileData ?? null])}`;
// fromItemId is compared as it is; the other fields by "equal".
const rowStateKey = (e, names) => JSON.stringify([e.fromItemId ?? null, valuesKey(e, names)]);

const marks = (idName, titleName, source) => ({
    ...(source.id !== undefined && source.id !== null && { [idName]: source.id }),
    ...(source.description !== undefined && source.description !== null && { [titleName]: source.description }),
});

// What is held anywhere in `after`, and what this call has added so far.
function heldIn(after, rows) {
    const records = new Set(), files = new Set();
    const addFile = file => { if (hasValue(file)) files.add(file); };
    const addEntry = e => { records.add(recordKey(e)); addFile(e.fileData); };
    for (const holder of [after, ...rows]) {
        addFile(holder.costSheetFile);
        recordsIn(holder.costSheets).forEach(addEntry);
        recordsIn(holder.removedCostSheets).forEach(addEntry);
        if (holder === after) continue;
        for (const piece of objects(holder.components)) {
            addFile(piece.costSheetFile);
            recordsIn(piece.costSheets).forEach(addEntry);
        }
    }
    return { records, files, addEntry };
}

// What the order's own list already has.
function indexCardList(list) {
    const index = { entries: new Set(), rowStates: new Set(), rowStatesRevisions: new Set(), texts: new Set(), marks: new Set() };
    index.add = e => {
        index.entries.add(entryKey(e, NOT_COMPARED));
        index.rowStates.add(rowStateKey(e, ROW_STATE));
        index.rowStatesRevisions.add(rowStateKey(e, ROW_STATE_REVISIONS));
        if (MARKS.every(m => e[m] === undefined || e[m] === null)) addTextAndMarks(index, e);
    };
    objects(list).forEach(index.add);
    return index;
}

const addTextAndMarks = (index, e) => {
    index.texts.add(valueKey(e.costSheetText));
    index.marks.add(valuesKey(e, ['costSheetEditableCells', 'costSheetCellColors']));
};

const indexRowList = list => {
    const index = { texts: new Set(), marks: new Set() };
    objects(list).forEach(e => addTextAndMarks(index, e));
    return index;
};

const pick = (source, names) => Object.fromEntries(names.filter(n => hasValue(source[n])).map(n => [n, source[n]]));
const newState = (fields, user) => ({ id: `cs_${crypto.randomUUID()}`, ...fields, removedAt: new Date().toISOString(), removedBy: user });

// The text and the cell marks of `was` that `now` replaced, as one entry, or nothing.
function replaced(was, now, index, user) {
    const text = hasValue(was.costSheetText) && valueKey(was.costSheetText) !== valueKey(now.costSheetText)
        && !index.texts.has(valueKey(was.costSheetText));
    const pair = valuesKey(was, ['costSheetEditableCells', 'costSheetCellColors']);
    const cells = (hasValue(was.costSheetEditableCells) || hasValue(was.costSheetCellColors))
        && pair !== valuesKey(now, ['costSheetEditableCells', 'costSheetCellColors']) && !index.marks.has(pair);
    if (!text && !cells) return null;
    return newState({
        ...(text && { costSheetText: was.costSheetText }),
        ...(cells && pick(was, ['costSheetEditableCells', 'costSheetCellColors', 'costSheetFile', 'costSheetFileName'])),
    }, user);
}

// The records and the current file of `source` that nothing holds. `ownLists`: its own records.
function dropped(source, ownLists, held, user) {
    const costSheets = recordsIn(source.costSheets).filter(r => {
        if (held.records.has(recordKey(r))) return false;
        held.addEntry(r);
        return true;
    });
    const file = source.costSheetFile;
    const wanted = hasValue(file) && !held.files.has(file) && !ownLists.some(list => recordsIn(list).some(r => r.fileData === file));
    const holder = {};
    keepDroppedCostSheets({ costSheets, costSheetFile: wanted ? file : undefined, costSheetFileName: source.costSheetFileName }, holder, user);
    const out = holder.removedCostSheets || [];
    out.forEach(held.addEntry);
    return out;
}

// Each row of `before` with its partner in `after` (or none), and the rows of `after` that are new.
function pairRows(beforeRows, afterRows) {
    const partner = partnersById(beforeRows, afterRows, row => (isBlank(row.id) ? null : row.id));
    const taken = new Set(partner);
    return { pairs: beforeRows.map((row, i) => [row, afterRows[partner[i]] || null]), newRows: afterRows.filter((_, i) => !taken.has(i)) };
}

// The ids (as text) that more than one row has.
function sharedIds(rows) {
    const seen = new Set(), shared = new Set();
    for (const id of rows.filter(r => !isBlank(r.id)).map(r => String(r.id))) (seen.has(id) ? shared : seen).add(id);
    return shared;
}

export function keepLeftCostSheets(before, after, user) {
    if (!isObject(before) || !isObject(after)) return;
    const afterRows = objects(after.items);
    const { pairs, newRows } = pairRows(objects(before.items), afterRows);
    const shared = sharedIds(objects(before.items));
    const held = heldIn(after, afterRows);
    const own = indexCardList(after.removedCostSheets);
    const newStates = new Set(newRows.map(r => valuesKey(r, FIGURES)));
    const newStatesRevisions = new Set(newRows.map(r => valuesKey(r, [...FIGURES, 'costSheets'])));
    const additions = new Map();   // holder in `after` -> entries to add to its list
    const rowIndexes = new Map();
    const add = (holder, entry) => {
        if (!additions.has(holder)) additions.set(holder, []);
        additions.get(holder).push(entry);
        held.addEntry(entry);
        if (holder === after) own.add(entry);
    };

    const ofCard = replaced(before, after, own, user);
    if (ofCard) add(after, ofCard);

    for (const [row, partner] of pairs) {
        const place = partner || after;
        const rowMarks = partner ? {} : marks('fromItemId', 'fromItemDescription', row);
        if (!partner) { // a deleted line: what it had out of use already, its files, its state
            for (const old of recordsIn(row.removedCostSheets)) {
                if (held.records.has(recordKey(old))) continue;
                const entry = { ...old, ...rowMarks };
                if (!own.entries.has(entryKey(entry, NOT_COMPARED))) add(after, entry);
            }
            for (const e of dropped({ ...row, costSheets: listOnly(row.costSheets) }, [listOnly(row.costSheets), row.removedCostSheets], held, user)) add(after, { ...e, ...rowMarks });
            const odd = !Array.isArray(row.costSheets) && hasValue(row.costSheets); // an older history that is no list
            if (odd || FIGURES.some(n => hasValue(row[n]))) {
                const fields = pick(row, odd ? [...STATE, 'costSheets'] : STATE);
                const twin = odd ? newStatesRevisions.has(valuesKey(row, [...FIGURES, 'costSheets']))
                    : newStates.has(valuesKey(row, FIGURES));
                const entry = { ...fields, ...rowMarks };
                const stored = odd ? own.rowStatesRevisions.has(rowStateKey(entry, ROW_STATE_REVISIONS))
                    : own.rowStates.has(rowStateKey(entry, ROW_STATE));
                if (!twin && !stored) add(after, { ...newState(fields, user), ...rowMarks });
            }
        } else { // the line stays: its files and records are kept by keepDroppedCostSheets (t252)
            // Lines that share an id can be taken for one another on the way here: what nothing holds any more is kept on the line left.
            if (shared.has(String(row.id))) {
                for (const old of recordsIn(row.removedCostSheets)) if (!held.records.has(recordKey(old))) add(partner, old);
                for (const e of dropped(row, [], held, user)) add(partner, e);
            }
            if (!rowIndexes.has(partner)) rowIndexes.set(partner, indexRowList(partner.removedCostSheets));
            const index = rowIndexes.get(partner);
            const entry = replaced(row, partner, index, user);
            if (entry) {
                add(partner, entry);
                addTextAndMarks(index, entry);
            }
        }
        for (const piece of objects(row.components)) {
            const pieceMarks = marks('fromPartId', 'fromPartDescription', piece);
            for (const e of dropped(piece, [piece.costSheets], held, user)) add(place, { ...e, ...rowMarks, ...pieceMarks });
        }
    }

    // A new list each time: the old one may be the list of `before`.
    for (const [holder, entries] of additions) {
        holder.removedCostSheets = (Array.isArray(holder.removedCostSheets) ? holder.removedCostSheets : storedEntries(holder.removedCostSheets)).concat(entries);
    }
}
