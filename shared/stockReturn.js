const units = (v) => { const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : 0; return Number.isFinite(n) && n > 0 ? n : 0; };
const round = (n) => Number(n.toFixed(3));
// A field that cannot be read counts as missing.
const read = (source, name) => { try { return source?.[name]; } catch { return undefined; } };

// How many of a removed entry's units go back to the source, and how many used units still have to be taken off it.
export function planStockReturn(input) {
    const all = round(units(read(input, 'taken')));
    const mine = Math.min(all, round(units(read(input, 'used'))));
    if (read(input, 'orderCancelled') !== true) return { back: round(all - mine), record: 0 };
    // This entry's share of what a cancelled order has already taken off the source.
    const covered = Math.min(mine, round(Math.max(0, round(units(read(input, 'offBase'))) - round(units(read(input, 'otherUsed'))))));
    return { back: round(all - mine + covered), record: round(mine - covered) };
}
