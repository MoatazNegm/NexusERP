// Keeps the supplier of every unit of stock. Pure functions, no imports.
// The stored fields and the rules are described in DEVELOPMENT.md (stock per supplier).

// Quantities have 3 decimals; a missing or unreadable one counts as 0.
function round(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 || 0 : 0;
}

// null = no supplier recorded. Ids are compared as text.
function idKey(id) {
  return id === null || id === undefined || id === '' ? null : String(id);
}

// Old records hold the figure in `quantity`.
function stockOf(item) {
  return round(item?.quantityInStock ?? item?.quantity);
}

function newLot(supplierId, supplierName) {
  const unrecorded = idKey(supplierId) === null;
  return {
    supplierId: unrecorded ? null : supplierId,
    supplierName: unrecorded ? '' : supplierName || '',
    quantity: 0,
    reserved: 0,
  };
}

function findLot(lots, supplierId) {
  const key = idKey(supplierId);
  return lots.find((lot) => idKey(lot.supplierId) === key);
}

function lotFor(lots, supplierId, supplierName) {
  let lot = findLot(lots, supplierId);
  if (!lot) {
    lot = newLot(supplierId, supplierName);
    lots.push(lot);
  }
  return lot;
}

function total(lots, field) {
  return round(lots.reduce((sum, lot) => sum + lot[field], 0));
}

// Makes a working list of lots follow the rules for the given stock figure:
// extra stock goes to the unrecorded lot, missing stock leaves in list order.
function fit(lots, stock, quantityReserved) {
  const target = Math.max(0, stock);
  let diff = round(target - total(lots, 'quantity'));
  if (diff > 0) {
    const lot = lotFor(lots, null);
    lot.quantity = round(lot.quantity + diff);
  }
  for (const lot of lots) {
    if (diff >= 0) break;
    const gone = Math.min(lot.quantity, -diff);
    lot.quantity = round(lot.quantity - gone);
    diff = round(diff + gone);
  }

  for (const lot of lots) lot.reserved = Math.max(0, Math.min(lot.reserved, lot.quantity));
  const wanted = Math.min(Math.max(0, round(quantityReserved)), target);
  let short = round(wanted - total(lots, 'reserved'));
  for (const lot of lots) {
    if (short === 0) break;
    const change = short > 0
      ? Math.min(short, round(lot.quantity - lot.reserved))
      : -Math.min(-short, lot.reserved);
    lot.reserved = round(lot.reserved + change);
    short = round(short - change);
  }
  return lots.filter((lot) => lot.quantity > 0);
}

// A working copy of the record's lots, one per supplier, matching its figures.
function workingLots(item) {
  const lots = [];
  for (const stored of Array.isArray(item.supplierLots) ? item.supplierLots : []) {
    if (!stored) continue; // an empty entry (hand-edited backup) must not stop every save
    const lot = lotFor(lots, stored.supplierId, stored.supplierName);
    lot.quantity = round(lot.quantity + Math.max(0, round(stored.quantity)));
    lot.reserved = round(lot.reserved + Math.max(0, round(stored.reserved)));
  }
  return fit(lots, stockOf(item), item.quantityReserved);
}

function save(item, lots, stock) {
  item.supplierLots = fit(lots, stock, item.quantityReserved);
  item.quantityInStock = stock;
  delete item.quantity;
}

// Adds units to the lots and returns the new stock figure. A shortage (figure
// below zero) is filled first; the lot gets only what ends up above zero.
function add(lots, stock, supplierId, supplierName, qty) {
  const after = round(stock + qty);
  const gain = round(Math.max(0, after) - Math.max(0, stock));
  if (gain > 0) {
    const lot = lotFor(lots, supplierId, supplierName);
    lot.quantity = round(lot.quantity + gain);
    if (idKey(supplierId) !== null && supplierName) lot.supplierName = supplierName;
  }
  return after;
}

export function lotsOf(item) {
  const stock = stockOf(item);
  if (stock <= 0) return [];
  if (Array.isArray(item.supplierLots)) return item.supplierLots.map((lot) => ({ ...lot }));
  return workingLots(item);
}

