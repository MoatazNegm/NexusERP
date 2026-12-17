# FB4500 section U (screens, batch 1347): the real Order details window, Factory module and unreadable-figures notice in headless Chromium
# against ONE private test server (made-up data, seed.mjs). Started by launch.sh (BASE, OUT_DIR, APP_DIR, CHROME). No sign-in: the harness
# page (ui/entry.tsx, page.html, bundled from the throwaway copy) takes the user from localStorage; every /api call goes to BASE, any other
# address is refused. One PASS / FAIL line per check (step id first).
import json, os, re, subprocess, sys, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; APP = os.environ['APP_DIR']; OUT = os.environ['OUT_DIR']
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
H = os.path.join(APP, 'scripts', 'fb4500', 'ui')  # NC3: entry.tsx imports from ../../../ (its place in the repo)
def check(sid, name, cond, info=''):
    print(('PASS ' if cond else 'FAIL ') + sid + ' ' + name + ((' :: ' + str(info)[:700]) if not cond else ''), flush=True)
def api(path, user='adm1', body=None):
    req = urllib.request.Request(BASE + path, headers={'x-user': user, 'content-type': 'application/json'}, data=(json.dumps(body).encode() if body is not None else None), method=('POST' if body is not None else 'GET'))
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e: return e.code, None
def act(oid, action, payload, user='adm1'):
    return api('/api/v1/orders/%s/dispatch-action' % oid, user, {'action': action, 'payload': payload})[0]
# ORD-M1: the PO part m1 (4 x 250 on PO-M1-1) partly used (2) and production done with release of the unused 2 (poReleasedQty 2)
s1 = act('om1', 'consume-factory-component', {'itemId': 'im1', 'compId': 'm1', 'qty': 2}); s2 = act('om1', 'register-manufacturing', {'itemId': 'im1', 'qty': 2, 'confirmRelease': True})
if s1 != 200 or s2 != 200:
    print('FAIL FB4540 setup (production release of ORD-M1) :: %s %s' % (s1, s2)); sys.exit(1)
r = subprocess.run([os.path.join(APP, 'node_modules', 'esbuild', 'bin', 'esbuild'), os.path.join(H, 'entry.tsx'), '--bundle', '--outfile=' + os.path.join(OUT, 'bundle.js'), '--external:*?url',
                    '--loader:.tsx=tsx', '--loader:.css=empty', '--charset=utf8', '--define:import.meta.env={"VITE_BACKEND_URL":""}', '--define:process.env.NODE_ENV="production"', '--log-level=error'], capture_output=True, text=True, cwd=H)
if r.returncode != 0:
    print('FAIL FB4540 bundle :: ' + r.stderr[-400:]); sys.exit(1)
PAGE = open(os.path.join(H, 'page.html')).read(); BUNDLE = open(os.path.join(OUT, 'bundle.js'), 'rb').read()
def session(mode, fn, lang='en', user='adm1', width=1400):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        c = b.new_context(viewport={'width': width, 'height': 1100}, accept_downloads=True)
        init = "localStorage.setItem('nexus_user', JSON.stringify(%s));" % json.dumps({'id': 'u_' + user, 'username': user, 'name': user, 'roles': ['admin']})
        if lang: init += "localStorage.setItem('nexus_lang_global','%s');" % lang
        c.add_init_script(init)
        def route(rt):
            u = rt.request.url; rest = u.split('//', 1)[1]; path = rest.split('/', 1)[1] if '/' in rest else ''
            if path.startswith('api/') or path.startswith('uploads/'):
                hd = {k: v for k, v in rt.request.headers.items() if k.lower() in ('content-type', 'x-user', 'x-sandbox-owner')}
                hd['x-user'] = user
                req = urllib.request.Request(BASE + '/' + path, method=rt.request.method, data=rt.request.post_data_buffer, headers=hd)
                try:
                    with urllib.request.urlopen(req) as res: rt.fulfill(status=res.status, body=res.read(), headers={'content-type': res.headers.get('content-type', 'application/json')})
                except urllib.error.HTTPError as e: rt.fulfill(status=e.code, body=e.read(), headers={'content-type': 'application/json'})
            elif path.startswith('bundle.js'): rt.fulfill(status=200, body=BUNDLE, headers={'content-type': 'text/javascript'})
            elif path == '' or path.startswith('?'): rt.fulfill(status=200, body=PAGE, headers={'content-type': 'text/html'})
            else: rt.fulfill(status=404, body='')
        c.route('**/*', route)
        pg = c.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        pg.set_default_timeout(8000)
        pg.goto('http://harness.invalid/?m=' + mode); pg.wait_for_timeout(2500)
        out = None
        try: out = fn(pg)
        except Exception as e: print('screen action failed: ' + str(e).splitlines()[0][:200])
        finally:
            if errs: print('page errors: ' + ' | '.join(errs[:3]))
            b.close()
        return out
