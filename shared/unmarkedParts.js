// t199 (money): a bought part whose stored status is missing, blank or an odd spelling of a not-yet-bought word ("new", " New ") is owed by the
// payables (shared/arap.js). unmarkedNotKept lists the stored parts of that kind that the next lines no longer carry with at least their
// quantity, unit cost and tax percent. Cancelled, rolled-back, blanket and stock orders are not judged. Nothing handed in is changed.
import { leftWithout } from './coverRule.js';
import { supplierRow, moneyTerms } from './owedKeepBase.js';
import { isInternalStockOrder } from './orderMoney.js';
import { isDeadLink } from './deadLink.js';

const UNREADABLE = '(unreadable)';
const KNOWN = new Set(['NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'CANCELLED']);
const FIGURES = ['quantity', 'unitCost', 'taxPercent'];

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function asText(v) {
    if (v === undefined || v === null) return '';
    if (typeof v === 'string') return v;
    try {
        return String(v);
    } catch {
        return UNREADABLE;
    }
}

function keyOf(part) {
    const id = part.id;
    if (typeof id === 'string') return id === '' ? null : id;
    if (typeof id === 'number' && Number.isFinite(id)) return String(id);
    return null;
}

function isUnmarkedStatus(status) {
    if (status === undefined || status === null) return true;
    if (typeof status !== 'string') return false;
    if (status.trim() === '') return true;
    const word = status.trim().toUpperCase().replace(/[\s-]+/g, '_');
    return KNOWN.has(word) && status !== word;
}

function safeMoneyTerms(view) {
    try {
        return moneyTerms(view);
    } catch {
        const copy = { ...view };
        for (const f of FIGURES) {
            const v = copy[f];
            if (v === undefined || v === null) continue;
            try {
                Number(v);
            } catch {
                copy[f] = 0;
            }
        }
        try {
            return moneyTerms(copy);
        } catch {
            return { supplier: UNREADABLE, quantity: 0, unitCost: 0, taxPercent: 0 };
        }
    }
}

function safeSupplierRow(view) {
    try {
        return Boolean(supplierRow(view));
    } catch {
        return false;
    }
}

function allParts(items) {
    const out = [];
    for (const line of items) {
        if (!isObj(line) || !Array.isArray(line.components)) continue;
        for (const part of line.components) if (isObj(part)) out.push(part);
    }
    return out;
}

// Whether the order holds a part with such a status at all; without one unmarkedNotKept answers [] for any lines.
export const holdsUnmarked = (order) => Array.isArray(order?.items) && allParts(order.items).some((part) => isUnmarkedStatus(part.status));

// The parts that count, each with the view handed to the money rules.
function countingParts(items, orders, order) {
    const out = [];
    for (const part of allParts(items)) {
        let view = part;
        if (part.allocatedFromStockOrderId) {
            let dead = false;
            try {
                dead = isDeadLink(part, orders, order) === true;
            } catch {
                dead = false;
            }
            if (!dead) continue;
            view = { ...part };
            delete view.allocatedFromStockOrderId;
            delete view.allocatedFromStockCompId;
        }
        out.push({ part, view });
    }
    return out;
}

function makeRow(entry) {
    const terms = safeMoneyTerms(entry.view);
    return {
        supplier: asText(terms.supplier),
        quantity: terms.quantity,
        unitCost: terms.unitCost,
        taxPercent: terms.taxPercent,
        status: asText(entry.part.status),
        name: asText(entry.part.description).trim(),
        judged: safeSupplierRow(entry.view) && isUnmarkedStatus(entry.part.status),
    };
}

function notJudged(order, nextItems) {
    if (!order || !Array.isArray(nextItems)) return true;
    if (order.rolledBackToLogged === true || order.blanketOrder === true) return true;
    let stock = false;
    try {
        stock = Boolean(isInternalStockOrder(order));
    } catch {
        stock = false;
    }
    if (stock) return true;
    return typeof order.status === 'string' && order.status.trim().toUpperCase() === 'REJECTED';
}

export function unmarkedNotKept(order, nextItems, orders) {
    if (notJudged(order, nextItems)) return [];
    const storedItems = Array.isArray(order.items) ? order.items : [];

    const stored = countingParts(storedItems, orders, order).map((e) => ({ ...e, row: makeRow(e), key: keyOf(e.part) }));
    const storedIds = new Set();
    for (const part of allParts(storedItems)) {
        const k = keyOf(part);
        if (k !== null) storedIds.add(k);
    }
    const idlessNames = new Set(stored.filter((e) => e.key === null).map((e) => e.row.name));

    const groups = new Map(); // key -> { stored: [], sent: [] }
    const groupOf = (key) => {
        if (!groups.has(key)) groups.set(key, { stored: [], sent: [] });
        return groups.get(key);
    };
    for (const e of stored) groupOf(e.key).stored.push(e);
    for (const e of countingParts(nextItems, orders, order)) {
        let key = keyOf(e.part);
        const row = makeRow(e);
        if (key !== null && !storedIds.has(key)) {
            if (!idlessNames.has(row.name)) continue;
            key = null;
        }
        groupOf(key).sent.push({ ...e, row });
    }

    const left = new Set();
    for (const g of groups.values()) {
        if (g.sent.length === 0 || !g.stored.some((e) => e.row.judged)) continue;
        const back = leftWithout(g.stored.map((e) => e.row), g.sent.map((e) => e.row));
        if (Array.isArray(back)) for (const row of back) left.add(row);
    }

    const result = [];
    const seen = new Set();
    for (const e of stored) {
        if (left.has(e.row) && !seen.has(e.part)) {
            seen.add(e.part);
            result.push(e.part);
        }
    }
    return result;
}
