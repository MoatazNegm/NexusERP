// t186 (money): a stock part bought again on another purchase is not the purchase of a part taken from it before.
// Where the units of a part taken from a stock order go when it leaves its order. An open source takes the piece's units back only while it is still on the piece's deal.
// A piece that was never bought apart (owed is not true) has no deal of its own: its units always count on the source.

// Odd data (a throwing getter, a revoked proxy) reads as missing instead of throwing.
const isObj = (v) => {
  try {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  } catch {
    return false;
  }
};

const read = (obj, key) => {
  try {
    return obj[key];
  } catch {
    return undefined;
  }
};

// A deal or bill mark in comparable form; '' when not filled.
const mark = (v) => (typeof v === 'string' || Number.isFinite(v) ? String(v).trim().toLowerCase() : '');

const units = (v) => {
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const round = (n) => {
  const capped = Math.min(n, Number.MAX_VALUE);
  // Scaling a large value that needs no rounding can shift it.
  if (Number(capped.toFixed(3)) === capped) return capped;
  const scaled = capped * 1000;
  return Number.isFinite(scaled) ? Math.round(scaled) / 1000 : capped;
};

export function movedOn(piece, source) {
  if (!isObj(piece) || !isObj(source)) return false;

  // Never bought apart: its units are still counted in what is owed for the source.
  if (read(piece, 'owed') !== true) return false;

  const pieceOffer = mark(read(piece, 'offerId'));
  const sourceOffer = mark(read(source, 'offerId'));
  if (pieceOffer && sourceOffer && pieceOffer !== sourceOffer) return true;

  const pieceDeal = mark(read(piece, 'dealId'));
  const sourceDeal = mark(read(source, 'dealId'));
  if (pieceDeal && sourceDeal) return pieceDeal !== sourceDeal;

  const pieceBill = mark(read(piece, 'billNo'));
  const sourceBill = mark(read(source, 'billNo'));
  if (pieceBill && sourceBill) return pieceBill !== sourceBill && pieceBill !== mark(read(source, 'earlierBillNo'));

  return false;
}

export function planLeaving(piece, source) {
  if (!isObj(piece)) return { goesBack: false, keepOwed: 0, takeOff: 0 };

  const open = isObj(source) && read(source, 'open') === true;
  if (open && !movedOn(piece, source)) return { goesBack: true, keepOwed: 0, takeOff: 0 };

  const count = units(read(piece, 'count'));
  const released = units(read(piece, 'released'));
  const delivered = Math.min(units(read(piece, 'arrived')), count);
  return { goesBack: false, keepOwed: round(delivered + released), takeOff: open ? round(count + released) : 0 };
}