def pdf_lines(pg):
    with pg.expect_download() as d:
        pg.get_by_role('button', name=re.compile('export order pdf', re.I)).first.click()
    path = os.path.join(OUT, 'order.pdf'); d.value.save_as(path)
    raw = open(path, 'rb').read().decode('latin-1')
    return [re.sub(r'\\(.)', r'\1', t) for t in re.findall(r'\(((?:\\.|[^\\()])*)\) Tj', raw)]
# ---- U1 Order details PDF of ORD-Z (ERP-PDF-ALTQTY)
lines = session('od&o=oz', pdf_lines) or []
q = {m.group(1): m.group(2) for t in lines for m in [re.match(r'\d+\. (.*?)\s+qty (\S*)', t)] if m}
print('pdf lines', q)
check('FB4540', 'Order details PDF of ORD-Z: the line lowered to 0 (Zero line, 3 ordered) prints qty 0', q.get('Zero line') == '0', q)
check('FB4541', 'Order details PDF of ORD-Z: the line lowered to 2 prints qty 2 and the plain line keeps qty 3', q.get('Two line') == '2' and q.get('Plain line') == '3', q)
# ---- U2 Order details BoM of ORD-M1 (ERP-1334-NONCRIT c)
def bom(pg):
    pg.locator('div.cursor-pointer', has_text='line M1').first.click(); pg.wait_for_timeout(1200)
    return re.sub(r'\s+', ' ', pg.locator('body').inner_text())
t = session('od&o=om1', bom) or ''
mc = re.search(r'Est\. Mfg Cost\s*([\d,\.]+)', t, re.I)
print('bom text', t[t.find('Manufacturing Readiness'):][:400])
check('FB4542', 'Order details > line M1 parts: Est. Mfg Cost 1,000 (PO lot 4 x 250: 2 used + 2 released to free stock; was 500)', mc and mc.group(1) == '1,000', mc and mc.group(1))
check('FB4543', "the part row shows quantity 2 with '+ 2 released to free stock (on the PO)' and the cost 1,000", '+ 2 released to free stock (on the PO)' in t and t.count('1,000') >= 2, t[t.find('bought plate'):][:200])
# ---- U3 Factory: the 0-unit line's progress bar
def fac(pg):
    pg.wait_for_timeout(1500)
    return pg.evaluate("() => Array.from(document.querySelectorAll('div.h-1\\\\.5.rounded-full')).map(d => d.getAttribute('style') || '')")
w = session('fac', fac) or []
print('factory bars', w[:12])
check('FB4544', 'Factory: no progress bar has a NaN width (ORD-Z Zero line, 0 units); every bar width is a number', len(w) > 0 and all(('NaN' not in x) for x in w) and all(re.search(r'width:\s*[\d\.]+%', x) for x in w if 'width' in x), w[:12])
check('FB4545', 'Factory: the Zero line bar (0 units, nothing left to make) reads 100% and the others keep their figures (0%)', any(re.search(r'width:\s*100%', x) for x in w) and any(re.search(r'width:\s*0%', x) for x in w), w[:12])
# ---- U4 unreadable notice language (ERP-N1-NOTES)
nt_ar = session('notice', lambda pg: (pg.locator('[data-testid=unreadable-notice]').first.inner_text(), pg.locator('[data-testid=unreadable-notice]').first.get_attribute('dir')), lang=None) or ('', '')
nt_en = session('notice', lambda pg: (pg.locator('[data-testid=unreadable-notice]').first.inner_text(), pg.locator('[data-testid=unreadable-notice]').first.get_attribute('dir')), lang='en') or ('', '')
check('FB4546', 'dashboard notice with the Arabic screen (no language chosen): Arabic text, right to left, names the unreadable figure 1,000', 'بعض الأرقام المخزنة' in nt_ar[0] and nt_ar[1] == 'rtl' and '1,000' in nt_ar[0], nt_ar)
check('FB4547', 'dashboard notice with the English screen: English text, left to right (unchanged)', 'Some stored figures cannot be read' in nt_en[0] and nt_en[1] == 'ltr', nt_en)
none = session('notice&o=oa', lambda pg: (pg.locator('#ready').count(), pg.locator('[data-testid=unreadable-notice]').count()), lang=None) or (0, -1)
check('FB4549', 'neighbour: an order list with no unreadable figure (ORD-A only) shows no notice on the Arabic screen', none == (1, 0), none)
check('FB4539', 'the Arabic notice carries no English sentence (Some stored figures / A total that uses one)', nt_ar[0] != '' and 'Some stored figures' not in nt_ar[0] and 'A total that uses one' not in nt_ar[0], nt_ar)
# ---- U5 blanket close message (text in the built screen code)
bt = BUNDLE.decode('utf-8', 'ignore')
check('FB4548', "blanket close message: 'is closed and all its call-offs are settled (each call-off keeps its own status)' in English and the Arabic twin; the old 'closed with all its call-offs' is gone", 'is closed and all its call-offs are settled (each call-off keeps its own status)' in bt and 'is closed with all its call-offs' not in bt and 'يحتفظ كل طلب سحب بحالته' in bt, '')
