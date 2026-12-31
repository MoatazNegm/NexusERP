// Reads how many units each part of a trading line still holds at the Product Hub (t148; joined with releasePlan.js by releaseHub.js).
function figure(value) {
    try {
        const n = Number(value);
        return Number.isFinite(n) && n > 0 ? n : 0;
    } catch (e) {
        return 0;
    }
}

function statusOf(value) {
    return typeof value === 'string' ? value.toUpperCase() : '';
}

function round3(n) {
    return Math.round(n * 1000) / 1000 + 0;
}

function sum(list) {
    let total = 0;
    for (const n of list) total += n;
    return total;
}

export function bayHeld(line, parts) {
    const ln = line || {};
    const list = (parts || []).map((p) => {
        const piece = p || {};
        return {
            kind: piece.kind,
            quantity: figure(piece.quantity),
            received: figure(piece.receivedQty),
            released: figure(piece.releasedQty),
            status: statusOf(piece.status),
            hasRow: Boolean(piece.hasRow),
        };
    });
    const bayQty = figure(ln.bayQty);

    // 1. receipt of a piece
    const receipts = list.map((p) => {
        if (p.kind !== 'bay') return 0;
        if (p.received > 0) return p.received;
        if (p.released === 0 && (p.status === 'RECEIVED' || p.status === 'RESERVED')) return p.quantity;
        return 0;
    });

    // 2. held units and settled
    const held = receipts.slice();
    let settled = true;
    if (ln.settled) {
        // a. receipts are known to be right
    } else if (ln.complete !== null && ln.complete !== undefined) {
        // b. set line
        if (bayQty === 0 && figure(ln.complete) > 0 && sum(receipts) > 0) {
            settled = false;
            list.forEach((p, i) => {
                if (p.hasRow) held[i] = 0;
            });
        }
    } else {
        // c. any other line
        const rowUnits = sum(list.filter((p) => p.kind === 'row').map((p) => p.received));
        const waiting = list.some((p) => (p.kind === 'row' || p.kind === 'bay') && p.received + p.released < p.quantity);
        const shelfUnits = waiting ? sum(list.filter((p) => p.kind === 'shelf').map((p) => p.quantity)) : 0;
        let missing = Math.max(0, Math.min(figure(ln.quantity), rowUnits + sum(receipts)) - bayQty - shelfUnits);
        if (missing > 0.0005) settled = false;
        for (let i = 0; i < held.length; i++) {
            const take = Math.min(held[i], missing);
            held[i] -= take;
            missing -= take;
        }
    }

    // 3. pieces with a status but no receipt
    const onRows = sum(list.map((p) => (p.kind === 'row' ? p.received + p.released : p.kind === 'shelf' ? p.quantity : 0)));
    let unexplained = Math.max(0, bayQty - onRows - sum(held));
    list.forEach((p, i) => {
        if (p.kind === 'bay' && receipts[i] === 0 && p.released === 0 && (p.status === 'MANUFACTURED' || p.status === 'IN_STOCK')) {
            const give = Math.min(p.quantity, unexplained);
            held[i] = give;
            unexplained -= give;
        }
    });

    return { receipts: receipts.map(round3), held: held.map(round3), settled };
}
