// t224: an order line stored without a tax percent (older orders, lines added over the API) is taxed at 14%, as a new line and the VAT figures take it. A stored 0 stays 0.
import { lineState } from './invoiceParts.js';
import { lineTax } from './newOrderInput.js';

const missing = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim());

// The order as its next invoice has to read it. A line that one of `invoices` holds already keeps the percent it was invoiced with.
// The order given is not changed; it is returned itself when there is nothing to add.
export const withOldLineTax = (order, invoices) => {
    if (!Array.isArray(order?.items) || !order.items.some(l => l && typeof l === 'object' && missing(l.taxPercent))) return order;
    const open = new Set(lineState(order, invoices).filter(l => !l.invoiced).map(l => l.at));
    return { ...order, items: order.items.map((l, i) => open.has(i) && missing(l.taxPercent) ? { ...l, taxPercent: lineTax(undefined).taxPercent } : l) };
};
