import { isObj, isOnTheWayPart } from './deadStockBase.js';

// Refuses a write that would lower (or turn into something else) a part whose units can no longer go back to the record
// they were taken from: the amount owed to the supplier would silently disappear. Refuses also one that would raise it: the
// purchase holds no more units than the part has, and those taken off it earlier. Removing a part is refused by removedPartRefusal below only.

const NOT_OWED = new Set(['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED']);

// Request values may be anything, also objects that cannot be turned into a text or a number.
const attempt = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
const isMissing = (v) => v === undefined || v === null || v === '';
// An id as text; all missing values are the same (null), a value that has no text gets a key of its own.
const UNREADABLE = 'unreadable';
const idText = (v) => (isMissing(v) ? null : attempt(() => 't' + String(v), UNREADABLE));

const partsOf = (lines) => (Array.isArray(lines) ? lines : [])
    .flatMap((line) => (isObj(line) && Array.isArray(line.components) ? line.components.filter(isObj) : []));

const isOwedPart = (part) => attempt(() => isOnTheWayPart(part), false) &&
    !NOT_OWED.has(attempt(() => String(part.status || '').toUpperCase(), ''));

// A number or a non-blank numeric text, else null.
const readQty = (v) => {
    const n = typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN;
    return Number.isNaN(n) ? null : n;
};

const describe = (part) => {
    const qty = readQty(part.quantity);
    return {
        part, qty,
        // a quantity that is no number: only good for a stored part that already holds the very same value
        oddQty: qty === null ? attempt(() => JSON.stringify(part.quantity), undefined) : undefined,
        id: idText(part.id),
        source: idText(part.allocatedFromStockOrderId),
        pair: JSON.stringify([idText(part.allocatedFromStockOrderId), idText(part.allocatedFromStockCompId)]),
        owed: isOwedPart(part),
    };
};

// `seenIds`: the ids of the stored parts before this one.
const describeStored = (part, sourceOf, seenIds) => {
    const quantity = attempt(() => Number(part.quantity), NaN);
    const s = describe(part);
    s.isProtected = s.owed && quantity > 0 && attempt(() => sourceOf(part), undefined) !== 'live';
    // Units taken off are added to poReleasedQty afterwards, which keeps the amount. That happens by id, on the first
    // stored part carrying it only: a part with no usable id, or a later one of the same id, gets no such allowance.
    const findable = s.id !== null && s.id !== UNREADABLE && !seenIds.has(s.id);
    seenIds.add(s.id);
    s.lowest = findable && Object.hasOwn(part, 'poReleasedQty') ? 0 : quantity;
    const released = attempt(() => readQty(part.poReleasedQty), null);
    // the sum of two decimals can be a hair off
    s.highest = Number.isFinite(released) && released > 0 ? (quantity + released) * (1 + 1e-11) : quantity;
    if (s.qty === null) s.highest = Infinity; // a stored quantity that is no number says nothing about the units
    return s;
};

// May the new part `n` stand for the stored part `s`?
const keeps = (s, n) => !s.isProtected || (n.owed && n.source === s.source &&
    (n.qty !== null ? n.qty >= s.lowest && n.qty <= s.highest : n.oddQty !== undefined && n.oddQty === s.oddQty));

const groupBy = (list, keyOf) => {
    const groups = new Map();
    for (const x of list) {
        const key = keyOf(x);
        if (groups.has(key)) groups.get(key).push(x); else groups.set(key, [x]);
    }
    return groups;
};

// Can every one of `required` get a partner of its own? (bipartite matching, one augmenting path each)
const allPaired = (required, partnersOf) => {
    const ownerOf = new Map();
    const partnerOf = new Map();
    const pairUp = (start) => {
        const reachedFrom = new Map();
        const queue = [start];
        for (const x of queue) {
            for (const y of partnersOf(x)) {
                if (reachedFrom.has(y)) continue;
                reachedFrom.set(y, x);
                if (ownerOf.has(y)) { queue.push(ownerOf.get(y)); continue; }
                for (let free = y; ;) {
                    const owner = reachedFrom.get(free);
                    const before = partnerOf.get(owner);
                    ownerOf.set(free, owner);
                    partnerOf.set(owner, free);
                    if (owner === start) return true;
                    free = before;
                }
            }
        }
        return false;
    };
    return required.every(pairUp);
};

