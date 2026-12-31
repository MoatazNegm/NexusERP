const listOf = (v) => (Array.isArray(v) ? v : []);
// Text and numbers as text without the spaces at both ends, '' for anything else.
const textOf = (v) => (typeof v === 'string' || Number.isFinite(v) ? String(v).trim() : '');

const nameOf = (v) => textOf(v).toLowerCase();
const orderNumberOf = (v) => textOf(v).replace(/^(?:rej_\d{4}-\d{2}-\d{2}_)+/, '');

const UNITS = /^Transferred (\d+(?:\.\d+)?) /;
const BEFORE_NUMBER = 'from Product Hub (Customer Order ';
const AFTER_NUMBER = ') to General Component Stock due to ';

// The units and the order number of a note about units moved from the hub into stock, null for any other text.
const readNote = (message) => {
    const start = typeof message === 'string' ? UNITS.exec(message) : null;
    if (!start) return null;
    const before = message.indexOf(BEFORE_NUMBER, start[0].length);
    if (before < 0) return null;
    const from = before + BEFORE_NUMBER.length;
    const to = message.indexOf(AFTER_NUMBER, from);
    return to < 0 ? null : { units: Number(start[1]), number: orderNumberOf(message.slice(from, to)) };
};

// The units of a line that an older program moved from the hub into stock, by the notes it left on the stock rows.
export function movedBefore(rows, names, refs) {
    const lineNames = new Set(listOf(names).map(nameOf).filter(Boolean));
    const orderNumbers = new Set(listOf(refs).map(orderNumberOf).filter(Boolean));
    let sum = 0;
    for (const row of listOf(rows)) {
        if (!row || !(lineNames.has(nameOf(row.sku)) || lineNames.has(nameOf(row.description)))) continue;
        for (const log of listOf(row.logs)) {
            const note = log?.status === 'RELEASED_TO_STOCK' ? readNote(log.message) : null;
            if (note && orderNumbers.has(note.number)) sum += note.units;
        }
    }
    return Math.round(sum * 1000) / 1000;
}

const NOT_BOUGHT = ['', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
const figureOf = (v) => {
    try {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? n : 0;
    } catch {
        return 0;
    }
};
const isNotBought = (status) => NOT_BOUGHT.includes(typeof status === 'string' ? status.trim().toUpperCase() : '');

// Units were moved earlier, and the first piece, not bought yet, took the quantity of the whole line: the line only looks as if
// each of its units needed all of its pieces.
export function onlyLooksWhole(line, parts, moved) {
    const quantity = figureOf(line?.quantity);
    if (!figureOf(moved) || !quantity || !Array.isArray(parts) || parts.length < 2) return false;
    const [first, ...others] = parts;
    return figureOf(first?.quantity) === quantity && !figureOf(first?.receivedQty) && isNotBought(first?.status) &&
        others.every((piece) => figureOf(piece?.quantity) < quantity);
}
