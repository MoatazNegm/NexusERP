// A line that becomes OUTSOURCING gives up the supplier of its parts that are not bought yet.
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' || Number.isFinite(v);
const isFilled = (v) => isText(v) && String(v).trim() !== '';
const normal = (v) => (typeof v === 'string' ? v.trim().toUpperCase() : '');

const isOutsourcing = (l) => normal(l.productionType) === 'OUTSOURCING';

// Parts without an id count as sharing one.
const idKey = (part) => (isText(part.id) ? String(part.id) : '');

const isNotBought = ({ status, poNumber }) => {
  const statusOpen = status === undefined || status === null
    || (typeof status === 'string' && ['', 'NEW', 'PENDING_OFFER'].includes(normal(status)));
  const noPo = poNumber === undefined || poNumber === null
    || (typeof poNumber === 'string' && poNumber.trim() === '');
  return statusOpen && noPo;
};

export const dropSupplierOnOutsourcing = (storedLine, line) => {
  if (!isPlainObject(storedLine) || !isPlainObject(line) || !Array.isArray(line.components)) return 0;
  if (!isOutsourcing(line) || isOutsourcing(storedLine)) return 0;
  const storedParts = Array.isArray(storedLine.components) ? storedLine.components.filter(isPlainObject) : [];
  let changed = 0;
  for (const part of line.components) {
    if (!isPlainObject(part) || part.source === 'STOCK') continue;
    const matches = storedParts.filter((s) => idKey(s) === idKey(part));
    if (!(matches.length ? matches : [part]).every(isNotBought)) continue;
    if (!isFilled(part.supplierId) && !isFilled(part.supplierName)) continue;
    delete part.supplierId;
    delete part.supplierName;
    changed += 1;
  }
  return changed;
};
