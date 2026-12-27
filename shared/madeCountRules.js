// Rules of the "made count": which lines are made here, and when the count is refused.
const NOT_DUE = ['CANCELLED', 'ORDERED_FOR_STOCK', 'STOCKED'];
// Upper case only: a part's status is matched against this list ignoring letter case.
const ARRIVED = ['RECEIVED', 'RESERVED', 'IN_STOCK', 'CONSUMED', 'MANUFACTURED', 'DELIVERED'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => Number(v) || 0;
// Only a-z are raised, so a look-alike letter in an unknown status never turns it into a listed one.
const upperCase = (v) => typeof v === 'string' ? v.replace(/[a-z]/g, (c) => c.toUpperCase()) : '';
const typeOf = (line) => (line && line.productionType) || 'TRADING';

export const isLineMadeHere = (line) => typeOf(line) !== 'TRADING' && typeOf(line) !== 'OUTSOURCING';

const supplierParts = (line) => (Array.isArray(line.components) ? line.components : []).filter((p) =>
  isObject(p) && p.source === 'PROCUREMENT' && !p.forStock && !NOT_DUE.includes(p.status));

const isStillDue = (part) => !ARRIVED.includes(upperCase(part.status)) && num(part.receivedQty) < num(part.quantity);

// Does the line have a part bought from a supplier that has not arrived yet? Looks at the parts only, not at the line's type.
export const hasOpenSupplierPart = (line) => supplierParts(line).some(isStillDue);

export const madeCountRefusal = (line, qty) => {
  if (!isObject(line) || typeOf(line) !== 'TRADING') return null;
  const parts = supplierParts(line);
  if (!parts.length) return null;
  const counted = Number((num(line.manufacturedQty) + num(qty)).toFixed(3));
  if (!parts.some(isStillDue) && !(num(line.hubReceivedQty) >= counted)) return null;
  const name = line.description || line.id;
  return {
    error: `Refused: "${name}" is not made here. Its goods are counted on receipt from the supplier. Nothing was changed.`,
    errorAr: `مرفوض: "${name}" لا يُصنَّع هنا. تُحتسب بضاعته عند استلامها من المورد. لم يتم تغيير أي شيء.`
  };
};
