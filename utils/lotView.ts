// Stock per supplier: the screen logic (fields: DEVELOPMENT.md, stock per supplier). No runtime imports, so plain `node` (24+) can load it.
export const NO_SUPPLIER = '__none__';

const num = (v: any): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
/** A sum or remainder of quantities, rounded to 3 decimals (never -0): use it before a figure is compared or shown. */
export const round3 = (v: any): number => Math.round(num(v) * 1000) / 1000 || 0;
const text = (v: any): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** The filter value a lot belongs to. */
export function lotKey(lot: any): string { return text(lot?.supplierId) || NO_SUPPLIER; }

export function lotsOf(item: any): any[] {
  if (Array.isArray(item?.supplierLots)) return item.supplierLots.filter((l: any) => l && typeof l === 'object');
  const quantity = num(item?.quantityInStock);
  if (!round3(quantity)) return [];
  return [{ supplierId: null, supplierName: '', quantity: round3(quantity), reserved: round3(item?.quantityReserved) }];
}

/** The lots of an item that the supplier filter shows ('' = all). */
export function lotsForView(item: any, filter: string): any[] {
  const lots = lotsOf(item).map(l => ({ ...l, quantity: round3(l.quantity), reserved: round3(l.reserved) }))
    .filter(l => l.quantity || l.reserved);
  return filter ? lots.filter(l => lotKey(l) === filter) : lots;
}

const sumOf = (list: any[], field: string): number => round3(list.reduce((s, l) => s + num(l[field]), 0));

export function viewForSupplier(items: any[], filter: string): any[] {
  if (!filter) return items;
  const out: any[] = [];
  (Array.isArray(items) ? items : []).forEach(item => {
    const lots = lotsForView(item, filter);
    const quantity = sumOf(lots, 'quantity');
    const reserved = sumOf(lots, 'reserved');
    if (quantity !== 0 || reserved > 0) out.push({ ...item, quantityInStock: quantity, quantityReserved: reserved });
    // the server keeps no lot for a record below zero (shared/supplierStock.js): it is listed under "No supplier recorded" with its own figures
    else if (filter === NO_SUPPLIER && round3(item?.quantityInStock) < 0 && !lotsForView(item, '').length) {
      out.push({ ...item, quantityInStock: round3(item.quantityInStock), quantityReserved: round3(item.quantityReserved) });
    }
  });
  return out;
}

export function matchesSearch(item: any, query: string): boolean {
  const q = text(query).trim().toLowerCase();
  if (!q) return true;
  const values = [item?.sku, item?.description, item?.category, item?.unit, item?.location, item?.poNumber, item?.orderRef, item?.supplierName,
    ...lotsOf(item).map(l => l.supplierName)];
  return values.some(v => text(v).toLowerCase().includes(q));
}

/** One supplier's on hand and reserved of a stock record; null when the record is not at hand (never the whole stock). */
export function supplierStock(item: any, filter: string): { onHand: number; reserved: number } | null {
  if (!item) return null;
  const lots = lotsForView(item, filter);
  return { onHand: sumOf(lots, 'quantity'), reserved: sumOf(lots, 'reserved') };
}

// what has arrived of a bought part: its received quantity; a part stored without one counts only when its status says so,
// and never for a fully used part (a used part from stock can still be 'RESERVED')
const arrived = (part: any): number => {
  if (part?.receivedQty !== undefined && part?.receivedQty !== null && part?.receivedQty !== '') return round3(part?.receivedQty);
  if (part?.source === 'CONSUMED') return 0;
  return part?.status === 'RECEIVED' || part?.status === 'RESERVED' ? round3(part.quantity) : 0;
};

/** A bought part has a supplier or received units; every other part is a part from stock. */
const isBought = (part: any): boolean => part?.source !== 'STOCK' && (!!text(part?.supplierId) || arrived(part) > 0);

type Supply = { key: string; name: string; units: number };

const supplyOf = (from: any, units: number): Supply => {
  const key = lotKey(from);
  return { key, name: key === NO_SUPPLIER ? '' : text(from?.supplierName), units };
};

// one entry per supplier, rounded, nothing empty
const mergeSupply = (list: Supply[]): Supply[] => {
  const out: Supply[] = [];
  list.forEach(p => {
    const units = round3(p.units);
    if (!(units > 0)) return;
    const same = out.find(o => o.key === p.key);
    if (same) { same.units = round3(same.units + units); same.name = same.name || p.name; } else out.push({ ...p, units });
  });
  return out;
};

const unitsOf = (supply: Supply[]): number => round3(supply.reduce((n, p) => n + p.units, 0));

