// Decides how many units move where when parts of a trading line are released from the Product Hub (t148; called by releaseHub.js).
const EPS = 0.0005;

function figure(value) {
    let n;
    try {
        n = Number(value);
    } catch {
        return 0;
    }
    return Number.isFinite(n) && n > 0 ? n : 0;
}

function round3(n) {
    return Math.round(n * 1000) / 1000 + 0;
}

export function planRelease(line, parts, asked = null) {
    const ln = line && typeof line === 'object' ? line : {};
    const list = Array.isArray(parts) ? parts : [];
    const kindOf = (p) => (p && typeof p === 'object' ? p.kind : undefined);
    const fig = (p, key) => (p && typeof p === 'object' ? figure(p[key]) : 0);

    const quantity = figure(ln.quantity);
    const bayQty = figure(ln.bayQty);
    const deliveredQty = figure(ln.deliveredQty);
    const leftBayQty = figure(ln.leftBayQty);
    const isSet = ln.completeLeft !== null && ln.completeLeft !== undefined;
    const completeLeft = figure(ln.completeLeft);

    const whole = asked === null || asked === undefined;
    let askedIndex = -1;
    if (!whole) {
        const idx = Number(asked);
        if (Number.isInteger(idx) && idx >= 0 && idx < list.length) askedIndex = idx;
    }
    const released = list.map((p, i) => kindOf(p) === 'bay' && (whole || i === askedIndex));

    // figures of the line
    let onRows = 0;
    let taken = 0;
    for (const p of list) {
        const k = kindOf(p);
        if (k === 'row') {
            onRows += fig(p, 'receivedQty') + fig(p, 'releasedQty');
            taken += fig(p, 'consumedQty');
        } else if (k === 'shelf') {
            onRows += fig(p, 'quantity');
            taken += fig(p, 'consumedQty');
        }
    }
    const handed = Math.max(0, deliveredQty - taken);
    const free = Math.max(0, bayQty - onRows - handed);

    // left: what each released piece still has to give
    const left = list.map(() => 0);
    if (ln.perPiece) {
        list.forEach((p, i) => {
            if (!released[i]) return;
            const share = quantity === 0 ? 0 : (deliveredQty * fig(p, 'quantity')) / quantity;
            left[i] = Math.max(0, fig(p, 'held') - share);
        });
    } else {
        let sumHeld = 0;
        list.forEach((p) => {
            if (kindOf(p) === 'bay') sumHeld += fig(p, 'held');
        });
        let pool = Math.max(0, sumHeld - handed);
        list.forEach((p, i) => {
            if (!released[i]) return;
            const l = Math.min(fig(p, 'held'), pool);
            left[i] = l;
            pool -= l;
        });
    }
    const out = left.reduce((a, b) => a + b, 0);

    // booking
    const shared = whole ? free : Math.min(free, out);
    let remaining = shared;
    const add = list.map((_, i) => {
        if (!released[i]) return 0;
        const covered = Math.min(left[i], remaining);
        remaining -= covered;
        return left[i] - covered;
    });
    const addSum = add.reduce((a, b) => a + b, 0);

    // new bay count
    let newBay;
    if (whole) {
        newBay = shared + addSum > EPS ? 0 : bayQty;
    } else if (!(out > EPS)) {
        newBay = bayQty;
    } else if (isSet) {
        newBay = Math.min(bayQty, Math.max(completeLeft, leftBayQty));
    } else {
        let kept = 0;
        list.forEach((p, i) => {
            const k = kindOf(p);
            if (k === 'bay' && !released[i]) kept += fig(p, 'held');
            else if (k === 'row') kept += fig(p, 'receivedQty');
        });
        newBay = Math.max(bayQty - out, Math.min(bayQty, kept), 0);
    }

    return { shared: round3(shared), add: add.map(round3), bayQty: round3(newBay) };
}
