// t193: only a contract or blanket order that exists takes an order out of the margin rule; free text in a reference counts as none.
import { trimRef, blanketRootOf } from './orderMoney.js';

const namesStoredRecord = (field, order, store) => {
    const ref = trimRef(field);
    if (!ref) return false;
    const contracts = Array.isArray(store.contracts) ? store.contracts : [];
    if (contracts.some(c => c && typeof c === 'object' && trimRef(c.id) === ref)) return true;
    const orders = Array.isArray(store.orders) ? store.orders : [];
    return Boolean(blanketRootOf({ ...order, blanketContractId: ref }, orders));
};

// True when contractId or blanketContractId names a stored contract or a live stored blanket order (same customer: the app's link rule).
// Needs the whole order: the link rule reads its id and customer. `store` holds { contracts, orders }.
export const namesContract = (order, store) => {
    if (!order || typeof order !== 'object' || !store || typeof store !== 'object') return false;
    try {
        return namesStoredRecord(order.contractId, order, store) || namesStoredRecord(order.blanketContractId, order, store);
    } catch {
        return false;
    }
};

// The screens' question "is this order outside the margin rule as a blanket or contract order?".
// `store.contracts` that is not a list = not loaded yet: any reference counts, so a real contract order does not flash as a breach.
export const marginBlanket = (order, store) => Boolean(order.blanketOrder)
    || (Array.isArray(store.contracts) ? namesContract(order, store) : Boolean(order.contractId || order.blanketContractId));

// Pre-selected "blanket" of a reopened order that carries no flag: only its contractId counts, never a call-off link.
export const reopenIsBlanket = (order, store) => {
    if (order.blanketOrder !== undefined && order.blanketOrder !== null) return Boolean(order.blanketOrder);
    return marginBlanket({ ...order, blanketContractId: '' }, store);
};
