import test from 'node:test';
import assert from 'node:assert/strict';
import { recordRevOf, staleRefusal } from '../shared/orderRev.js';

const order = () => ({ id: 'o1', status: 'LOGGED', items: [{ id: 'l1', quantity: 2 }], logs: [{ timestamp: 't1', message: 'Order created', status: 'LOGGED', user: 'made-user' }] });
const notice = (message) => ({ timestamp: 't2', message, status: 'LOGGED', user: 'System' });

test('fault A: a server alert entry does not make the open copy stale', () => {
  const rev = recordRevOf(order());
  const o = order();
  o.logs.push(notice('[SYSTEM] Order Hold Alert Sent to Made Name (made@example.invalid) via group: made-group'));
  assert.equal(staleRefusal(o, rev), null);
});

test('fault A: setting only the compliance flag does not make the open copy stale', () => {
  const rev = recordRevOf(order());
  const o = order();
  o.loggingComplianceViolation = true;
  assert.equal(staleRefusal(o, rev), null);
});

test('fault B: the revision of a reply stays current after the server mail log entry', () => {
  const stored = order();
  const replyRev = recordRevOf(stored);
  stored.logs.push(notice('[SYSTEM] Rollback Alert Failed: x'));
  assert.equal(replyRev, recordRevOf(stored));
});
