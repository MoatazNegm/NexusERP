// t199: which judged stored rows have no sent row of their own with at least their figures (asked by shared/unmarkedParts.js, per group of parts).
// The judged rows of `stored` that `sent` no longer carries with at least their figures. Rows that are not judged take their sent row first; then as many judged rows as possible get one, all together and per supplier.

const ROUNDS = [
    ['supplier', 'status', 'name', 'quantity', 'unitCost', 'taxPercent'],
    ['status', 'supplier', 'name'],
    ['status', 'supplier'],
];

const covers = (now, was) => now.quantity >= was.quantity && now.unitCost >= was.unitCost && now.taxPercent >= was.taxPercent;

// Step 1: the rows of `sent` still free after the rows that are not judged have taken theirs.
function freeRows(others, sent) {
    const taken = sent.map(() => false);
    let waiting = others;
    for (const fields of ROUNDS) {
        waiting = waiting.filter((was) => {
            const at = sent.findIndex((now, k) => !taken[k] && fields.every((f) => now[f] === was[f]));
            if (at >= 0) taken[at] = true;
            return at < 0;
        });
    }
    return sent.filter((_, k) => !taken[k]);
}

// As many rows of `judged` as possible get a covering row of `free` of their own (Hopcroft-Karp).
// Returns the positions in `judged` of the rows left without one.
function leftOut(judged, free) {
    const fits = judged.map((was) => {
        const list = [];
        free.forEach((now, v) => { if (covers(now, was)) list.push(v); });
        return list;
    });
    const given = judged.map(() => -1); // row of `free` held by each judged row
    const owner = free.map(() => -1);   // judged row holding each row of `free`
    const level = judged.map(() => -1);
    const extend = (u) => {
        for (const v of fits[u]) {
            const w = owner[v];
            if (w < 0 || (level[w] === level[u] + 1 && extend(w))) {
                given[u] = v;
                owner[v] = u;
                return true;
            }
        }
        level[u] = -1; // dead end for the rest of this pass
        return false;
    };
    for (;;) {
        const queue = [];
        given.forEach((v, u) => {
            level[u] = v < 0 ? 0 : -1;
            if (v < 0) queue.push(u);
        });
        let reachable = false;
        for (let head = 0; head < queue.length; head++) {
            const u = queue[head];
            for (const v of fits[u]) {
                const w = owner[v];
                if (w < 0) reachable = true;
                else if (level[w] < 0) {
                    level[w] = level[u] + 1;
                    queue.push(w);
                }
            }
        }
        if (!reachable) break;
        for (let u = 0; u < judged.length; u++) if (given[u] < 0) extend(u);
    }
    return [...judged.keys()].filter((u) => given[u] < 0);
}

export function leftWithout(stored, sent) {
    const judged = stored.filter((row) => row.judged);
    const free = freeRows(stored.filter((row) => !row.judged), sent);
    const out = judged.map(() => false);

    // All together.
    for (const u of leftOut(judged, free)) out[u] = true;

    // Per supplier.
    const bySupplier = new Map();
    judged.forEach((row, u) => {
        if (!bySupplier.has(row.supplier)) bySupplier.set(row.supplier, []);
        bySupplier.get(row.supplier).push(u);
    });
    for (const [supplier, positions] of bySupplier) {
        const own = free.filter((row) => row.supplier === supplier);
        const left = leftOut(positions.map((u) => judged[u]), own);
        if (positions.length - left.length < Math.min(positions.length, own.length)) {
            for (const i of left) out[positions[i]] = true;
        }
    }

    return judged.filter((_, u) => out[u]);
}