// Groups: { stored, next, byId }, the stored parts and the new parts they may be paired with. A new part can be in two
// groups: its id group (when that has more new than stored parts) and the group of its pair, for parts without an id.
// Pairing as many as possible means: all stored parts of a group are paired, or all new parts still free for it are.
// A pairing that covers a set of stored parts and one that covers a set of new parts can always be joined into one that
// covers both sets, so the two sides are checked apart. Which side of a pair group is covered is tried out.
const MAX_TRIES = 5000;
const canPair = (groups) => {
    const nextFor = new Map();
    const storedFor = new Map();
    for (const { stored, next } of groups) {
        for (const n of next) if (!storedFor.has(n)) storedFor.set(n, []);
        for (const s of stored) {
            const fits = next.filter((n) => keeps(s, n));
            nextFor.set(s, fits);
            for (const n of fits) storedFor.get(n).push(s);
        }
    }
    const storedCovered = (list) => allPaired(list, (s) => nextFor.get(s));
    const nextCovered = (list) => list.length <= nextFor.size && allPaired(list, (n) => storedFor.get(n));

    let tries = 0;
    const solve = (at, storedList, nextList) => {
        if (at === groups.length) return true;
        if (++tries > MAX_TRIES) return false; // only a request full of doubled ids gets here: refuse, the money stays
        const { stored, next, byId } = groups[at];
        if (!byId || stored.length <= next.length) {
            const list = [...storedList, ...stored];
            if (storedCovered(list) && solve(at + 1, list, nextList)) return true;
        }
        if (!byId || stored.length > next.length) {
            const list = [...new Set([...nextList, ...next])];
            if (nextCovered(list) && solve(at + 1, storedList, list)) return true;
        }
        return false;
    };
    return solve(0, [], []);
};

// Groups that share new parts have to be judged together.
const linkedGroups = (idGroups, pairGroups) => {
    const pairGroupOf = new Map();
    for (const g of pairGroups) for (const n of g.next) pairGroupOf.set(n, g);
    const links = new Map([...idGroups, ...pairGroups].map((g) => [g, new Set()]));
    for (const g of idGroups) {
        for (const n of g.next) {
            const other = pairGroupOf.get(n);
            if (other) { links.get(g).add(other); links.get(other).add(g); }
        }
    }
    const seen = new Set();
    const sets = [];
    for (const g of links.keys()) {
        if (seen.has(g)) continue;
        seen.add(g);
        const set = [g];
        for (const x of set) for (const y of links.get(x)) if (!seen.has(y)) { seen.add(y); set.push(y); }
        sets.push(set.sort((a, b) => Number(b.byId) - Number(a.byId)));
    }
    return sets;
};

// The part to name in the refusal: best one that fits no new part at all, else none of its own description.
const partToName = (groups) => {
    const all = groups.flatMap(({ stored, next }) => (next.length ? stored.filter((s) => s.isProtected).map((s) => ({ s, next })) : []));
    const fitsNone = ({ s, next }) => !next.some((n) => keeps(s, n));
    const fitsNoNamesake = ({ s, next }) => {
        const namesakes = next.filter((n) => n.part.description === s.part.description);
        return namesakes.length > 0 && !namesakes.some((n) => keeps(s, n));
    };
    return (all.find(fitsNone) || all.find(fitsNoNamesake) || all[0]).s.part;
};

const firstName = (...values) => {
    const found = values.find((v) => (typeof v === 'string' && v.trim() !== '') || typeof v === 'number');
    return found === undefined ? '-' : String(found);
};

