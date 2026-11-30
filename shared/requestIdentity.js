// Request identity gate (v1.0001262, R36 sign-in batch: ERP-R36-HEADERTRUST, ERP-ANON-READ, test 61 step 13).
// Every /api and /uploads request must carry a signed-in session (cookie issued by a successful /api/v1/login) or a
// valid API key (x-api-key header, or Authorization: Bearer). The user-name header (x-user) alone is no identity any
// more: the gate overwrites it with the verified user, so every route that reads it sees the signed-in user only.
// A request with neither is refused 401 (code SIGN_IN_REQUIRED), except the few routes that must work before
// sign-in (PUBLIC_ROUTES). An identity whose user has no roles may not create orders (403, code NO_ROLE).
// Sessions live in server memory (only a SHA-256 of the session value is kept): a server restart signs everyone out
// and the screen goes back to the sign-in page (services/dataService.ts).
import crypto from 'node:crypto';

export const SESSION_COOKIE = 'nexus_sid';
export const SESSION_IDLE_MS = 12 * 60 * 60 * 1000;      // 12 h without a request ends the session
export const SESSION_MAX_MS = 7 * 24 * 60 * 60 * 1000;   // 7 days at most
export const LAST_USED_EVERY_MS = 60 * 1000;             // API key last-used time is written at most once a minute
export const SIGN_IN_PATH = '/api/v1/login';
export const SIGN_OUT_PATH = '/api/v1/logout';

// Routes that work without a session or key (method + path, path compared lower-case without a trailing slash).
export const PUBLIC_ROUTES = [
    ['POST', SIGN_IN_PATH],                                   // sign-in itself (password or API key in the body)
    ['POST', SIGN_OUT_PATH],                                  // sign-out (ends the session if there is one)
    ['GET', '/api/v1/auth/environments'],                     // sign-in screen: environments offered for a name
    ['GET', '/api/health'],                                   // hosting health check (render.yaml)
    ['GET', '/api/log-crash'],                                // front-end crash logger (the sign-in screen can crash too)
    ['GET', '/api/v1/integrations/google-drive/callback'],    // OAuth browser redirects: they check their own one-time state
    ['GET', '/api/v1/integrations/dropbox/callback'],
];

export const SIGN_IN_REQUIRED_TEXT = 'Sign-in required: this request has no signed-in session and no valid API key. A user name in the x-user header is not accepted on its own.';
export const SIGN_IN_REQUIRED_TEXT_AR = 'يلزم تسجيل الدخول: هذا الطلب ليس له جلسة دخول ولا مفتاح API صالح، واسم المستخدم في الترويسة x-user وحده لا يكفي.';
export const NO_ROLE_TEXT = 'This identity has no roles, so it may not create orders. Ask an admin to give the user a role.';
export const NO_ROLE_TEXT_AR = 'هذه الهوية ليس لها أي دور، فلا يمكنها إنشاء طلبات. اطلب من المسؤول إعطاء المستخدم دورًا.';

