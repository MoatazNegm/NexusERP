// t158: the one place where an order line without a number gets its number (orderNumber, `<order number>-<n>`).
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const asNumberText = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : null);

// Gives each line of the order that has no number the number `<internalOrderNumber>-<n>`: n starts at the place of the line in the list (the
// first is 1; entries that are no line count too) and goes up until no line of the order has that number. A line that has a number keeps it,
// also when two lines share one. Returns true when a number was given.
export function numberLines(order) {
  if (!isObject(order) || !order.internalOrderNumber || !Array.isArray(order.items)) return false;
  const taken = new Set();
  for (const line of order.items) {
    const number = isObject(line) ? asNumberText(line.orderNumber) : null;
    if (number !== null) taken.add(number);
  }
  let given = false;
  order.items.forEach((line, idx) => {
    if (!isObject(line) || line.orderNumber) return;
    let n = idx + 1;
    while (taken.has(`${order.internalOrderNumber}-${n}`.trim())) n += 1;
    line.orderNumber = `${order.internalOrderNumber}-${n}`;
    taken.add(line.orderNumber.trim());
    given = true;
  });
  return given;
}
