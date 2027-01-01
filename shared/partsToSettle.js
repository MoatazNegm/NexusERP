// Which parts the roll-back dialog lists before an order goes back to Logged: the parts in one of the given statuses, and every part that
// still holds up the roll-back because money is owed on it although its status reads as not yet bought. Those come first, delivered ones
// before all: the server refuses to cancel a delivered part, and that has to happen before any other part is cancelled.
import { isUnprotectedOwed } from './unprotectedOwed.js';
import { deliveredUnits } from './deliveredUnits.js';
import { canonStatus } from './orderPermissions.js';

const listOf = (value) => (Array.isArray(value) ? value : []);
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const partsToSettle = (order, orders, statuses) => {
  const wanted = listOf(statuses);
  const cancelled = canonStatus(order?.status) === 'REJECTED';
  const owedDelivered = [];
  const owedOnly = [];
  const others = [];

  for (const item of listOf(order?.items)) {
    if (!isRecord(item)) continue;
    for (const part of listOf(item.components)) {
      if (!isRecord(part)) continue;
      const byStatus = wanted.includes(part.status);
      const owed = !cancelled && isUnprotectedOwed(order, part, orders);
      if (!byStatus && !owed) continue;
      const entry = { item, part };
      if (!owed) {
        others.push(entry);
      } else if (deliveredUnits(part, orders, order) > 0) {
        owedDelivered.push(entry);
      } else {
        owedOnly.push(entry);
      }
    }
  }

  return [...owedDelivered, ...owedOnly, ...others];
};
