// ERP-R37-SETTINGSLEAK (v1.0001262): a saved settings secret is never sent back to the browser or the API after it is saved
// (R37 standing rule: "do not show the saved password after it is submitted"). Every settings reply (list, item, create,
// update; sandbox replies that inherit the live AI settings included) carries the field as '' plus a "<field>Set" flag
// (true = a value is saved, false = none). No cipher text, no part of the value. A blank field in a save keeps the saved
// value (the server's existing preservation), so a page that shows the redacted settings can be saved without losing it.
// The mail password (emailConfig.hasPassword, R37 relay) and the OpenAI / Claude keys (hasKey) have their own flags.

export const SETTINGS_SECRET_FIELDS = Object.freeze([
    ['geminiConfig', 'apiKey'],
    ['dropboxConfig', 'appSecret'],
    ['dropboxConfig', 'refreshToken'],
    ['googleDriveConfig', 'clientSecret'],
    ['googleDriveConfig', 'refreshToken'],
    ['localStorageConfig', 'secretKey'],
    [null, 'tursoAuthToken'],
]);

export const secretSetFlag = (field) => `${field}Set`;

const hasValue = (v) => (typeof v === 'string' ? v.trim() !== '' : (v !== undefined && v !== null && v !== false && v !== ''));
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

// One settings record as it may go to a client: secret values replaced by '' and a set / not set flag.
export function redactSettingsSecrets(s) {
    if (!isObj(s)) return s;
    const out = { ...s };
    for (const [grp, f] of SETTINGS_SECRET_FIELDS) {
        if (grp === null) {
            out[secretSetFlag(f)] = hasValue(out[f]);
            out[f] = '';
            continue;
        }
        if (!isObj(out[grp])) continue;
        out[grp] = { ...out[grp], [f]: '', [secretSetFlag(f)]: hasValue(out[grp][f]) };
    }
    return out;
}

// A settings reply body: a list of records, one record, or an error object (left as it is).
export function redactSettingsReply(body) {
    if (Array.isArray(body)) return body.map(redactSettingsSecrets);
    if (isObj(body) && body.error === undefined) return redactSettingsSecrets(body);
    return body;
}

// Wrap res.json of one settings request so whatever that handler sends is redacted.
export function settingsSecretsWrapJson(res) {
    if (!res || res.__settingsSecretsWrapped) return;
    const orig = res.json.bind(res);
    res.json = (body) => orig(redactSettingsReply(body));
    res.__settingsSecretsWrapped = true;
}

// Before a save: the "<field>Set" flags are reply-only and never stored. A secret sent back blank (or left out) with its
// flag true means "unchanged": the stored value is put back first, so the existing save rules keep it (a stored cipher
// value is kept as the stored secret). Blank with the flag false or missing keeps the old behaviour (e.g. Google Drive
// clears its saved sign-in when the page sends refreshToken '' after the client id or secret changed).
export function prepareSettingsSave(body, stored) {
    if (!isObj(body)) return body;
    const out = { ...body };
    const st = isObj(stored) ? stored : {};
    for (const [grp, f] of SETTINGS_SECRET_FIELDS) {
        const flag = secretSetFlag(f);
        if (grp === null) {
            const keep = out[flag] === true && !hasValue(out[f]) && hasValue(st[f]);
            delete out[flag];
            if (keep) out[f] = st[f];
            continue;
        }
        if (!isObj(out[grp])) continue;
        const g = { ...out[grp] };
        const keep = g[flag] === true && !hasValue(g[f]) && isObj(st[grp]) && hasValue(st[grp][f]);
        delete g[flag];
        if (keep) g[f] = st[grp][f];
        out[grp] = g;
    }
    return out;
}
