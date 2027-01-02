# FB3710 section R2 (round 1341 round 3, sheet FB3701 ids FB4048-FB4050, 3 checks): the real Finance screen on the stored data the BASE
# code (v1.0001340) wrote (seed 'rold' = oldr-db.json). ERP-1341-R3: a stock part those versions left NEW / PENDING_OFFER with quantity 0
# while its used units are recorded on the order that used them is listed in Finance > Supplier PO Orders as the delivered PO it is, with the
# money paid on it, and the Ledger equation stays balanced. Started by launch.sh (BASE, APP_DIR, OUT_DIR) on ONE private test server; the
# real FinanceModule is bundled from APP_DIR/scripts/fb3650 (esbuild) and read in a headless Chromium; every /api call of the page goes to
# the private server. Prints PASS/FAIL lines only.
import json, os, re, subprocess, sys, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; APP = os.environ['APP_DIR']; OUT = os.environ['OUT_DIR']
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
H = os.path.join(APP, 'scripts', 'fb3650')
sys.path.insert(0, os.path.join(APP, 'scripts'))
from side_menu import unfold  # t272: the balance sheet, the project wallets and the rows start folded
results = []
def check(sid, name, cond, info=''):
    results.append(bool(cond))
    print(('PASS ' if cond else 'FAIL ') + sid + ' ' + name + ('' if cond else ' :: ' + json.dumps(info)[:700]), flush=True)
def call(method, path, body=None, user='adm1'):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, method=method, data=data, headers={'x-user': user, 'content-type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'null')
        except Exception: return e.code, None
act = lambda oid, a, p, u='adm1': call('POST', '/api/v1/orders/%s/dispatch-action' % oid, {'action': a, 'payload': p}, u)[0]
r = subprocess.run([os.path.join(APP, 'node_modules', 'esbuild', 'bin', 'esbuild'), os.path.join(H, 'entry.tsx'), '--bundle', '--outfile=' + os.path.join(OUT, 'bundleR.js'),
                    '--loader:.tsx=tsx', '--define:import.meta.env={"VITE_BACKEND_URL":""}', '--define:process.env.NODE_ENV="production"', '--log-level=error'], capture_output=True, text=True, cwd=H)
if r.returncode != 0:
    print('FAIL FB4048 bundle of the Finance screen :: ' + r.stderr[-300:]); sys.exit(1)
PAGE = open(os.path.join(H, 'page.html')).read(); BUNDLE = open(os.path.join(OUT, 'bundleR.js'), 'rb').read()
num = lambda s: None if s is None else float(s.replace(',', ''))
def route_factory(BASE, BUNDLE, PAGE):
    def route(rt):
        u = rt.request.url; rest = u.split('//', 1)[1]; path = rest.split('/', 1)[1] if '/' in rest else ''
        if path.startswith('api/') or path.startswith('uploads/'):
            hd = {k: v for k, v in rt.request.headers.items() if k.lower() in ('content-type', 'x-user', 'x-sandbox-owner')}
            req = urllib.request.Request(BASE + '/' + path, method=rt.request.method, data=rt.request.post_data_buffer, headers=hd)
            try:
                with urllib.request.urlopen(req) as res: rt.fulfill(status=res.status, body=res.read(), headers={'content-type': res.headers.get('content-type', 'application/json')})
            except urllib.error.HTTPError as e: rt.fulfill(status=e.code, body=e.read(), headers={'content-type': 'application/json'})
        elif path.startswith('bundle.js'): rt.fulfill(status=200, body=BUNDLE, headers={'content-type': 'text/javascript'})
        elif path == '' or path.startswith('?'): rt.fulfill(status=200, body=PAGE, headers={'content-type': 'text/html'})
        else: rt.fulfill(status=404, body='')
    return route
def row(t, po):
    i = t.find(po + ' Beta Metals')
    return re.sub(r'\s+', ' ', t[i:i + 200]) if i >= 0 else None
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 1600, 'height': 1200})
    c.add_init_script("localStorage.setItem('nexus_user', JSON.stringify(%s))" % json.dumps({'id': 'u3', 'username': 'fin1', 'name': 'fin1', 'roles': []}))
    c.route('**/*', route_factory(BASE, BUNDLE, PAGE))
    pg = c.new_page(); pg.goto('http://harness.invalid/?m=fin'); pg.wait_for_timeout(3000)
    pg.locator('[data-testid="finance-tab-ledger"]').first.click(); pg.wait_for_timeout(2500); unfold(pg)
    t2 = re.sub(r'\s+', ' ', pg.inner_text('body'))
    check('FB4048', 'R2-1 Finance > Ledger: the accounting equation reads Balanced with the older used-up stock parts counted as delivered POs', 'Equation Balanced' in t2, t2[t2.find('Equation'):t2.find('Equation') + 120] if 'Equation' in t2 else t2[:200])
    pg.locator('[data-testid="finance-tab-supplier_reporting"]').first.click(); pg.wait_for_timeout(2500)
    t = re.sub(r'\s+', ' ', pg.inner_text('body'))
    want = {'PO-RQ1-1': ['228.00 L.E.', 'Paid: 228.00 L.E.', 'Settled'], 'PO-S2-1': ['Paid: 228.00 L.E.', 'Settled'], 'PO-Q2-1': ['Paid: 228.00 L.E.', 'Settled'],
            'PO-RQ4-1': ['Paid: 100.00 L.E.', 'Due: 128.00 L.E.'], 'PO-RQ3-1': ['Paid: 0.00 L.E.', 'Due: 228.00 L.E.'], 'PO-RQ5-1': ['Paid: 0.00 L.E.', 'Due: 228.00 L.E.']}
    got = {po: row(t, po) for po in want}
    check('FB4049', 'R2-2 Finance > Supplier PO Orders lists each older used-up stock part as its delivered PO of 228.00: PO-RQ1-1, PO-S2-1 and PO-Q2-1 (NEW variant) paid 228.00 Settled, PO-RQ4-1 paid 100.00 due 128.00, PO-RQ3-1 and PO-RQ5-1 paid 0.00 due 228.00',
          all(got[po] is not None and all(w in got[po] for w in ws) for po, ws in want.items()), got)
    check('FB4050', 'R2-3 PO-S5-1 of ORD-S5 (a PENDING_OFFER part holding its 5 units again with no used units recorded) is not listed, as stored and as v1.0001341 round 2 showed it',
          row(t, 'PO-S5-1') is None and t.count('PO-S4-1 Beta Metals') >= 1, row(t, 'PO-S5-1'))
    b.close()
