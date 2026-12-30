import { owedReader } from './raiseKeepBase.js';

const DEFAULT_TAX = 14;
const NAMED_PARTS = 3;

const list = value => (Array.isArray(value) ? value : []);

const isPlain = value => {
    if (value === null || typeof value !== 'object') return false;
    const proto = Object.getPrototypeOf(value);
    return proto === null || Object.getPrototypeOf(proto) === null;
};

const partsOf = lines => list(lines)
    .flatMap(line => (isPlain(line) ? list(line.components).filter(isPlain) : []));

// Only numbers and text are read, so no value in the lists can make a conversion throw.
const figure = value => {
    const number = typeof value === 'number' || typeof value === 'string' ? Number(value) : 0;
    return Number.isFinite(number) ? number : 0;
};
const taxOf = part => figure(
    part.taxPercent === undefined || part.taxPercent === null || part.taxPercent === '' ? DEFAULT_TAX : part.taxPercent);

const nameOf = value => (Number.isFinite(value) || (typeof value === 'string' && value !== '') ? String(value) : null);
const present = value => value !== undefined && value !== null && value !== '' && value !== false;

const isKept = part => (present(part.poNumber) || part.keptNoPo === true)
    && Boolean(part.keptOnOrderCancel || part.keptOnPoRevert || part.lastAction === 'KEPT_ON_ORDER_CANCEL');
const isFrozen = part => present(part.allocatedFromStockOrderId) || figure(part.consumedQty) > 0 || isKept(part);

const filled = value => (typeof value === 'string' ? value.trim() !== '' : Number.isFinite(value));
const namesSupplier = part => filled(part.supplierId) || filled(part.supplierName);

// Parts without a usable id share the group keyed null.
const byId = parts => {
    const groups = new Map();
    for (const part of parts) {
        const key = nameOf(part.id);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(part);
    }
    return groups;
};

// Figures are added and multiplied as exact decimals: 0.1 + 0.2 is not a raise over 0.3,
// and large figures that cancel each other cannot hide one.
const decimal = number => {
    const [mantissa, exponent = '0'] = String(number).split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    return { units: BigInt(whole + fraction), exponent: Number(exponent) - fraction.length };
};
const scaled = (d, exponent) => d.units * 10n ** BigInt(d.exponent - exponent);
const plus = (a, b) => {
    const exponent = Math.min(a.exponent, b.exponent);
    return { units: scaled(a, exponent) + scaled(b, exponent), exponent };
};
const times = (a, b) => ({ units: a.units * b.units, exponent: a.exponent + b.exponent });
const totalsHigher = (sent, stored) => {
    const low = stored.reduce((min, d) => Math.min(min, d.exponent),
        sent.reduce((min, d) => Math.min(min, d.exponent), 0));
    const total = items => items.reduce((sum, d) => sum + scaled(d, low), 0n);
    return total(sent) > total(stored);
};

// An infinite figure of an owed row stands for a number far above anything finite figures can make,
// so no sum or product of it is ever NaN.
const HUGE = { units: 1n, exponent: 2000 };
const owedFigure = number => {
    if (Number.isFinite(number)) return decimal(number);
    if (number === Infinity) return HUGE;
    if (number === -Infinity) return { units: -HUGE.units, exponent: HUGE.exponent };
    return decimal(0);
};

// Worth times 100, which compares the same as worth.
const worth = (quantity, unitCost, taxPercent) => times(times(quantity, unitCost), plus(decimal(100), taxPercent));
const worthOf = part => worth(decimal(figure(part.quantity)), decimal(figure(part.unitCost)), decimal(taxOf(part)));

const worthHigher = (sent, stored, counts) =>
    totalsHigher(sent.filter(counts).map(worthOf), stored.filter(counts).map(worthOf));

const highest = (parts, read) => parts.reduce((max, part) => Math.max(max, read(part)), -Infinity);

