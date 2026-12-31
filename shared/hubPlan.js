// t189 (stored stock): what a release (part or PO reverted, part or order cancelled) moves out of the Product Hub count of a trading line.
// count: hub count (units handed over stay in it). kind: 'bay' = units counted at the hub and on no stock row; 'row' = at the hub and on a stock
// row; 'own' = own stock; 'restock' = bought for stock, never counted at the hub; 'none' = used up. offCount (releasedOffHubQty on the part):
// how many of its released units the hub count no longer holds. planRelease answers null for a line that the older code path handles.
// Since t148 server.js plans the release with releaseHub.js and calls only unitsLeavingCount and arrivedStatus of this file.

// Every number that goes out: 3 decimals, never below 0, no -0.
const num = (value) => Math.max(0, Math.round(value * 1000) / 1000) || 0;
const sum = (parts, of) => parts.reduce((total, part) => total + of(part), 0);

export const planRelease = (line, parts, asked = null) => {
    const answers = parts.some((part) => part.kind === 'bay' && part.held > 0)
        && parts.some((part) => part.kind === 'restock' || part.offCount > 0);
    if (!answers) return null;

    const count = num(line.count);
    const releasedNow = (index) => asked === null || index === asked;

    const onRow = sum(parts, (part) => {
        if (part.kind === 'row') return part.held + (part.released - part.offCount);
        return part.kind === 'own' ? part.held : 0;
    });
    const taken = sum(parts, (part) => (part.kind === 'row' || part.kind === 'own' ? part.taken : 0));
    const gone = num(line.delivered - taken);
    const free = num(count - onRow - gone);

    let move = 0;
    let countAfter = count;
    if (asked === null) {
        move = free;
        if (move > 0) countAfter = 0;
    } else if (parts[asked]?.kind === 'bay') {
        move = num(Math.min(free, parts[asked].held));
        countAfter = num(count - move);
    }
    const emptied = countAfter === 0 && count > 0;

    // Units already booked on the row or handed over, used up in list order.
    let booked = num(move + gone);
    const planned = parts.map((part, index) => {
        const now = releasedNow(index);
        let add = 0;
        if (now && part.kind === 'bay') {
            const used = Math.min(booked, part.held);
            booked = num(booked - used);
            add = num(part.held - used);
        }

        let offCount = part.offCount;
        if (emptied && ['bay', 'row', 'restock'].includes(part.kind)) {
            offCount = part.released + (now ? part.held : 0);
        } else if (now && part.kind === 'restock') {
            offCount += part.held;
        } else if (now && part.kind === 'bay' && asked !== null) {
            offCount += move;
        }
        return { add, offCount: num(offCount) };
    });

    return { move, countAfter, parts: planned };
};

export const unitsLeavingCount = (part) => (part.kind === 'row' ? num(part.held) : 0);

export const arrivedStatus = (part) => (
    part.kind === 'row' && part.linked && part.held > 0 && part.held >= part.quantity ? 'RESERVED' : 'Manufactured'
);
