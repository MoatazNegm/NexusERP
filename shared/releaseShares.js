// Takes recorded money off payments for the parts that are leaving. Pure; bad input is skipped, never thrown.

const attempt = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
const list = (x) => attempt(() => (Array.isArray(x) ? Array.from(x) : []), []);
// An id as text, or null when it matches nothing.
const key = (x) => attempt(() => (x === undefined || x === null ? null : String(x) || null), null);
const figure = (x) => {
    const n = typeof x === 'number' || typeof x === 'string' ? Number(x) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
};
// Half up to 2 decimals; toPrecision removes binary noise (1.005 * 100 = 100.49999999999999).
const round2 = (x) => {
    const cents = Number((x * 100).toPrecision(15));
    return Number.isFinite(cents) ? Math.round(cents) / 100 : x;
};

// Per id: the part objects and the order ids found in one list.
function byId(entries) {
    const ids = new Map();
    for (const entry of list(entries)) {
        const part = attempt(() => entry.part, null);
        const id = key(attempt(() => part.id, null));
        if (id === null) continue;
        if (!ids.has(id)) ids.set(id, { parts: new Set(), orders: new Set() });
        ids.get(id).parts.add(part);
        const order = key(attempt(() => entry.orderId, null));
        if (order !== null) ids.get(id).orders.add(order);
    }
    return ids;
}

export function releaseShares(payments, leaving, staying, readingOf) {
    const gone = byId(leaving);
    const stay = byId(staying);
    const readings = new Map();
    const readingFor = (part, paymentId) => {
        if (!readings.has(part)) readings.set(part, attempt(() => readingOf(part), null));
        return attempt(() => figure(readings.get(part).get(paymentId)), 0);
    };

    const out = [];
    for (const payment of list(payments)) {
        const entries = list(attempt(() => payment.allocations, null));
        const ids = entries.map((a) => key(attempt(() => a.componentId, null)));
        const kept = [...entries]; // part-taken entries are replaced by index
        const taken = new Map(); // index -> released entry
        const dropped = new Set();

        for (const [id, { parts, orders }] of gone) {
            const mine = [...ids.keys()].filter((i) => ids[i] === id);
            if (!mine.length) continue;
            const other = stay.get(id);
            if (!other) {
                for (const i of mine) { taken.set(i, entries[i]); dropped.add(i); }
                continue;
            }
            const paymentId = attempt(() => payment.id, undefined);
            let due = round2([...parts].reduce((sum, part) => sum + readingFor(part, paymentId), 0));
            const rank = (i) => {
                const order = key(attempt(() => entries[i].orderId, null));
                if (orders.has(order)) return 0;
                return other.orders.has(order) ? 2 : 1;
            };
            const queue = mine.map((i) => [rank(i), i]).sort((x, y) => x[0] - y[0] || y[1] - x[1]);
            for (const [, i] of queue) {
                if (due <= 0) break;
                attempt(() => {
                    const amount = figure(entries[i].amount);
                    const take = Math.min(amount, due);
                    const given = round2(take);
                    if (given <= 0) return;
                    const left = round2(amount - take);
                    const released = { ...entries[i], amount: given };
                    if (left > 0.004) kept[i] = { ...entries[i], amount: left };
                    else dropped.add(i);
                    taken.set(i, released);
                    due = round2(due - given);
                });
            }
        }

        if (!taken.size) continue;
        out.push({
            payment,
            kept: kept.filter((_, i) => !dropped.has(i)),
            released: [...taken.keys()].sort((x, y) => x - y).map((i) => taken.get(i)),
        });
    }
    return out;
}
