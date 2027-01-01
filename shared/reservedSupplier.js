const KEYS = ['supplierId', 'supplierName'];

const isPlainObject = (value) => value !== null && typeof value === 'object'
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const isBlank = (value) => value === undefined || value === null
  || (typeof value === 'string' && value.trim() === '');
const isSame = (a, b) => (isBlank(a) && isBlank(b)) || a === b;
const own = (part, key) => (Object.hasOwn(part, key) ? part[key] : undefined);

// A reserved part's supplier belongs to another record: what a caller sends for it does not count.
export const keepReservedSuppliers = (pairs, isReserved) => {
  let count = 0;
  for (const [sent, stored] of pairs) {
    if (!isPlainObject(sent) || !isPlainObject(stored) || !isReserved(stored)) continue;
    let lost = false;
    for (const key of KEYS) {
      if (!isSame(own(sent, key), own(stored, key))) lost = true;
      if (Object.hasOwn(stored, key)) sent[key] = stored[key];
      else delete sent[key];
    }
    if (lost) count += 1;
  }
  return count;
};

export const dropReservedSupplier = (stored, updates, isReserved) => {
  if (!isPlainObject(stored) || !isPlainObject(updates) || !isReserved(stored)) return false;
  if (updates === stored) return false; // deleting here would remove stored data
  let lost = false;
  for (const key of KEYS) {
    if (!Object.hasOwn(updates, key)) continue;
    if (!isSame(updates[key], own(stored, key))) lost = true;
    delete updates[key];
  }
  return lost;
};
