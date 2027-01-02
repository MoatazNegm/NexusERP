// Stand-in for Google and Dropbox, loaded into the server (--import): nothing leaves this host. A code "acc" gives the connection "token-of-acc".
// A file named in FB15150_SLOW holds the milliseconds the next answers wait.
import fs from 'node:fs';
const real = globalThis.fetch;
globalThis.fetch = async (u, init = {}) => {
  const url = String(u?.url ?? u), host = new URL(url).hostname;
  if (['127.0.0.1', 'localhost'].includes(host)) return real(u, init);
  const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  let wait = 0; try { wait = Number(fs.readFileSync(process.env.FB15150_SLOW, 'utf8')); } catch {} if (wait) await new Promise(k => setTimeout(k, wait));
  const of = new URLSearchParams(String(init.body || '') || new URL(url).search);
  if (host === 'oauth2.googleapis.com' || /\/oauth2\/token/.test(url)) { const c = of.get('code') || new URL(url).searchParams.get('code'); return J({ access_token: 'a', refresh_token: c ? `token-of-${c}` : undefined, expires_in: 3600 }); }
  if (host === 'www.googleapis.com') return J({ email: 'made-up@test.local' });
  if (/get_current_account/.test(url)) return J({ account_id: 'made-up', email: 'made-up@test.local', name: { display_name: 'Made-up' } });
  if (process.env.FB15150_CALLS) fs.appendFileSync(process.env.FB15150_CALLS, `${host} ${new Headers(init.headers).get('authorization') || ''}\n`); // any other address: noted
  throw new Error('no network in this test: ' + host);
};
