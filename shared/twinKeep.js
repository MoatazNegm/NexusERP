// Figures are kept per part object, never per id: two parts may share one.
const list = (value) => (Array.isArray(value) ? value : []);

export const capturedByPart = (lines, count) => {
    const captured = new Map();
    for (const line of list(lines)) {
        for (const part of list(line?.components)) {
            if (part !== null && part !== undefined && !captured.has(part)) captured.set(part, count(part));
        }
    }
    return (part) => captured.get(part) || 0;
};

export const isAsked = (part, asked) => {
    if (!asked) return true;
    return typeof asked === 'object' ? part === asked : part.id === asked;
};

export const pursesOfId = (parts, id, keyOf) => {
    const keys = list(parts)
        .filter((part) => part !== null && part !== undefined && String(part.id) === String(id))
        .map((part) => keyOf(part))
        .filter(Boolean);
    return [...new Set(keys)];
};

export const keptTargetsFor = (byPurse, keys, accepts) => list(keys)
    .flatMap((key) => (byPurse && Object.hasOwn(byPurse, key) ? list(byPurse[key]) : []))
    .filter((target) => accepts(target));
