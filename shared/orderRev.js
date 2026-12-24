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
// Plain text search, no patterns: a create keeps the logs it is sent, so a long text from a user must stay fast.
const hasInOrder = (text, from, ...parts) => {
  for (const part of parts) {
    const at = text.indexOf(part, from);
    if (at === -1) return false;
    from = at + part.length;
  }
  return true;
};
const ROLLBACK_FAILED = '[SYSTEM] Rollback Alert Failed: ';
const NEW_ORDER_SENT = '[SYSTEM] New Order Notification Sent to ';
const NO_RECIPIENTS = '[SYSTEM] [ALERT_FAILED] No recipients for ';
const ALERT = '[SYSTEM] ';
const SENT_TO = ' Alert Sent to ';
const RECIPIENT = [' (', ') via group: '];
const isNoticeText = (text) => {
  if (!text.startsWith(ALERT)) return false;
  if (text.startsWith(ROLLBACK_FAILED)) return true;
  if (text.startsWith(NEW_ORDER_SENT) && hasInOrder(text, NEW_ORDER_SENT.length, ...RECIPIENT)) return true;
  // The alert label (at least one character) is on the first line; the recipient's name after it may hold a line break.
  const firstLine = text.split(/[\n\r\u2028\u2029]/, 1)[0];
  if (firstLine.startsWith(NO_RECIPIENTS) && hasInOrder(firstLine, NO_RECIPIENTS.length + 1, ' alert. Groups: ')) return true;
  const at = firstLine.indexOf(SENT_TO, ALERT.length + 1);
  return at !== -1 && hasInOrder(text, at + SENT_TO.length, ...RECIPIENT);
};
const isServerNotice = (e) => isObject(e) && e.user === 'System' && typeof e.message === 'string' && isNoticeText(e.message);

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
