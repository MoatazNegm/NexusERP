import { matchParts } from './matchParts.js';
import { supplierOwed, fromStock } from './owedRouteBase.js';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const isMissing = (value) =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

const asText = (value) => {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
};

const componentsOf = (line) => {
  if (!isObject(line) || !Array.isArray(line.components)) return [];
  return line.components;
};

const entryOf = (part, at) => ({ part, key: asText(part.id), here: true, at });

const isBareProcurement = (part) =>
  part.source === 'PROCUREMENT' &&
  isMissing(part.supplierId) &&
  isMissing(part.supplierName) &&
  isMissing(part.poNumber);

const stockPartsFor = (storedPart, orders) => {
  const list = Array.isArray(orders) ? orders : [];
  const stockOrder = list.find(
    (order) => isObject(order) && order.id === storedPart.allocatedFromStockOrderId
  );
  if (!stockOrder) return [];
  const lines = Array.isArray(stockOrder.items) ? stockOrder.items : [];
  const compId = storedPart.allocatedFromStockCompId;
  const takeAll = isMissing(compId);
  const parts = [];
  for (const stockLine of lines) {
    for (const part of componentsOf(stockLine)) {
      if (!isObject(part)) continue;
      if (takeAll || part.id === compId) parts.push(part);
    }
  }
  return parts;
};

const supplierFieldsFrom = (stockParts) => {
  const named = stockParts.find((part) => !isMissing(part.supplierId) || !isMissing(part.supplierName));
  if (named) {
    const fields = {};
    if (!isMissing(named.supplierId)) fields.supplierId = named.supplierId;
    if (!isMissing(named.supplierName)) fields.supplierName = named.supplierName;
    return fields;
  }
  const ordered = stockParts.find((part) => !isMissing(part.poNumber));
  if (ordered) return { poNumber: ordered.poNumber };
  return null;
};

export const nameShareSupplier = (storedOrder, storedLine, line, orders) => {
  if (!isObject(line) || !isObject(storedLine)) return [];
  if (typeof line.productionType !== 'string' ||
      line.productionType.trim().toUpperCase() !== 'OUTSOURCING') {
    return [];
  }

  const storedComponents = componentsOf(storedLine);
  const lineComponents = componentsOf(line);

  const storedParts = storedComponents.filter(isObject);
  if (!storedParts.some(isBareProcurement)) return [];

  const storedEntries = [];
  storedComponents.forEach((part, at) => {
    if (isObject(part)) storedEntries.push(entryOf(part, at));
  });
  const sentEntries = [];
  lineComponents.forEach((part, at) => {
    if (isObject(part)) sentEntries.push(entryOf(part, at));
  });
  if (sentEntries.length === 0) return [];

  const matches = matchParts(storedEntries, sentEntries);

  const changes = [];
  for (const sent of sentEntries) {
    const stored = matches.get(sent);
    if (!stored) continue;
    const storedPart = stored.part;
    const newPart = sent.part;

    if (!isBareProcurement(storedPart)) continue;
    if (!isBareProcurement(newPart)) continue;

    let reallyFromStock;
    try {
      reallyFromStock = fromStock(storedOrder, storedPart, orders);
    } catch {
      reallyFromStock = false;
    }
    if (!reallyFromStock) continue;

    let amount;
    try {
      amount = supplierOwed(storedOrder, storedPart, orders);
    } catch {
      continue;
    }
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const fields = supplierFieldsFrom(stockPartsFor(storedPart, orders));
    if (!fields) continue;

    changes.push({ newPart, fields, amount });
  }

  const result = [];
  for (const { newPart, fields, amount } of changes) {
    if (Object.prototype.hasOwnProperty.call(fields, 'supplierId')) {
      newPart.supplierId = fields.supplierId;
    }
    if (Object.prototype.hasOwnProperty.call(fields, 'supplierName')) {
      newPart.supplierName = fields.supplierName;
    }
    if (Object.prototype.hasOwnProperty.call(fields, 'poNumber')) {
      newPart.poNumber = fields.poNumber;
    }

    const name = asText(newPart.description) || asText(newPart.id) || 'part';
    const payee = asText(fields.supplierName) || asText(fields.supplierId) || asText(fields.poNumber);
    result.push({ name, amount, payee });
  }
  return result;
};

const oneLine = (value) => {
  const text = typeof value === 'string'
    ? value
    : (typeof value === 'number' && Number.isFinite(value) ? String(value) : '');
  return text.replace(/\r\n|[\r\n\u2028\u2029]/g, ' ');
};

export const shareSupplierText = (named) => {
  if (!Array.isArray(named) || named.length === 0) return '';

  const items = named.map((entry) => {
    const item = isObject(entry) ? entry : {};
    const amount = typeof item.amount === 'number' && Number.isFinite(item.amount) ? item.amount : 0;
    return { name: oneLine(item.name), payee: oneLine(item.payee), amount };
  });

  const total = items.reduce((sum, item) => sum + item.amount, 0);
  const shown = items.slice(0, 3)
    .map((item) => `"${item.name}" (${item.amount.toFixed(2)}, ${item.payee})`)
    .join(', ');
  const more = items.length > 3 ? ` and ${items.length - 3} more` : '';
  return `still owed to the supplier of the stock purchase: ${shown}${more} (total ${total.toFixed(2)}).`;
};
