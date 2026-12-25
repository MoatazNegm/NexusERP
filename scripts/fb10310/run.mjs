// FB10310: a lone plain bought part that is partly arrived (both t115 rules together). In memory, made-up data.
import { takeStockForLine } from '../../shared/deliveryStock.js';
import { takeForDelivery } from '../../shared/supplierMoves.js';

const tools = { effectiveQty: i => i.quantity, reservedUnits: () => null, takeUnits: takeForDelivery };
const part = (o = {}) => ({ id: 'c1', inventoryItemId: 'r1', source: 'PROCUREMENT', status: 'ORDERED', quantity: 4, receivedQty: 3, consumedQty: 0, ...o });
// returns after every delivery: stock on the row / units used by the part / units short
function deliver(p, sends, order = {}, stock = 4) {
    const rows = [{ id: 'r1', sku: 'MADE-UP', quantityInStock: stock, quantityReserved: 0 }];
    const item = { quantity: 2, components: [p] };
    let before = 0;
    return sends.map(sent => {
        const short = takeStockForLine({ order, item, rows, before, sent, takenReserved: new Map() }, tools);
        before += sent;
        return `${rows[0].quantityInStock}/${p.consumedQty}/${short[0]?.missing || 0}`;
    }).join(' ');
}
const steps = [
    ['1 full delivery takes what arrived', deliver(part(), [2]), '1/3/0'],
    ['2 one unit, then one', deliver(part(), [1, 1]), '2/2/0 1/3/0'],
    ['3 one piece arrived, other stock stays', deliver(part({ receivedQty: 1 }), [2]), '3/1/0'],
    ['4 nothing arrived', deliver(part({ receivedQty: 0 }), [2]), '4/0/0'],
    ['5 blanket order: arrived limit still holds', deliver(part({ receivedQty: 1 }), [2], { blanketOrder: true }), '3/1/0'],
    ['6 part no larger than the line', deliver(part({ quantity: 2, receivedQty: 1 }), [2]), '3/1/0'],
    ['7 all arrived', deliver(part({ receivedQty: 4 }), [2]), '0/4/0'],
];
const failed = steps.filter(([, got, want]) => got !== want);
failed.forEach(([name, got, want]) => console.log(`FAIL ${name}: got ${got}, expected ${want}`));
console.log(`${steps.length - failed.length} of ${steps.length} steps passed`);
process.exit(failed.length ? 1 : 0);
