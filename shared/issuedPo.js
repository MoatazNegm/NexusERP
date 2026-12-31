// A PO issued on a part whose supplier is given up: the part keeps its PO number, but it is owed to nobody.

const isPiece = (part) =>
  part !== null && typeof part === 'object' && !Array.isArray(part);

const isFilled = (value) =>
  (typeof value === 'number' && Number.isFinite(value)) ||
  (typeof value === 'string' && value.trim() !== '');

const samePaper = (a, b) => isFilled(a) && isFilled(b) && String(a) === String(b);

export const giveUpSupplier = (part) => {
  if (!isPiece(part)) return;
  if (!isFilled(part.poNumber)) {
    delete part.issuedPoNumber;
    delete part.issuedToId;
    delete part.issuedToName;
  } else {
    const poNumber = part.poNumber;
    const hasId = isFilled(part.supplierId);
    const hasName = isFilled(part.supplierName);
    if (hasId || hasName) {
      part.issuedPoNumber = poNumber;
      if (hasId) part.issuedToId = part.supplierId;
      else delete part.issuedToId;
      if (hasName) part.issuedToName = part.supplierName;
      else delete part.issuedToName;
    } else {
      if (!samePaper(part.issuedPoNumber, poNumber)) {
        delete part.issuedToId;
        delete part.issuedToName;
      }
      part.issuedPoNumber = poNumber;
    }
  }
  delete part.supplierId;
  delete part.supplierName;
  part.isOutsourcingRequest = true;
};

export const takeBackSupplier = (part) => {
  if (!isPiece(part)) return;
  if (!isFilled(part.supplierId) && !isFilled(part.supplierName) && isFilled(part.issuedPoNumber)) {
    if (isFilled(part.issuedToId)) part.supplierId = part.issuedToId;
    if (isFilled(part.issuedToName)) part.supplierName = part.issuedToName;
  }
  delete part.issuedPoNumber;
  delete part.issuedToId;
  delete part.issuedToName;
};

export const isPoWithoutSupplier = (part) => {
  if (!isPiece(part)) return false;
  return (
    samePaper(part.poNumber, part.issuedPoNumber) &&
    !isFilled(part.supplierId) &&
    !isFilled(part.supplierName)
  );
};