const refusal = (order, part) => {
    const record = firstName(order.internalOrderNumber, order.customerReferenceNumber, order.id);
    const name = firstName(part.description, part.id);
    return {
        error: `Record ${record}, part "${name}": the source record this part was taken from can no longer take units back or give more, ` +
            'so lowering, raising or changing the part would make what the supplier is owed wrong. For more units, add a new part. ' +
            'For fewer units, use Remove on the part instead ' +
            '(delivered units stay owed; money paid for units never delivered goes to the supplier\'s account), ' +
            'or cancel this whole record. Nothing was changed.',
        errorAr: `السجل ${record}، البند "${name}": السجل المصدر الذي أُخذ منه هذا البند لم يعد يمكنه استرجاع الوحدات أو إعطاء المزيد منها، ` +
            'لذلك فإن تقليل كمية البند أو زيادتها أو تغييره سيجعل المبلغ المستحق للمورد غير صحيح. لإضافة وحدات أخرى، أضف بنداً جديداً. ' +
            'ولتقليل الوحدات، استخدم "حذف" على البند بدلاً من ذلك ' +
            '(تبقى الوحدات المستلمة مستحقة، وتُضاف المبالغ المدفوعة عن وحدات لم تُستلم إلى حساب المورد)، ' +
            'أو ألغِ هذا السجل بالكامل. لم يتم تغيير أي شيء.',
    };
};

export const sourceGoneRefusal = (order, nextItems, sourceOf) => {
    if (!isObj(order) || order.status === 'REJECTED') return null;
    const seenIds = new Set();
    const stored = partsOf(order.items).map((part) => describeStored(part, sourceOf, seenIds));
    if (!stored.some((s) => s.isProtected)) return null;
    const next = partsOf(nextItems).map(describe);

    const nextById = groupBy(next.filter((n) => n.id !== null), (n) => n.id);
    const idGroups = [...groupBy(stored.filter((s) => s.id !== null), (s) => s.id)]
        .map(([id, list]) => ({ byId: true, stored: list, next: nextById.get(id) || [] }));
    // new parts that are certainly used for a part with an id are not free for a part without one
    const used = new Set(idGroups.filter((g) => g.next.length <= g.stored.length).flatMap((g) => g.next));
    const nextByPair = groupBy(next.filter((n) => !used.has(n)), (n) => n.pair);
    const pairGroups = [...groupBy(stored.filter((s) => s.id === null), (s) => s.pair)]
        .map(([pair, list]) => ({ byId: false, stored: list, next: nextByPair.get(pair) || [] }))
        .filter((g) => g.stored.some((s) => s.isProtected));

    for (const groups of linkedGroups(idGroups, pairGroups)) {
        if (groups.some((g) => g.stored.some((s) => s.isProtected)) && !canPair(groups)) return refusal(order, partToName(groups));
    }
    return null;
};

// Gives every one of `parts` (stored, without id) a sent part of its own with the same pair. A sent part belongs to a
// bucket, of which only `room` may be used here. Returns the first part that gets none, else undefined.
const firstUnpaired = (parts, partnersOf, bucketOf, room) => {
    const ownerOf = new Map(); // sent part -> stored part
    const isFull = (bucket) => [...ownerOf.keys()].filter((n) => bucketOf(n) === bucket).length >= room(bucket);
    const pairUp = (start) => {
        const via = new Map([[start, null]]); // stored part -> the step that would take its sent part away
        const queue = [start];
        const visit = (owner, step) => { if (!via.has(owner)) { via.set(owner, step); queue.push(owner); } };
        for (const x of queue) {
            for (const y of partnersOf(x)) {
                const owner = ownerOf.get(y);
                if (owner === x) continue;
                if (owner) { visit(owner, { from: x, takes: y, drops: y }); continue; }
                const bucket = bucketOf(y);
                if (isFull(bucket)) {
                    // usable only if another part of this bucket is given back
                    for (const [n, w] of ownerOf) if (bucketOf(n) === bucket) visit(w, { from: x, takes: y, drops: n });
                    continue;
                }
                let step = via.get(x);
                if (step) ownerOf.delete(step.drops);
                ownerOf.set(y, x);
                while (step) {
                    const before = via.get(step.from);
                    if (before) ownerOf.delete(before.drops);
                    ownerOf.set(step.takes, step.from);
                    step = before;
                }
                return true;
            }
        }
        return false;
    };
    return parts.find((part) => !pairUp(part));
};

