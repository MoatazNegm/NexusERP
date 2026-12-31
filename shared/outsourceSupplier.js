// A line that becomes OUTSOURCING gives up the supplier and the order number of its parts that are not bought yet
// (the number moves to releasedPoNumber), except where an amount is due on the stored part that the sent one stands for.
import { supplierOwed } from './owedRouteBase.js'; // the amount set-production-type refuses on
import { matchParts } from './matchParts.js';

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' || Number.isFinite(v);
const isFilled = (v) => isText(v) && String(v).trim() !== '';
const normal = (v) => (typeof v === 'string' ? v.trim().toUpperCase() : '');

const isOutsourcing = (l) => normal(l.productionType) === 'OUTSOURCING';
const LINE_TYPES = ['MANUFACTURING', 'TRADING', 'OUTSOURCING'];

export const linesWithId = (order, id) => (Array.isArray(order?.items)
  ? order.items.filter((l) => isPlainObject(l) && l.id === id) : []);

// Changes `line` in place. A type identical to one in `storedLines` is older data sent back: it stays.
export const capitaliseType = (line, storedLines = []) => {
  if (!isPlainObject(line) || !LINE_TYPES.includes(normal(line.productionType))) return;
  if (storedLines.some((s) => s.productionType === line.productionType)) return;
  line.productionType = normal(line.productionType);
};

// Parts without an id count as sharing one.
const idKey = (part) => (isText(part.id) ? String(part.id) : '');

const isEmpty = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

// An order number tells that a part is bought only where the status is empty.
const isNotBought = ({ status, poNumber }) => ['NEW', 'PENDING_OFFER'].includes(normal(status)) || (isEmpty(status) && isEmpty(poNumber));

// Takes the supplier and the order number off a part; false when it has neither.
const release = (part) => {
  const hasNumber = isFilled(part.poNumber);
  if (!hasNumber && !isFilled(part.supplierId) && !isFilled(part.supplierName)) return false;
  delete part.supplierId;
  delete part.supplierName;
  if (hasNumber) {
    part.releasedPoNumber = part.poNumber;
    delete part.poNumber;
  }
  return true;
};

const listOf = (holder, name) => (isPlainObject(holder) && Array.isArray(holder[name]) ? holder[name] : []);

const isDue = (order, part) => {
  try {
    return supplierOwed(order, part) > 0;
  } catch {
    return false;
  }
};

// The line of the stored order that storedLine stands for.
const findLine = (items, storedLine) => items.find((r) => r === storedLine)
  ?? items.find((r) => isPlainObject(r) && isFilled(r.id) && isFilled(storedLine.id)
    && String(r.id) === String(storedLine.id));

// One entry per plain-object part of the lines, those of `first` ahead of the others.
const entriesOf = (first, lines, extra) => [first, ...lines.filter((l) => l !== first)].flatMap((l) => (
  listOf(l, 'components').flatMap((part, at) => (isPlainObject(part)
    ? [{ part, key: idKey(part), here: l === first, at, ...extra(part) }] : []))));

const namesSupplier = (part) => isFilled(part.supplierId) || isFilled(part.supplierName);

// Whether the stored part has a supplier that the sent part standing for it may take over: it names one, and a part
// from the own store that becomes an acquired one does not bring it along.
const hasCountingSupplier = (storedPart, part) => isPlainObject(storedPart) && namesSupplier(storedPart)
  && (storedPart.source !== 'STOCK' || part.source === 'STOCK');

// Deletes both keys, whatever they hold. Returns 1 when a supplier was named, else 0: blank keys are no supplier to tell of.
const removeSupplierKeys = (part) => {
  const named = namesSupplier(part);
  delete part.supplierId;
  delete part.supplierName;
  return named ? 1 : 0;
};

// The rule for a part that stands for a stored one, used by both writes. The order number is not touched: poFieldsKeepStored
// (shared/orderPermissions.js) has given the part the stored one already.
const applyStoredRule = (storedPart, part) => (
  hasCountingSupplier(storedPart, part) ? 0 : removeSupplierKeys(part));