const normPath = (p) => {
    let s = String(p || '').toLowerCase();
    while (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
    return s;
};
export const isGatedPath = (p) => {
    const s = normPath(p);
    return s === '/api' || s.startsWith('/api/') || s === '/uploads' || s.startsWith('/uploads/');
};
export const isPublicRoute = (method, p) => {
    const m = String(method || '').toUpperCase() === 'HEAD' ? 'GET' : String(method || '').toUpperCase();
    const s = normPath(p);
    return PUBLIC_ROUTES.some(([pm, pp]) => pm === m && pp === s);
};
export const isOrderCreate = (method, p) => String(method || '').toUpperCase() === 'POST' && normPath(p) === '/api/v1/orders';

export const readCookie = (header, name) => {
    for (const part of String(header || '').split(';')) {
        const i = part.indexOf('=');
        if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
    return '';
};
export const apiKeyFromHeaders = (headers) => {
    const h = headers || {};
    const direct = String(h['x-api-key'] || '').trim();
    if (direct) return direct;
    const m = /^Bearer\s+(.+)$/i.exec(String(h['authorization'] || '').trim());
    return m ? m[1].trim() : '';
};
const digest = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const findUser = (db, name) => ((db && db.users) || []).find(u => sameName(u && u.username, name));

// deps: findApiKey(secret) -> key record or null; readLiveDb() -> live db object; writeLiveDb(db) -> bool; now() -> ms.
export function createIdentityGate({ findApiKey, readLiveDb, writeLiveDb, now = () => Date.now() }) {
    const sessions = new Map(); // sha256(session value) -> { username, knownUser, created, seen }

    const prune = (t) => {
        for (const [k, s] of sessions) if (t - s.seen > SESSION_IDLE_MS || t - s.created > SESSION_MAX_MS) sessions.delete(k);
    };
    const cookieText = (req, value, maxAgeSec) => {
        const secure = req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
        return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
    };
    const lookupSession = (value, t) => {
        if (!value) return null;
        const k = digest(value);
        const s = sessions.get(k);
        if (!s) return null;
        if (t - s.seen > SESSION_IDLE_MS || t - s.created > SESSION_MAX_MS) { sessions.delete(k); return null; }
        return { key: k, s };
    };
    const rolesOf = (username, keyRec) => {
        let db = null;
        try { db = readLiveDb(); } catch { db = null; }
        const u = findUser(db, username);
        if (u) return Array.isArray(u.roles) ? u.roles : [];
        return keyRec && Array.isArray(keyRec.roles) ? keyRec.roles : [];
    };
    const touchKey = (rec, t) => {
        const last = rec && rec.lastUsedAt ? Date.parse(rec.lastUsedAt) : NaN;
        if (Number.isFinite(last) && t - last < LAST_USED_EVERY_MS) return;
        try {
            const db = readLiveDb();
            const row = ((db && db.apiKeys) || []).find(k => k && k.id === rec.id);
            if (!row) return;
            const prev = row.lastUsedAt ? Date.parse(row.lastUsedAt) : NaN;
            if (Number.isFinite(prev) && t - prev < LAST_USED_EVERY_MS) { rec.lastUsedAt = row.lastUsedAt; return; }
            row.lastUsedAt = new Date(t).toISOString();
            if (writeLiveDb(db)) rec.lastUsedAt = row.lastUsedAt;
        } catch { /* last-used is best effort: never blocks the request */ }
    };
    const refuse = (res, status, code, error, errorAr, signIn) => {
        if (signIn) res.set('x-sign-in-required', '1');
        return res.status(status).json({ error, errorAr, code });
    };

    const gate = (req, res, next) => {
        if (req.method === 'OPTIONS' || !isGatedPath(req.path)) return next();
        const t = now();
        const p = normPath(req.path);
        const cookieValue = readCookie(req.headers.cookie, SESSION_COOKIE);

        if (req.method === 'POST' && p === SIGN_OUT_PATH) {
            const found = lookupSession(cookieValue, t);
            if (found) sessions.delete(found.key);
            res.set('Set-Cookie', cookieText(req, '', 0));
            return res.json({ ok: true });
        }
        if (req.method === 'POST' && p === SIGN_IN_PATH) {
            // A successful sign-in answer carries the user record: issue the session cookie with it.
            const send = res.json.bind(res);
            res.json = (body) => {
                if (res.statusCode >= 200 && res.statusCode < 300 && body && typeof body.username === 'string' && body.username.trim()) {
                    prune(t);
                    const old = lookupSession(cookieValue, t);
                    if (old) sessions.delete(old.key);
                    const value = crypto.randomBytes(32).toString('base64url');
                    let knownUser = false;
                    try { knownUser = !!findUser(readLiveDb(), body.username); } catch { knownUser = false; }
                    sessions.set(digest(value), { username: body.username.trim(), knownUser, created: t, seen: t });
                    res.set('Set-Cookie', cookieText(req, value, Math.floor(SESSION_MAX_MS / 1000)));
                }
                return send(body);
            };
            delete req.headers['x-user'];
            return next();
        }

        let username = '';
        let keyRec = null;
        const found = lookupSession(cookieValue, t);
        if (found) {
            let liveDb = null;
            try { liveDb = readLiveDb(); } catch { liveDb = null; }
            if (found.s.knownUser && liveDb && !findUser(liveDb, found.s.username)) {
                sessions.delete(found.key);   // the user was deleted: the session ends
            } else {
                const claimed = String(req.headers['x-user'] || '').trim();
                if (claimed && claimed !== 'System' && !sameName(claimed, found.s.username)) {
                    // The screen names another user than the one signed in (sign-in in another tab): sign in again.
                    return refuse(res, 401, 'SESSION_USER_MISMATCH', SIGN_IN_REQUIRED_TEXT, SIGN_IN_REQUIRED_TEXT_AR, true);
                }
                found.s.seen = t;
                username = found.s.username;
                req.identity = { method: 'session', username };
            }
        }
        if (!username) {
            const secret = apiKeyFromHeaders(req.headers);
            if (secret) {
                let rec = null;
                try { rec = findApiKey(secret); } catch { rec = null; }
                if (!rec || rec.enabled === false || !rec.username) {
                    return refuse(res, 401, 'INVALID_API_KEY', 'The API key is not valid (unknown, disabled or revoked).', 'مفتاح API غير صالح (غير معروف أو معطل أو ملغى).', false);
                }
                keyRec = rec;
                username = rec.username;
                req.identity = { method: 'api-key', username, keyId: rec.id };
                touchKey(rec, t);
            }
        }
        if (!username) {
            delete req.headers['x-user'];
            if (isPublicRoute(req.method, req.path)) return next();
            return refuse(res, 401, 'SIGN_IN_REQUIRED', SIGN_IN_REQUIRED_TEXT, SIGN_IN_REQUIRED_TEXT_AR, true);
        }
        req.headers['x-user'] = username;
        if (isOrderCreate(req.method, req.path) && rolesOf(username, keyRec).length === 0) {
            return refuse(res, 403, 'NO_ROLE', NO_ROLE_TEXT, NO_ROLE_TEXT_AR, false);
        }
        return next();
    };
    gate.sessionCount = () => sessions.size;
    return gate;
}
