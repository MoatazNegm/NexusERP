function isObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function readable(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') {
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
    }
    return null;
}

function num(v) {
    const n = readable(v);
    return n === null ? 0 : n;
}

function round3(n) {
    const r = Math.round(n * 1000) / 1000;
    return Object.is(r, -0) ? 0 : r;
}

function deepCopy(value, seen = new WeakMap()) {
    if (Array.isArray(value)) {
        if (seen.has(value)) return seen.get(value);
        const out = [];
        seen.set(value, out);
        for (const item of value) out.push(deepCopy(item, seen));
        return out;
    }
    if (value !== null && typeof value === 'object') {
        if (seen.has(value)) return seen.get(value);
        const out = {};
        seen.set(value, out);
        for (const key of Object.keys(value)) out[key] = deepCopy(value[key], seen);
        return out;
    }
    return value;
}

function findPlace(stored, part) {
    const items = isObj(stored) && Array.isArray(stored.items) ? stored.items : [];
    for (let i = 0; i < items.length; i++) {
        const line = items[i];
        if (!isObj(line) || !Array.isArray(line.components)) continue;
        const j = line.components.indexOf(part);
        if (j !== -1) return { i, j };
    }
    return null;
}

function hasStockRow(part, store) {
    const id = part.inventoryItemId;
    if (id === undefined || id === null || id === '') return false;
    const inventory = isObj(store) && Array.isArray(store.inventory) ? store.inventory : [];
    return inventory.some(row => isObj(row) && row.id === id);
}

export function shelveLeft(stored, next, left, store, release, reason, user) {
    if (!isObj(stored) || stored.status === 'REJECTED' || typeof release !== 'function') return [];
    const list = Array.isArray(left) ? left : [];
    const seen = new Set();
    const given = [];
    let copy = null;

    for (const part of list) {
        if (!isObj(part) || seen.has(part)) continue;
        seen.add(part);
        const place = findPlace(stored, part);
        if (!place) continue;
        if (hasStockRow(part, store)) continue;
        if (!copy) copy = deepCopy(stored);
        const copyPart = copy.items[place.i].components[place.j];
        release(copy, store, reason, user, copyPart);
        given.push(part);
    }

    if (copy) {
        const storedItems = Array.isArray(stored.items) ? stored.items : [];
        const copyItems = Array.isArray(copy.items) ? copy.items : [];
        const nextItems = isObj(next) && Array.isArray(next.items) ? next.items : [];
        for (let i = 0; i < storedItems.length; i++) {
            const beforeLine = storedItems[i];
            const afterLine = copyItems[i];
            if (!isObj(beforeLine) || !isObj(afterLine)) continue;
            const before = readable(beforeLine.hubReceivedQty);
            const after = readable(afterLine.hubReceivedQty);
            if (before === null || after === null) continue;
            const drop = before - after;
            if (!(drop > 0)) continue;
            const id = beforeLine.id;
            if (id === undefined || id === null || id === '') continue;
            const target = nextItems.find(line => isObj(line) && line.id === id);
            if (!target) continue;
            const count = readable(target.hubReceivedQty);
            if (count === null) continue;
            target.hubReceivedQty = round3(Math.max(0, count - drop));
        }
    }

    return given;
}

function calcClosed(obj, taken, back) {
    const oldAllocated = num(isObj(obj) ? obj.allocatedQty : undefined);
    const allocatedQty = round3(Math.max(0, oldAllocated - taken));
    let quantity = num(isObj(obj) ? obj.quantity : undefined) + back;
    const rawOriginal = isObj(obj) ? obj.originalQuantity : undefined;
    const originalSet = rawOriginal !== undefined && rawOriginal !== null && rawOriginal !== '';
    if (originalSet) {
        const original = num(rawOriginal);
        const limit = Math.max(0, original - allocatedQty);
        if (quantity > limit) quantity = limit;
    }
    return { quantity: round3(quantity), allocatedQty };
}

export function returnToClosed(part, line, taken, back) {
    const t = num(taken);
    const b = num(back);
    return {
        part: calcClosed(part, t, b),
        line: isObj(line) ? calcClosed(line, t, b) : null,
    };
}
