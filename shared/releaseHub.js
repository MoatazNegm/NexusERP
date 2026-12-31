// t148 (money / stock): what a release of the parts of one TRADING customer line books: reads the stored line (shared/bayHeld.js), then plans
// it (shared/releasePlan.js). Pure: nothing is changed here.
import { bayHeld } from './bayHeld.js';
import { planRelease } from './releasePlan.js';
import { onlyLooksWhole } from './lineShape.js';

const num = (v) => { try { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; } catch { return 0; } };

// line:  { quantity, bayQty, deliveredQty, leftBayQty, settled, complete, completeLeft }   bayQty: the hub count; leftBayQty: units that left the hub
//        (shipped or delivered); settled: a release by this rule was booked before, so every receipt on record is still at the hub;
//        complete (null for a line that does not need all its parts): the complete units all its receipts make, released ones too;
//        moved: units an earlier release moved from the hub into stock, by the notes on the stock rows (lineShape.js);
//        completeLeft(held): the complete units the parts that stay make
// parts: [{ kind, quantity, receivedQty, releasedQty, consumedQty, status, hasRow }]
//        kind: 'row' (units on a stock row), 'shelf' (own stock), 'bay' (only at the hub), 'none' (never at the hub: used up, for stock, ...)
// asked: index of the one part released, or null for the whole line
// Returns { shared, hubQty, settled, parts: [null | { gone, add }] }: `shared` goes onto the line's row, `add` onto the part's own row,
// `gone` is the receipt that leaves the part; null = not a hub-only part, or not released.
export function releaseHub(line, parts, asked = null) {
    // While the first part is not bought the app gives it the line's own quantity: a split line then looks like one that needs all its parts. When
    // an earlier version moved its hub units into stock, its receipts are read as those of the split line it is.
    const { receipts, held, settled } = bayHeld(onlyLooksWhole(line, parts, line.moved) ? { ...line, complete: null } : line, parts);
    const isSet = line.complete !== null && line.complete !== undefined;
    // units handed over took a share of every part when two parts or more are as large as the line, or all parts still hold their share. A part
    // released before can stand with the line's own quantity (the line's first part follows it): alone it does not make the line a kit.
    const size = num(line.quantity), delivered = num(line.deliveredQty);
    const perPiece = isSet && size > 0 && (parts.filter(p => num(p.quantity) >= size).length >= 2
        || parts.every(p => p.kind === 'none' || num(p.kind === 'shelf' ? p.quantity : p.receivedQty) >= delivered * num(p.quantity) / size - 1e-9));
    const plan = planRelease(
        { ...line, perPiece, completeLeft: isSet && asked !== null ? line.completeLeft(held) : isSet ? 0 : null },
        parts.map((p, i) => ({ ...p, held: held[i] })), asked);
    return {
        shared: plan.shared, hubQty: plan.bayQty, settled: asked !== null && settled && parts.some(p => p.kind === 'bay'),
        parts: parts.map((p, i) => (p.kind === 'bay' && (asked === null || i === asked) ? { gone: receipts[i], add: receipts[i] ? plan.add[i] : 0 } : null))
    };
}
