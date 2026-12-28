// t115: the units a delivered trading line takes from the stock rows of its parts, and what the rows did not have.
// Takes the units of one sent item from the stock rows of its components. No row goes below zero and no unit held for something else is taken.
import { settleReceipt } from './deliveredUnits.js';
import { canonStatus } from './orderPermissions.js';
export function takeStockForLine(job, tools) {
    const { order, item, rows, before, sent, takenReserved } = job;
    const L = tools.effectiveQty(item);
    const after = before + sent;
    const num = (v) => Number(v) || 0;
    const all = (Array.isArray(item.components) ? item.components : [])
        .filter(p => p != null && typeof p === 'object' && !Array.isArray(p) && String(p.status || '').toUpperCase() !== 'CANCELLED');
    const belongs = (p) => p.status !== 'CANCELLED' &&
        (p.source === 'STOCK' || !(p.forStock || p.status === 'ORDERED_FOR_STOCK' || p.status === 'STOCKED' ||
            (!p.viaWarehouse && canonStatus(p.status) === 'ORDERED_FOR_STOCK'))); // t168: another spelling, booked into free stock (no store mark)
    // a bought part delivered by its mark only (older data) hands its units over too, so its reservation ends here
    all.forEach(p => { if (belongs(p) && p.source === 'PROCUREMENT' && p.inventoryItemId && !p.viaWarehouse) settleReceipt(p); });
    const unmarked = (p) => belongs(p) && p.source !== 'STOCK' && p.source !== 'CONSUMED' && !p.viaWarehouse && num(p.receivedQty) > 0;
    const holdsStock = (p) => !!p.inventoryItemId && (p.source === 'STOCK' || !!p.viaWarehouse || unmarked(p));
    const unitsLeft = (p) => {
        const arrived = p.source !== 'STOCK' && p.receivedQty !== undefined && p.receivedQty !== null;
        return (arrived ? Math.min(num(p.quantity), num(p.receivedQty)) : num(p.quantity)) - num(p.consumedQty);
    };
    // on order, and less than the full quantity has arrived
    const partlyArrived = (p) => p.status === 'ORDERED' && p.source !== 'STOCK' &&
        p.receivedQty !== undefined && p.receivedQty !== null && num(p.receivedQty) < num(p.quantity);
    // takes at most `most` units from the part, as far as its row can give; returns the units taken
    const takeFrom = (p, most) => {
        const row = rows.find(x => x.id === p.inventoryItemId);
        const holds = tools.reservedUnits(order, p) !== null;
        let n = most;
        if (row) {
            const there = Math.max(0, num(row.quantityInStock ?? row.quantity));
            const stillHeld = Math.max(0, num(row.quantityReserved) - (takenReserved.get(row.id) || 0));
            n = Math.min(n, holds ? there : Math.max(0, there - stillHeld));
        }
        if (!(n > 0)) return 0;
        if (row) {
            tools.takeUnits(row, p, n);
            if (holds) takenReserved.set(row.id, (takenReserved.get(row.id) || 0) + n);
        }
        p.consumedQty = num(p.consumedQty) + n;
        return n;
    };
    const taken = new Map();    // row id -> units this call took from the row
    const missing = new Map();  // row id -> units sent but not on the row, in the order they first got missing
    const add = (map, id, n) => map.set(id, (map.get(id) || 0) + n);
    // takes `count` units from the listed components, one after the other, and notes what the rows did not have
    const takeInOrder = (list, count, limitOf) => {
        const limits = list.map(p => holdsStock(p) ? Math.max(0, limitOf(p)) : 0);
        let left = count;
        const got = list.map(p => {
            if (!(holdsStock(p) && left > 0)) return 0;
            const n = takeFrom(p, Math.min(left, limitOf(p)));
            left -= n;
            if (n > 0) add(taken, p.inventoryItemId, n);
            return n;
        });
        // `count` can be Infinity (take all): the share to report is then the units of the list still to be sent
        let share = count;
        if (count === Infinity) {
            const N = list.reduce((t, p) => t + num(p.quantity), 0);
            share = L > 0 ? N - Math.round(N * before / L) : N;
        }
        const sum = (values) => values.reduce((t, v) => t + v, 0);
        let short = Math.min(Math.max(0, share), sum(limits)) - sum(got);
        list.forEach((p, i) => {
            const n = Math.min(short, limits[i] - got[i]);
            // 1e-9: what adding fractions leaves over is not a missing unit
            if (!(n > 1e-9)) return;
            add(missing, p.inventoryItemId, n);
            short -= n;
        });
    };
    // one shortage per row, rounded to 3 decimals
    const shortages = () => [...missing].map(([inventoryItemId, n]) => {
        const row = rows.find(x => x.id === inventoryItemId);
        return row && { inventoryItemId, sku: row.sku || row.description || row.id, missing: round(n), taken: round(taken.get(inventoryItemId) || 0) };
    }).filter(s => s && s.missing > 0);
    const own = all.filter(belongs);
    // a lone, plain bought part may give its share too; any other part object beside it, an order flag or a mark on it keeps one piece per sent unit
    const loneBought = own.length === 1 && !order.blanketOrder && !order.rolledBackToLogged &&
        item.components.filter(p => p != null && typeof p === 'object' && !Array.isArray(p)).length === 1 &&
        own[0].source === 'PROCUREMENT' && !own[0].isExtension && !own[0].splitFromExtensionPo && !own[0].allocatedFromStockOrderId;
    if ((own.length < 2 && !loneBought) || own.reduce((t, p) => t + num(p.quantity), 0) <= L) {
        takeInOrder(all, sent, p => unmarked(p) || partlyArrived(p) ? unitsLeft(p) : num(p.quantity) - num(p.consumedQty));
    } else {
        // components of the same row, or of the same componentNumber and description, are one need
        const twins = (a, b) => (!!a.inventoryItemId && a.inventoryItemId === b.inventoryItemId) || (!!a.componentNumber && a.componentNumber === b.componentNumber && a.description === b.description);
        let needs = [];
        own.forEach(p => {
            const joined = needs.filter(need => need.some(other => twins(p, other)));
            needs = needs.filter(need => !joined.includes(need));
            needs.push([...joined.flat(), p]);
        });
        needs.forEach(need => {
            const listed = own.filter(p => need.includes(p));
            const N = listed.reduce((t, p) => t + num(p.quantity), 0);
            const count = after >= L ? Infinity : Math.round(N * after / L) - Math.round(N * before / L);
            takeInOrder(listed, count, unitsLeft);
        });
    }
    return shortages();
}

const round = (v) => Math.round(v * 1000) / 1000;

// the history text for the shortages of one item; '' = nothing to say
export function shortageText(shortages) {
    if (!shortages.length) return '';
    const pieces = shortages.map(s =>
        `${s.missing} of ${round(s.missing + s.taken)} units of ${s.sku} were not available on it, ${s.taken} taken`);
    return `Delivered more than the stock record had: ${pieces.join('; ')}.`;
}
