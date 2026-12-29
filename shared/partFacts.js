// Facts about one stored part and one sent part.
import { supplierRow, moneyTerms } from './owedKeepBase.js';
import { isDeadLink } from './deadLink.js';

const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const FIGURES = ['unitCost', 'taxPercent', 'quantity'];
const FREE = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
const NO_JSON = Symbol('no JSON form');

const attempt = (fn, otherwise) => {
    try {
        return fn();
    } catch {
        return otherwise;
    }
};

// A parsed JSON value with the fields of every object in one order.
const inOrder = (v) => {
    if (Array.isArray(v)) return v.map(inOrder);
    if (v === null || typeof v !== 'object') return v;
    return Object.fromEntries(Object.keys(v).sort().map((f) => [f, inOrder(v[f])]));
};
// The JSON value as comparable text; undefined when it is left out of JSON, NO_JSON when it has no JSON form.
const json = (v) => attempt(() => {
    const plain = JSON.stringify(v);
    return plain === undefined || v === null || typeof v !== 'object' ? plain : JSON.stringify(inOrder(JSON.parse(plain)));
}, NO_JSON);

const text = (v) => (v === undefined || v === null ? '' : attempt(() => String(v), `\u0000${String(json(v))}`));
const tidy = (v) => text(v).trim().toLowerCase();
const idOf = (p) => ((typeof p.id === 'string' && p.id !== '') || Number.isFinite(p.id) ? String(p.id) : null);
const isFree = (status) => attempt(() => FREE.includes(String(status).toUpperCase()), true);

// The part with every figure that cannot be turned into a number (it would throw in the helpers) read as 0.
const readable = (p) => {
    const part = { ...p };
    for (const f of [...FIGURES, 'receivedQty']) if (!attempt(() => [Number(p[f])], null)) part[f] = 0;
    return part;
};

// What the rules need to know about one part. A stock link that points to nothing counts as no link (t179).
const factsOf = (p, orders, own) => {
    const part = readable(p);
    const { supplier, quantity, unitCost, taxPercent } = attempt(() => moneyTerms(part),
        { supplier: part.supplierId || part.supplierName, quantity: 0, unitCost: 0, taxPercent: 0 });
    const row = Boolean(attempt(() => supplierRow(part, orders, own), part.source === 'PROCUREMENT' || (part.source === 'CONSUMED' && Boolean(part.poNumber))));
    const owed = row && !isFree(p.status);

    const fields = Object.keys(p).map((f) => [f, json(p[f])]).filter(([f, value]) =>
        value !== undefined && !(f === 'status' && (value === 'null' || value === '""')));
    const hasJson = fields.every(([, value]) => value !== NO_JSON);
    const joined = (skipped) => (hasJson ? JSON.stringify(fields.filter(([f]) => !skipped.includes(f)).sort((a, b) => (a[0] < b[0] ? -1 : 1))) : null);
    const link = [p.allocatedFromStockOrderId, p.allocatedFromStockCompId].map((v) => json(v) ?? 'null');

    return {
        id: idOf(p),
        owed,
        guarded: owed && Boolean(p.allocatedFromStockOrderId) && !attempt(() => isDeadLink(p, orders, own), false),
        stopsOwing: !owed || p.status === undefined || p.status === null || p.status === '',
        supplier: text(supplier), quantity, unitCost, taxPercent,
        same: joined(LINK), // null: a copy of nothing
        sameButFigures: joined([...LINK, ...FIGURES]),
        link: link.includes(NO_JSON) ? null : JSON.stringify(link), // null: never exact
        description: tidy(p.description),
        number: tidy(p.componentNumber),
        bill: tidy(p.poNumber),
    };
};

const isSame = (a, b) => a !== null && a === b;
const namesMatch = (s, n) => s.description === n.description || (s.number !== '' && s.number === n.number) || (s.bill !== '' && s.bill === n.bill);
const pricesHold = (s, n) => n.unitCost >= s.unitCost && n.taxPercent >= s.taxPercent;
const isCarried = (s, n) => isSame(s.link, n.link);
const isCopy = (s, n) => isSame(s.same, n.same);

// The rules for the parts of one stored record. They judge a stored part `was` and a sent part `now`, change nothing and never throw.
// `orders` and `own` (the order they belong to) tell dead stock links; without them every link is taken as written.
export function partRules(storedParts, orders, own) {
    const known = new Map(); // each part is read once
    const facts = (p) => {
        let found = known.get(p);
        if (!found) known.set(p, found = factsOf(p, orders, own));
        return found;
    };
    const ids = new Set(storedParts.map((p) => facts(p).id));
    const stockLinks = new Set(storedParts.filter((p) => p.allocatedFromStockOrderId).map((p) => facts(p).link));
    ids.delete(null);
    stockLinks.delete(null);

    const samePart = (s, n) => (s.id !== null && s.id === n.id) || (!ids.has(n.id) && namesMatch(s, n));
    const isKept = (s, n) => isCarried(s, n) || (!n.stopsOwing && n.supplier === s.supplier && pricesHold(s, n) &&
        (n.quantity > 0 || n.quantity >= s.quantity) && samePart(s, n));
    const pair = (rule) => (was, now) => rule(facts(was), facts(now));

    return {
        guarded: (was) => facts(was).guarded,
        owing: (was) => facts(was).owed,
        copy: pair(isCopy),
        carried: pair(isCarried),
        continues: pair((s, n) => isCopy(s, n) || (isSame(s.sameButFigures, n.sameButFigures) && pricesHold(s, n) && n.quantity >= s.quantity)),
        keeps: pair(isKept),
        owns: pair((s, n) => (n.id !== null ? s.id === n.id : s.id === null && namesMatch(s, n))),
        replaces: pair((s, n) => !stockLinks.has(n.link) && samePart(s, n) && !isKept(s, n)),
    };
}
