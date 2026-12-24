// Figures of the opening balance screen, apart from the screen. The stock logic is in ./lotView (import it as './lotView.ts').
import { round3, supplierStock } from './lotView.ts';

export interface SupplierChoice { id: string; name: string }

/** The suppliers that can be chosen: only entries with an id; one without a name shows its id. */
export function supplierChoices(list: unknown): SupplierChoice[] {
  if (!Array.isArray(list)) return [];
  const out: SupplierChoice[] = [];
  list.forEach(entry => {
    if (!entry || !entry.id) return;
    const id = String(entry.id);
    out.push({ id, name: String(entry.name || id) });
  });
  return out;
}

/** On hand and reserved of an opening line for the supplier filter; null = the stock record cannot be read. */
export function shownStock(line: any, stock: any[], filter: string): { onHand: number | null; reserved: number | null } {
  // a figure the line does not have stays unknown, it is not 0
  const own = (v: unknown): number | null => (v === null || v === undefined ? null : round3(v));
  if (!filter) return { onHand: own(line?.onHand), reserved: own(line?.reserved) };
  const id = line?.inventoryItemId;
  const record = id && Array.isArray(stock) ? stock.find(i => i && i.id === id) : undefined;
  const found = supplierStock(record, filter);
  return found ? { onHand: found.onHand, reserved: found.reserved } : { onHand: null, reserved: null };
}

/** Totals of the shown lines. */
export function openingTotals(lines: any[]): { lines: number; quantity: number; cost: number } {
  const list: any[] = Array.isArray(lines) ? lines : [];
  return {
    lines: list.length,
    quantity: round3(list.reduce((sum, l) => sum + round3(l?.quantity), 0)),
    cost: round3(list.reduce((sum, l) => sum + (Number(l?.cost) || 0) * round3(l?.quantity), 0)),
  };
}

/** On hand after an opening quantity is added to it. */
export function onHandAfter(onHand: unknown, quantity: unknown): number {
  return round3(round3(onHand) + round3(quantity));
}
