// What shared/markOffKeep.js reads from the payables rules (shared/arap.js computePayables).
import { isSupplierRow as supplierRow, NOT_OWED_STATUSES } from './owedWithoutPoBase.js';
export { NOT_OWED_STATUSES };
// A part with a field that cannot be read (it would throw in the payables rules) counts as bought from a supplier.
export const isSupplierRow = (part) => { try { return supplierRow(part); } catch { return true; } };
