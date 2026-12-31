// Says which stored part each sent part stands for.
// Of all pairs with the same key, the closest free pair is taken first.

const LEFT_OUT = new Set(['id', 'status', 'poNumber']);

const textOf = (v) => (typeof v === 'string' || Number.isFinite(v) ? String(v).trim() : '');

// Gives equal field values the same number, so each JSON text is built once per part.
// Numbers start at 1: 0 stands for "not there".
const numbering = () => {
  const plain = new Map();
  const texts = new Map();
  const tooDeep = new Map(); // no text to compare: the same only as itself
  let next = 1;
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

// Everything a comparison needs, as numbers where it can be. names[i] has the value values[i].
const read = (entry, numberOf, nameIds) => {
  const { part, here, keep, at } = entry;
  const names = [];
  const values = [];
  for (const [name, value] of Object.entries(part)) {
    if (LEFT_OUT.has(name) || value === null || value === undefined) continue;
    let id = nameIds.get(name);
    if (id === undefined) nameIds.set(name, (id = nameIds.size));
    names.push(id);
    values.push(numberOf(value));
  }
  const order = textOf(part.poNumber);
  return {
    entry, names, values, here, keep, at,
    order: order === '' ? 0 : numberOf(order),
    status: numberOf(textOf(part.status).toLowerCase()),
  };
};

const mostFields = (parts) => parts.reduce((most, p) => Math.max(most, p.names.length), 0);

// scratch has one zero per field name; it is all zeros again on return.
const matchGroup = (stored, sent, scratch, matches) => {
  const cols = sent.length;
  // The code of a pair is smaller the closer it is (points 1 to 6).
  const width = mostFields(stored) + mostFields(sent) + 1; // more than any number of differing fields
  const codes = new Int32Array(stored.length * cols); // one per pair, by stored place, then sent place
  const counts = new Int32Array(4 * width * 8);
  let pair = 0;
  for (const s of stored) {
    for (let i = 0; i < s.names.length; i++) scratch[s.names[i]] = s.values[i];
    const keep = s.keep === false ? 0 : 1;
    for (const t of sent) {
      const { names, values } = t;
      // All fields of both, less one for a name in both, less one more for an equal value.
      let differing = s.names.length + names.length;
      for (let i = 0; i < names.length; i++) {
        const value = scratch[names[i]];
        if (value !== 0) differing -= value === values[i] ? 2 : 1;
      }
      const order = s.order !== 0 && s.order === t.order ? 0 : 1;
      const status = s.status === t.status ? 0 : 1;
      const here = s.here === t.here ? 0 : 1;
      const at = s.at === t.at ? 0 : 1;
      const code = ((order * 2 + status) * width + differing) * 8 + here * 4 + keep * 2 + at;
      codes[pair++] = code;
      counts[code] += 1;
    }
    for (const name of s.names) scratch[name] = 0;
  }

  // Counting sort. Pairs of one code stay in the order of their places (points 7 and 8).
  let next = 0;
  for (let code = 0; code < counts.length; code++) {
    const count = counts[code];
    counts[code] = next;
    next += count;
  }
  const sorted = new Int32Array(codes.length);
  for (let i = 0; i < codes.length; i++) sorted[counts[codes[i]]++] = i;

  const storedUsed = new Uint8Array(stored.length);
  const sentUsed = new Uint8Array(cols);
  let wanted = Math.min(stored.length, cols);
  for (let i = 0; wanted > 0; i++) {
    const col = sorted[i] % cols;
    const row = (sorted[i] - col) / cols;
    if (storedUsed[row] || sentUsed[col]) continue;
    storedUsed[row] = 1;
    sentUsed[col] = 1;
    matches.set(sent[col].entry, stored[row].entry);
    wanted -= 1;
  }
};

export const matchParts = (stored, sent) => {
  const numberOf = numbering();
  const nameIds = new Map();
  const groups = new Map();
  const groupOf = (key) => {
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { stored: [], sent: [] }));
    return group;
  };
  stored.forEach((entry) => groupOf(entry.key).stored.push(read(entry, numberOf, nameIds)));
  sent.forEach((entry) => groupOf(entry.key).sent.push(read(entry, numberOf, nameIds)));
  const matches = new Map();
  const scratch = new Int32Array(nameIds.size);
  for (const group of groups.values()) matchGroup(group.stored, group.sent, scratch, matches);
  return matches;
};
