// No part of an OUTSOURCING line may start to owe a supplier. A part that owed one before the change keeps what it owes.
import { supplierOwed } from './owedRouteBase.js';
import { giveUpSupplier } from './issuedPo.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isFilled = (v) => Number.isFinite(v) || (typeof v === 'string' && v.trim() !== '');
const isKindC = (line) => typeof line.productionType === 'string' && line.productionType.trim().toUpperCase() === 'OUTSOURCING';

// The items and components that can be read, each with its place in the list as it stands (odd entries keep theirs).
const placed = (list) => (Array.isArray(list) ? list.map((value, at) => ({ value, at })).filter((entry) => isObj(entry.value)) : []);
const rowsOf = (order) => placed(isObj(order) ? order.items : null);
const piecesOf = (order) => rowsOf(order).flatMap(({ value: line, at }) => placed(line.components).map(({ value: part, at: place }) => ({ line, at, part, place })));

const isDue = (order, part) => {
  try {
    return supplierOwed(order, part) > 0;
  } catch {
    return false;
  }
};

const asJson = (...values) => {
  try {
    return JSON.stringify(values.map((v) => v ?? null));
  } catch {
    return 'no JSON';
  }
};

// What the matching needs to know of a part, as it is now: its id, its six points and where it stands.
const noteOf = ({ line, at, part, place }) => ({
  id: typeof part.id === 'string' || Number.isFinite(part.id) ? `id ${part.id}` : 'none',
  points: [asJson(part.status), asJson(part.source), asJson(part.supplierId, part.supplierName), asJson(part.unitCost), asJson(part.quantity), asJson(part.description)],
  line: isFilled(line.id) ? `id ${line.id}` : `at ${at}`,
  at,
  place,
});

const differences = (a, b) => a.points.filter((point, i) => point !== b.points[i]).length;

const byOrder = (a, b) => {
  let i = 0;
  while (i < a.length - 1 && a[i] === b[i]) i += 1;
  return a[i] - b[i];
};

// The possible pairs of stored and sent components, the closest first.
const pairsOf = (stored, sent) => {
  const byId = new Map();
  for (const n of sent) {
    if (!byId.has(n.id)) byId.set(n.id, []);
    byId.get(n.id).push(n);
  }
  return stored
    .flatMap((s) => (byId.get(s.id) ?? []).filter((n) => n.due || !s.due).map((n) => {
      const apart = differences(s, n);
      return { s, n, apart, rank: [apart, Number(s.line !== n.line), Number(!s.due), s.at, s.place, n.at, n.place] };
    }))
    .sort((a, b) => byOrder(a.rank, b.rank));
};

// Marks the sent components that stand for a stored part with an amount due (`owed`). One stored part stands for one sent part.
const match = (stored, sent) => {
  const pairs = pairsOf(stored, sent);
  const answers = new Map(); // sent part -> the pair it was taken in
  const used = new Set(); // stored components
  const take = (pair) => {
    answers.set(pair.n, pair);
    used.add(pair.s);
  };
  for (const pair of pairs) if (!used.has(pair.s) && !answers.has(pair.n)) take(pair);
  // A stored part with an amount due that found none may take over from one with nothing due, unless the sent part is closer to that one.
  for (const pair of pairs) {
    if (!pair.s.due || used.has(pair.s)) continue;
    const holder = answers.get(pair.n);
    if (!holder || (!holder.s.due && holder.apart >= pair.apart)) take(pair);
  }
  for (const [n, pair] of answers) n.owed = pair.s.due;
};

// Notes both orders as they are before the caller's own pass over `order`. The function it returns is called after that pass: it takes the
// supplier from the components of OUTSOURCING items that started to owe one, and returns [{ at, components }]: the items and how many components were changed.
export const planNoNewOutsourcingDebt = (storedOrder, order) => {
  if (!rowsOf(order).some(({ value: line }) => isKindC(line))) return () => [];
  const stored = piecesOf(storedOrder).map((entry) => ({ ...noteOf(entry), due: isDue(storedOrder, entry.part) }));
  const before = new Map(piecesOf(order).map((entry) => [entry.part, noteOf(entry)]));

  return () => {
    const sent = piecesOf(order).map((entry) => ({
      ...(before.get(entry.part) ?? noteOf(entry)),
      // The values, id and line it had before the pass; the place in the lists as it is now.
      at: entry.at,
      place: entry.place,
      now: entry,
      due: isDue(order, entry.part),
    }));
    match(stored, sent);
    const changed = new Map();
    for (const { now, due, owed } of sent) {
      if (!due || owed || !isKindC(now.line) || isFilled(now.part.allocatedFromStockOrderId)) continue;
      giveUpSupplier(now.part);
      changed.set(now.at, (changed.get(now.at) ?? 0) + 1);
    }
    return [...changed].map(([at, components]) => ({ at, components }));
  };
};
