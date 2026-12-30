// t210 g2 (money): what the amounts report shows on one of several parts with the same id; read by getComponentAllocatedPaidAmount.
// The report hands money out up to a part's value, so a PO cut to 0 units would show none of what was paid on it.
// Such a part is read as if it had 1 unit, on a copy: nothing passed in is changed.

const hasPo = (po) => (typeof po === 'string' ? po.trim() !== '' : Number.isFinite(po));

// `list` with `change` applied to each entry; `list` itself when no entry changed or it is no list.
const mapList = (list, change) => {
    if (!Array.isArray(list)) return list;
    const out = list.map(change);
    return out.some((x, i) => !Object.is(x, list[i])) ? out : list;
};

// The same for the list at `box[key]`: only a `box` with a changed list is copied.
const mapIn = (box, key, change) => {
    const list = mapList(box?.[key], change);
    return Object.is(list, box?.[key]) ? box : { ...box, [key]: list };
};

export const partShares = (orders, target, read) => {
    if (!target || !hasPo(target.poNumber) || Number(target.quantity) > 0) return read(orders, target);
    const standIn = { ...target, quantity: 1 };
    const list = mapList(orders, (order) => mapIn(order, 'items', (line) =>
        mapIn(line, 'components', (part) => (part === target ? standIn : part))));
    return Object.is(list, orders) ? read(orders, target) : read(list, standIn);
};