const removedRefusal = (order, part) => {
    const record = firstName(order.internalOrderNumber, order.customerReferenceNumber, order.id);
    const name = firstName(part.description, part.id);
    // the cancel is refused too while two parts share one id (older data)
    const id = idText(part.id);
    const shared = id !== null && partsOf(order.items).some((p) => p !== part && idText(p.id) === id);
    return {
        error: `Record ${record}, part "${name}": the supplier delivered units of this part and only this part shows that they are owed, ` +
            'so removing it would take money off what the supplier is owed. ' + (shared
            ? 'Another part of this record has the same id (older data): roll the record back to Logged instead'
            : 'Cancel this whole record instead') + ': delivered units then stay owed. Nothing was changed.',
        errorAr: `السجل ${record}، البند "${name}": سلّم المورد وحدات من هذا البند، وهذا البند وحده يُثبت أنها مستحقة، ` +
            'لذلك فإن حذفه سيُنقص المبلغ المستحق للمورد. ' + (shared
            ? 'يوجد بند آخر في هذا السجل بنفس المعرّف (بيانات قديمة): أعد السجل إلى حالة "مسجل" بدلاً من ذلك'
            : 'ألغِ هذا السجل بالكامل بدلاً من ذلك') + '، فتبقى الوحدات المستلمة مستحقة. لم يتم تغيير أي شيء.',
    };
};

// t184: refuses a write that leaves the record without a part whose money is written nowhere else. carried(part): its money stays in the
// books without it, or nothing of it is owed then (units that never arrived, after the source record or its PO was cancelled).
export const removedPartRefusal = (order, nextItems, sourceOf, carried) => {
    if (!isObj(order) || order.status === 'REJECTED') return null;
    const stored = partsOf(order.items).map((part) => ({ part, ...describe(part) }));
    const required = stored.filter(({ part, owed }) => owed && attempt(() => Number(part.quantity), NaN) > 0 &&
        attempt(() => sourceOf(part), undefined) !== 'live' && !attempt(() => carried(part), false));
    if (!required.length) return null;

    const next = partsOf(nextItems).map((part) => ({ part, ...describe(part) }));
    const storedById = groupBy(stored.filter((s) => s.id !== null), (s) => s.id);
    const nextById = groupBy(next.filter((n) => n.id !== null), (n) => n.id);
    const nextByPair = groupBy(next, (n) => n.pair);
    // parts whose namesake was sent are paired first, so that the one named is the one that is gone
    const sent = new Set(next.map((n) => attempt(() => n.part.description, undefined)));
    required.sort((a, b) => Number(sent.has(b.part.description)) - Number(sent.has(a.part.description)));

    for (const [id, list] of groupBy(required.filter((s) => s.id !== null), (s) => s.id)) {
        const count = (nextById.get(id) || []).length;
        if (list.length > count) return removedRefusal(order, list[count].part);
    }
    // a sent part with a stored id stands for that id first: only those left over are free for a part without one
    const bucketOf = (n) => (storedById.has(n.id) ? n.id : null);
    const room = (id) => (id === null ? Infinity : Math.max(0, nextById.get(id).length - storedById.get(id).length));
    const lost = firstUnpaired(required.filter((s) => s.id === null), (s) => nextByPair.get(s.pair) || [], bucketOf, room);
    return lost ? removedRefusal(order, lost.part) : null;
};