const raises = (sent, stored) => {
    if (sent.length === 0) return false; // removal is judged elsewhere
    const quantity = part => decimal(figure(part.quantity));
    const unitCost = part => figure(part.unitCost);
    return totalsHigher(sent.map(quantity), stored.map(quantity))
        || highest(sent, unitCost) > highest(stored, unitCost)
        || highest(sent, taxOf) > highest(stored, taxOf)
        || worthHigher(sent, stored, () => true)
        || worthHigher(sent, stored, isKept)
        || worthHigher(sent, stored, part => isKept(part) && namesSupplier(part));
};

// Owed worth of each row, listed by the supplier it is owed to.
const owedBySupplier = (parts, read) => {
    const suppliers = new Map();
    for (const part of parts) {
        const owed = read(part);
        if (owed === null) continue;
        const [own, held] = owed.quantities.map(owedFigure);
        if (!suppliers.has(owed.supplier)) suppliers.set(owed.supplier, []);
        suppliers.get(owed.supplier).push(worth(plus(own, held), owedFigure(owed.unitCost), owedFigure(owed.taxPercent)));
    }
    return suppliers;
};

const raisesOwed = (sent, stored, read) => {
    if (sent.length === 0) return false; // removal is judged elsewhere
    const after = owedBySupplier(sent, read);
    const before = owedBySupplier(stored, read);
    return [...new Set([...after.keys(), ...before.keys()])]
        .some(supplier => totalsHigher(after.get(supplier) ?? [], before.get(supplier) ?? []));
};

// Stored parts taken from stock that the change no longer holds under their id. Parts sharing an id cannot be told
// apart, so all of them are listed when fewer are sent. Parts without a usable id are not judged.
const droppedStock = (sent, stored) => [...stored].flatMap(([key, parts]) => {
    if (key === null) return [];
    const taken = parts.filter(part => present(part.allocatedFromStockOrderId));
    return (sent.get(key)?.length ?? 0) < taken.length ? taken : [];
});

const addNames = (names, parts) => {
    for (const part of parts) {
        const name = nameOf(part.description) ?? nameOf(part.id);
        if (name !== null) names.add(name);
    }
};

// null, or a refusal { error, errorAr } when a change would raise what a part of a cancelled order is worth
// or what is owed on it, or would no longer hold a part taken from stock under its id.
export function keptRaiseRefusal(order, nextItems, orders) {
    if (order?.status !== 'REJECTED') return null;

    const read = owedReader(orders, order);
    const sent = byId(partsOf(nextItems));
    const before = byId(partsOf(order.items));
    const names = new Set();
    const orderName = nameOf(order.internalOrderNumber) ?? nameOf(order.customerReferenceNumber) ?? nameOf(order.id) ?? '?';

    const dropped = droppedStock(sent, before);
    if (dropped.length > 0) {
        addNames(names, dropped);
        const parts = [...names].slice(0, NAMED_PARTS);
        return {
            error: `Order ${orderName} is cancelled: parts taken from stock cannot be dropped or re-entered under a new id (${parts.join(', ')}). Use Remove on the part instead.`,
            errorAr: `الطلب ${orderName} ملغى: لا يمكن إسقاط القطع المأخوذة من المخزون أو إعادة إدخالها بمعرّف جديد (${parts.join('، ')}). استخدم «إزالة» على القطعة بدلاً من ذلك.`,
        };
    }

    let refused = false;
    // Stored groups first, then the ids found only in the sent parts.
    for (const key of new Set([...before.keys(), ...sent.keys()])) {
        const stored = before.get(key) ?? [];
        const next = sent.get(key) ?? [];
        const frozen = stored.filter(isFrozen);
        if (!(frozen.length > 0 && raises(next, stored)) && !raisesOwed(next, stored, read)) continue;
        refused = true;
        addNames(names, frozen.length > 0 ? frozen : next.filter(row => read(row) !== null));
    }
    if (!refused) return null;

    const parts = [...names].slice(0, NAMED_PARTS);
    return {
        error: `Order ${orderName} is cancelled: its kept parts cannot be raised in quantity, unit cost or tax (${parts.join(', ') || 'unnamed part'}).`,
        errorAr: `الطلب ${orderName} ملغى: لا يمكن زيادة كمية أو تكلفة وحدة أو ضريبة القطع المحتفظ بها (${parts.join('، ') || 'قطعة بلا اسم'}).`,
    };
}
