// For leftCostSheets.js (t256): "has a value", and "equal" as strings that can be looked up in a set. Missing, null, empty text, 0, an empty
// list and an empty object are all no value, and equal to each other.
export const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export const objects = v => Array.isArray(v) ? v.filter(isObject) : [];

export const hasValue = v => {
    if (v === undefined || v === null || v === '' || v === 0) return false;
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === 'object') return Object.keys(v).some(k => v[k] !== undefined);
    return true;
};

const canon = v => {
    if (v === undefined || v === null) return 'null';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v !== 'object') return String(v);
    if (Array.isArray(v)) return `[${v.map(canon).join()}]`;
    return `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join()}}`;
};

// Two values are equal exactly when these strings are.
export const valueKey = v => hasValue(v) ? canon(v) : '';
export const valuesKey = (object, names) => JSON.stringify(names.map(n => valueKey(object[n])));
// Every field of an entry except the named ones.
export const entryKey = (entry, skip) => JSON.stringify(Object.keys(entry)
    .filter(k => !skip.has(k) && hasValue(entry[k])).sort().map(k => [k, canon(entry[k])]));

// Which line of `after` each line of `before` became (its index, or -1). idOf gives the id to pair by, null for none. Lines that share an id
// are told apart by what they hold, so that the line that was deleted is the one without a partner; what is alike pairs in order.
const LIKE = [
    r => JSON.stringify([valuesKey(r, ['description', 'costSheetFile', 'costSheetText', 'costSheetEditableCells', 'costSheetCellColors', 'costSheets', 'removedCostSheets']),
        objects(r.components).map(p => valuesKey(p, ['id', 'costSheetFile', 'costSheets']))]),
    ...['costSheetFile', 'costSheets', 'costSheetText', 'costSheetEditableCells'].map(name => r => valueKey(r[name])),
    r => valueKey(Array.isArray(r.removedCostSheets) ? r.removedCostSheets[0] : r.removedCostSheets), // the oldest: later ones are added behind it
    r => valueKey(r.description),
    () => 'any',
];
export function partnersById(before, after, idOf) {
    const partner = before.map(() => -1), groups = new Map();
    const group = id => groups.get(id) || groups.set(id, { was: [], now: [] }).get(id);
    before.forEach((r, i) => { const id = idOf(r); if (id !== null) group(id).was.push(i); });
    after.forEach((r, i) => { const id = idOf(r); if (groups.has(id)) groups.get(id).now.push(i); });
    for (let { was, now } of groups.values()) {
        for (const like of was.length + now.length > 2 ? LIKE : LIKE.slice(-1)) {
            if (!was.length || !now.length) break;
            const free = new Map(), taken = new Set();
            for (const i of now) { const k = like(after[i]); if (k) free.has(k) ? free.get(k).push(i) : free.set(k, [i]); }
            free.forEach(list => list.reverse()); // the first one is taken first
            was = was.filter(i => {
                const found = free.get(like(before[i]))?.pop();
                if (found === undefined) return true;
                partner[i] = found;
                taken.add(found);
                return false;
            });
            now = now.filter(i => !taken.has(i));
        }
    }
    return partner;
}
