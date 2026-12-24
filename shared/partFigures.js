// Refuses a part whose quantity or unit cost is negative or not a readable number.
const FIELDS = ['quantity', 'unitCost'];
const MAX = 1e12;
const PLAIN_DECIMAL = /^\s*\+?(\d+(\.\d*)?|\.\d+)\s*$/;

const refusal = () => ({
    error: 'Refused: the quantity and unit cost of a part must be numbers, 0 or more. Nothing was changed.',
    errorAr: 'مرفوض: يجب أن تكون كمية المكوّن وتكلفة الوحدة أرقامًا، صفرًا أو أكثر. لم يتغير أي شيء.'
});

const list = value => (Array.isArray(value) ? value : []);
const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
// Missing, null and empty ids all mean "no id".
const idOf = part => (part.id === undefined || part.id === '' ? null : part.id);
const isEmpty = value => value === null || (typeof value === 'string' && value.trim() === '');

// Some values (a loop, a BigInt, a Symbol) cannot be turned into text or a number.
const attempt = fn => { try { return fn(); } catch { return undefined; } };

const isSame = (stored, sent) => {
    if (Object.is(stored, sent)) return true;
    const text = attempt(() => JSON.stringify(sent));
    return text !== undefined && text === attempt(() => JSON.stringify(stored));
};

const isGood = value => {
    if (typeof value === 'number') return value >= 0 && value <= MAX;
    return typeof value === 'string' && PLAIN_DECIMAL.test(value) && Number(value) <= MAX;
};

const holdsNoFigure = value => value === undefined || isEmpty(value) || attempt(() => Number(value)) === 0;

const isAccepted = (value, storedValues) =>
    isGood(value)
    || storedValues.some(stored => isSame(stored, value))
    || (isEmpty(value) && (storedValues.length === 0 || storedValues.some(holdsNoFigure)));

export const partFigureRefusal = (storedParts, sentParts) => {
    try {
        const storedById = new Map();
        for (const part of list(storedParts)) {
            if (!isObject(part)) continue;
            const id = idOf(part);
            if (storedById.has(id)) storedById.get(id).push(part);
            else storedById.set(id, [part]);
        }
        for (const part of list(sentParts)) {
            if (!isObject(part)) continue;
            const stored = storedById.get(idOf(part)) || [];
            for (const field of FIELDS) {
                if (!hasOwn(part, field)) continue;
                const value = part[field];
                if (value !== undefined && !isAccepted(value, stored.map(p => p[field]))) return refusal();
            }
        }
        return null;
    } catch {
        return refusal(); // a part that cannot even be read is not accepted
    }
};
