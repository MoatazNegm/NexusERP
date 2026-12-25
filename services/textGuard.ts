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

// Where a row sits: a field name, or a row of a list (by its id when it has one, else by its place).
type Step = string | { at: number; len: number; id?: string };

// Statuses replaced on objects of a record that have no row key of their own (nested objects, rows without id).
const loose = new Map<string, { path: Step[]; field: string; value: any; shown: string }[]>();

const step = (row: any, at: number, len: number): Step =>
  ({ at, len, id: isRec(row) && row.id !== undefined && row.id !== null ? String(row.id) : undefined });

const find = (v: any, path: Step[]): any => path.reduce((node: any, s) => {
  if (typeof s === 'string') return isRec(node) ? node[s] : undefined;
  if (!Array.isArray(node)) return undefined;
  if (s.id !== undefined) {
    const same = (r: any) => isRec(r) && String(r.id) === s.id;
    return same(node[s.at]) ? node[s.at] : node.find(same);
  }
  // Without an id the place is only trusted while no row was removed.
  return node.length >= s.len ? node[s.at] : undefined;
}, v);

const rowKey = (parent: string | null, list: string, row: any): string | null =>
  parent && isRec(row) && row.id !== undefined && row.id !== null ? `${parent}/${list}:${String(row.id)}` : null;

// `levels`: given when `status` of this object is guarded; names the list fields below it whose rows are too.
const clean = (v: any, shape: Shape | undefined, key: string | null, levels?: string[],
  odd?: { path: Step[]; field: string; value: any; shown: string }[], path: Step[] = []): void => {
  if (Array.isArray(v)) {
    v.forEach((row, at) => clean(row, undefined, null, undefined, odd, [...path, step(row, at, v.length)]));
    return;
  }
  if (!isRec(v)) return;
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
    else odd?.push({ path, field: f, value, shown });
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
        [...path, k, step(row, at, child.length)]));
    } else clean(child, undefined, null, undefined, odd, [...path, k]);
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
  if (shape && isRecordAddress) {
    const levels = collection === 'orders' ? ['items', 'components'] : undefined;
    const one = (row: any) => {
      const rid = isRec(row) ? row.id : undefined;
      if (rid === undefined || rid === null) {
        clean(row, undefined, null, levels);
        return;
      }
      const record = `${collection}:${String(rid)}`;
      const odd: { path: Step[]; field: string; value: any; shown: string }[] = [];
      clean(row, shape, record, levels, odd);
      if (odd.length) loose.set(record, odd);
      else loose.delete(record);
    };
    if (Array.isArray(data)) data.forEach(one);
    else one(data);
  } else if (collection === 'procurement' && parts[1] === 'history' && parts.length === 2 && Array.isArray(data)) {
    // History of one part: read only, the status of each row is guarded.
    data.forEach(row => clean(row, undefined, null, []));
  } else if (!shape && parts.length <= 2) {
    // Records of the other collections: only `orderStatus` is replaced there, and a save of the record puts it back.
    const one = (row: any) => {
      if (!isRec(row) || (typeof row.id !== 'string' && typeof row.id !== 'number')) {
        clean(row, undefined, null);
        return;
      }
      const record = `${collection}:${String(row.id)}`;
      const odd: { path: Step[]; field: string; value: any; shown: string }[] = [];
      clean(row, undefined, null, undefined, odd);
      if (odd.length) loose.set(record, odd);
      else loose.delete(record);
    };
    if (Array.isArray(data)) data.forEach(one);
    else one(data);
  } else {
    clean(data, undefined, null);
  }
  return data;
};

// The body of a save sent to the address `parts`; returns the text to send.
export const guardSave = (parts: string[], body: string): string => {
  const [collection, id] = parts;
  const shape = ENTITIES[collection];
  if (parts.length > 2) return body;
  let data: any;
  try { data = JSON.parse(body); } catch { return body; }
  const rid = id ?? (isRec(data) ? data.id : undefined);
  if (rid === undefined || rid === null) return body;
  const record = `${collection}:${String(rid)}`;
  let changed = !!shape && putBack(data, shape, record);
  loose.get(record)?.forEach(was => {
    const node = find(data, was.path);
    if (!isRec(node) || node[was.field] !== was.shown) return;
    node[was.field] = was.value;
    changed = true;
  });
  return changed ? JSON.stringify(data) : body;
};

// A component edit (order action "update-component") sends the changed fields only. A field that
// was handed over as empty text and is still empty is left out, so the server keeps what it stores.
export const guardComponentEdit = (orderId: string, body: string): string => {
  let data: any;
  try { data = JSON.parse(body); } catch { return body; }
  const p = data?.action === 'update-component' ? data.payload : null;
  if (!p || !isRec(p.updates)) return body;
  const was = stored.get(`orders:${orderId}/items:${p.itemId}/components:${p.compId}`);
  let changed = false;
  was?.forEach((w, f) => {
    if (p.updates[f] !== (w.shown ?? '')) return;
    delete p.updates[f];
    changed = true;
  });
  return changed ? JSON.stringify(data) : body;
};

// Same use as fetch (the global one, looked up at call time). The data service uses it in place of fetch.
export const guardedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const found = String(typeof input === 'object' && 'url' in input ? input.url : input).match(/\/api\/v1\/([^?#]*)/);
  const parts = found ? found[1].split('/').filter(Boolean) : [];
  if (!parts.length || !BUSINESS.includes(parts[0])) return fetch(input, init);
  const method = (init?.method || 'GET').toUpperCase();
  let send = init;
  if ((method === 'PUT' || method === 'PATCH') && typeof init?.body === 'string') {
    send = { ...init, body: guardSave(parts, init.body) };
  } else if (method === 'POST' && parts[0] === 'orders' && parts[2] === 'dispatch-action' && typeof init?.body === 'string') {
    send = { ...init, body: guardComponentEdit(decodeURIComponent(parts[1]), init.body) };
  }
  const res = await fetch(input, send);
  if (res.ok) {
    const read = res.json.bind(res);
    res.json = async () => guardReply(parts, await read());
  }
  return res;
};
