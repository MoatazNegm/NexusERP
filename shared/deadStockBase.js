// What shared/deadStock.js reads from the allocation rules (server.js isInTransitEntry).
import { isTakenFromStockEntry } from './allocHeld.js';
export const isObj = (c) => c != null && typeof c === 'object' && !Array.isArray(c);
export const isOnTheWayPart = (c) => isObj(c) && Boolean(c.allocatedFromStockOrderId) && !isTakenFromStockEntry(c) &&
    (c.source === 'PROCUREMENT' || (c.source === 'CONSUMED' && Boolean(c.poNumber)));
