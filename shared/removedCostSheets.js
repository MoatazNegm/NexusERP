// Cost sheets taken off an order line stay stored in line.removedCostSheets (oldest first), each marked with removedAt and removedBy.
// The list is server owned and no figure, list or total reads it. Every step that takes a cost sheet out of use marks it here.

export const newCostSheetId = () => `cs_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;

// Older data may hold something else than a list: that counts as its one entry.
const entries = v => (Array.isArray(v) ? v : [v]).filter(r => r !== undefined && r !== null && r !== '');
export { entries as storedEntries };
// The records of a history; a missing or odd list and empty entries count as nothing.
export const costSheetRecords = list => (Array.isArray(list) ? list : []).filter(r => r && typeof r === 'object');
const asRecord = r => (typeof r === 'object' ? r : { fileData: r });

// Keeps the records on the line, marked with who removed them and when.
export function markCostSheetsRemoved(line, records, user) {
    const gone = entries(records);
    if (!gone.length) return;
    const removedAt = new Date().toISOString();
    line.removedCostSheets = [
        ...entries(line.removedCostSheets),
        ...gone.map(r => ({ ...asRecord(r), removedAt, removedBy: user }))
    ];
}

// A record for the line's current file when no record holds it and nextFile replaces it; else null.
export function unrecordedFileOf(line, nextFile) {
    const file = line.costSheetFile;
    if (!file || file === nextFile) return null;
    if ([...entries(line.costSheets), ...entries(line.removedCostSheets)].some(r => asRecord(r).fileData === file)) return null;
    return { id: newCostSheetId(), fileName: line.costSheetFileName, fileData: file };
}

// Two entries stand for one record: the same id and file; older entries that have neither are compared whole.
const sameRecord = (a, b) => (a.id ?? null) === (b.id ?? null) && (a.fileData ?? null) === (b.fileData ?? null)
    && ((a.id ?? a.fileData ?? null) !== null || JSON.stringify(unmarked(a)) === JSON.stringify(unmarked(b)));
const unmarked = ({ removedAt, removedBy, removedReason, ...rest }) => rest;
const holdsNothing = r => Object.keys(r).length === 0;

// What the line (or the order) `before` named and `line` no longer does goes to line.removedCostSheets: the records that left
// the history, in their order, then a current file that no record names. Call it once the line has its new file and history.
export function keepDroppedCostSheets(before, line, user) {
    const held = [...entries(line.costSheets), ...entries(line.removedCostSheets)].map(asRecord);
    const dropped = [];
    for (const r of entries(before.costSheets).map(asRecord)) {
        if (holdsNothing(r) || [...held, ...dropped].some(h => sameRecord(h, r))) continue;
        dropped.push(r);
    }
    const file = before.costSheetFile;
    if (file && file !== line.costSheetFile && ![...held, ...dropped].some(r => r.fileData === file)) {
        dropped.push({ id: newCostSheetId(), fileName: before.costSheetFileName, fileData: file });
    }
    markCostSheetsRemoved(line, dropped, user);
}

// For a save: the list comes only from the stored lines, never from the caller. A stored list goes to one line:
// by id first, then by position when both lists have the same length. What the stored line named and the sent one does not
// is added to it. Changes the sent lines in place.
export function keepRemovedCostSheets(storedLines, sentLines, user) {
    if (!Array.isArray(sentLines)) return;
    const stored = Array.isArray(storedLines) ? storedLines : [];
    const taken = new Set();
    const usedIds = new Set();
    const idText = id => (id === undefined || id === null || id === '' || typeof id === 'object' ? null : String(id)); // 5 and '5' are one id
    const from = sentLines.map(line => {
        const id = idText(line?.id);
        if (id === null || usedIds.has(id)) return -1;
        const idx = stored.findIndex(s => idText(s?.id) === id);
        if (idx === -1) return -1;
        usedIds.add(id);
        taken.add(idx);
        return idx;
    });
    sentLines.forEach((line, idx) => {
        if (line === null || typeof line !== 'object') return;
        delete line.removedCostSheets;
        let source = from[idx];
        if (source === -1 && stored.length === sentLines.length && !taken.has(idx)) source = idx;
        const list = stored[source]?.removedCostSheets;
        if (entries(list).length) line.removedCostSheets = list;
        if (stored[source] && typeof stored[source] === 'object') keepDroppedCostSheets(stored[source], line, user);
    });
}
