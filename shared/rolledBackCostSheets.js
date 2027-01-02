// Takes the cost sheets of an order line, or of the order itself, out of use (roll back to Logged, t254). Server side only (node:util).
// Stored data is never deleted: what leaves use goes, marked with who, when and why, to the end of removedCostSheets, the list of
// shared/removedCostSheets.js that no figure, list or total reads.
import { isDeepStrictEqual } from 'node:util';
import { keepDroppedCostSheets, storedEntries } from './removedCostSheets.js';

// The fields in use; none of them is left on the line or the order.
export const COST_SHEET_FIELDS = ['costSheetFile', 'costSheetFileName', 'costSheetText', 'costSheets', 'costSheetEditableCells', 'costSheetCellColors', 'workingResourceCount', 'realCost', 'invoiceTotal'];

// The fields that the state entry holds, and those of them that are by themselves enough for one.
const STATE_FIELDS = COST_SHEET_FIELDS.filter(field => field !== 'costSheets');
const OWN_FIELDS = STATE_FIELDS.filter(field => field !== 'costSheetFile' && field !== 'costSheetFileName');

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function hasValue(value) {
    if (value === undefined || value === null || value === '' || value === 0) return false;
    if (Array.isArray(value)) return value.length > 0;
    return !isObject(value) || Object.keys(value).length > 0;
}

// What a record or a stored entry says, without the marks of its removal.
const content = ({ removedAt, removedBy, removedReason, ...rest }) => rest;

// An entry tells that the file had this name: a record of the file, or the state entry of an earlier roll back.
const tellsName = (entry, file, name) => (entry.fileData === file && entry.fileName === name)
    || (entry.costSheetFile === file && entry.costSheetFileName === name);

export function takeCostSheetsOutOfUse(holder, user, reason) {
    const before = { ...holder };
    // Only a list of objects can be read record by record. [...list] also shows the holes of a list.
    const readable = Array.isArray(before.costSheets) && [...before.costSheets].every(isObject);
    const olderData = !readable && hasValue(before.costSheets);

    for (const field of COST_SHEET_FIELDS) delete holder[field];

    const earlier = storedEntries(holder.removedCostSheets).length;
    const records = { ...before };
    if (!readable) delete records.costSheets;
    if (!hasValue(records.costSheetFile)) delete records.costSheetFile;
    keepDroppedCostSheets(records, holder, user);

    const removedAt = new Date().toISOString();
    const kept = storedEntries(holder.removedCostSheets);
    // keepDroppedCostSheets passes over a record whose id and file are already held, even when the rest of it differs.
    for (const record of records.costSheets || []) {
        if (!kept.some(entry => isDeepStrictEqual(content(Object(entry)), content(record)))) {
            kept.push({ ...record, removedAt, removedBy: user });
        }
    }
    // A name given to the current file that no entry tells (a save can rename it) is kept as well.
    const { costSheetFile: file, costSheetFileName: name } = before;
    const nameUntold = hasValue(name) && (!hasValue(file) || !kept.some(entry => tellsName(Object(entry), file, name)));

    if (olderData || nameUntold || OWN_FIELDS.some(field => hasValue(before[field]))) {
        const state = { id: crypto.randomUUID() };
        for (const field of STATE_FIELDS) {
            if (hasValue(before[field])) state[field] = before[field];
        }
        if (olderData) state.costSheets = before.costSheets;
        kept.push({ ...state, removedAt, removedBy: user });
    }
    if (kept.length === earlier) return;
    holder.removedCostSheets = [
        ...kept.slice(0, earlier),
        ...kept.slice(earlier).map(entry => ({ ...entry, removedReason: reason })),
    ];
}
