// R37 gap G1 (v1.0001249, coder 2): a mail error as the admin may see it. Server only.
//
// A mail server may repeat the login data in its answer (base64, split over several lines, in other letter case, in any
// encoding), and the mail library copies that answer into err.message and err.response. So no text that came from the mail
// server or the library is passed on, in any form. The result is built ONLY from fixed texts in this file: an error code
// chosen from a fixed list, the numeric SMTP reply code, the SMTP step from a fixed list and a network cause from a fixed
// list. Nothing here has to recognise an encoding of the password.

const REASONS = {
    EAUTH: 'wrong login: the mail server refused the account name or password',
    ENOAUTH: 'no login data: an account name and password are needed for this mail server',
    ECONNECTION: 'mail server unreachable or it closed the connection',
    ESOCKET: 'mail server unreachable: network or connection error',
    ETIMEDOUT: 'mail server unreachable: it did not answer in time',
    EDNS: 'mail server unreachable: its name was not found',
    ETLS: 'secure connection failed: check the SSL/TLS box and the port',
    EREQUIRETLS: 'secure connection failed: the mail server does not offer the required secure delivery',
    EENVELOPE: 'the mail server refused the sender or recipient address',
    EMESSAGE: 'the mail server refused the message',
    EPROTOCOL: 'the mail server answered in an unexpected way',
    ESTREAM: 'the message could not be prepared for sending',
    EMAXLIMIT: 'the mail server connection limit was reached',
    EMAIL: 'the mail could not be sent',
};
const BY_SMTP = [
    [[530, 534, 535, 538], 'EAUTH'],
    [[421], 'ECONNECTION'],
];
const STEPS = ['CONN', 'EHLO', 'HELO', 'LHLO', 'STARTTLS', 'AUTH PLAIN', 'AUTH LOGIN', 'AUTH CRAM-MD5', 'AUTH XOAUTH2', 'MAIL FROM', 'RCPT TO', 'DATA', 'API'];
const NET = ['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE', 'ETIMEDOUT',
    'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ERR_SSL_WRONG_VERSION_NUMBER'];
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// R37 gap G2 (v1.0001250, coder 3): a failed TLS handshake (SSL/TLS ticked against a plain mail server, or a server that
// offers STARTTLS and then does not speak TLS or closes) reaches us as ESOCKET at CONN, because the mail library replaces
// Node's TLS error code. It is told apart only by these fixed signs (OpenSSL's library name, fixed Node/OpenSSL wordings);
// the result is the fixed ETLS text, so nothing from the error object is passed on here either.
const TLS_FROM = ['ESOCKET', 'ECONNECTION', 'EMAIL'];
const TLS_SIGNS = [/\bSSL routines\b/, /\bwrong version number\b/i, /before secure TLS connection was established/,
    /\bERR_SSL_[A-Z0-9_]+\b/, /\bunknown protocol\b/i, /\bpacket length too long\b/i, /\bhandshake failure\b/i];
const isTlsFailure = (e, msg) => e.library === 'SSL routines' || TLS_SIGNS.some(r => r.test(msg));
// R37 gap G3 (v1.0001251, coder 4): SSL/TLS NOT ticked on a port that speaks TLS from the first byte (often 465). The
// connection is made, the server waits for a TLS hello and the library waits for a greeting, so after 30 s it throws
// ETIMEDOUT at CONN ("Greeting never received", a fixed library wording used only as a sign). The error cannot tell this
// from a server that is truly silent, so the text still says it did not answer in time and only ADDS a hint, chosen from
// the settings the sender used (SSL/TLS not ticked, the port). Fixed texts only.
const GREETING_SIGN = /\bGreeting never received\b/;
const SSL_OFF_HINT = 'if this port expects SSL/TLS from the first byte (often port 465), tick the SSL/TLS box and check the port';
const SSL_OFF_HINT_465 = 'port 465 usually expects SSL/TLS from the first byte: tick the SSL/TLS box, or check the port';

// R37 gap G3: the security mode and port the mail library really uses for these settings (it treats an unset secure on
// port 465 as secure, and an empty port as 465 or 587). Only these two settings are read.
export function mailSentWith(config) {
    const c = (config && typeof config === 'object') ? config : {};
    const port = Number(c.smtpPort) || 0;
    const secure = typeof c.useSsl === 'undefined' ? port === 465 : !!c.useSsl;
    return { secure, port: port || (secure ? 465 : 587) };
}

// err: whatever the mail library threw (any type). sent (optional): the settings the mail was sent with,
// { secure: boolean, port: number }; without it no hint is added. Returns { code, smtpCode, step, cause, hint, text };
// text is the only thing a reply, log line or stored record may carry.
export function safeMailError(err, sent = {}) {
    const e = (err && typeof err === 'object') ? err : {};
    let code = (typeof e.code === 'string' && own(REASONS, e.code)) ? e.code : 'EMAIL';
    const rc = Number(e.responseCode);
    const smtpCode = (Number.isInteger(rc) && rc >= 200 && rc <= 599) ? rc : 0;
    if (code === 'EMAIL' || code === 'EPROTOCOL') {
        const m = BY_SMTP.find(([codes]) => codes.includes(smtpCode));
        if (m && !(code === 'EPROTOCOL' && smtpCode === 421)) code = m[1];
    }
    const cmd = typeof e.command === 'string' ? e.command.trim().toUpperCase() : '';
    const step = STEPS.find(s => s === cmd) || '';
    // The network cause is looked up in the library text, but only a name from the fixed list is ever used.
    const msg = typeof e.message === 'string' ? e.message : (typeof err === 'string' ? err : '');
    const cause = NET.find(t => new RegExp('(^|[^A-Z_])' + t + '($|[^A-Z_])').test(msg)) || '';
    if (code === 'EAUTH' && step === 'API') code = 'ENOAUTH';
    // R37 gap G2: a TLS handshake failure points at the SSL/TLS box and the port, not at an unreachable server. Only when no
    // SMTP answer and no network cause other than an SSL one was found (a refused port or an unknown name stays as it is).
    if (!smtpCode && (!cause || cause.startsWith('ERR_SSL_')) && TLS_FROM.includes(code) && isTlsFailure(e, msg)) code = 'ETLS';
    // R37 gap G3: the greeting never came on a plain connection (SSL/TLS not ticked): add the SSL/TLS hint, keep the code.
    const s = (sent && typeof sent === 'object') ? sent : {};
    let hint = '';
    if (code === 'ETIMEDOUT' && step === 'CONN' && !smtpCode && (!cause || cause === 'ETIMEDOUT') && s.secure === false
        && GREETING_SIGN.test(msg)) hint = Number(s.port) === 465 ? SSL_OFF_HINT_465 : SSL_OFF_HINT;
    const parts = [code, smtpCode ? 'SMTP ' + smtpCode : '', step ? 'at ' + step : '', cause].filter(Boolean);
    return { code, smtpCode, step, cause, hint: hint ? 'SSL_OFF' : '',
        text: `Mail not sent (${parts.join(', ')}): ${REASONS[code]}${hint ? '; ' + hint : ''}.` };
}
