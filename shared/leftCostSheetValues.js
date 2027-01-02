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