export function receiveLot(item, supplier, qty) {
  const amount = round(qty);
  if (amount <= 0) return;
  const lots = workingLots(item);
  const stock = add(lots, stockOf(item), supplier?.id ?? null, supplier?.name, amount);
  save(item, lots, stock);
}

export function takeLots(item, qty, supplierId) {
  const amount = round(qty);
  if (amount <= 0) return [];
  const stock = stockOf(item);
  const lots = workingLots(item);
  let pool = lots;
  if (supplierId !== undefined) {
    const lot = findLot(lots, supplierId);
    if (!lot || lot.quantity < amount) {
      const held = lot ? lot.quantity : 0;
      const error = new Error(`Not enough stock from this supplier: ${held} held, ${amount} asked.`);
      error.errorAr = `\u0627\u0644\u0643\u0645\u064a\u0629 \u0645\u0646 \u0647\u0630\u0627 \u0627\u0644\u0645\u0648\u0631\u062f \u063a\u064a\u0631 \u0643\u0627\u0641\u064a\u0629: \u0627\u0644\u0645\u062a\u0627\u062d ${held} \u0648\u0627\u0644\u0645\u0637\u0644\u0648\u0628 ${amount}.`;
      throw error;
    }
    pool = [lot];
  }

  // Reserved units leave first, then the rest, both in list order.
  const out = new Map();
  let need = amount;
  for (const reservedPass of [true, false]) {
    for (const lot of pool) {
      const part = Math.min(need, reservedPass ? lot.reserved : lot.quantity);
      if (part <= 0) continue;
      lot.quantity = round(lot.quantity - part);
      lot.reserved = Math.max(0, round(lot.reserved - part));
      out.set(lot, round((out.get(lot) || 0) + part));
      need = round(need - part);
    }
  }
  if (out.size === 0) return [];

  const taken = lots.filter((lot) => out.has(lot)).map((lot) => ({
    supplierId: lot.supplierId,
    supplierName: lot.supplierName,
    quantity: out.get(lot),
  }));
  save(item, lots, round(stock - (amount - need)));
  return taken;
}

export function returnLots(item, taken, qty) {
  if (!Array.isArray(taken)) return 0;
  let left = qty === undefined ? Infinity : round(qty);
  let returned = 0;
  let stock = stockOf(item);
  const lots = workingLots(item);
  // Last taken goes back first.
  for (let i = taken.length - 1; i >= 0 && left > 0; i -= 1) {
    const entry = taken[i];
    const held = Math.max(0, round(entry?.quantity));
    const part = Math.min(held, left);
    if (part > 0) {
      const lot = findLot(lots, entry.supplierId);
      stock = add(lots, stock, entry.supplierId, lot?.supplierName || entry.supplierName, part);
      entry.quantity = round(held - part);
      returned = round(returned + part);
      if (left !== Infinity) left = round(left - part);
    }
    if (part === held) taken.splice(i, 1);
  }
  if (returned > 0) save(item, lots, stock);
  return returned;
}

export function syncLots(item) {
  if (!Array.isArray(item?.supplierLots)) return;
  save(item, workingLots(item), stockOf(item));
}

export function lotQuantity(item, supplierId) {
  const key = idKey(supplierId);
  return round(lotsOf(item)
    .filter((lot) => idKey(lot.supplierId) === key)
    .reduce((sum, lot) => sum + round(lot.quantity), 0));
}

export function supplierRef(suppliers, id) {
  const key = idKey(id);
  if (key === null || !Array.isArray(suppliers)) return null;
  const found = suppliers.find((supplier) => idKey(supplier?.id) === key);
  return found ? { id: found.id, name: found.name } : null;
}

export function supplierRefusal(suppliers, id) {
  if (supplierRef(suppliers, id)) return null;
  if (idKey(id) === null) {
    return {
      error: 'Choose a supplier.',
      errorAr: '\u0627\u062e\u062a\u0631 \u0627\u0644\u0645\u0648\u0631\u062f.',
    };
  }
  return {
    error: 'This supplier is not on the supplier list.',
    errorAr: '\u0647\u0630\u0627 \u0627\u0644\u0645\u0648\u0631\u062f \u063a\u064a\u0631 \u0645\u0648\u062c\u0648\u062f \u0641\u064a \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0648\u0631\u062f\u064a\u0646.',
  };
}
