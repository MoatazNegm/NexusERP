// t210: what a supplier payment holds for one bought part when other parts carry its id.
const text = (v) => (v === undefined || v === null ? '' : String(v));

// The parts (`{ order, part }`) that carry the id of `target`, the target among them.
export const partsWithIdOf = (orders, target) => (Array.isArray(orders) ? orders : []).flatMap((order) => (order && typeof order === 'object')
    ? [...(order.items || []).flatMap((item) => (Array.isArray(item?.components) ? item.components : [])), ...(order.keptSupplierPos || [])]
        .filter((part) => part && typeof part === 'object' && text(part.id) === text(target.id) && (part === target || part.source === 'PROCUREMENT' || part.poNumber))
        .map((part) => ({ order, part }))
    : []);

// `holders` is partsWithIdOf(...); `share` is what the amounts report gives the target of this payment.
// Money that names its order or PO goes by that name. Money whose name fits several of the parts, or none, goes by the report;
// when units of the target were given away (`givenAway`) the report has moved money on to them, and the target counts all of it.
export const paidOnPart = (allocations, target, holders, share, givenAway) => {
    let named = 0, open = 0;
    for (const alloc of Array.isArray(allocations) ? allocations : []) {
        if (!alloc || text(alloc.componentId) !== text(target.id)) continue;
        const amount = Number(alloc.amount) || 0, po = text(alloc.poNumber).trim(), order = text(alloc.orderId);
        const fits = po || order ? holders.filter((h) => (!po || text(h.part.poNumber).trim() === po) && (!order || text(h.order.id) === order)) : [];
        if (fits.length === 1) named += fits[0].part === target ? amount : 0;
        else if (!fits.length || fits.some((h) => h.part === target)) open += amount;
    }
    return named + (givenAway ? open : Math.min(open, Math.max(0, (Number(share) || 0) - named)));
};