// Whether a sent part keeps its supplier, given the stored entry it stands for (if any).
const keepsSupplier = (t, s, hereStored) => {
  if (s) {
    if (s.due) return true;
    if (s.here) return s.keep;
    return !isNotBought(t.part);
  }
  const sameKey = hereStored.filter((e) => e.key === t.key);
  if (sameKey.length && !sameKey.some((e) => e.keep)) return false;
  return !isNotBought(t.part);
};

export const dropSupplierOnOutsourcing = (storedLine, line, storedOrder = { items: [storedLine] }, order = { items: [line] }, match = matchParts) => {
  if (!isPlainObject(storedLine) || !isPlainObject(line) || !Array.isArray(line.components)) return 0;
  if (line.productionType === storedLine.productionType) return 0;
  if (!isOutsourcing(line) || storedLine.productionType === 'OUTSOURCING') return 0;
  const storedLines = listOf(storedOrder, 'items');
  const stored = entriesOf(findLine(storedLines, storedLine) ?? storedLine, storedLines, (part) => {
    const due = isDue(storedOrder, part);
    return { due, keep: due || !isNotBought(part) };
  });
  const sent = entriesOf(line, listOf(order, 'items'), () => ({}));
  const pairs = match(stored, sent);
  const hereStored = stored.filter((e) => e.here);
  const kept = new Set();
  for (const t of sent) {
    if (!t.here || t.part.source === 'STOCK') continue;
    if (keepsSupplier(t, pairs instanceof Map ? pairs.get(t) : undefined, hereStored)) kept.add(t.part);
  }
  let changed = 0;
  for (const part of line.components) {
    if (!isPlainObject(part) || part.source === 'STOCK' || kept.has(part)) continue;
    if (release(part)) changed += 1;
  }
  return changed;
};

// On an OUTSOURCING line, a sent part that stands for a stored part of the same line, or for one of another line that
// is bought or on which an amount is due, keeps the supplier it is sent with only if that stored part has a supplier that
// counts: so an old copy of the part, saved late, does not bring its supplier back. Any other sent part gives up its
// supplier and order number unless it is from the own store. A change of type is not handled here.
export const dropSupplierOnAddedParts = (storedLine, line, storedOrder, order, match = matchParts) => {
  if (!isPlainObject(line) || !Array.isArray(line.components) || line.productionType !== 'OUTSOURCING') return 0;
  if (storedLine !== undefined && storedLine?.productionType !== 'OUTSOURCING') return 0;
  const storedLines = listOf(storedOrder, 'items');
  const sameLine = storedLine && (findLine(storedLines, storedLine) ?? storedLine);
  const stored = entriesOf(sameLine, storedLines, (part) => (
    { keep: isDue(storedOrder, part) || !isNotBought(part) }));
  const sent = entriesOf(line, listOf(order, 'items'), () => ({}));
  const pairs = match(stored, sent);
  const standsFor = new Map(); // sent part -> the stored part it stands for
  for (const t of sent) {
    const s = t.here ? pairs.get(t) : undefined;
    if (s && (s.here || s.keep)) standsFor.set(t.part, s.part);
  }
  let changed = 0;
  for (const part of line.components) {
    if (!isPlainObject(part)) continue;
    if (standsFor.has(part)) changed += applyStoredRule(standsFor.get(part), part);
    else if (part.source !== 'STOCK' && release(part)) changed += 1;
  }
  return changed;
};

// The same rule for one part that is updated in place: `storedPart` is the part as it was, `part` as it is now.
export const dropSupplierOnUpdatedPart = (line, storedPart, part) => {
  if (!isPlainObject(line) || line.productionType !== 'OUTSOURCING' || !isPlainObject(part)) return 0;
  return applyStoredRule(storedPart, part);
};
