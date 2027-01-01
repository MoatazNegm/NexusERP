function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asList(value) {
  return Array.isArray(value) ? value : [];
}

function toQty(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (text === '') return 0;
    const number = Number(text);
    return Number.isFinite(number) && number > 0 ? number : 0;
  }
  return 0;
}

function idText(value) {
  if (typeof value === 'string') return value === '' ? null : value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  return null;
}

function pairKey(orderId, partId) {
  return JSON.stringify([idText(orderId), idText(partId)]);
}

function rowKey(row) {
  return JSON.stringify([
    idText(row.stockOrderId),
    idText(row.stockPartId),
    idText(row.entryId),
    toQty(row.qty),
    row.frozen === true ? 1 : row.frozen === false ? 0 : null
  ]);
}

function partsOfLines(order) {
  const result = [];
  if (!isObject(order)) return result;
  for (const line of asList(order.items)) {
    if (!isObject(line)) continue;
    for (const part of asList(line.components)) {
      if (isObject(part)) result.push(part);
    }
  }
  return result;
}

function newRows(before, after) {
  const remaining = new Map();
  if (isObject(before)) {
    for (const row of asList(before.allocHeldOnCancel)) {
      if (!isObject(row)) continue;
      const key = rowKey(row);
      remaining.set(key, (remaining.get(key) || 0) + 1);
    }
  }
  const added = [];
  if (isObject(after)) {
    for (const row of asList(after.allocHeldOnCancel)) {
      if (!isObject(row)) continue;
      const key = rowKey(row);
      const count = remaining.get(key) || 0;
      if (count > 0) {
        remaining.set(key, count - 1);
      } else {
        added.push(row);
      }
    }
  }
  return added;
}

export function unitsToTakeOff(before, after, rules) {
  const groups = new Map();
  const beforeParts = partsOfLines(before);

  for (const part of beforeParts) {
    const counted = toQty(rules.counted(part, before));
    if (!(counted > 0)) continue;
    const source = rules.source(part);
    if (!source) continue;

    const key = pairKey(part.allocatedFromStockOrderId, part.allocatedFromStockCompId);
    let group = groups.get(key);
    if (!group) {
      group = {
        order: source.order,
        part: source.part,
        counted: 0,
        arrived: 0,
        recorded: 0,
        ids: new Set()
      };
      groups.set(key, group);
    }

    group.counted += counted;
    const arrived = toQty(rules.arrived(part, before));
    group.arrived += Math.min(arrived, counted);
    const id = idText(part.id);
    if (id !== null) group.ids.add(id);
  }

  if (groups.size === 0) return [];

  for (const part of partsOfLines(after)) {
    const key = pairKey(part.allocatedFromStockOrderId, part.allocatedFromStockCompId);
    const group = groups.get(key);
    if (!group) continue;
    group.counted -= toQty(rules.counted(part, after));
    group.recorded += toQty(rules.arrived(part, after));
  }

  for (const row of newRows(before, after)) {
    if (row.frozen !== true) continue;
    const key = pairKey(row.stockOrderId, row.stockPartId);
    const group = groups.get(key);
    if (!group) continue;
    group.counted -= toQty(row.qty);
    const entryId = idText(row.entryId);
    if (entryId !== null) group.ids.add(entryId);
  }

  const beforeKeepIds = new Set();
  if (isObject(before)) {
    for (const part of asList(before.keptSupplierPos)) {
      if (!isObject(part)) continue;
      const id = idText(part.id);
      if (id !== null) beforeKeepIds.add(id);
    }
  }

  if (isObject(after)) {
    for (const part of asList(after.keptSupplierPos)) {
      if (!isObject(part)) continue;
      const key = pairKey(part.allocatedFromStockOrderId, part.allocatedFromStockCompId);
      const group = groups.get(key);
      if (!group) continue;
      const id = idText(part.id);
      if (id !== null && beforeKeepIds.has(id)) continue;
      group.recorded += toQty(part.quantity);
    }
  }

  const beforeId = isObject(before) ? idText(before.id) : null;
  if (beforeId !== null) {
    for (const group of groups.values()) {
      if (!isObject(group.order)) continue;
      for (const part of asList(group.order.keptSupplierPos)) {
        if (!isObject(part)) continue;
        const fromOrder = idText(part.keptFromOrderId);
        const fromEntry = idText(part.keptFromEntryId);
        if (fromOrder === null || fromEntry === null) continue;
        if (fromOrder !== beforeId) continue;
        if (!group.ids.has(fromEntry)) continue;
        group.recorded += toQty(part.quantity);
      }
    }
  }

  const result = [];
  for (const group of groups.values()) {
    const unrecorded = Math.max(0, group.arrived - group.recorded);
    let units = group.counted - unrecorded;
    const allocated = toQty(group.part && group.part.allocatedQty);
    if (units > allocated) units = allocated;
    units = Math.round(units * 1000) / 1000;
    if (units > allocated) units = Math.floor(allocated * 1000) / 1000;
    if (units > 0) {
      result.push({ order: group.order, part: group.part, units });
    }
  }

  return result;
}