// takenSupplierLots (from the server): units taken from stock for a part, and from whom
const takenList = (part: any): any[] => (Array.isArray(part?.takenSupplierLots) ? part.takenSupplierLots : [])
  .filter((l: any) => l && typeof l === 'object');

// what takenSupplierLots names for a part from stock, never more than the part's quantity
const takenSupply = (part: any): Supply[] => {
  let left = round3(part?.quantity);
  return takenList(part).map((l: any) => {
    const units = round3(Math.max(0, Math.min(left, num(l.quantity))));
    left = round3(left - units);
    return supplyOf(l, units);
  });
};

// a part from stock: what was taken and from whom, the rest has no recorded supplier
const stockSupply = (part: any): Supply[] => {
  const taken = takenSupply(part);
  return mergeSupply([...taken, { key: NO_SUPPLIER, name: '', units: num(part?.quantity) - unitsOf(taken) }]);
};

// the ordered units of one part by supplier: a bought part is its own supplier's in full
const partSupply = (part: any): Supply[] => (isBought(part)
  ? mergeSupply([supplyOf(part, num(part?.quantity))])
  : stockSupply(part));

// the units one part supplies to a customer order line: of a bought part only what has arrived
const lineSupply = (part: any): Supply[] => {
  if (isBought(part)) return [supplyOf(part, arrived(part))];
  if (part.source === 'STOCK' || part.source === 'CONSUMED') return stockSupply(part);
  // only ordered, nothing arrived: nothing yet beyond what was already taken from stock
  return takenSupply(part);
};

/**
 * Who supplied the units number `from`..`to` out of a supply. The data does not say which unit is which, so no supplier is
 * assumed to go first: the whole is split as recorded, a supply with a single origin keeps it, and any other portion of a
 * mixed supply has no recorded supplier. Units beyond the recorded supply have no recorded supplier either.
 */
const splitRange = (supply: Supply[], from: number, to: number): Supply[] => {
  const start = Math.max(0, round3(from));
  const end = round3(to);
  const units = round3(end - start);
  if (!(units > 0)) return [];
  const known = unitsOf(supply);
  const all = mergeSupply([...supply, { key: NO_SUPPLIER, name: '', units: end - known }]);
  const total = Math.max(known, end);
  if (units >= total) return all;
  if (all.length === 1) return [{ ...all[0], units }];
  return [{ key: NO_SUPPLIER, name: '', units }];
};

const shareOf = (supply: Supply[], filter: string): number => unitsOf(supply.filter(p => p.key === filter));

const asLot = (p: Supply, reserved: boolean) => ({ supplierId: p.key === NO_SUPPLIER ? null : p.key, supplierName: p.name, quantity: p.units, reserved: reserved ? p.units : 0 });

/** The suppliers of the ordered units of one part. */
export function partLots(part: any): any[] {
  return partSupply(part).map(p => asLot(p, false));
}

/** How many of `units` ordered units of one part belong to the supplier filter ('' = all of them). */
export function partShare(part: any, filter: string, units: number): number {
  const count = Math.max(0, round3(units));
  if (!filter) return count;
  if (isBought(part)) return lotKey(part) === filter ? count : 0;
  const supply = stockSupply(part);
  if (supply.length < 2) return (supply.length ? supply[0].key : NO_SUPPLIER) === filter ? count : 0;
  return shareOf(splitRange(supply, 0, count), filter);
}

/** The filter's share of the received units of one order part: whose they are does not change when they are used. */
export function partReceived(part: any, filter: string, units: number): number {
  return partShare(part, filter, units);
}

/**
 * The filter's share of the consumed units of one order part. Of a bought part only takenSupplierLots says whose units were
 * used (never assumed to be the part's own supplier); of a part from stock all units follow that list anyway.
 */
export function partConsumed(part: any, filter: string, units: number): number {
  if (!filter || !isBought(part)) return partShare(part, filter, units);
  const used = takenList(part).map((l: any) => supplyOf(l, round3(Math.max(0, num(l.quantity)))));
  return shareOf(splitRange(used, 0, units), filter);
}

/**
 * True when one order part belongs to the history shown under the supplier filter: the supplier is one of its origins, or
 * some of its received or consumed units are counted under the filter.
 */
export function partInView(part: any, filter: string): boolean {
  if (!filter) return true;
  const lots = partLots(part);
  const origin = isBought(part) ? lotKey(part) === filter
    : lots.length ? lots.some(l => lotKey(l) === filter) : filter === NO_SUPPLIER;
  return origin || partReceived(part, filter, part?.receivedQty) > 0 || partConsumed(part, filter, part?.consumedQty) > 0;
}

