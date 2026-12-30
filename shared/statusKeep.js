// t198 (money): what a write may do when it changes the status of a stored part.
import { deliveredUnits, isLaterPart, isUsedPart, spelled, PROOF_STAGES } from './deliveredUnits.js';
import { isDeadLink, RECEIPT_MARK } from './deadLink.js';
import { supplierOwed } from './owedRouteBase.js';
import { isRealStockAllocation, pairLinesAndParts } from './orderPermissions.js';

const ARRIVED = ['RECEIVED', 'RESERVED', 'STOCKED'];
const COUNT_FIELDS = ['receivedQty', 'releasedToStockQty', 'releasedOffHubQty', RECEIPT_MARK]; // releasedOffHubQty: t189

// The result of read(), or the fallback when it throws.
const safely = (read, fallback) => {
  try {
    return read();
  } catch {
    return fallback;
  }
};

const isPlain = (value) => safely(() => {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}, false);

const changesStage = (stored, sent) => isPlain(stored) && isPlain(sent)
  && safely(() => Object.hasOwn(sent, 'status') && sent.status !== stored.status, false);

const countOf = (stored, field) => safely(() => Number(stored[field]) || 0, 0);

// The number of arrived units, or 0 when facts gives no finite number above 0.
const arrivedOf = (stored, facts) => safely(() => {
  const units = facts.arrived(stored);
  return Number.isFinite(units) && units > 0 ? units : 0;
}, 0);

export const laterStageRefusal = (stored, sent, facts) => {
  if (!changesStage(stored, sent)) return null;
  const to = safely(() => spelled(sent.status), null);
  if (!PROOF_STAGES.includes(to)) return null;
  if (PROOF_STAGES.includes(safely(() => spelled(stored.status), null))) return null;
  if (arrivedOf(stored, facts) > 0) return null;
  return safely(() => facts.owes(stored) === true, false) ? { to } : null;
};

export const keepArrivedCount = (stored, sent, facts) => {
  if (!changesStage(stored, sent)) return;
  const later = safely(() => facts.later(stored) === true, false);
  // the delivered marks prove the delivery themselves, but not that the units of a later part are gone
  if (!later && ARRIVED.includes(sent.status)) return;
  if (countOf(stored, 'receivedQty') !== 0 || countOf(stored, 'releasedToStockQty') !== 0) return;
  const units = arrivedOf(stored, facts);
  if (units === 0) return;
  // still a later part after the write: its status goes on proving the delivery
  if (later && safely(() => facts.later({ ...stored, ...sent }) === true, false)) return;
  sent.receivedQty = units;
  if (later && safely(() => facts.used(stored) === true, false)
    && !(count(Object.hasOwn(sent, 'consumedQty') ? sent.consumedQty : stored.consumedQty) > 0)) sent.consumedQty = units;
  if (safely(() => facts.loose(stored) === true, false)) sent[RECEIPT_MARK] = true;
};

export const keepCounts = (stored, sent) => {
  if (!isPlain(stored) || !isPlain(sent)) return;
  for (const field of COUNT_FIELDS) {
    safely(() => {
      if (Object.hasOwn(stored, field) && !Object.hasOwn(sent, field)) sent[field] = stored[field];
    });
  }
};

const count = (value) => safely(() => Number(value) || 0, 0);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// The same test as the order cancel (server.js rjUnits): an entry really taken from a stock order counts by its counts only.
const factsOf = (order, orders) => ({
  arrived: (part) => (isRealStockAllocation(order, part, orders || []) ? count(part.receivedQty) + count(part.releasedToStockQty) : deliveredUnits(part, orders, order)),
  owes: (part) => supplierOwed(order, part, orders) > 0,
  loose: (part) => isDeadLink(part, orders, order),
  later: (part) => isLaterPart(part, orders, order),
  used: (part) => isUsedPart(part, orders, order),
});

const refusalBody = (part, to) => {
  const name = safely(() => String(part.description || part.componentNumber || part.id || ''), '').slice(0, 80);
  return {
    error: `Refused: no unit of part "${name}" was received from its supplier, so its status cannot be set to ${to}. Record the delivery with Receive first. Nothing was changed.`,
    errorAr: `مرفوض: لم يتم استلام أي وحدة من البند "${name}" من المورد، فلا يمكن جعل حالته ${to}. سجّل الاستلام أولاً من خلال إجراء الاستلام. لم يتغير شيء.`,
  };
};

// One part, for a write that merges `sent` over the stored part (update-component).
export const partStatusRefusal = (order, stored, sent, orders) => {
  const refused = laterStageRefusal(stored, sent, factsOf(order, orders));
  return refused ? refusalBody(stored, refused.to) : null;
};
export const keepPartArrived = (order, stored, sent, orders) => keepArrivedCount(stored, sent, factsOf(order, orders));

// All parts of a write that replaces whole parts (order save, line edit).
const pairsOf = (storedItems, newItems) => {
  const { partOf } = pairLinesAndParts(storedItems, newItems);
  return newItems.filter(isObj).flatMap((line) => (Array.isArray(line.components) ? line.components : []))
    .filter((sent) => isObj(sent) && partOf.get(sent)).map((sent) => [partOf.get(sent), sent]);
};
export const partsStatusRefusal = (order, storedItems, newItems, orders) => {
  if (!Array.isArray(newItems)) return null;
  for (const [stored, sent] of pairsOf(storedItems, newItems)) {
    const refused = partStatusRefusal(order, stored, sent, orders);
    if (refused) return refused;
  }
  return null;
};
export const keepPartsArrived = (order, storedItems, newItems, orders) => {
  if (!Array.isArray(newItems)) return;
  for (const [stored, sent] of pairsOf(storedItems, newItems)) {
    keepCounts(stored, sent);
    keepPartArrived(order, stored, sent, orders);
  }
};
