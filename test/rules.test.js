import test from 'node:test';
import assert from 'node:assert/strict';
import { recordRevOf } from '../shared/orderRev.js';

const userEntry = { timestamp: 't1', message: 'Order created', status: 'LOGGED', user: 'made-user' };
const order = (extra = {}) => ({ id: 'o1', status: 'LOGGED', items: [{ id: 'l1', quantity: 2 }], logs: [userEntry], ...extra });
const entry = (message, user = 'System') => ({ timestamp: 't2', message, status: 'LOGGED', user });

const NOTICES = [
  '[SYSTEM] Order Hold Alert Sent to Made Name (made@example.invalid) via group: made-group',
  '[SYSTEM] [ALERT_FAILED] No recipients for Order Hold alert. Groups: g1, g2',
  '[SYSTEM] New Order Notification Sent to Made Name (made@example.invalid) via group: made-group',
  '[SYSTEM] [ALERT_FAILED] No recipients for new order alert. Groups: ',
  '[SYSTEM] Rollback Alert Sent to Made (Name) (made@example.invalid) via group: made-group',
  '[SYSTEM] Rollback Alert Failed: connect refused\nsecond line',
];

test('every notice form is ignored, in any number and place', () => {
  const base = recordRevOf(order());
  for (const message of NOTICES) assert.equal(recordRevOf(order({ logs: [entry(message), userEntry, entry(message)] })), base, message);
  assert.equal(recordRevOf(order({ logs: [...NOTICES.map(m => entry(m)), userEntry] })), base);
});

test('no logs, empty logs and only notices give one value', () => {
  const bare = order(); delete bare.logs;
  const value = recordRevOf(bare);
  assert.equal(recordRevOf(order({ logs: [] })), value);
  assert.equal(recordRevOf(order({ logs: NOTICES.map(m => entry(m)) })), value);
  assert.notEqual(recordRevOf(order()), value);
});

test('the compliance flag does not count, at the top level only', () => {
  const base = recordRevOf(order());
  assert.equal(recordRevOf(order({ loggingComplianceViolation: false })), base);
  assert.equal(recordRevOf(order({ loggingComplianceViolation: true })), base);
  assert.notEqual(recordRevOf(order({ items: [{ id: 'l1', quantity: 2, loggingComplianceViolation: true }] })), base);
});

test('other entries and other fields still change the value', () => {
  const base = recordRevOf(order());
  const others = [
    entry(NOTICES[0], 'made-user'), entry(NOTICES[0], 'system'), entry('Status changed'),
    entry(' ' + NOTICES[5]), entry('Note: ' + NOTICES[0]), entry('x\n' + NOTICES[5]),
    entry('[SYSTEM] Alert Sent to x'), entry(undefined), { user: 'System' }, null, 'text', 7, [],
  ];
  for (const other of others) assert.notEqual(recordRevOf(order({ logs: [userEntry, other] })), base, JSON.stringify(other));
  const second = entry('Note added', 'other-user');
  const two = recordRevOf(order({ logs: [userEntry, second] }));
  assert.notEqual(recordRevOf(order({ logs: [second, userEntry] })), two);
  assert.notEqual(recordRevOf(order({ logs: [{ ...userEntry, message: 'changed' }] })), base);
  assert.notEqual(recordRevOf(order({ items: [{ id: 'l1', quantity: 2, logs: [entry(NOTICES[0])] }] })), base);
  assert.notEqual(recordRevOf(order({ note: 'x' })), base);
});

test('the record passed in is not changed and odd logs do not fail', () => {
  const record = order({ logs: [userEntry, entry(NOTICES[0]), null], loggingComplianceViolation: true });
  const before = structuredClone(record);
  recordRevOf(record);
  assert.deepEqual(record, before);
  for (const logs of [null, 'x', 0, {}, [null], [undefined], [[]]]) assert.equal(typeof recordRevOf(order({ logs })), 'string');
  assert.equal(typeof recordRevOf(null), 'string');
});
