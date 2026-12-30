import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmergencyLogin, EMERGENCY_WINDOW_MS } from '../shared/emergencyLogin.js';
import { KEY, OLD } from './settingsKeyHelpers.js';

const PASS = 'made-up-pass-123';
const env = { SETTINGS_KEY: KEY, SETTINGS_KEY_OLD_2: OLD, EMERGENCY_LOGIN_PASSWORD: ` ${PASS} ` };
const ask = (s, extra = {}) => s.check({ username: 'factory', password: PASS, environment: 'live', now: 2000, ...extra });

test('closed cases', () => {
  const cases = [
    [undefined, 'not_set'], ['  ', 'not_set'], ['x'.repeat(11), 'short'], [KEY, 'reused'], [` ${OLD} `, 'reused'],
  ];
  for (const [value, reason] of cases) {
    const s = createEmergencyLogin({ env: { ...env, EMERGENCY_LOGIN_PASSWORD: value }, startedAt: 1000 });
    assert.deepEqual([s.state, s.reason], ['closed', reason]);
    for (const password of [value, value?.trim?.(), undefined, '', 5, null, 'made-up-fixed-text']) {
      assert.equal(ask(s, { password }), 'no');
    }
  }
});

test('open: exact password, window and environment', () => {
  const s = createEmergencyLogin({ env, startedAt: 1000 });
  assert.deepEqual([s.state, s.reason], ['open', '']);
  assert.equal(ask(s), 'ok');
  assert.equal(ask(s, { environment: undefined }), 'ok');
  assert.equal(ask(s, { environment: 'test' }), 'wrong_environment');
  assert.equal(ask(s, { now: 1000 }), 'ok');
  assert.equal(ask(s, { now: 999 + EMERGENCY_WINDOW_MS }), 'ok');
  assert.equal(ask(s, { now: 1000 + EMERGENCY_WINDOW_MS }), 'no');
  assert.equal(ask(s, { now: 999 }), 'no');
  assert.equal(ask(s, { username: 'other' }), 'no');
  for (const password of [` ${PASS}`, `${PASS} `, PASS.slice(1), '', undefined, null, 5, {}, [PASS], 'made-up-fixed-text']) {
    assert.equal(ask(s, { password }), 'no');
  }
  for (const now of [undefined, null, NaN, '2000', 2000n, Symbol('x'), {}]) assert.equal(ask(s, { now }), 'no');
  for (const input of [undefined, null, 5, 'x', {}]) assert.equal(s.check(input), 'no');
});
