// Read-side text guard for odd, older-style stored records.
//
// A name, reference or description that is missing or is not text (null, a number, an object,
// a list) used to blank whole screens: the screens call text methods on these fields and cannot
// draw an object. This guard works at the one place where business data reaches the browser:
//   - on reading, such a field is handed to the screens as empty text;
//   - stored data is not touched by this, it only changes the copy the browser works with;
//   - on saving a record, a field that is still empty goes back as it was stored (or is left
//     out if it was missing), so an unrelated edit does not overwrite it. Typed text wins.
// Records whose fields are already text pass through unchanged. Replies of other addresses
// (accounts, settings and so on) are not looked at.

import { STATUS_CONFIG } from '../constants';

type Rec = Record<string, any>;

interface Shape {
  need?: string[];                 // must be text: missing, null or non-text becomes ''
  may?: string[];                  // optional: only a non-text value becomes ''
  lists?: Record<string, Shape>;   // shapes of the rows of a list field
}

// These keys hold text wherever they appear in a business reply.
const ANYWHERE = ['customerName', 'supplierName', 'internalOrderNumber', 'customerReferenceNumber', 'projectName'];

const CONTACTS = ['contactName', 'contactPhone', 'contactAddress', 'contactEmail'];
const MORE_CONTACTS = ['contactName2', 'contactPhone2', 'contactAddress2', 'contactEmail2',
  'contactName3', 'contactPhone3', 'contactAddress3', 'contactEmail3'];

const COMPONENT: Shape = { need: ['description'], may: ['poNumber', 'supplierPartNumber', 'componentNumber'] };
const ITEM: Shape = { need: ['description'], may: ['orderNumber'], lists: { components: COMPONENT } };
const PART: Shape = { need: ['partNumber', 'description'] };

const ENTITIES: Record<string, Shape> = {
  orders: { need: ['customerName', 'internalOrderNumber', 'customerReferenceNumber'], lists: { items: ITEM } },
  customers: {
    need: ['name', 'email', 'phone', 'address'],
    may: ['secondaryEmail', 'deliveryAddress', 'location', ...CONTACTS, ...MORE_CONTACTS]
  },
  suppliers: {
    need: ['name', 'email', 'phone', 'address'],
    may: ['location', 'blacklistReason', ...CONTACTS],
    lists: { priceList: PART }
  },
  inventory: { need: ['sku', 'description'], may: ['category', 'location', 'poNumber', 'orderRef'] }
};

const BUSINESS = ['orders', 'customers', 'suppliers', 'inventory', 'contracts', 'ledger', 'project-wallets',
  'ar', 'ap', 'finance', 'procurement', 'supplier-ledger', 'supplier', 'wht-missing'];

// What was stored in each field that was handed over as empty text, per record and row.
// `shown` = the text handed to the screens when it is not '' (a stored number is shown as its digits: ERP-1389 / ERP-1394).
const stored = new Map<string, Map<string, { had: boolean; value: any; shown?: string }>>();

const isRec = (v: any): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

// A status that is not text is handed over as its digits (finite number) or as the dash, which has its own badge.
// The badge entry is not enumerable, so the screens that list the table do not show it.
if (!Object.prototype.hasOwnProperty.call(STATUS_CONFIG, '-')) {
  Object.defineProperty(STATUS_CONFIG, '-', {
    value: { label: '-', color: 'slate', icon: 'fa-circle-question' },
    enumerable: false, configurable: true, writable: true
  });
}

// Where a row sits: a field name, or a row of a list (by its id when it has one).
type Step = string | { at: number; id?: string };
type Was = { field: string; value: any; shown: string };
type Odd = Was & { path: Step[]; node: Rec };

// Statuses replaced on objects of a record that have no row key and are reached by names and row ids alone.
const loose = new Map<string, (Was & { path: Step[] })[]>();

