// ERP-ODD-HISTORY (t156): the one place that makes a stored order history (order.logs) readable. In JSON (file, cloud copy, replies) the
// stored value stays as it is; an added entry comes after it.
// The names used in the data.
export const NAMES = { records: 'orders', history: 'logs', text: 'message' };

// The stored value behind each list or entry that reads differently from what is stored.
const kept = new WeakMap();

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// A list that stands for a history that is not a list.
function listJSON() {
    const stored = kept.get(this);
    if (this.length === 0) return stored;
    return stored === undefined || stored === null || stored === '' ? this : [stored, ...this];
}

// An entry that stands for a stored value without a text.
function entryJSON() {
    return kept.get(this);
}

// Not enumerable, so callers see no new key and JSON.stringify writes the stored value.
function keep(target, stored) {
    kept.set(target, stored);
    Object.defineProperty(target, 'toJSON', {
        value: Array.isArray(target) ? listJSON : entryJSON,
        enumerable: false,
        writable: true,
        configurable: true,
    });
    return target;
}

function openEntries(list) {
    const key = NAMES.text;
    for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        const object = isObject(entry);
        if (object && Object.hasOwn(entry, key) && typeof entry[key] === 'string') continue;
        list[i] = keep(object ? { ...entry, [key]: '' } : { [key]: '' }, entry);
    }
    return list;
}

const openList = history => openEntries(Array.isArray(history) ? history : keep([], history));

export function openHistory(record) {
    if (!isObject(record)) return record;
    const key = NAMES.history;
    const stored = Object.hasOwn(record, key) ? record[key] : undefined;
    const list = openList(stored);
    if (list !== stored) {
        Object.defineProperty(record, key, { value: list, enumerable: true, writable: true, configurable: true });
    }
    return record;
}

export function openAll(data) {
    if (!isObject(data) || !Object.hasOwn(data, NAMES.records)) return data;
    const records = data[NAMES.records];
    if (Array.isArray(records)) records.forEach(openHistory);
    return data;
}

export function copyHistory(history) {
    if (!Array.isArray(history)) return openList(history);
    const copy = history.slice();
    if (kept.has(history)) keep(copy, kept.get(history));
    return openEntries(copy);
}

// structuredClone leaves toJSON behind: give it back to each clone, with a clone of the stored value.
function keepInClone(source, clone, seen) {
    if (source === null || typeof source !== 'object' || seen.has(source)) return;
    seen.add(source);
    if (kept.has(source)) keep(clone, structuredClone(kept.get(source)));
    for (const key of Object.keys(source)) keepInClone(source[key], clone[key], seen);
}

export function cloneData(data) {
    const clone = structuredClone(data);
    keepInClone(data, clone, new Set());
    return openAll(clone);
}
