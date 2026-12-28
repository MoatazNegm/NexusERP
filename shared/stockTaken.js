// t170 (money, stored stock): units taken from a stock order, for parts of every kind of id.
import { linkKeepers } from './stockLinks.js';
import { RECEIPT_MARK } from './deadLink.js';

const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const filled = (v) => v !== undefined && v !== null && v !== '';
const hasId = (p) => (typeof p.id === 'string' && p.id !== '') || Number.isFinite(p.id);
const isLinked = (p) => filled(p.allocatedFromStockOrderId);
// Objects and lists as JSON: turning one into a string can throw.
const asText = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v));
const sourceOf = (p) => JSON.stringify([asText(p.allocatedFromStockOrderId), filled(p.allocatedFromStockCompId) ? asText(p.allocatedFromStockCompId) : '']);
const linkKey = (p) => JSON.stringify(LINK.map((f) => (Object.hasOwn(p, f) ? typeof p[f] + ':' + asText(p[f]) : null)));
const equal = (x, y) => {
  const plain = (v) => (v === undefined || v === null ? '' : asText(v).trim().toLowerCase());
  return plain(x) === plain(y);
};
// A number too large to scale has no decimals to round.
const round = (n) => (Number.isFinite(n * 1000) ? Math.round(n * 1000) / 1000 : n);

