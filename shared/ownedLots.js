// The two server-owned fields of order lines and their parts. Pure functions, no imports.
const FIELDS = ['takenSupplierLots', 'supplierLots'];

const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const records = list => (Array.isArray(list) ? list.filter(isRecord) : []);
const hasId = r => r.id !== undefined && r.id !== null && r.id !== '';
const text = v => (v === undefined || v === null || v === '' ? '' : String(v));
// an object sent where a plain value belongs matches nothing (String() of it could throw)
const isObject = v => v !== null && typeof v === 'object';
const idKey = r => (hasId(r) && !isObject(r.id) ? String(r.id) : null);

// Content steps for parts without an id, strongest first. `filled`: at least one of the compared fields has a value.
const STEPS = [
    { fields: ['inventoryItemId', 'componentNumber', 'supplierPartNumber', 'description', 'supplierId', 'quantity'], filled: false },
    { fields: ['inventoryItemId', 'componentNumber', 'description'], filled: true },
    { fields: ['inventoryItemId', 'componentNumber'], filled: true },
    { fields: ['inventoryItemId'], filled: true }
];

export function dropClientLots(record) {
    if (!isRecord(record)) return;
    FIELDS.forEach(f => { delete record[f]; });
}

function restore(target, stored) {
    FIELDS.forEach(f => { if (stored[f] !== undefined) target[f] = structuredClone(stored[f]); });
}

// id -> records holding it, in list order
function byId(list) {
    const map = new Map();
    list.forEach(r => {
        const key = idKey(r);
        if (key === null) return;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(r);
    });
    return map;
}

function groupByContent(parts, step) {
    const map = new Map();
    parts.forEach(p => {
        if (step.fields.some(f => isObject(p[f]))) return;
        const values = step.fields.map(f => text(p[f]));
        if (step.filled && values.every(v => v === '')) return;
        const key = JSON.stringify(values);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(p);
    });
    return map;
}

function restoreIdless(storedParts, sentParts) {
    let stored = storedParts.filter(p => !hasId(p));
    let sent = sentParts.filter(p => !hasId(p));
    for (const step of STEPS) {
        const storedGroups = groupByContent(stored, step);
        const taken = new Set();
        for (const [key, group] of groupByContent(sent, step)) {
            const found = storedGroups.get(key);
            if (group.length !== 1 || !found || found.length !== 1) continue;
            restore(group[0], found[0]);
            taken.add(group[0]).add(found[0]);
        }
        stored = stored.filter(p => !taken.has(p));
        sent = sent.filter(p => !taken.has(p));
    }
}

export function keepStoredLots(oldLines, newLines) {
    const oldList = records(oldLines);
    const oldLineIds = byId(oldList);
    const pairs = records(newLines).map(line => {
        dropClientLots(line);
        // a stored line gives its value once, also when older data holds one line id twice
        const stored = oldLineIds.get(idKey(line))?.shift();
        if (stored) restore(line, stored);
        const parts = records(line.components);
        parts.forEach(dropClientLots);
        return { stored: records(stored?.components), parts };
    });

    const allParts = byId(oldList.flatMap(line => records(line.components)));
    const used = new Set();
    const give = (part, stored) => { restore(part, stored); used.add(stored); };

    // every line takes its own parts first, so a copied id on another line cannot take them away
    const elsewhere = [];
    pairs.forEach(({ stored, parts }) => {
        const own = byId(stored);
        parts.filter(hasId).forEach(part => {
            const mine = own.get(idKey(part));
            if (!mine) { elsewhere.push(part); return; }
            const free = mine.find(p => !used.has(p));
            if (free) give(part, free);
        });
        restoreIdless(stored, parts);
    });
    elsewhere.forEach(part => {
        const found = allParts.get(idKey(part));
        if (found && found.length === 1 && !used.has(found[0])) give(part, found[0]);
    });
}
