// t197 (money): parts in transit that are stored without an id (older data). Each gets one for as long as an action needs it to be found again.
import crypto from 'node:crypto';
import { isObj } from './deadStockBase.js';
import { isTakenFromStockEntry } from './allocHeld.js';

// The same rules as in server.js (compIsObj, isPartObject, compHasId, partListOf, isInTransitEntry).
const compIsObj = isObj, isPartObject = isObj;
const compHasId = (c) => isObj(c) && c.id !== undefined && c.id !== null && c.id !== '';
const partListOf = (item) => (Array.isArray(item.components) ? item.components : []);
const isInTransitEntry = (c, orders) => isObj(c) && Boolean(c.allocatedFromStockOrderId) && !isTakenFromStockEntry(c, orders)
    && (c.source === 'PROCUREMENT' || (c.source === 'CONSUMED' && Boolean(c.poNumber)));

// The ids this code gave to parts and left on a record. Only this code writes it.
export const GIVEN_IDS_F = 'givenPartIds';
const made = new WeakMap();
const idFor = (part) => {
    if (!made.has(part)) made.set(part, `part-${crypto.randomUUID()}`);
    return made.get(part);
};
// t227: the stored part a leaving part stands for: itself, or the one without an id that it is a copy of (leavingParts).
export const storedPartOf = (order, part) => onLines(order.items).map(x => x.part).find(p => p === part || (!compHasId(p) && made.has(p) && made.get(p) === part.id));
const lines = (items) => (Array.isArray(items) ? items : []);
const onLines = (items) => lines(items).flatMap((it, line) => (compIsObj(it) ? partListOf(it) : [])
    .map((part, place) => ({ part, line: it.id ?? line, place })).filter(x => isPartObject(x.part)));
const allParts = (order) => onLines(order.items).map(x => x.part).concat(lines(order.keptSupplierPos).filter(isPartObject));
const nameless = (order, orders) => allParts(order).filter(c => !compHasId(c) && isInTransitEntry(c, orders));

// Gives the ids on the record itself, where they stay, and at the same places of `stored`, the copy of it made before this action.
export function givePartIds(order, orders, stored) {
    const parts = nameless(order, orders);
    if (!parts.length) return;
    const now = allParts(order), was = stored ? allParts(stored) : [];
    parts.forEach(c => {
        c.id = idFor(c);
        const old = was[now.indexOf(c)];
        if (old && old !== c && !compHasId(old)) old.id = c.id;
    });
    order[GIVEN_IDS_F] = (Array.isArray(order[GIVEN_IDS_F]) ? order[GIVEN_IDS_F] : []).concat(parts.map(c => c.id));
    if (stored) stored[GIVEN_IDS_F] = [...order[GIVEN_IDS_F]];
}

const same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
const all = (a, b, fields) => fields.every(f => same(a[f], b[f]));
const SOURCE = ['allocatedFromStockOrderId', 'allocatedFromStockCompId'];

// How alike a stored and a sent part are, or 0 when the sent one cannot stand for the stored one.
function likeness(s, t, orders) {
    const a = s.part, b = t.part;
    const sameId = compHasId(a) && compHasId(b) && String(a.id) === String(b.id);
    // bought units stay bought units: they are in transit, or at least of the same kind (a part that lost its PO number)
    if (!sameId && !all(a, b, [...SOURCE, 'poNumber', 'description'])
        && !(all(a, b, SOURCE) && (same(a.source, b.source) || isInTransitEntry(b, orders)))) return 0;
    const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(f => f !== 'id' && f !== 'description' && f !== 'poNumber');
    return (sameId ? 1e7 : 0) + (all(a, b, ['description', 'poNumber']) ? 1e5 : 0)
        + 1000 * ['description', 'poNumber'].filter(f => same(a[f], b[f])).length
        + 100 * Math.max(0, 100 - fields.filter(f => !same(a[f], b[f])).length)
        + (!compHasId(a) && !compHasId(b) ? 50 : 0) + (same(s.line, t.line) ? 10 : 0) + (s.place === t.place ? 1 : 0) + 1;
}

