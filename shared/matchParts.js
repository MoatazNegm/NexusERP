// Says which stored part each sent part stands for.
// Of all pairs with the same key, the closest free pair is taken first.

const LEFT_OUT = new Set(['id', 'status', 'poNumber']);
const DIFF_STEP = 2 ** 30; // more than any number of differing fields

const textOf = (v) => (typeof v === 'string' || Number.isFinite(v) ? String(v).trim() : '');

// Gives equal field values the same number, so each JSON text is built once per part.
const numbering = () => {
  const plain = new Map();
  const texts = new Map();
  const tooDeep = new Map(); // no text to compare: the same only as itself
  let next = 0;
  const numberIn = (map, v) => {
    let n = map.get(v);
    if (n === undefined) map.set(v, (n = next++));
    return n;
  };
  return (v) => {
    if (typeof v !== 'object') return numberIn(plain, v);
    let text;
    try {
      text = JSON.stringify(v);
    } catch {
      return numberIn(tooDeep, v);
    }
    return numberIn(texts, text);
  };
};

const read = (entry, place, numberOf) => {
  const { part } = entry;
  const fields = new Map();
  for (const [name, value] of Object.entries(part)) {
    if (!LEFT_OUT.has(name) && value !== null && value !== undefined) fields.set(name, numberOf(value));
  }
  return { entry, place, fields, order: textOf(part.poNumber), status: textOf(part.status).toLowerCase() };
};

const differing = (a, b) => {
  let count = b.fields.size;
  for (const [name, value] of a.fields) {
    const other = b.fields.get(name);
    if (other === undefined) count += 1;
    else if (other === value) count -= 1;
  }
  return count;
};

// Smaller is closer. Points 7 and 8 (the places) are kept by the order the pairs are listed in.
const distance = (s, t) => {
  const order = s.order !== '' && s.order === t.order ? 0 : 1;
  const status = s.status === t.status ? 0 : 1;
  const here = s.entry.here === t.entry.here ? 0 : 1;
  const keep = s.entry.keep === false ? 0 : 1;
  const at = s.entry.at === t.entry.at ? 0 : 1;
  return ((order * 2 + status) * DIFF_STEP + differing(s, t)) * 8 + here * 4 + keep * 2 + at;
};

const matchGroup = (stored, sent, matches) => {
  const byDistance = new Map();
  for (const s of stored) {
    for (const t of sent) {
      const d = distance(s, t);
      let pairs = byDistance.get(d);
      if (!pairs) byDistance.set(d, (pairs = []));
      pairs.push(s, t);
    }
  }
  const used = new Set();
  let wanted = Math.min(stored.length, sent.length);
  for (const d of [...byDistance.keys()].sort((a, b) => a - b)) {
    const pairs = byDistance.get(d);
    for (let i = 0; i < pairs.length && wanted > 0; i += 2) {
      const s = pairs[i];
      const t = pairs[i + 1];
      if (used.has(s) || used.has(t)) continue;
      used.add(s).add(t);
      matches.set(t.entry, s.entry);
      wanted -= 1;
    }
    if (wanted === 0) return;
  }
};

export const matchParts = (stored, sent) => {
  const numberOf = numbering();
  const groups = new Map();
  const groupOf = (key) => {
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { stored: [], sent: [] }));
    return group;
  };
  stored.forEach((entry, place) => groupOf(entry.key).stored.push(read(entry, place, numberOf)));
  sent.forEach((entry, place) => groupOf(entry.key).sent.push(read(entry, place, numberOf)));
  const matches = new Map();
  for (const group of groups.values()) matchGroup(group.stored, group.sent, matches);
  return matches;
};
