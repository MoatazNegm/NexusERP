// Gathers the parts that go on a printed PO, and whom it was issued to.
import { isPoWithoutSupplier } from './issuedPo.js';

// Statuses of the parts that can share a PO through the same award.
const SHARED_STAGES = ['ORDERED', 'WAITING_CONTRACT_START', 'RUNNING_CONTRACT', 'RECEIVED', 'STOCKED', 'RESERVED'];
// Statuses of the parts that are listed on a printed PO.
const LISTED_STAGES = [...SHARED_STAGES, 'PARTIALLY_RECEIVED', 'DEPLETED'];

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const records = (value) => (Array.isArray(value) ? value.filter(isRecord) : []);
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isFilled = (value) => Number.isFinite(value) || isText(value);
const isEqual = (a, b) => isFilled(a) && isFilled(b) && String(a) === String(b);

const receiverId = (part) => (isPoWithoutSupplier(part) ? part.issuedToId : part.supplierId);
const findOwner = (suppliers, id) => records(suppliers).find((supplier) => isEqual(supplier.id, id));

export const poReceiverOf = (part, suppliers) => {
  if (!isRecord(part) || !isFilled(part.poNumber)) return null;
  const issued = isPoWithoutSupplier(part);
  const id = issued ? part.issuedToId : part.supplierId;
  const name = issued ? part.issuedToName : part.supplierName;
  const supplier = findOwner(suppliers, id);
  if (supplier) return supplier;
  if (issued && !isFilled(id) && !isFilled(name)) return { id: 'none', name: '-' };
  return { id: isFilled(id) ? id : 'unknown', name: isText(name) ? name : 'Supplier' };
};

export const poDocumentOf = (order, part, suppliers) => {
  const clicked = isRecord(part) ? part : null;
  const issued = clicked !== null && isPoWithoutSupplier(clicked);
  if (!issued && !findOwner(suppliers, clicked?.supplierId)) return { refusal: 'NO_SUPPLIER' };
  const id = issued ? clicked.issuedToId : clicked?.supplierId;

  const onPaper = records(order?.items)
    .flatMap((line) => records(line.components).map((item) => ({ line, part: item })))
    .filter((entry) => isFilled(entry.part.poNumber));

  const samePaper = onPaper.filter(({ part: item }) => {
    const otherId = receiverId(item);
    const sameReceiver = isEqual(otherId, id) || (!isFilled(otherId) && !isFilled(id));
    return sameReceiver && (isEqual(item.poNumber, clicked?.poNumber)
      || (isEqual(item.awardId, clicked?.awardId) && SHARED_STAGES.includes(item.status)));
  });
  if (samePaper.length === 0) return { refusal: 'NO_PARTS' };

  let entries = onPaper
    .filter((entry) => LISTED_STAGES.includes(entry.part.status))
    .map((entry) => ({ ...entry, supplier: poReceiverOf(entry.part, suppliers) }));
  if (entries.length === 0) {
    entries = samePaper.map((entry) => ({ ...entry, supplier: poReceiverOf(clicked, suppliers) }));
  }

  return { entries, ids: onPaper.map((entry) => entry.part.id).filter(isFilled) };
};