// The assignment with the most pairs and, among those, the most alike ones: [row, column] pairs of a weight table (0: no pair).
function bestPairs(weight) {
    const rows = weight.length, cols = rows ? weight[0].length : 0, n = Math.max(rows, cols);
    const cost = (i, j) => (i < rows && j < cols && weight[i][j] > 0 ? -(1e10 + weight[i][j]) : 0);
    const u = Array(n + 1).fill(0), v = Array(n + 1).fill(0), owner = Array(n + 1).fill(0), way = Array(n + 1).fill(0);
    for (let i = 1; i <= n; i++) {
        owner[0] = i;
        let j0 = 0;
        const min = Array(n + 1).fill(Infinity), used = Array(n + 1).fill(false);
        do {
            used[j0] = true;
            let delta = Infinity, j1 = 0;
            for (let j = 1; j <= n; j++) {
                if (used[j]) continue;
                const d = cost(owner[j0] - 1, j - 1) - u[owner[j0]] - v[j];
                if (d < min[j]) { min[j] = d; way[j] = j0; }
                if (min[j] < delta) { delta = min[j]; j1 = j; }
            }
            for (let j = 0; j <= n; j++) {
                if (used[j]) { u[owner[j]] += delta; v[j] -= delta; } else min[j] -= delta;
            }
            j0 = j1;
        } while (owner[j0]);
        do { owner[j0] = owner[way[j0]]; j0 = way[j0]; } while (j0);
    }
    return owner.slice(1).map((i, j) => [i - 1, j]).filter(([i, j]) => i >= 0 && i < rows && j < cols && weight[i][j] > 0);
}

// Which sent part stands for which stored part that has no id of its own: a Map of stored part to sent part.
export function standIns(order, nextItems, orders) {
    const given = new Set(Array.isArray(order[GIVEN_IDS_F]) ? order[GIVEN_IDS_F] : []);
    const stored = onLines(order.items);
    const loose = stored.filter(({ part }) => part.allocatedFromStockOrderId && (!compHasId(part) || given.has(part.id)));
    const taken = new Set(stored.filter(({ part }) => compHasId(part) && !given.has(part.id)).map(({ part }) => String(part.id)));
    const sent = onLines(nextItems).filter(({ part }) => !(compHasId(part) && taken.has(String(part.id))));
    const weight = loose.map(s => sent.map(t => likeness(s, t, orders)));
    return new Map(bestPairs(weight).map(([i, j]) => [loose[i].part, sent[j].part]));
}

// Copies of a stored record and of the lines sent for it in which every part in transit has an id, the same one on both
// sides for a part that stays. Nothing that was passed in changes: this is for asking whether something is allowed.
export function withPartIds(order, nextItems, orders) {
    if (!compIsObj(order)) return { order, nextItems, orders };
    const ids = new Map(nameless(order, orders).map(c => [c, idFor(c)]));
    const sentIds = new Map();
    standIns(order, nextItems, orders).forEach((t, s) => {
        const id = compHasId(s) ? s.id : ids.get(s);
        if (id !== undefined) sentIds.set(t, id);
    });
    if (!ids.size && !sentIds.size) return { order, nextItems, orders };
    const named = (c, map) => (map.has(c) ? { ...c, id: map.get(c) } : c);
    const copy = (items, map) => (Array.isArray(items) ? items.map(it => (compIsObj(it) && Array.isArray(it.components) ? { ...it, components: it.components.map(c => named(c, map)) } : it)) : items);
    const view = { ...order, items: copy(order.items, ids) };
    if (Array.isArray(order.keptSupplierPos)) view.keptSupplierPos = order.keptSupplierPos.map(c => named(c, ids));
    return { order: view, nextItems: copy(nextItems, sentIds), orders: (orders || []).map(o => (o === order ? view : o)) };
}

// What leaves in a write: the stored parts in transit that are not on the new record, each with an id. A sent part that
// stands for a stored one with a given id takes that id.
export function leavingParts(oldOrder, newOrder, orders) {
    const stays = standIns(oldOrder, newOrder.items, orders);
    stays.forEach((t, s) => { if (compHasId(s)) t.id = s.id; });
    const still = new Set(allParts(newOrder).filter(compHasId).map(c => String(c.id)));
    return onLines(oldOrder.items).map(x => x.part)
        .filter(c => isInTransitEntry(c, orders) && !(compHasId(c) ? still.has(String(c.id)) : stays.has(c)))
        .map(c => (compHasId(c) ? c : { ...c, id: idFor(c) }));
}
