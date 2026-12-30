// The receipt mark `deadLinkReceived` of a part without an id is written by the server only. See TASK.md.

const MARK = 'deadLinkReceived';
const LINK_FIELDS = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const MONEY_FIELDS = ['quantity', 'unitCost', 'taxPercent'];
const NAME_FIELDS = ['poNumber', 'description', 'componentNumber'];
// The name fields are decided before "the other fields" are counted, so they are left out of that count.
const NOT_OTHER = new Set(['id', MARK, ...LINK_FIELDS, ...MONEY_FIELDS, ...NAME_FIELDS]);

const list = (value) => (Array.isArray(value) ? value : []);
const isObject = (value) => value !== null && typeof value === 'object';
const isPart = (value) => isObject(value) && !Array.isArray(value);
const hasId = (part) => (typeof part.id === 'string' && part.id !== '') || Number.isFinite(part.id);

// A JSON value as one string, object keys sorted. No recursion: a deeply nested value must not throw.
// A value that holds itself (never in a request, but in memory) is written as a loop, so that this ends.
function canonical(value) {
    let out = '';
    const open = new Set();
    const todo = [{ value }];
    while (todo.length) {
        const item = todo.pop();
        if (typeof item === 'string') { out += item; continue; }
        if (item.leave) { open.delete(item.leave); continue; }
        const v = item.value;
        if (open.has(v)) { out += 'loop'; continue; }
        if (isObject(v)) {
            open.add(v);
            todo.push({ leave: v });
        }
        if (Array.isArray(v)) {
            out += '[';
            todo.push(']');
            for (let i = v.length - 1; i >= 0; i--) todo.push({ value: v[i] }, ',');
        } else if (isObject(v)) {
            out += '{';
            todo.push('}');
            const keys = Object.keys(v).filter((key) => v[key] !== undefined).sort();
            for (let i = keys.length - 1; i >= 0; i--) todo.push({ value: v[keys[i]] }, `,${JSON.stringify(keys[i])}:`);
        } else {
            out += typeof v === 'bigint' ? `${v}n` : JSON.stringify(v) ?? 'null';
        }
    }
    return out;
}

const text = (value) => (isObject(value) ? canonical(value) : String(value));
const isEmpty = (value) => value === undefined || value === null || value === '';

// null is "no id"
const rowId = (row) => (isObject(row) && !isEmpty(row.id) ? text(row.id) : null);

// The rows that go together, as { stored: [[row, index]], sent: [[row, index]] }.
function groupRows(stored, sent) {
    const storedById = new Map();
    stored.forEach((row, index) => {
        const id = rowId(row);
        if (id === null) return;
        if (!storedById.has(id)) storedById.set(id, []);
        storedById.get(id).push([row, index]);
    });
    const sentIds = new Set(sent.map(rowId));
    const byId = new Map();
    const groups = [];
    sent.forEach((row, index) => {
        const id = rowId(row);
        const there = rowId(stored[index]);
        if (id === null) {
            groups.push({ stored: there === null ? [[stored[index], index]] : [], sent: [[row, index]] });
            return;
        }
        let group = byId.get(id);
        if (!group) {
            group = { stored: storedById.get(id) ?? [], sent: [] };
            byId.set(id, group);
            groups.push(group);
        }
        group.sent.push([row, index]);
        // a renamed row
        if (!storedById.has(id) && there !== null && !sentIds.has(there)) group.stored.push([stored[index], index]);
    });
    return groups;
}

// All parts without an id of these rows, in their order.
function partsWithoutId(rows) {
    const found = [];
    for (const [row, rowAt] of rows) {
        list(isObject(row) ? row.components : null).forEach((part, at) => {
            if (isPart(part) && !hasId(part)) found.push({ part, rowAt, at });
        });
    }
    return found;
}

// What is compared of the parts that have a source. Values become numbers, so that comparing them is cheap.
function describer() {
    const numbers = new Map();
    const number = (string) => {
        if (!numbers.has(string)) numbers.set(string, numbers.size);
        return numbers.get(string);
    };
    const blank = number('');
    const value = (part, key) => (Object.hasOwn(part, key) && part[key] !== undefined ? number(canonical(part[key])) : undefined);
    const describe = ({ part, rowAt, at }) => {
        const { allocatedFromStockOrderId: order, allocatedFromStockCompId: comp } = part;
        if (!order) return null;
        const other = new Map();
        for (const key of Object.keys(part)) {
            if (!NOT_OTHER.has(key) && part[key] !== undefined) other.set(key, value(part, key));
        }
        return {
            part, rowAt, at, other,
            source: number(JSON.stringify([text(order), isEmpty(comp) ? '' : text(comp)])),
            names: NAME_FIELDS.map((key) => (isEmpty(part[key]) ? blank : number(text(part[key]).trim().toLowerCase()))),
            link: LINK_FIELDS.map((key) => value(part, key)),
            money: MONEY_FIELDS.map((key) => value(part, key)),
        };
    };
    return { describe, blank };
}

const differing = (a, b) => a.reduce((count, x, i) => count + (x !== b[i] ? 1 : 0), 0);

// The smaller, the closer: the criteria 1 to 7 of TASK.md, in their order.
function distance(from, to) {
    let other = 0;
    for (const [key, x] of from.other) if (to.other.get(key) !== x) other++;
    for (const key of to.other.keys()) if (!from.other.has(key)) other++;
    const [po, ...names] = from.names.map((x, i) => (x !== to.names[i] ? 1 : 0));
    return [
        po,
        names[0] + names[1],
        other,
        differing(from.link, to.link),
        differing(from.money, to.money),
        from.rowAt !== to.rowAt ? 1 : 0,
        from.at !== to.at ? 1 : 0,
    ];
}

function closer(a, b) {
    for (let i = 0; i < a.cost.length; i++) if (a.cost[i] !== b.cost[i]) return a.cost[i] - b.cost[i];
    return 0;
}

// Pairs one to one, the closest first. The sort is stable, so a tie goes to the earlier stored, then sent part.
function pair(stored, sent, allowed, partners) {
    const candidates = [];
    for (const from of stored) {
        if (partners.has(from)) continue;
        for (const to of sent) {
            if (!partners.has(to) && allowed(from, to)) candidates.push({ from, to, cost: distance(from, to) });
        }
    }
    for (const { from, to } of candidates.sort(closer)) {
        if (partners.has(from) || partners.has(to)) continue;
        partners.set(from, to);
        partners.set(to, from);
    }
}

export function keepReceiptMarks(storedRows, sentRows) {
    for (const group of groupRows(list(storedRows), list(sentRows))) {
        const { describe, blank } = describer();
        const sentParts = partsWithoutId(group.sent);
        const stored = partsWithoutId(group.stored).map(describe).filter(Boolean);
        const sent = sentParts.map(describe).filter(Boolean);

        const partners = new Map();
        pair(stored, sent, (from, to) => from.source === to.source, partners);
        const sources = new Set(stored.map((from) => from.source));
        const agree = (from, to) => from.names.some((name, i) => name !== blank && name === to.names[i]);
        pair(stored, sent, (from, to) => !sources.has(to.source) && agree(from, to), partners);

        const marked = new Set(sent.filter((to) => partners.get(to)?.part[MARK] === true).map((to) => to.part));
        for (const { part } of sentParts) {
            if (marked.has(part)) part[MARK] = true;
            else delete part[MARK];
        }
    }
}
