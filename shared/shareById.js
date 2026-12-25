// Gives out the one amount stored per id across the rows that carry it, exactly once.
// See contracts/shareById.md.

const isObject = (v) => v !== null && typeof v === 'object';
const given = (v) => v !== undefined && v !== null && v !== '';

// Rounds to 2 decimals. "+ 0" turns -0 into 0; huge amounts, where x * 100 overflows, are left as they are.
const round2 = (x) => {
    const r = Math.round(x * 100) / 100;
    return Number.isFinite(r) ? r + 0 : x;
};

// The id as text, or null when there is none that can be used.
const idOf = (item) => {
    if (!isObject(item) || item.id === undefined || item.id === null) return null;
    try {
        return String(item.id);
    } catch {
        return null;
    }
};

const matches = (row, entry) => {
    const shared = ['group', 'owner'].filter((k) => given(row[k]) && given(entry[k]));
    return shared.length > 0 && shared.every((k) => row[k] === entry[k]);
};

export function shareById(rows, totals, named = []) {
    if (!Array.isArray(rows)) return [];
    const list = Array.from(rows);
    const result = list.map(() => 0);

    const positionsById = new Map();
    list.forEach((row, i) => {
        const id = idOf(row);
        if (id === null) return;
        if (!positionsById.has(id)) positionsById.set(id, []);
        positionsById.get(id).push(i);
    });

    for (const [id, positions] of positionsById) {
        if (!isObject(totals) || !Object.hasOwn(totals, id) || !Number.isFinite(totals[id])) continue;
        let left = round2(totals[id]);
        if (positions.length === 1) {
            result[positions[0]] = left;
            continue;
        }

        const room = new Map(positions.map((i) => {
            const { cap } = list[i];
            return [i, Number.isFinite(cap) && cap > 0 ? round2(cap) : 0];
        }));
        // Gives row i at most `wanted`, within its cap and what is left; returns what it got.
        const give = (i, wanted) => {
            const take = Math.min(wanted, room.get(i), left);
            if (!(take > 0)) return 0;
            result[i] = round2(result[i] + take);
            room.set(i, round2(room.get(i) - take));
            left = round2(left - take);
            return take;
        };

        for (const entry of Array.isArray(named) ? named : []) {
            if (idOf(entry) !== id || !Number.isFinite(entry.amount) || entry.amount <= 0) continue;
            let wanted = round2(entry.amount);
            for (const i of positions) {
                if (matches(list[i], entry)) wanted = round2(wanted - give(i, wanted));
            }
        }
        for (const i of positions) give(i, left);

        const last = positions[positions.length - 1];
        result[last] = round2(result[last] + left);
    }
    return result;
}
