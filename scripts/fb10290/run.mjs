// FB10290: one plain bought part on a trading line hands over its share of stock (t115). In memory, made-up data.
import { takeStockForLine } from '../../shared/deliveryStock.js';
import { takeForDelivery } from '../../shared/supplierMoves.js';

const tools = { effectiveQty: i => i.quantity, reservedUnits: () => null, takeUnits: takeForDelivery };
const part = (o = {}) => ({ id: 'c1', inventoryItemId: 'r1', source: 'PROCUREMENT', status: 'RECEIVED', quantity: 4, receivedQty: 4, consumedQty: 0, ...o });
const other = (o) => part({ id: 'c2', inventoryItemId: 'r2', quantity: 1, receivedQty: 1, ...o });
// returns after every delivery: stock on the row / units used by the part / units short
function deliver(parts, sends, order = {}, stock = 4) {
    const rows = [{ id: 'r1', sku: 'MADE-UP', quantityInStock: stock, quantityReserved: 0 }];
    const item = { quantity: 2, components: parts };
    let before = 0;
    return sends.map(sent => {
        const short = takeStockForLine({ order, item, rows, before, sent, takenReserved: new Map() }, tools);
        before += sent;
        return `${rows[0].quantityInStock}/${parts[0].consumedQty}/${short[0]?.missing || 0}`;
    }).join(' ');
}
const steps = [
    ['1 both units at once', deliver([part()], [2]), '0/4/0'],
    ['2 one unit, then one', deliver([part()], [1, 1]), '2/2/0 0/4/0'],
    ['3 row lacks pieces', deliver([part()], [1], {}, 1), '0/1/1'],
    ['4a blanket order', deliver([part()], [2], { blanketOrder: true }), '2/2/0'],
    ['4b rolled back order', deliver([part()], [2], { rolledBackToLogged: true }), '2/2/0'],
    ['5a cancelled part beside it', deliver([part(), other({ status: 'CANCELLED' })], [2]), '2/2/0'],
    ['5b shelf purchase beside it', deliver([part(), other({ forStock: true })], [2]), '2/2/0'],
    ['5c extension mark', deliver([part({ isExtension: true })], [2]), '2/2/0'],
    ['6 part from the shelf', deliver([part({ source: 'STOCK', receivedQty: undefined })], [2]), '2/2/0'],
];
const failed = steps.filter(([, got, want]) => got !== want);
failed.forEach(([name, got, want]) => console.log(`FAIL ${name}: got ${got}, expected ${want}`));
console.log(`${steps.length - failed.length} of ${steps.length} steps passed`);
process.exit(failed.length ? 1 : 0);
