// t224: ids of older lines that were stored without one.
// The id follows only from the order's id and the line's place in the stored order, so every save gives the same one.
// Nothing here writes the stored order or its invoice list, and no invoice or part is ever taken off.

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const list = (x) => (Array.isArray(x) ? x : []);
const idText = (v) => v == null || typeof v === 'object' ? '' : String(v); // as shared/invoiceParts.js reads it
const noId = (line) => !line.id || line.id === '0'; // missing, null, '', 0 and '0': the parts call 0 and '0' the same
const OLD_NAME = /^(?:#[1-9]\d*|0)$/; // what the parts can call a line that an older screen saw without an id
const prefixOf = (order) => `item_${idText(order?.id)}_line`;

const deepCopy = (x, seen = new Map()) => {
    if (x === null || typeof x !== 'object') return x;
    if (seen.has(x)) return seen.get(x);
    if (x instanceof Date) return new Date(x.getTime());
    const out = Array.isArray(x) ? new Array(x.length) : {};
    seen.set(x, out);
    for (const k of Object.keys(x)) Object.defineProperty(out, k, { value: deepCopy(x[k], seen), writable: true, enumerable: true, configurable: true });
    return out;
};

// of the stored lines without an id, by position: the id each gets and the name the invoice parts have for it now
function oldLines(order) {
    const items = list(order?.items);
    const prefix = prefixOf(order);
    const held = new Set(items.filter(l => isObj(l) && !noId(l)).map(l => idText(l.id)));
    const named = new Set();
    const bare = new Map();
    let behind = items.length;
    items.forEach((line, i) => {
        if (!isObj(line)) return;
        let name = idText(line.id);
        if (!name || named.has(name)) name = `#${i + 1}`;
        named.add(name);
        if (!noId(line)) return;
        let id = prefix + (i + 1);
        while (held.has(id)) id = prefix + (++behind);
        held.add(id);
        bare.set(i, { id, name });
    });
    return { bare, names: new Map([...bare.values()].map(({ id, name }) => [name, id])) };
}

const sameValue = (a, b, depth = 0) => Object.is(a, b) || (depth < 20 && !!a && !!b && typeof a === 'object' && typeof b === 'object'
    && Object.keys({ ...a, ...b }).every(k => sameValue(a[k], b[k], depth + 1)));
// two parts that differ in the line name only
const samePart = (a, b) => Object.keys({ ...a, ...b }).every(k => k === 'lineId' || sameValue(a[k], b[k]));

// the line name the store has for this part of this invoice, or undefined when that cannot be told
function storedName(storedInvoices, invoice, part, at) {
    const id = idText(invoice.id), number = idText(invoice.number);
    if (!id && !number) return undefined;
    const found = new Set();
    // a stored part whose line name the sent invoice holds already belongs to that other sent part
    const taken = new Set(list(invoice.parts).filter(isObj).map(p => idText(p.lineId)).filter(n => !OLD_NAME.test(n)));
    for (const kept of list(storedInvoices)) {
        if (!isObj(kept) || idText(kept.id) !== id || idText(kept.number) !== number) continue;
        const parts = list(kept.parts);
        const alike = (p) => isObj(p) && !taken.has(idText(p.lineId)) && samePart(p, part);
        for (const p of alike(parts[at]) ? [parts[at]] : parts.filter(alike)) found.add(idText(p.lineId));
    }
    return found.size === 1 ? [...found][0] : undefined;
}

// a new invoice list in which the parts hold the new names, or the same list when none of them changes
function renamed(invoices, newName) {
    if (!Array.isArray(invoices)) return invoices;
    let changed = false;
    const out = invoices.map(invoice => {
        if (!isObj(invoice) || !Array.isArray(invoice.parts)) return invoice;
        let touched = false;
        const parts = invoice.parts.map((part, at) => {
            const id = isObj(part) ? newName(idText(part.lineId), invoice, part, at) : undefined;
            if (id === undefined) return part;
            touched = true;
            return { ...part, lineId: id };
        });
        if (!touched) return invoice;
        changed = true;
        return { ...invoice, parts };
    });
    return changed ? out : invoices;
}

export const oldLineId = (order, line) => oldLines(order).bare.get(list(order?.items).indexOf(line))?.id;

export const giveOldLineIds = (stored, order, pair) => {
    if (!isObj(stored) || !isObj(order)) return;
    const storedItems = list(stored.items);
    const items = list(order.items);
    const prefix = prefixOf(stored);
    const { bare, names } = oldLines(stored);
    // an id an earlier save gave by the same rule
    const ruleId = (id) => typeof id === 'string' && id.startsWith(prefix) && /^[1-9]\d*$/.test(id.slice(prefix.length));

    const held = new Set(items.filter(l => isObj(l) && !noId(l)).map(l => idText(l.id)));
    const wanting = items.flatMap((line, at) => isObj(line) && noId(line) ? [{ line, at }] : []);
    // the stored lines no line of the order holds the id of; `gives` is undefined for one with an id of its own
    const free = storedItems.flatMap((line, i) => {
        if (!isObj(line)) return [];
        const id = bare.get(i)?.id ?? idText(line.id);
        if (held.has(id)) return [];
        return [{ line, gives: bare.has(i) || ruleId(line.id) ? id : undefined }];
    });

    if (wanting.length && free.some(f => f.gives !== undefined)) {
        // pair gets lines without an id only
        const without = (line) => {
            if (line.id === undefined || line.id === '') return line;
            const { id, ...rest } = line;
            return rest;
        };
        const offered = new Map(free.map(f => [without(f.line), f.gives]));
        const found = pair(wanting.map(w => without(w.line)), [...offered.keys()]);
        const shared = new Set(storedItems);
        const next = items.slice();
        let given = false;
        wanting.forEach(({ line, at }, k) => {
            const id = offered.get(found?.[k]);
            if (id === undefined || held.has(id)) return;
            held.add(id);
            given = true;
            // a line object of the stored order is not written: the order gets its own
            if (shared.has(line)) next[at] = { ...line, id };
            else line.id = id;
        });
        if (given) order.items = next;
    }

    // An older screen still has the place name of a line that got its id before. The number in an id does not say
    // where the line was (a held place sends it behind the list), so that name comes from the same stored part only.
    const invoices = renamed(order.invoices, (name, invoice, part, at) => {
        const kept = OLD_NAME.test(name) ? storedName(stored.invoices, invoice, part, at) : undefined;
        return ruleId(kept) ? kept : names.get(name);
    });
    if (invoices !== order.invoices) order.invoices = invoices;
};

export const withOldLineIds = (stored) => {
    if (!isObj(stored)) return stored;
    const out = deepCopy(stored);
    const { bare, names } = oldLines(stored);
    for (const [i, { id }] of bare) out.items[i].id = id;
    const invoices = renamed(out.invoices, (name) => names.get(name));
    if (invoices !== out.invoices) out.invoices = invoices;
    return out;
};
