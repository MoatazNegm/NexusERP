// A part that nobody was named for is a plain cost once its line is a service line, no longer money owed to a supplier.
import { matchParts } from './matchParts.js';
import { supplierOwed, stockPayee } from './owedRouteBase.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isMissing = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const textOf = (v) => (typeof v === 'string' || Number.isFinite(v) ? String(v).trim() : '');
const isService = (line) => typeof line.productionType === 'string' && line.productionType.trim().toUpperCase() === 'OUTSOURCING';

// A field that cannot be read is odd, not missing.
const read = (part, field) => {
  try {
    return part[field];
  } catch {
    return NaN;
  }
};
const hasNobody = (part) => read(part, 'source') === 'PROCUREMENT'
  && ['supplierId', 'supplierName', 'poNumber'].every((field) => isMissing(read(part, field)));

// The part itself, or a copy without the fields that cannot be read: matching reads them all.
const readable = (part) => {
  const fields = Object.keys(part);
  const copy = {};
  let whole = true;
  for (const field of fields) {
    try {
      copy[field] = part[field];
    } catch {
      whole = false;
    }
  }
  return whole ? part : copy;
};

// Map(entry for matchParts -> its part)
const entriesOf = (line) => new Map((Array.isArray(line.components) ? line.components : []).flatMap((part, at) => (isObject(part)
  ? [[{ part: readable(part), key: textOf(read(part, 'id')), here: true, at }, part]] : [])));

// A share of a purchase for stock that names its supplier is no plain cost: that supplier is owed the units.
const owedThroughStock = (order, part, orders) => {
  try {
    return stockPayee(order, part, orders);
  } catch {
    return true;
  }
};

const amountOwed = (order, part, orders) => {
  try {
    const amount = supplierOwed(order, part, orders);
    return Number.isFinite(amount) && amount > 0 ? amount : 0;
  } catch {
    return 0;
  }
};

// Marks the parts of `line`, which just became a service line, that nobody was named for. Returns [{ name, amount }] for those on which
// money was owed until now.
export const markServiceCost = (storedOrder, storedLine, line, orders) => {
  if (!isObject(storedLine) || !isObject(line) || !isService(line) || isService(storedLine)) return [];
  const stored = entriesOf(storedLine);
  const sent = entriesOf(line);
  const pairs = matchParts([...stored.keys()], [...sent.keys()]);
  const marked = [];
  for (const [entry, part] of sent) {
    const was = stored.get(pairs.get(entry));
    if (was && isMissing(read(was, 'status')) && hasNobody(was) && hasNobody(part)
      && !owedThroughStock(storedOrder, was, orders)) marked.push({ part, was });
  }
  // The amounts come first: both lines may hold the same parts, and the mark changes what is owed.
  const left = marked.map(({ part, was }) => ({
    name: textOf(read(part, 'description')) || textOf(read(part, 'id')) || 'part',
    amount: amountOwed(storedOrder, was, orders),
  })).filter(({ amount }) => amount > 0);
  for (const { part } of marked) part.isOutsourcingRequest = true;
  return left;
};

const NAMED = 3;

// The text for a log entry about that list, '' when there is nothing to say.
export const serviceCostText = (left) => {
  const costs = Array.isArray(left) ? left.filter(isObject) : [];
  if (!costs.length) return '';
  const names = costs.slice(0, NAMED).map(({ name, amount }) => `"${String(name).replace(/[\r\n\u2028\u2029]+/g, ' ')}" (${amount.toFixed(2)})`);
  const more = costs.length > NAMED ? ` and ${costs.length - NAMED} more` : '';
  const total = costs.reduce((sum, { amount }) => sum + amount, 0);
  return `no supplier on ${names.join(', ')}${more}: a contract cost, no longer a supplier payable (total ${total.toFixed(2)}).`;
};
