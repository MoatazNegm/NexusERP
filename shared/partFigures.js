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
export const idOf = part => (part.id === undefined || part.id === '' ? null : part.id);
export const isEmpty = value => value === null || (typeof value === 'string' && value.trim() === '');
const numberOf = value => (typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN);
export const isPriced = value => numberOf(value) > 0;
// Empty, equal to zero, or not there at all.
export const isNoPrice = value => value === undefined || isEmpty(value) || numberOf(value) === 0;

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

// With keepPriced, a sent part with no price whose id has a priced stored part must also be given an unpriced stored
// part of its own.
export const partFigureRefusal = (storedParts, sentParts, { keepPriced = false } = {}) => {
    try {
        const storedById = new Map();
        for (const part of list(storedParts)) {
            if (!isObject(part)) continue;
            const id = idOf(part);
            if (storedById.has(id)) storedById.get(id).push({ part });
            else storedById.set(id, [{ part }]);
        }
        const matches = []; // for each sent part that needs a stored part: the stored parts it may be
        const owner = new Map(); // stored part -> the sent part it is used for
        const held = []; // the other way round
        for (const part of list(sentParts)) {
            if (!isObject(part)) continue;
            const stored = storedById.get(idOf(part)) || [];
            // keepPriced asks only about ids that have a priced stored part
            const priced = stored.some(s => isPriced(s.part.unitCost));
            if (keepPriced && !priced) continue;
            const bad = [];
            for (const field of FIELDS) {
                if (!hasOwn(part, field)) continue;
                const value = part[field];
                if (value === undefined || isGood(value)) continue;
                if (!isEmpty(value)) bad.push(field);
                else if (!isEmptyAccepted(value, stored.map(s => s.part[field]))) return refusal();
            }
            const unpricedOnly = keepPriced && isNoPrice(part.unitCost) && priced;
            if (bad.length === 0 && !unpricedOnly) continue;
            matches.push(stored.filter(s => bad.every(field => isSame(s.part[field], part[field]))
                && !(unpricedOnly && isPriced(s.part.unitCost))));
            if (!claim(matches.length - 1, matches, owner, held)) return refusal();
        }
        return null;
    } catch {
        return refusal(); // a part that cannot even be read is not accepted
    }
};

export const lostCostRefusal = () => ({
    error: 'Refused: a part that has a cost cannot be left without one. Nothing was changed.',
    errorAr: 'مرفوض: لا يمكن ترك مكوّن له تكلفة دون تكلفة. لم يتغير أي شيء.'
});

// True when, on one line, a new part with no cost takes the place of a priced one. "New": its id is in none of
// storedScope; the priced part is gone: its id is in none of sentScope.
export const replacesPriced = (storedLine, sentLine, storedScope, sentScope, hasNoCost) => {
    const idsOf = parts => new Set(parts.filter(isObject).map(idOf));
    const storedIds = idsOf(storedScope);
    const sentIds = idsOf(sentScope);
    return storedLine.some(part => isObject(part) && isPriced(part.unitCost) && !sentIds.has(idOf(part)))
        && sentLine.some(part => isObject(part) && hasNoCost(part) && !storedIds.has(idOf(part)));
};
