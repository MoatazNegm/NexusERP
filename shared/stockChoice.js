// May the choice "Receive to Stock" be offered for this part? Only when it has a purchase order.
const NO_PO_STATUSES = ['NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'CANCELLED'];

export const canReceiveToStock = (part) => {
  if (!part || typeof part !== 'object') return false;
  const { poNumber, status } = part;
  const hasPo = typeof poNumber === 'string' ? poNumber.trim() !== '' : Number.isFinite(poNumber) && poNumber !== 0;
  const name = typeof status === 'string' ? status.trim().toUpperCase() : '';
  return hasPo && !NO_PO_STATUSES.includes(name);
};