// Any other object with a replaced status (above all a row without id) may be moved by the screens, so its
// place says nothing: it carries a reference field, which copies keep and every body sent loses again.
// Equal stored values of one record share a reference.
const REF = '_guardRef';
const isRef = (v: any): boolean => typeof v === 'string' && /^guard#\d+$/.test(v);
const refs = new Map<string, Was[]>();
const refsOf = new Map<string, Map<string, string>>(); // per record ('' = none): stored values -> reference
let refCount = 0;

const step = (row: any, at: number): Step =>
  ({ at, id: isRec(row) && row.id !== undefined && row.id !== null ? String(row.id) : undefined });

const find = (v: any, path: Step[]): any => path.reduce((node: any, s) => {
  if (typeof s === 'string') return isRec(node) ? node[s] : undefined;
  if (!Array.isArray(node)) return undefined;
  const same = (r: any) => isRec(r) && String(r.id) === s.id;
  return same(node[s.at]) ? node[s.at] : node.find(same);
}, v);

// Takes over the replaced statuses one reply showed for each record ('' = outside any record).
const remember = (seen: Map<string, Odd[]>): void => seen.forEach((odd, record) => {
  const byPath: (Was & { path: Step[] })[] = [];
  const nodes = new Map<Rec, Was[]>();
  odd.forEach(({ node, path, ...was }) => {
    if (record && path.every(s => typeof s === 'string' || s.id !== undefined)) byPath.push({ ...was, path });
    else if (Object.isExtensible(node)) nodes.set(node, [...(nodes.get(node) || []), was]);
  });
  const before = refsOf.get(record);
  const now = new Map<string, string>(record ? [] : before);
  nodes.forEach((was, node) => {
    let same: string;
    try { same = JSON.stringify(was); } catch { same = `#${refCount}`; }
    const ref = now.get(same) ?? before?.get(same) ?? `guard#${++refCount}`;
    now.set(same, ref);
    refs.set(ref, was);
    node[REF] = ref;
  });
  if (!record) {
    refsOf.set(record, now);
    return;
  }
  // A record read again forgets the values it no longer holds.
  const live = new Set(now.values());
  before?.forEach(ref => { if (!live.has(ref)) refs.delete(ref); });
  if (now.size) refsOf.set(record, now);
  else refsOf.delete(record);
  if (byPath.length) loose.set(record, byPath);
  else loose.delete(record);
});

// Removes the references from parsed body data; with `restore`, first puts back what each one stands for.
// Not recursive, so that no depth of nesting can make it throw.
const resolveRefs = (data: any, restore: boolean): boolean => {
  let changed = false;
  const todo = [data];
  while (todo.length) {
    const v = todo.pop();
    if (!v || typeof v !== 'object') continue;
    if (!Array.isArray(v) && isRef(v[REF])) {
      if (restore) refs.get(v[REF])?.forEach(was => { if (v[was.field] === was.shown) v[was.field] = was.value; });
      delete v[REF];
      changed = true;
    }
    Object.keys(v).forEach(k => todo.push(v[k]));
  }
  return changed;
};

// The same on the text of a body; a body without references comes back as the very same string.
const unref = (body: string, restore: boolean): string => {
  if (!body.includes(REF)) return body;
  try {
    const data = JSON.parse(body);
    return resolveRefs(data, restore) ? JSON.stringify(data) : body;
  } catch { return body; }
};

const rowKey = (parent: string | null, list: string, row: any): string | null =>
  parent && isRec(row) && row.id !== undefined && row.id !== null ? `${parent}/${list}:${String(row.id)}` : null;

