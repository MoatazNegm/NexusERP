// t301: the way of a storage connection (Google Drive, Dropbox) from its start in Settings to the return of the browser.
// The return carries no signed-in user, so its state tells where it belongs: one provider, one place (a sandbox, or '' for live) and one user (ofLive: a user of live, not of the sandbox only).
// The state is sealed (AES-256-GCM): nobody outside the server can read, change or make one. It is used once and ends after 15 minutes.
import crypto from 'node:crypto';

export const CONNECTION_MS = 15 * 60 * 1000;

// secret: shared by all servers of an app; without one the key is made here and lives as long as this process.
// claim(id): false when another server has used this state before; it may throw when that cannot be told.
export const createConnectionStates = ({ secret = '', claim = async () => true, now = () => Date.now() } = {}) => {
    const key = secret ? crypto.createHmac('sha256', secret).update('storage-connection-v1').digest() : crypto.randomBytes(32);
    const used = new Map(); // id -> end
    return {
        issue: ({ provider, sandbox, user, ofLive }) => {
            const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(provider));
            const body = Buffer.concat([c.update(JSON.stringify({ sandbox, user, ofLive, end: now() + CONNECTION_MS, id: crypto.randomUUID() }), 'utf8'), c.final()]);
            return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
        },
        // { sandbox, user, ofLive }, or null for a state that is not (or no longer) good.
        take: async (provider, state) => {
            let st;
            try {
                const raw = Buffer.from(String(state), 'base64url');
                const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(provider)).setAuthTag(raw.subarray(12, 28));
                st = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'));
            } catch { return null; }
            const t = now();
            for (const [id, end] of used) if (end < t) used.delete(id);
            if (!(st.end >= t) || used.has(st.id)) return null;
            used.set(st.id, st.end);
            return (await claim(st.id)) ? { sandbox: st.sandbox, user: st.user, ofLive: st.ofLive } : null;
        },
    };
};

export const CONNECTION_TEXT = {
    badState: {
        error: 'Invalid or expired authorization state. An admin starts the connection again from Settings.',
        errorAr: 'طلب الربط غير صالح أو انتهت مدته. يبدأ المسؤول الربط مرة أخرى من الإعدادات.',
    },
    notAllowed: {
        error: 'Not connected: the user who started this connection may no longer change the storage settings there. Nothing was changed.',
        errorAr: 'لم يتم الربط: المستخدم الذي بدأ هذا الربط لم يعد يملك صلاحية تغيير إعدادات التخزين هناك. لم يتغير شيء.',
    },
    notChecked: {
        error: 'Not connected: the cloud store does not answer now. Nothing was changed. Start the connection again from Settings in a moment.',
        errorAr: 'لم يتم الربط: التخزين السحابي لا يستجيب الآن. لم يتغير شيء. ابدأ الربط مرة أخرى من الإعدادات بعد لحظات.',
    },
    refusedBy: (name, why) => ({ error: `${name} authorization failed: ${why}`, errorAr: `لم تتم الموافقة من ${name}. لم يتغير شيء.` }),
    stopped: (why) => ({ error: why, errorAr: 'لم يتم الربط. يبدأ المسؤول الربط مرة أخرى من الإعدادات.' }),
    failed: (why) => CONNECTION_TEXT.stopped(`OAuth callback failed: ${why}`),
};

const escaped = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// What the browser shows at the return, in both languages.
export const connectionPage = (res, status, { error, errorAr }) => res.status(status)
    .send(`<html><meta charset="utf-8"><body style="font-family: Arial, sans-serif; padding: 24px;"><p>${escaped(error)}</p><p dir="rtl">${escaped(errorAr)}</p></body></html>`);
