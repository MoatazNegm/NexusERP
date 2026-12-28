// screenRows: display-only reading of what the stock screen loads (components/InventoryModule.tsx). No imports, so plain `node` can load it.
const isRecord = (v: any): boolean => v !== null && typeof v === 'object' && !Array.isArray(v);

export function figureRows(rows: any): any {
  if (!Array.isArray(rows)) return [];
  return rows.map((row: any) => {
    if (!isRecord(row) || Number.isFinite(row.quantityInStock)) return row;
    const figure = row.quantityInStock !== undefined ? row.quantityInStock : row.quantity;
    return { ...row, quantityInStock: Number(figure) || 0 };
  });
}

// Maps a list, and gives the SAME list back when no entry changed.
function mapChanged(list: any[], change: (entry: any) => any): any[] {
  let changed = false;
  const out = list.map((entry: any) => {
    const next = change(entry);
    if (!Object.is(next, entry)) changed = true;
    return next;
  });
  return changed ? out : list;
}

function cleanLine(line: any): any {
  if (!isRecord(line) || line.components === undefined || line.components === null) return line;
  if (!Array.isArray(line.components)) return { ...line, components: [] };
  const parts = line.components.filter(isRecord);
  return parts.length === line.components.length ? line : { ...line, components: parts };
}

function cleanOrder(order: any): any {
  if (!isRecord(order) || !Array.isArray(order.items)) return order;
  const items = mapChanged(order.items, cleanLine);
  return items === order.items ? order : { ...order, items };
}

export function withoutEmptyParts(orders: any): any {
  if (!Array.isArray(orders)) return [];
  return orders.map(cleanOrder);
}
