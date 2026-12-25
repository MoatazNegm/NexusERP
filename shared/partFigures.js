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

const isEmptyAccepted = (value, storedValues) =>
    storedValues.length === 0
    || storedValues.some(stored => isSame(stored, value) || holdsNoFigure(stored));

// Gives sent part `i` a stored part of its own, moving earlier ones to their other matches where needed,
// so that the answer does not depend on the order of the sent parts. A loop, not recursion: the chain of moves
// can be as long as the number of parts with one id.
const claim = (i, matches, owner, held) => {
    const free = matches[i].find(stored => !owner.has(stored)); // the usual case, without a search
    if (free !== undefined) { owner.set(free, i); held[i] = free; return true; }
    const reachedBy = new Map(); // stored part -> the sent part that reached it in this search
    const queue = [i];
    for (const sent of queue) { // also visits what is pushed while it runs
        for (const stored of matches[sent]) {
            if (reachedBy.has(stored)) continue;
            reachedBy.set(stored, sent);
            if (owner.has(stored)) { queue.push(owner.get(stored)); continue; }
            // a free one: each stored part on the way back goes to the sent part that reached it
            for (let next = stored; next !== undefined;) {
                const taker = reachedBy.get(next);
                const previous = held[taker];
                owner.set(next, taker);
                held[taker] = next;
                next = previous;
            }
            return true;
        }
    }
    return false;
};

export const partFigureRefusal = (storedParts, sentParts) => {
    try {
        const storedById = new Map();
        for (const part of list(storedParts)) {
            if (!isObject(part)) continue;
            const id = idOf(part);
            if (storedById.has(id)) storedById.get(id).push({ part });
            else storedById.set(id, [{ part }]);
        }
        const matches = []; // for each sent part with a bad figure: the stored parts it may be
        const owner = new Map(); // stored part -> the sent part it is used for
        const held = []; // the other way round
        for (const part of list(sentParts)) {
            if (!isObject(part)) continue;
            const stored = storedById.get(idOf(part)) || [];
            const bad = [];
            for (const field of FIELDS) {
                if (!hasOwn(part, field)) continue;
                const value = part[field];
                if (value === undefined || isGood(value)) continue;
                if (!isEmpty(value)) bad.push(field);
                else if (!isEmptyAccepted(value, stored.map(s => s.part[field]))) return refusal();
            }
            if (bad.length === 0) continue;
            matches.push(stored.filter(s => bad.every(field => isSame(s.part[field], part[field]))));
            if (!claim(matches.length - 1, matches, owner, held)) return refusal();
        }
        return null;
    } catch {
        return refusal(); // a part that cannot even be read is not accepted
    }
};
