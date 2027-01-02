// Cost sheets taken off an order line stay stored in line.removedCostSheets (oldest first), each marked with removedAt and removedBy.
// The list is server owned and no figure, list or total reads it. Every step that takes a cost sheet out of use marks it here.

export const newCostSheetId = () => `cs_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;

// Older data may hold something else than a list: that counts as its one entry.
const entries = v => (Array.isArray(v) ? v : [v]).filter(r => r !== undefined && r !== null && r !== '');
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

// For a save: the list comes only from the stored lines, never from the caller. A stored list goes to one line:
// by id first, then by position when both lists have the same length. Changes the sent lines in place.
export function keepRemovedCostSheets(storedLines, sentLines) {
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
        if (list?.length) line.removedCostSheets = list;
    });
}