// `levels`: given when `status` of this object is guarded; names the list fields below it whose rows are too.
// `open`: given while looking for the records of a wrapped reply; the outermost objects with an id are those.
const clean = (v: any, shape: Shape | undefined, key: string | null, levels?: string[],
  odd?: Odd[], path: Step[] = [], open?: (id: string | number) => Odd[]): void => {
  if (Array.isArray(v)) {
    v.forEach((row, at) => clean(row, undefined, null, undefined, odd, [...path, step(row, at)], open));
    return;
  }
  if (!isRec(v)) return;
  if (open && (typeof v.id === 'string' || typeof v.id === 'number')) {
    odd = open(v.id);
    path = [];
    open = undefined;
  }
  const kept = new Map<string, { had: boolean; value: any; shown?: string }>();
  const blank = (f: string) => {
    // ERP-1389-NUMBER-DESC / ERP-1394-PROC-NUMBER-DESC: a stored finite number is handed over as its digits (search, Expand All
    // and the lists show it); on saving, the same digits go back as the stored number, so stored data is not touched.
    if (typeof v[f] === 'number' && Number.isFinite(v[f])) {
      const shown = String(v[f]);
      kept.set(f, { had: true, value: v[f], shown });
      v[f] = shown;
      return;
    }
    kept.set(f, { had: Object.prototype.hasOwnProperty.call(v, f), value: v[f] });
    v[f] = '';
  };
  shape?.need?.forEach(f => { if (typeof v[f] !== 'string') blank(f); });
  shape?.may?.forEach(f => { if (v[f] !== undefined && v[f] !== null && typeof v[f] !== 'string') blank(f); });
  ANYWHERE.forEach(f => { if (v[f] !== undefined && v[f] !== null && typeof v[f] !== 'string') blank(f); });
  (levels ? ['status', 'orderStatus'] : ['orderStatus']).forEach(f => {
    const value = v[f];
    if (value === undefined || value === null || typeof value === 'string') return;
    const shown = typeof value === 'number' && Number.isFinite(value) ? String(value) : '-';
    if (key) kept.set(f, { had: true, value, shown });
    else odd?.push({ node: v, path, field: f, value, shown });
    v[f] = shown;
  });
  if (key) {
    if (kept.size) stored.set(key, kept);
    else stored.delete(key);
  }
  Object.keys(v).forEach(k => {
    const child = v[k];
    if (!child || typeof child !== 'object') return;
    const rows = shape?.lists?.[k];
    const below = levels && k === levels[0] ? levels.slice(1) : undefined;
    if (Array.isArray(child) && (rows || below)) {
      child.forEach((row, at) => clean(row, rows, rows ? rowKey(key, k, row) : null, below, odd,
        [...path, k, step(row, at)], open));
    } else clean(child, undefined, null, undefined, odd, [...path, k], open);
  });
};

const putBack = (v: any, shape: Shape, key: string): boolean => {
  if (!isRec(v)) return false;
  let changed = false;
  stored.get(key)?.forEach((was, f) => {
    if (v[f] !== (was.shown ?? '')) return;
    if (was.had) v[f] = was.value;
    else delete v[f];
    changed = true;
  });
  Object.keys(shape.lists || {}).forEach(k => {
    if (!Array.isArray(v[k])) return;
    v[k].forEach((row: any) => {
      const sub = rowKey(key, k, row);
      if (sub && putBack(row, shape.lists![k], sub)) changed = true;
    });
  });
  return changed;
};

// A reply of the address `parts` (the pieces after /api/v1/).
export const guardReply = (parts: string[], data: any): any => {
  const [collection, , action] = parts;
  const shape = ENTITIES[collection];
  const isRecordAddress = parts.length <= 2 || (collection === 'orders' && action === 'dispatch-action');
  const seen = new Map<string, Odd[]>();
  const of = (record: string): Odd[] => {
    if (!seen.has(record)) seen.set(record, []);
    return seen.get(record)!;
  };
  const outside = of('');
  if (shape && isRecordAddress) {
    const levels = collection === 'orders' ? ['items', 'components'] : undefined;
    const one = (row: any) => {
      const rid = isRec(row) ? row.id : undefined;
      if (rid === undefined || rid === null) {
        clean(row, undefined, null, levels, outside);
        return;
      }
      const record = `${collection}:${String(rid)}`;
      clean(row, shape, record, levels, of(record));
    };
    if (Array.isArray(data)) data.forEach(one);
    else one(data);
  } else if (collection === 'procurement' && parts[1] === 'history' && parts.length === 2 && Array.isArray(data)) {
    // History of one part: read only, the status of each row is guarded.
    data.forEach(row => clean(row, undefined, null, [], outside));
  } else if (!shape && parts.length <= 2) {
    // Records of the other collections, bare or wrapped: only `orderStatus` is replaced there.
    clean(data, undefined, null, undefined, outside, [], id => of(`${collection}:${String(id)}`));
  } else {
    clean(data, undefined, null, undefined, outside);
  }
  remember(seen);
  return data;
};

