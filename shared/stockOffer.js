// ERP-ALLOC-SHORT (coder alloc3): what Technical Review offers from one part of an internal stock order. ONE implementation for
// the screen (components/TechnicalReviewModule.tsx stock suggestions) so it can be checked on its own.
//   c              the stock order part (component)
//   it             its line
//   allocatedTotal what allocations of not-cancelled orders hold of it (by part id, else by stock order + description)
// effQty      the part's quantity left after those allocations (unchanged rule)
// isInStock   received stock (status RECEIVED / STOCKED, or a received quantity that covers effQty) (unchanged rule)
// availableQty what can still be allocated: for received stock its received quantity less what was consumed, but never more than
//             the quantity left (before: the received quantity alone, so 5 received with 3 allocated still offered 5 and a request
//             for 5 was cut to 2 by the server with no warning); for stock not yet received: the quantity left less consumed.
export const stockPartOffer = (c, it, allocatedTotal) => {
    const comp = c || {};
    const line = it || {};
    const baseQty = comp.originalQuantity !== undefined
        ? comp.originalQuantity
        : (line.originalQuantity !== undefined
            ? line.originalQuantity
            : (((comp.allocatedQty || 0) > 0)
                ? (comp.quantity + comp.allocatedQty)
                : comp.quantity));
    const effQty = allocatedTotal > 0 ? Math.max(0, Number((baseQty - allocatedTotal).toFixed(3))) : comp.quantity;
    const isInStock = comp.status === 'RECEIVED' || comp.status === 'STOCKED' || (comp.receivedQty !== undefined && comp.receivedQty >= effQty);
    const cap = Number(effQty);
    const fromReceipt = (comp.receivedQty || effQty) - (comp.consumedQty || 0);
    const availableQty = isInStock
        ? Math.max(0, Number.isFinite(cap) ? Math.min(fromReceipt, cap) : fromReceipt)
        : Math.max(0, effQty - (comp.consumedQty || 0));
    return { effQty, isInStock, availableQty };
};
