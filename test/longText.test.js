import test from 'node:test';
import assert from 'node:assert/strict';
import { recordRevOf } from '../shared/orderRev.js';

const userEntry = { timestamp: 't1', message: 'Order created', status: 'LOGGED', user: 'made-user' };
const order = (...messages) => ({ id: 'o1', status: 'LOGGED', logs: [userEntry, ...messages.map(message => ({ timestamp: 't2', message, status: 'LOGGED', user: 'System' }))] });
const isIgnored = (message) => recordRevOf(order(message)) === recordRevOf(order());

const ALERT = '[SYSTEM] Order Hold Alert Sent to ';
const NEW_ORDER = '[SYSTEM] New Order Notification Sent to ';
const NO_RECIPIENTS = '[SYSTEM] [ALERT_FAILED] No recipients for ';

test('the six message forms of the server are ignored', () => {
  const forms = [
    ALERT + 'Made Name (made@example.invalid) via group: made-group',
    NO_RECIPIENTS + 'Order Hold alert. Groups: g1, g2',
    NEW_ORDER + 'Made Name (made@example.invalid) via group: made-group',
    NO_RECIPIENTS + 'new order alert. Groups: g1',
    '[SYSTEM] Rollback Alert Sent to Made Name (made@example.invalid) via group: made-group',
    '[SYSTEM] Rollback Alert Failed: connect refused',
  ];
  for (const message of forms) assert.ok(isIgnored(message), message);
});

test('a line break in the name of a recipient or group does not matter', () => {
  for (const br of ['\n', '\r\n', '\r', '\u2028', '\u2029', '\n\n']) {
    for (const start of [ALERT, NEW_ORDER, '[SYSTEM] Rollback Alert Sent to ']) {
      assert.ok(isIgnored(`${start}Made${br}Name (made@example.invalid) via group: made-group`), JSON.stringify(start + br));
      assert.ok(isIgnored(`${start}${br}Made (made@example.invalid) via group: made${br}group`), JSON.stringify(start + br));
    }
  }
});

test('near misses are not ignored', () => {
  const misses = [
    '[SYSTEM]  Alert Sent to A (a) via group: g', // no label
    '[SYSTEM] Stock moved\nX Alert Sent to A (a) via group: g', // the label is one line
    '[SYSTEM] Stock moved\rX Alert Sent to A (a) via group: g',
    ALERT + 'A (a)', ALERT + 'A(a) via group: g', ALERT + 'A ) via group: g (a', ALERT + 'A (a) via group:g',
    NEW_ORDER + 'A (a)', NEW_ORDER + 'A(a) via group: g', NEW_ORDER + 'A ) via group: g (a',
    NO_RECIPIENTS + ' alert. Groups: g', NO_RECIPIENTS + 'Order Hold alert.', NO_RECIPIENTS + 'Order\nHold alert. Groups: g',
    '[SYSTEM] Rollback Alert Failed', '\n[SYSTEM] Rollback Alert Failed: x',
  ];
  for (const message of misses) assert.ok(!isIgnored(message), JSON.stringify(message));
});

test('a long text or a long log takes no long time', () => {
  // A limit far above the need (a few ms): the patterns used before took many seconds for 20000 characters.
  const LIMIT_MS = 2000;
  const parts = [' Alert Sent to ', ' Alert Sent to  ()', ' Alert Sent to  (', ' (', ') via group: ', ' () via group:', ' alert. Groups:', '\n', '\n Alert Sent to  (', '(', ' ', 'x'];
  const starts = ['[SYSTEM] x', ALERT, ALERT + ' (', NEW_ORDER, NEW_ORDER + ' (', NO_RECIPIENTS + 'x', '[SYSTEM] Rollback Alert Failed:', ''];
  const check = (name, record) => {
    const from = performance.now();
    recordRevOf(record);
    const ms = performance.now() - from;
    assert.ok(ms < LIMIT_MS, `${name}: ${Math.round(ms)} ms`);
  };
  for (const length of [20000, 1000000]) {
    for (const start of starts) {
      for (const part of parts) {
        check(`${length} characters, ${JSON.stringify(start)} and many ${JSON.stringify(part)}`, order((start + part.repeat(Math.ceil(length / part.length))).slice(0, length)));
      }
    }
  }
  check('20000 entries', order(...Array.from({ length: 20000 }, (_, i) => '[SYSTEM] x' + ' Alert Sent to  ()'.repeat(i % 10))));
});
