// Record revision of an order (recordRev, see DEVELOPMENT.md, release 1362): refuses a save made from an old copy.
import { createHash } from 'node:crypto';

const STALE_ERROR = 'This order was changed by someone else after you opened it. Nothing was saved. Note your changes, open the order again and enter them.';
const STALE_ERROR_AR = 'تم تعديل هذا الأمر بواسطة مستخدم آخر بعد أن فتحته. لم يتم حفظ أي شيء. دوّن تعديلاتك ثم افتح الأمر من جديد وأدخلها.';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// The same content gives the same text whatever the order of the keys.
const sortKeys = (v) => Array.isArray(v) ? v.map(sortKeys)
  : isObject(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])]))
  : v;

// Log entries server.js writes on its own (runThresholdAudit, the rollback mail): no user changed the order.
const SERVER_NOTICES = [
  /^\[SYSTEM\] .+ Alert Sent to .* \(.*\) via group: /,
  /^\[SYSTEM\] \[ALERT_FAILED\] No recipients for .+ alert\. Groups: /,
  /^\[SYSTEM\] New Order Notification Sent to .* \(.*\) via group: /,
  /^\[SYSTEM\] Rollback Alert Failed: /,
];
const isServerNotice = (e) => isObject(e) && e.user === 'System' && typeof e.message === 'string'
  && SERVER_NOTICES.some(form => form.test(e.message));

export function recordRevOf(record) {
  // Through JSON first: the content as it is stored (an undefined field is the same as a missing one).
  const stored = JSON.parse(JSON.stringify(record ?? null));
  if (isObject(stored)) {
    delete stored.recordRev;
    delete stored.loggingComplianceViolation;
    if (Array.isArray(stored.logs)) {
      stored.logs = stored.logs.filter(e => !isServerNotice(e));
      if (stored.logs.length === 0) delete stored.logs;
    }
  }
  return createHash('sha256').update(JSON.stringify(sortKeys(stored))).digest('hex');
}

export function staleRefusal(storedRecord, sentRev) {
  if (sentRev === undefined || sentRev === null || sentRev === '') return null;
  if (sentRev === recordRevOf(storedRecord)) return null;
  return { code: 'STALE_COPY', error: STALE_ERROR, errorAr: STALE_ERROR_AR };
}

export function stampRecordRev(payload, storedList) {
  const byId = new Map((storedList || []).filter(r => r && r.id !== undefined).map(r => [r.id, r]));
  const stamp = (v) => (isObject(v) && byId.has(v.id) ? { ...v, recordRev: recordRevOf(byId.get(v.id)) } : v);
  if (Array.isArray(payload)) return payload.map(stamp);
  if (!isObject(payload)) return payload;
  const out = stamp(payload);
  if (!isObject(out.order)) return out;
  const order = stamp(out.order);
  return order === out.order ? out : { ...out, order };
}

export function recordRevMiddleware(getStoredList) {
  return (req, res, next) => {
    if (String(req.path).startsWith('/api/v1/orders')) {
      const send = res.json;
      // The stored list is read at reply time, so a reply after a save carries the new revision.
      res.json = function (body) {
        const ok = !res.statusCode || res.statusCode < 400;
        return send.call(this, ok ? stampRecordRev(body, getStoredList(req)) : body);
      };
    }
    next();
  };
}
