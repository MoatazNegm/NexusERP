// t158: takes the entries out of an order's lines that are no line (empty or a plain value: they made every read of the data file fail) and
// notes each one, with its value and place, in the order's history. An object or a list in the lines never failed and stays.
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNoLine = (v) => v === null || ['number', 'string', 'boolean'].includes(typeof v);

// Returns true when something was taken out; the caller saves. `at` is the time of the history entries.
export function dropNonLines(db, at) {
  if (!isObject(db) || !Array.isArray(db.orders)) return false;
  let removed = false;
  for (const order of db.orders) {
    if (!isObject(order) || !Array.isArray(order.items) || !order.items.some(isNoLine)) continue;
    removed = true;
    // The list that is there is added to, never replaced: it may remember an older stored value (storedHistory.js).
    if (!Array.isArray(order.logs)) order.logs = [];
    const kept = [];
    order.items.forEach((line, i) => {
      if (isNoLine(line)) {
        const message = `Entry ${i + 1} of the order lines was no line and was removed: ${JSON.stringify(line)}`;
        order.logs.push({ timestamp: at, message, status: order.status, user: 'System' });
        return;
      }
      // Numbered here, from the stored place, before the list gets shorter (same test as reconcileStockAllocations).
      if (order.internalOrderNumber && isObject(line) && !line.orderNumber) line.orderNumber = `${order.internalOrderNumber}-${i + 1}`;
      kept.push(line);
    });
    order.items = kept;
  }
  return removed;
}
