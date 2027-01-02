// Request identity gate (v1.0001262, R36 sign-in batch: ERP-R36-HEADERTRUST, ERP-ANON-READ, test 61 step 13).
// Every /api and /uploads request must carry a signed-in session (cookie issued by a successful /api/v1/login) or a
// valid API key (x-api-key header, or Authorization: Bearer). The user-name header (x-user) alone is no identity any
// more: the gate overwrites it with the verified user, so every route that reads it sees the signed-in user only.
// A request with neither is refused 401 (code SIGN_IN_REQUIRED), except the few routes that must work before
// sign-in (PUBLIC_ROUTES). An identity whose user has no roles may not create orders (403, code NO_ROLE).
// Sessions live in server memory (only a SHA-256 of the session value is kept): a server restart signs everyone out
// and the screen goes back to the sign-in page (services/dataService.ts).
// v1.0001263 (validator 25 gaps G1-G3):
// - G1: a session whose identity has no live access (user liveAccess false, a key without allowLive, or a user not in
//   the live list that signed in to a sandbox) never reaches live data. A request without the sandbox header is sent
//   to the sandbox the session signed in to (as a direct API key without live access is); a session that signed in
//   to live and lost live access later ends (401 LIVE_ACCESS_ENDED, back to the sign-in page).
// - G2: a session made by key sign-in is tied to that key: when the key is disabled or deleted the session ends (401).
//   A password session ends when the user is removed or the user's stored password changes (reset or change).
// - G3: an identity with no roles may not write anything (every POST, PUT, PATCH, DELETE behind the gate: 403
//   NO_ROLE); reads are unchanged. Order create keeps its own NO_ROLE text.
// v1.0001264 (validator 28 gaps):
// - S28-G1: for a session without live access the x-sandbox-owner header is no longer trusted at all: it is
//   overwritten with the session's own sandbox (foreign values such as another user, "live", "self" or ".." too);
//   a session that signed in to live and lost live access ends (401 LIVE_ACCESS_ENDED) with or without the header.
// - S28-G2b: a direct API key (x-api-key or Bearer) whose user is no longer in the live users list is refused
//   (401 INVALID_API_KEY, English and Arabic text), as its key sign-in and its sessions already are.
// v1.0001265 (validator 30 gap S30-G1):
// - The API-key routes (/api/v1/api-keys: list, create, change incl. the live-access and on/off switches, delete)
//   always read and write the LIVE data file, whatever sandbox the request is routed to. So they now need an
//   identity WITH live access right now: a session that liveAllowed() lets into live, or a direct key that is on and
//   has allowLive true; in both cases a listed user behind it must not have liveAccess false. Anything else is
//   refused before the route (403 LIVE_ACCESS_REQUIRED, English and Arabic text): a key without live access, its
//   key-sign-in session, a sandbox session of a user without live access (admins too), and a key with allowLive
//   true whose user has no live access. The route's own admin check is unchanged and still runs after this one.
// v1.0001266 (validator 31 gap S31-G1):
// - A session made by key sign-in also follows its USER's live access: a key with allowLive true whose user has
//   liveAccess false no longer opens live through its session. A sandbox key session (environment self, or a live
//   sign-in sent to the sandbox) stays in its sandbox whatever the header says; a key session that signed in to live
//   ends (401 LIVE_ACCESS_ENDED) once its user loses live access, as password sessions and direct keys already do.
import crypto from 'node:crypto';
import { roleRefusalAr } from './roleRefusalAr.js';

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
export const NO_ROLE_WRITE_TEXT = 'This identity has no roles, so it may not change anything. Ask an admin to give the user a role.';
export const NO_ROLE_WRITE_TEXT_AR = 'هذه الهوية ليس لها أي دور، فلا يمكنها تغيير أي شيء. اطلب من المسؤول إعطاء المستخدم دورًا.';
export const LIVE_ENDED_TEXT = 'Your access to live data was removed. Please sign in again and choose a sandbox.';
export const LIVE_ENDED_TEXT_AR = 'تم سحب صلاحية الوصول إلى البيانات الحية. يرجى تسجيل الدخول مرة أخرى واختيار بيئة تجريبية.';
export const OWNER_REMOVED_TEXT = 'The API key is not valid: the user it belongs to was removed.';
export const OWNER_REMOVED_TEXT_AR = 'مفتاح API غير صالح: تم حذف المستخدم الذي يخصه المفتاح.';
export const LIVE_ACCESS_REQUIRED_TEXT = 'API keys are stored in the live data, so only an identity with live access may list, create, change or delete them. Use a user or an API key that has live access.';
export const LIVE_ACCESS_REQUIRED_TEXT_AR = 'مفاتيح API محفوظة في البيانات الحية، لذلك لا يمكن عرضها أو إنشاؤها أو تعديلها أو حذفها إلا لهوية لديها صلاحية الوصول إلى البيانات الحية. استخدم مستخدمًا أو مفتاح API لديه هذه الصلاحية.';
export const SANDBOX_OWNER_HEADER = 'x-sandbox-owner';
export const API_KEYS_PATH = '/api/v1/api-keys';
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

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
// S30-G1: one of the API-key routes (the list, or /api/v1/api-keys/<id>)? Compared case-blind, percent-encoding
// decoded, repeated slashes folded and without a trailing slash, so no spelling of the path slips past.
export const isApiKeysRoute = (p) => {
    let s = String(p || '');
    try { s = decodeURIComponent(s); } catch { /* keep the raw path */ }
    s = normPath(s.replace(/\/{2,}/g, '/'));
    return s === API_KEYS_PATH || s.startsWith(API_KEYS_PATH + '/');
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
const groupAdmin = (db, u) => {
    const gids = (u && Array.isArray(u.groupIds)) ? u.groupIds : [];
    return gids.length > 0 && ((db && db.userGroups) || []).some(g => g && gids.includes(g.id) && Array.isArray(g.roles) && g.roles.includes('admin'));
};
const findKeyRow = (db, id) => ((db && db.apiKeys) || []).find(k => k && k.id === id);
// A one-way mark of the user's stored credential: when it changes (password reset or change) the session ends.
const credMark = (u) => digest('nexus-session|' + String((u && u.password) || ''));

// deps: findApiKey(secret) -> key record or null; readLiveDb() -> live db object; writeLiveDb(db) -> bool; now() -> ms.
export function createIdentityGate({ findApiKey, readLiveDb, writeLiveDb, now = () => Date.now() }) {
    // sha256(session value) -> { username, knownUser, created, seen, keyId, sandboxOwner, live, cred }
    //   keyId: the API key a key sign-in used (null for a password sign-in); sandboxOwner: the sandbox the sign-in
    //   chose ('' for live); live: true when the sign-in was to live; cred: credMark of the user at sign-in.
    const sessions = new Map();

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
    // Is the session still backed by its identity? (user still listed, same stored credential; key still there and on)
    const sessionStillValid = (s, liveDb) => {
        if (!liveDb) return true;   // live data unreadable: decided by liveAllowed below (no live access)
        if (s.keyId) {
            const k = findKeyRow(liveDb, s.keyId);
            if (!k || k.enabled === false) return false;
        }
        if (s.knownUser) {
            const u = findUser(liveDb, s.username);
            if (!u) return false;
            if (!s.keyId && s.cred && credMark(u) !== s.cred) return false;
        } else if (s.sandboxOwner && findUser(liveDb, s.username)) return false; // t295: signed in with sandbox data only (no such live user then, or live unreadable): never that live user
        return true;
    };
    // A listed user with liveAccess false bans live for every identity of that user (a key's allowLive does not lift it).
    const userLiveOk = (liveDb, username) => {
        const u = findUser(liveDb, username);
        return !u || u.liveAccess !== false;
    };
    // May this session read or write LIVE data right now?
    // S31-G1 (v1.0001266): a key session needs the key on with allowLive true AND its user's live access (as the direct
    // key and the key routes already do). Without it the gate below sends a sandbox key session to its sandbox and
    // ends a key session that signed in to live (401 LIVE_ACCESS_ENDED), read again on every request.
    const liveAllowed = (s, liveDb) => {
        if (!liveDb) return false;
        if (s.keyId) {
            const k = findKeyRow(liveDb, s.keyId);
            return !!k && k.enabled !== false && k.allowLive === true && !!findUser(liveDb, s.username) && userLiveOk(liveDb, s.username); // t295: as the direct key, not for a user who is gone from live
        }
        const u = findUser(liveDb, s.username);
        if (u) return u.liveAccess !== false;
        return s.live === true;      // not in the live list (factory sign-in): only when it signed in to live
    };
    // S30-G1: may this identity manage API keys (they live in the live data file)? Live access is needed right now:
    // the session must be allowed into live, or the direct key must be on with allowLive true; and a listed user
    // behind the session or key must not have liveAccess false (a key's allowLive does not lift its user's ban).
    const mayManageKeys = (session, keyRec, liveDb) => {
        if (!liveDb) return false;
        if (session) return liveAllowed(session, liveDb) && userLiveOk(liveDb, session.username);
        if (!keyRec) return false;
        const row = findKeyRow(liveDb, keyRec.id);
        return !!row && row.enabled !== false && row.allowLive === true && userLiveOk(liveDb, keyRec.username);
    };
    const rolesOf = (username, keyRec) => {
        let db = null;
        try { db = readLiveDb(); } catch { db = null; }
        const u = findUser(db, username);
        // Round 1329 (ERP-1328-LEFT 1): a user with no own role who is an admin through a LIVE user group counts as having the admin
        // role (as the server's storedRolesOf / liveUserIsAdmin: of the group roles only admin counts; finance through a group is not
        // finance). Before, such a user was refused every write here (NO_ROLE) although the server gates treat it as admin.
        if (u) { const own = Array.isArray(u.roles) ? u.roles : []; return own.length ? own : (groupAdmin(db, u) ? ['admin'] : []); }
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
                    let liveUser = null;
                    try { liveUser = (!res.locals?.sandboxOnly && findUser(readLiveDb(), body.username)) || null; } catch { liveUser = null; }
                    const knownUser = !!liveUser;
                    // G2: a key sign-in ties the session to its key (by id); no key record found means no session.
                    const sent = req.body || {};
                    let keyId = null;
                    if (sent.apiKey && !sent.password) {
                        let rec = null;
                        try { rec = findApiKey(String(sent.apiKey).trim()); } catch { rec = null; }
                        keyId = rec && rec.id ? rec.id : null;
                        if (!keyId) return send(body);
                    }
                    const inSandbox = body.sandbox === true;
                    sessions.set(digest(value), {
                        username: body.username.trim(), knownUser, created: t, seen: t,
                        keyId,
                        sandboxOwner: inSandbox ? String(body.sandboxOwner || '').trim() : '',
                        live: !inSandbox,
                        cred: knownUser && !keyId ? credMark(liveUser) : null,
                    });
                    res.set('Set-Cookie', cookieText(req, value, Math.floor(SESSION_MAX_MS / 1000)));
                }
                return send(body);
            };
            delete req.headers['x-user'];
            return next();
        }

        let username = '';
        let keyRec = null;
        let session = null;
        const found = lookupSession(cookieValue, t);
        if (found) {
            let liveDb = null;
            try { liveDb = readLiveDb(); } catch { liveDb = null; }
            if (!sessionStillValid(found.s, liveDb)) {
                // the user was removed or its password changed, or the key was disabled or deleted: the session ends
                sessions.delete(found.key);
            } else {
                const claimed = String(req.headers['x-user'] || '').trim();
                if (claimed && claimed !== 'System' && !sameName(claimed, found.s.username)) {
                    // The screen names another user than the one signed in (sign-in in another tab): sign in again.
                    return refuse(res, 401, 'SESSION_USER_MISMATCH', SIGN_IN_REQUIRED_TEXT, SIGN_IN_REQUIRED_TEXT_AR, true);
                }
                // G1 (v1.0001264, S28-G1): a session WITHOUT live access never chooses its data by the sandbox
                // header. Whatever the header says (none, another user, "live", "self", "..", a path), the request
                // goes to the sandbox the session signed in to; a session that signed in to live and lost live
                // access ends. Sessions WITH live access keep the header as before (the server's sandbox rules).
                if (!isPublicRoute(req.method, req.path) && !liveAllowed(found.s, liveDb)) {
                    if (found.s.sandboxOwner) {
                        req.headers[SANDBOX_OWNER_HEADER] = found.s.sandboxOwner;   // to its own sandbox, as a direct key is
                        req.liveDenied = true; // v1.0001341 (ERP-R36-UPLOADS): /uploads serves this identity its own sandbox files only
                    } else {
                        sessions.delete(found.key);
                        res.set('Set-Cookie', cookieText(req, '', 0));
                        return refuse(res, 401, 'LIVE_ACCESS_ENDED', LIVE_ENDED_TEXT, LIVE_ENDED_TEXT_AR, true);
                    }
                }
                found.s.seen = t;
                session = found.s;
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
                // G2b (v1.0001264, S28-G2b): a key is only made for a listed user (key create refuses others), so a
                // key whose user is no longer in the live users list belongs to a removed user: refused, as its key
                // sign-in and its sessions are. (If the live data cannot be read, the key is refused too.)
                let owner = null;
                try { owner = findUser(readLiveDb(), rec.username) || null; } catch { owner = null; }
                if (!owner) {
                    return refuse(res, 401, 'INVALID_API_KEY', OWNER_REMOVED_TEXT, OWNER_REMOVED_TEXT_AR, false);
                }
                // S30-G1 (v1.0001265): a key's allowLive does not lift its user's live ban. When the user has
                // liveAccess false, the key works in that user's own sandbox only, whatever the sandbox header says
                // (as a session without live access does); its key sign-in to live is already refused.
                if (owner.liveAccess === false) { req.headers[SANDBOX_OWNER_HEADER] = owner.username; req.liveDenied = true; } // v1.0001341 (ERP-R36-UPLOADS)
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
        if (isApiKeysRoute(req.path)) {
            // S30-G1: the key routes always use the live data file, so the caller needs live access (any method).
            let liveDb = null;
            try { liveDb = readLiveDb(); } catch { liveDb = null; }
            if (!mayManageKeys(session, keyRec, liveDb)) {
                return refuse(res, 403, 'LIVE_ACCESS_REQUIRED', LIVE_ACCESS_REQUIRED_TEXT, LIVE_ACCESS_REQUIRED_TEXT_AR, false);
            }
        }
        if (!READ_METHODS.has(String(req.method || '').toUpperCase()) && rolesOf(username, keyRec).length === 0) {
            // G3: no roles, no writes (order create keeps its own wording)
            // ERP-NOROLE-GATE-TEXT: the refusal names the user, in the same words as the server's role gates (NO_ROLE_REFUSAL in server.js),
            // so a signed-in no-role user reads one text whichever check answers first. Without a name the older texts stay.
            // Order create keeps its own wording (G3; proven by runner fb3510 D4).
            const whoNR = String(username || '').trim();
            if (whoNR && !isOrderCreate(req.method, req.path)) {
                const enNR = `Refused: your user ${whoNR} has no role assigned, so it may not do this. Ask an admin to assign a role to your user (Settings > Users). Nothing was changed.`;
                return refuse(res, 403, 'NO_ROLE', enNR, roleRefusalAr(enNR) || NO_ROLE_WRITE_TEXT_AR, false);
            }
            if (isOrderCreate(req.method, req.path)) return refuse(res, 403, 'NO_ROLE', NO_ROLE_TEXT, NO_ROLE_TEXT_AR, false);
            return refuse(res, 403, 'NO_ROLE', NO_ROLE_WRITE_TEXT, NO_ROLE_WRITE_TEXT_AR, false);
        }
        return next();
    };
    gate.sessionCount = () => sessions.size;
    return gate;
}
