// t165: a part the factory has used up. It normally reads source CONSUMED. A bought part with no purchase order number is recognised
// as owed only by source PROCUREMENT (every payables reader), so it keeps that source and is flagged `usedUp` (server-owned) instead.
const NOT_COMMITTED = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];

// true when nothing of the part is left to reserve or use
export const isUsedUp = (comp) => comp.source === 'CONSUMED' || comp.usedUp === true;

// called when production has used the last unit of the part
export const markUsedUp = (comp) => {
    if (comp.source === 'PROCUREMENT' && !comp.poNumber && !NOT_COMMITTED.includes(String(comp.status || '').toUpperCase())) comp.usedUp = true;
    else comp.source = 'CONSUMED';
};
