// A line that becomes OUTSOURCING gives up the supplier of its parts that are not bought yet,
// except where an amount is due on the stored part that the sent one stands for.
import { supplierOwed } from './owedRouteBase.js'; // the amount set-production-type refuses on

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' || Number.isFinite(v);
const isFilled = (v) => isText(v) && String(v).trim() !== '';
const normal = (v) => (typeof v === 'string' ? v.trim().toUpperCase() : '');

const isOutsourcing = (l) => normal(l.productionType) === 'OUTSOURCING';
const LINE_TYPES = ['MANUFACTURING', 'TRADING', 'OUTSOURCING'];

export const linesWithId = (order, id) => (Array.isArray(order?.items)
  ? order.items.filter((l) => isPlainObject(l) && l.id === id) : []);

// Changes `line` in place. A type identical to one in `storedLines` is older data sent back: it stays.
export const capitaliseType = (line, storedLines = []) => {
  if (!isPlainObject(line) || !LINE_TYPES.includes(normal(line.productionType))) return;
  if (storedLines.some((s) => s.productionType === line.productionType)) return;
  line.productionType = normal(line.productionType);
};

// Parts without an id count as sharing one.
const idKey = (part) => (isText(part.id) ? String(part.id) : '');

const isNotBought = ({ status, poNumber }) => {
  const statusOpen = status === undefined || status === null
    || (typeof status === 'string' && ['', 'NEW', 'PENDING_OFFER'].includes(normal(status)));
  const noPo = poNumber === undefined || poNumber === null
    || (typeof poNumber === 'string' && poNumber.trim() === '');
  return statusOpen && noPo;
};

const listOf = (holder, name) => (isPlainObject(holder) && Array.isArray(holder[name]) ? holder[name] : []);

const isDue = (order, part) => {
  try {
    return supplierOwed(order, part) > 0;
  } catch {
    return false;
  }
};

const sameValue = (a, b) => {
  if ((a ?? null) === (b ?? null)) return true;
  try {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  } catch {
    return false; // nested too deeply to compare
  }
};

const POINTS = [['status'], ['source'], ['supplierId', 'supplierName'], ['unitCost'], ['quantity'], ['description']];

const differences = (a, b) => POINTS.filter((fields) => !fields.every((f) => sameValue(a[f], b[f]))).length;

// The line of the stored order that storedLine stands for.
const findLine = (items, storedLine) => items.find((r) => r === storedLine)
  ?? items.find((r) => isPlainObject(r) && isFilled(r.id) && isFilled(storedLine.id)
    && String(r.id) === String(storedLine.id));

// The parts of all lines by id, those of the changed line first.
const byId = (changedLine, items) => {
  const groups = new Map();
  for (const r of [changedLine, ...items.filter((other) => other !== changedLine)]) {
    for (const part of listOf(r, 'components').filter(isPlainObject)) {
      const key = idKey(part);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ part, here: r === changedLine, matched: false });
    }
  }
  return groups;
};

// Pairs stored and sent parts of one id, closest first, and adds to `kept` the sent ones that carry an amount.
const keepInGroup = (id, stored, sent, kept) => {
  const sure = stored.every((s) => s.due) && (id !== '' || sent.length <= stored.length);
  const lastStep = sure ? POINTS.length : 2;
  for (let step = 0; step <= lastStep; step += 1) {
    for (const samePlace of [true, false]) {
      const fits = (s, t) => !t.matched && (s.here === t.here) === samePlace
        && differences(s.part, t.part) === step;
      const open = stored.filter((s) => !s.matched);
      const inOrder = [...open.filter((s) => !s.due), ...open.filter((s) => s.due)];
      const doubtful = new Set(sent.filter((t) => open.some((s) => !s.due && fits(s, t))));
      const taken = [];
      for (const s of inOrder) {
        const t = sent.find((candidate) => fits(s, candidate));
        if (!t) continue;
        s.matched = true;
        t.matched = true;
        if (s.due) taken.push([s, t]);
      }
      for (const [s, t] of taken) {
        const rival = () => sent.some((u) => fits(s, u) && differences(u.part, t.part) > 0);
        if (sure || (!doubtful.has(t) && !rival())) kept.add(t.part);
      }
    }
  }
};

const partsKeptForAmount = (storedLine, line, storedOrder, order) => {
  const storedLines = listOf(storedOrder, 'items');
  const stored = byId(findLine(storedLines, storedLine), storedLines);
  const sent = byId(line, listOf(order, 'items'));
  const kept = new Set();
  for (const [id, group] of stored) {
    for (const s of group) s.due = isDue(storedOrder, s.part);
    if (group.some((s) => s.due)) keepInGroup(id, group, sent.get(id) ?? [], kept);
  }
  return kept;
};

export const dropSupplierOnOutsourcing = (storedLine, line, storedOrder = { items: [storedLine] }, order = { items: [line] }) => {
  if (!isPlainObject(storedLine) || !isPlainObject(line) || !Array.isArray(line.components)) return 0;
  if (line.productionType === storedLine.productionType) return 0;
  if (!isOutsourcing(line) || storedLine.productionType === 'OUTSOURCING') return 0;
  const storedParts = Array.isArray(storedLine.components) ? storedLine.components.filter(isPlainObject) : [];
  const kept = partsKeptForAmount(storedLine, line, storedOrder, order);
  let changed = 0;
  for (const part of line.components) {
    if (!isPlainObject(part) || part.source === 'STOCK' || kept.has(part)) continue;
    const matches = storedParts.filter((s) => idKey(s) === idKey(part));
    if (!(matches.length ? matches : [part]).every(isNotBought)) continue;
    if (!isFilled(part.supplierId) && !isFilled(part.supplierName)) continue;
    delete part.supplierId;
    delete part.supplierName;
    changed += 1;
  }
  return changed;
};
