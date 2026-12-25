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

const isFrozen = part => present(part.allocatedFromStockOrderId)
    || figure(part.consumedQty) > 0
    || ((present(part.poNumber) || part.keptNoPo === true)
        && Boolean(part.keptOnOrderCancel || part.keptOnPoRevert || part.lastAction === 'KEPT_ON_ORDER_CANCEL'));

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

// Quantities are added as exact decimals: 0.1 + 0.2 is not a raise over 0.3,
// and large figures that cancel each other cannot hide one.
const decimal = number => {
    const [mantissa, exponent = '0'] = String(number).split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    return { units: BigInt(whole + fraction), exponent: Number(exponent) - fraction.length };
};
const totalsHigher = (sent, stored) => {
    const a = sent.map(decimal);
    const b = stored.map(decimal);
    const low = [...a, ...b].reduce((min, d) => Math.min(min, d.exponent), 0);
    const total = items => items.reduce((sum, d) => sum + d.units * 10n ** BigInt(d.exponent - low), 0n);
    return total(a) > total(b);
};

const highest = (parts, read) => parts.reduce((max, part) => Math.max(max, read(part)), -Infinity);

const raises = (sent, stored) => {
    if (sent.length === 0) return false; // removal is judged elsewhere
    const quantity = part => figure(part.quantity);
    const unitCost = part => figure(part.unitCost);
    return totalsHigher(sent.map(quantity), stored.map(quantity))
        || highest(sent, unitCost) > highest(stored, unitCost)
        || highest(sent, taxOf) > highest(stored, taxOf);
};

// null, or a refusal { error, errorAr } when a change would raise what a part of a cancelled order is worth.
export function keptRaiseRefusal(order, nextItems) {
    if (order?.status !== 'REJECTED') return null;

    const sent = byId(partsOf(nextItems));
    const names = new Set();
    let refused = false;
    for (const [key, stored] of byId(partsOf(order.items))) {
        const frozen = stored.filter(isFrozen);
        if (frozen.length === 0 || !raises(sent.get(key) ?? [], stored)) continue;
        refused = true;
        for (const part of frozen) {
            const name = nameOf(part.description) ?? nameOf(part.id);
            if (name !== null) names.add(name);
        }
    }
    if (!refused) return null;

    const orderName = nameOf(order.internalOrderNumber) ?? nameOf(order.customerReferenceNumber) ?? nameOf(order.id) ?? '?';
    const parts = [...names].slice(0, NAMED_PARTS);
    return {
        error: `Order ${orderName} is cancelled: its kept parts cannot be raised in quantity, unit cost or tax (${parts.join(', ') || 'unnamed part'}).`,
        errorAr: `الطلب ${orderName} ملغى: لا يمكن زيادة كمية أو تكلفة وحدة أو ضريبة القطع المحتفظ بها (${parts.join('، ') || 'قطعة بلا اسم'}).`,
    };
}