// the parts that make up a trading line; a part bought for stock goes to stock, not to this line
const lineParts = (orderItem: any): any[] => (orderItem?.productionType === 'TRADING' && Array.isArray(orderItem.components)
  ? orderItem.components.filter((c: any) => c && !c.forStock && c.status !== 'ORDERED_FOR_STOCK') : []);

/**
 * Lots of the units number `from`..`to` of a customer order line (finished goods carry no supplierLots of their own).
 * Only a trading line's parts name a supplier; a bought part supplies no more units than have arrived.
 */
export function orderItemLots(orderItem: any, from: number, to: number, reserved = false): any[] {
  const supply = mergeSupply(lineParts(orderItem).flatMap(lineSupply));
  return splitRange(supply, from, to).map(p => asLot(p, reserved));
}

/** True when every unit of the line is known to be the filter's: only then does the line's history belong to that filter. */
export function lineBelongsTo(orderItem: any, filter: string, lineQuantity: number): boolean {
  const supply = mergeSupply(lineParts(orderItem).flatMap(partSupply));
  const keys = new Set(supply.map(p => p.key));
  if (!keys.size || round3(lineQuantity) > unitsOf(supply)) keys.add(NO_SUPPLIER);
  return keys.size === 1 && keys.has(filter);
}

/** Hub intake row under a supplier filter: the three quantities are computed together, manufactured = in hub + ready. */
export function intakeView(orderItem: any, hub: number, manufactured: number, filter: string): { lots: any[]; inHub: number; ready: number; manufactured: number } {
  const inHubLots = lotsForView({ supplierLots: orderItemLots(orderItem, 0, hub) }, filter);
  const lots = lotsForView({ supplierLots: orderItemLots(orderItem, hub, manufactured) }, filter);
  const inHub = sumOf(inHubLots, 'quantity');
  const ready = sumOf(lots, 'quantity');
  return { lots, inHub, ready, manufactured: round3(inHub + ready) };
}

/** The "Stock Opening Balance" entry of a stock card: under a supplier filter only for a record with no movement log at all. */
export function showOpeningFallback(movements: number, onHand: number, record: any, filter: string): boolean {
  if (movements > 0 || !(round3(onHand) > 0)) return false;
  return !filter || !(Array.isArray(record?.logs) && record.logs.length > 0);
}

/** The opening line the server would refuse to add again: same part number and same supplier. */
export function openingLineFor(lines: any[], partNumber: string, supplierId: string): any {
  const part = text(partNumber).trim().toLowerCase();
  if (!part || !supplierId) return undefined;
  return (Array.isArray(lines) ? lines : []).find(l => l && text(l.partNumber).trim().toLowerCase() === part && l.supplierId === supplierId);
}

/** A name isolated from the direction of the text around it, for places that take plain text only (select options). */
export function isolate(name: any): string { return '\u2068' + text(name) + '\u2069'; }

/** Labels the screens show, English and Arabic, so that a search finds them in either language. */
export const SHOWN_LABELS = {
  linked: ['PO Linked', 'مرتبط بأمر شراء'],
  stocked: ['Stocked', 'مخزون عام'],
  component: ['Component', 'مكون'],
  product: ['Product', 'منتج'],
  trading: ['TRADING', 'تجارة'],
  manufacturing: ['MANUFACTURING', 'تصنيع'],
  tradeReceived: ['Trade Received', 'تم استلام البضاعة التجارية'],
  internalStock: ['Internal Stock', 'مخزون داخلي'],
};

/** A number as typed raw and as the screens format it ("1250.5", "1,250.5", "1,250.50"). */
export function numberForms(value: any): string[] {
  if (value === null || value === undefined || value === '') return [];
  const n = Number(value);
  if (!Number.isFinite(n)) return [String(value)];
  const two = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return Array.from(new Set([String(value), n.toLocaleString(), n.toLocaleString('en-US'), n.toLocaleString(undefined, two), n.toLocaleString('en-US', two)]));
}

/** A quantity with its unit, as shown. */
export function qtyForms(value: any, unit: any): string[] {
  return numberForms(value).flatMap(f => [f, `${f} ${text(unit)}`]);
}

/** An amount of money, with the currency as shown in either language. */
export function amountForms(value: any): string[] {
  return numberForms(value).flatMap(f => [`${f} L.E.`, `${f} ج.م.`, `L.E. ${f}`]);
}

/** True for an empty query, else when a shown value holds it. Numbers are tried in every shown format. */
export function matchesShown(query: string, values: any[]): boolean {
  const q = text(query).trim().toLowerCase();
  if (!q) return true;
  return values.flat(Infinity).some((v: any) => (typeof v === 'number' ? numberForms(v) : [String(v ?? '')]).some(f => f.toLowerCase().includes(q)));
}
