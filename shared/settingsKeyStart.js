// t206: what the start says about the settings key, the emergency sign-in and the renewal of the stored secrets.
// No line holds a key, a password or a stored value.
import { renewAll } from './settingsRenewal.js';

export const sayKeyState = ({ vault, emergencyLogin, log = console }) => {
    if (!vault.ready) {
        log.error(`[Start] SETTINGS_KEY is not usable (${vault.problem}); new secret values are refused until it is set`);
    }
    if (emergencyLogin.reason === 'short' || emergencyLogin.reason === 'reused') {
        log.warn(`[Start] EMERGENCY_LOGIN_PASSWORD is ${emergencyLogin.reason}; the emergency sign-in is closed`);
    }
};

// store: { names, read, write }. The read must throw on a read error: an older copy must never be written over the data.
export const renewAndSay = ({ store, vault, log = console }) => {
    const renewal = renewAll({ ...store, vault, log });
    renewal.unreadable.forEach(({ name, fields }) => {
        log.warn(`[Start] ${name}: cannot open ${fields.join(', ')}; set the former key in SETTINGS_KEY_OLD`);
    });
    renewal.failed.forEach((name) => log.error(`[Start] ${name}: the store could not be read or written; its stored secrets are not renewed yet`));
    if (renewal.done.length) log.info(`[Start] stored secrets encrypted again under SETTINGS_KEY: ${renewal.done.join(', ')}`);
    return renewal;
};