function unitsOf(p) {
  const n = typeof p.quantity === 'number' || typeof p.quantity === 'string' ? Number(p.quantity) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function alike(old, now) {
  if (filled(old.inventoryItemId)) {
    return filled(now.inventoryItemId) && asText(now.inventoryItemId) === asText(old.inventoryItemId)
      && ['status', 'source', 'poNumber'].every((f) => !filled(now[f]) || equal(old[f], now[f]));
  }
  return !filled(now.inventoryItemId) && ['status', 'source', 'poNumber', 'description', 'componentNumber'].every((f) => equal(old[f], now[f]));
}

function differences(old, now) {
  const fields = new Set([...Object.keys(old), ...Object.keys(now)].filter((f) => f !== 'id' && !LINK.includes(f)));
  return [...fields].filter((f) => JSON.stringify(old[f] ?? null) !== JSON.stringify(now[f] ?? null)).length;
}

// All pieces in list order, each with its place in its row and its row group (null: none).
const entries = (rows, groups) => rows.flatMap((row, at) => list(row?.components).flatMap((p, place) => (isObj(p) ? [{ p, place, group: groups[at] }] : [])));

// The stored pieces, and the sent pieces, each tied to the stored row id their row goes with.
function read(storedRows, sentRows) {
  const stored = list(storedRows), sent = list(sentRows);
  const rowId = (row) => (isObj(row) && filled(row.id) ? asText(row.id) : null);
  const storedIds = stored.map(rowId);
  const sentIds = sent.map(rowId);
  const groups = sentIds.map((key, at) => {
    if (key === null) return null;
    if (storedIds.includes(key)) return key;
    const old = storedIds[at] ?? null;
    return old !== null && !sentIds.includes(old) ? old : null;
  });
  // A stored row that no sent row goes with has no group either.
  return { old: entries(stored, storedIds.map((key) => (groups.includes(key) ? key : null))), now: entries(sent, groups) };
}

const sameGroup = (x, y) => x.group !== null && x.group === y.group;

// Gives the link back to sent pieces without an id; returns the moved ones, each with its source.
function restore(old, now, keep) {
  const free = new Set(old.filter((o) => !hasId(o.p)));
  const kept = now.filter((n) => keep.has(n.p));
  const waiting = new Set(kept);
  for (const samePlace of [true, false]) {
    for (const n of kept) {
      if (!waiting.has(n)) continue;
      const found = [...free].find((o) => isLinked(o.p) && sameGroup(o, n) && linkKey(o.p) === linkKey(n.p) && (!samePlace || o.place === n.place));
      if (found) {
        free.delete(found);
        waiting.delete(n);
      }
    }
  }

  // Built in stored order, then sent order; the stable sort keeps that order among equals.
  const bareSent = now.filter((n) => !hasId(n.p) && !keep.has(n.p) && !isLinked(n.p));
  const pairs = [...free].flatMap((o) => bareSent.filter((n) => alike(o.p, n.p)).map((n) => ({
    o, n, away: Number(!sameGroup(o, n)), differ: differences(o.p, n.p), shifted: Number(o.place !== n.place),
  })));
  pairs.sort((x, y) => x.away - y.away || x.differ - y.differ || x.shifted - y.shifted);

  const moved = [], paired = new Set();
  for (const { o, n } of pairs) {
    if (!free.has(o) || paired.has(n)) continue;
    free.delete(o);
    paired.add(n);
    if (!isLinked(o.p)) continue;
    if (!sameGroup(o, n)) {
      moved.push({ p: n.p, source: sourceOf(o.p) });
      continue;
    }
    for (const f of LINK) {
      if (Object.hasOwn(o.p, f)) n.p[f] = o.p[f];
      else delete n.p[f];
    }
    // As putBackLinks does: without its receipt mark a dead link would read as a real one.
    if (o.p[RECEIPT_MARK] === true) n.p[RECEIPT_MARK] = true;
  }
  return moved;
}

// Takes the largest pieces of both sides, as many as the shorter side has.
function compare(before, after) {
  const size = Math.min(before.length, after.length);
  const largest = (pieces) => [...pieces].sort((x, y) => unitsOf(y.p) - unitsOf(x.p)).slice(0, size);
  const taken = largest(before);
  const total = (pieces) => pieces.reduce((sum, e) => sum + unitsOf(e.p), 0);
  return { asked: total(largest(after)) - total(taken), taken };
}

function groupBy(items, keyOf) {
  const map = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

export function settleStockTaken(storedRows, sentRows, freeOf) {
  const { old, now } = read(storedRows, sentRows);
  const moved = restore(old, now, linkKeepers(storedRows, sentRows));
  const keep = linkKeepers(storedRows, sentRows);
  const linked = old.filter((o) => isLinked(o.p)).map((o) => ({ ...o, source: sourceOf(o.p) }));
  const asked = new Map();
  const add = (source, n) => asked.set(source, (asked.get(source) ?? 0) + n);

  // Without an id: within each row group.
  const nameless = linked.filter((o) => !hasId(o.p));
  const kept = now.filter((n) => keep.has(n.p)).map((n) => ({ ...n, source: sourceOf(n.p) }));
  const used = new Set();
  const perGroup = (e) => JSON.stringify([e.source, e.group]);
  const keptBy = groupBy(kept, perGroup);
  for (const [key, before] of groupBy(nameless.filter((o) => o.group !== null), perGroup)) {
    const result = compare(before, keptBy.get(key) ?? []);
    add(before[0].source, result.asked);
    for (const o of result.taken) used.add(o);
  }

  // With an id: per id, over all rows.
  const sentById = groupBy(now.filter((n) => hasId(n.p)), (n) => String(n.p.id));
  for (const [id, before] of groupBy(linked.filter((o) => hasId(o.p)), (o) => String(o.p.id))) {
    const sent = sentById.get(id) ?? [];
    let after;
    if (sent.length === 1) {
      const [n] = sent;
      const match = (isLinked(n.p) && before.find((o) => o.source === sourceOf(n.p)))
        || before.find((o) => sameGroup(o, n)) || before[0];
      after = [{ ...n, source: match.source }];
    } else {
      after = sent.filter((n) => isLinked(n.p)).map((n) => ({ ...n, source: sourceOf(n.p) }));
    }
    for (const [source, pieces] of groupBy(before, (o) => o.source)) {
      add(source, compare(pieces, after.filter((n) => n.source === source)).asked);
    }
  }

  // Moved pieces: against what is left over without an id, in all rows.
  const strays = now.filter((n) => !hasId(n.p) && isLinked(n.p) && !keep.has(n.p)).map((n) => ({ p: n.p, source: sourceOf(n.p) }));
  const left = groupBy(nameless.filter((o) => !used.has(o)), (o) => o.source);
  for (const [source, after] of groupBy([...moved, ...strays], (n) => n.source)) {
    add(source, compare(left.get(source) ?? [], after).asked);
  }

  const found = [];
  for (const [source, sum] of asked) {
    const total = round(sum);
    if (!(total > 0)) continue;
    const piece = linked.find((o) => o.source === source).p;
    const free = freeOf(piece);
    if (typeof free === 'number' && total > free) found.push({ piece, asked: total, free });
  }
  return found;
}
