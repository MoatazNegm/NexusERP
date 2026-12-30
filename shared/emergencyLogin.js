import crypto from 'node:crypto';
import { readKeys } from './settingsVault.js';

export const EMERGENCY_USER = 'factory';
export const EMERGENCY_WINDOW_MS = 300000;
const MIN_PASSWORD_LENGTH = 12;

// utf16le keeps every code unit, so only the exact same text gives the same digest
const digest = (text) => crypto.createHash('sha256').update(Buffer.from(text, 'utf16le')).digest();

// t206: the emergency sign-in of the first minutes after a start. Its password is EMERGENCY_LOGIN_PASSWORD only; not set = closed.
export const createEmergencyLogin = ({ env = {}, startedAt }) => {
  const wanted = typeof env?.EMERGENCY_LOGIN_PASSWORD === 'string' ? env.EMERGENCY_LOGIN_PASSWORD.trim() : '';
  const keys = readKeys(env);
  let reason = '';
  if (!wanted) reason = 'not_set';
  else if (wanted.length < MIN_PASSWORD_LENGTH) reason = 'short';
  else if ([keys.current, ...keys.former].includes(wanted)) reason = 'reused';
  const expected = reason ? null : digest(wanted);

  return {
    state: expected ? 'open' : 'closed',
    reason,
    check: (input) => {
      const { username, password, environment, now } = input || {};
      if (!expected || username !== EMERGENCY_USER || typeof password !== 'string' || typeof now !== 'number') return 'no';
      const elapsed = now - startedAt;
      if (!(elapsed >= 0 && elapsed < EMERGENCY_WINDOW_MS)) return 'no';
      if (!crypto.timingSafeEqual(digest(password), expected)) return 'no';
      return (environment || 'live') === 'live' ? 'ok' : 'wrong_environment';
    },
  };
};