// The body of a save sent to the address `parts`; returns the text to send.
// Stated limit: order actions other than "update-component" get no stored value back; only the guard's
// own reference fields are removed from them.
export const guardSave = (parts: string[], body: string): string => {
  const [collection, id, action] = parts;
  const shape = ENTITIES[collection];
  if (parts.length > 2) {
    return collection === 'orders' && action === 'dispatch-action' ? guardComponentEdit(id, body) : unref(body, true);
  }
  let data: any;
  try { data = JSON.parse(body); } catch { return body; }
  let changed = false;
  // A list sent to the collection itself is a list of records, each with its own id.
  (parts.length === 1 && Array.isArray(data) ? data : [data]).forEach((row: any) => { try {
    const rid = id ?? (isRec(row) ? row.id : undefined);
    if (rid === undefined || rid === null) return;
    const record = `${collection}:${String(rid)}`;
    if (shape && putBack(row, shape, record)) changed = true;
    loose.get(record)?.forEach(was => {
      const node = find(row, was.path);
      if (!isRec(node) || node[was.field] !== was.shown) return;
      node[was.field] = was.value;
      changed = true;
    });
  } catch { /* an id that cannot be made into text: that record is left as sent */ } });
  if (resolveRefs(data, true)) changed = true;
  try { return changed ? JSON.stringify(data) : body; } catch { return body; } // nested too deeply to write
};

// A component edit (order action "update-component") sends the changed fields only. A field that
// was handed over as empty text and is still empty is left out, so the server keeps what it stores.
export const guardComponentEdit = (orderId: string, body: string): string => {
  let data: any;
  try { data = JSON.parse(body); } catch { return body; }
  if (data?.action !== 'update-component') return unref(body, false);
  const p = data.payload;
  if (!p || !isRec(p.updates)) return unref(body, true);
  const was = stored.get(`orders:${orderId}/items:${p.itemId}/components:${p.compId}`);
  let changed = false;
  was?.forEach((w, f) => {
    if (p.updates[f] !== (w.shown ?? '')) return;
    delete p.updates[f];
    changed = true;
  });
  if (resolveRefs(data, true)) changed = true;
  return changed ? JSON.stringify(data) : body;
};

// Same use as fetch (the global one, looked up at call time). The data service uses it in place of fetch.
export const guardedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const found = String(typeof input === 'object' && 'url' in input ? input.url : input).match(/\/api\/v1\/([^?#]*)/);
  const parts = found ? found[1].split('/').filter(Boolean) : [];
  const method = (init?.method || 'GET').toUpperCase();
  const body = init?.body;
  // Whatever the address, no body leaves with a reference field in it.
  const sending = (text: string) => (text === body ? init : { ...init, body: text });
  if (!parts.length || !BUSINESS.includes(parts[0])) {
    return fetch(input, typeof body === 'string' ? sending(unref(body, true)) : init);
  }
  let send = init;
  if (typeof body === 'string') {
    if (method === 'PUT' || method === 'PATCH' || (method === 'POST' && parts.length === 1)) {
      send = sending(guardSave(parts, body));
    } else if (method === 'POST' && parts[0] === 'orders' && parts[2] === 'dispatch-action') {
      send = sending(guardComponentEdit(decodeURIComponent(parts[1]), body));
    } else send = sending(unref(body, true));
  }
  const res = await fetch(input, send);
  if (res.ok) {
    const read = res.json.bind(res);
    res.json = async () => guardReply(parts, await read());
  }
  return res;
};
