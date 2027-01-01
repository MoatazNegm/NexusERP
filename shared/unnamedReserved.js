const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const OWNED = ['status', 'poNumber', 'sendPoId', 'source'];
const EXACT = [...LINK, ...OWNED, 'description', 'componentNumber'];

const text = (v) => (v === null || v === undefined ? '' : String(v).trim());
const value = (part, field) => (field === 'status' || field === 'source' ? text(part[field]).toUpperCase() : text(part[field]));
const equal = (a, b, ...fields) => fields.every((field) => value(a, field) === value(b, field));
const equalAndSet = (a, b, field) => equal(a, b, field) && value(a, field) !== '';
const blankId = (part) => text(part.id) === '';

const sameSource = (a, b) => equalAndSet(a, b, 'allocatedFromStockOrderId') && equal(a, b, 'allocatedFromStockCompId');
const sameName = (a, b) => equalAndSet(a, b, 'description') || equalAndSet(a, b, 'componentNumber');
const fresh = (part) => [...LINK, 'poNumber'].every((field) => value(part, field) === '')
  && (['', 'NEW', 'PENDING_OFFER'].includes(value(part, 'status')) || (value(part, 'status') === 'RESERVED' && value(part, 'source') === 'STOCK'));

// s: stored part, c: sent part. The order is the order of the rounds.
const ROUNDS = [
  (s, c) => blankId(c) && equal(s, c, ...EXACT, 'quantity'),
  (s, c) => blankId(c) && equal(s, c, ...EXACT),
  (s, c) => sameSource(s, c) && sameName(s, c) && equal(s, c, 'poNumber'),
  (s, c) => sameSource(s, c) && sameName(s, c),
  (s, c) => sameSource(s, c),
  (s, c) => sameName(s, c) && equal(s, c, ...OWNED, 'quantity'),
  (s, c) => sameName(s, c) && equal(s, c, ...OWNED),
  (s, c) => sameName(s, c) && equal(s, c, 'poNumber'),
  (s, c) => sameName(s, c) && !fresh(c),
  (s, c) => equalAndSet(s, c, 'poNumber'),
];
const FIRST_UNSURE_ROUND = 5; // index of round 6

const isPlain = (v) => Boolean(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const partsOf = (lines) => (Array.isArray(lines) ? lines : [])
  .flatMap((line) => (isPlain(line) && Array.isArray(line.components) ? line.components.filter(isPlain) : []));

export const checkUnnamedReserved = (storedLines, sentLines, isReserved) => {
  const result = { links: [], changed: [], unsure: [] };
  const allStored = partsOf(storedLines);
  const stored = allStored.filter(blankId).map((part) => ({ part, reserved: Boolean(isReserved(part)), sent: null, round: -1 }));
  if (!stored.some((entry) => entry.reserved)) return result;

  const storedIds = new Set(allStored.map((part) => text(part.id)));
  const free = partsOf(sentLines).filter((part) => blankId(part) || !storedIds.has(text(part.id)));
  ROUNDS.forEach((fits, round) => {
    for (const entry of stored) {
      if (entry.sent) continue;
      const at = free.findIndex((candidate) => fits(entry.part, candidate));
      if (at >= 0) Object.assign(entry, { sent: free.splice(at, 1)[0], round });
    }
  });

  const removed = stored.filter((entry) => entry.reserved && !entry.sent);
  for (const { part, reserved, sent, round } of stored) {
    if (!reserved || !sent) continue;
    const pair = { stored: part, sent };
    if (!equal(part, sent, ...LINK) || !blankId(sent)) result.links.push({ ...pair });
    const fields = OWNED.filter((field) => !equal(part, sent, field));
    if (fields.length) result.changed.push({ ...pair, fields });
    if (round >= FIRST_UNSURE_ROUND && removed.some((other) => !sameSource(other.part, part) && ROUNDS[round](other.part, sent))) {
      result.unsure.push({ ...pair });
    }
  }
  return result;
};
