# FB3710 section D1 (ERP-MFG-RELEASE-PO-AP-DROP round 2, M1): the Finance Operations order cards, the orders summary and the Ledger tab
# count a released PO lot whole (quantity + released units), the same as /api/v1/ap. Started by launch.sh (BASE, APP_DIR, OUT_DIR) on ONE
# private test server (made-up data seed.mjs). The real FinanceModule is bundled from APP_DIR/scripts/fb3650 (esbuild) and read in a
# headless Chromium; every /api call of the page goes to the private server. Prints PASS/FAIL lines only.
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
r = subprocess.run([os.path.join(APP, 'node_modules', 'esbuild', 'bin', 'esbuild'), os.path.join(H, 'entry.tsx'), '--bundle', '--outfile=' + os.path.join(OUT, 'bundleD.js'),
                    '--loader:.tsx=tsx', '--define:import.meta.env={"VITE_BACKEND_URL":""}', '--define:process.env.NODE_ENV="production"', '--log-level=error'], capture_output=True, text=True, cwd=H)
if r.returncode != 0:
    print('FAIL FB3731 bundle of the Finance screen :: ' + r.stderr[-300:]); sys.exit(1)
PAGE = open(os.path.join(H, 'page.html')).read(); BUNDLE = open(os.path.join(OUT, 'bundleD.js'), 'rb').read()
num = lambda s: None if s is None else float(s.replace(',', ''))
def read_ui(user='fin1', uid='u3'):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        c = b.new_context(viewport={'width': 1600, 'height': 1200})
        c.add_init_script("localStorage.setItem('nexus_user', JSON.stringify(%s))" % json.dumps({'id': uid, 'username': user, 'name': user, 'roles': []}))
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
        c.route('**/*', route)
        pg = c.new_page(); pg.goto('http://harness.invalid/?m=fin'); pg.wait_for_timeout(3000); unfold(pg)
        t = pg.inner_text('body')
        var = re.search(r'([\d,.]+) Variance', t); ok = re.search(r'(\d+)/(\d+) OK', t)
        cards = {}
        for on in ('ORD-A1', 'ORD-B1', 'ORD-B3'):
            i = t.find(on); seg = t[i:i + 1500] if i >= 0 else ''
            m = re.search(r'Supp\. AP:\s*([-\d,.]+)[ \t]*\n?[ \t]*(Balanced)?', seg)
            cards[on] = (num(m.group(1)), bool(m.group(2))) if m else (None, False)
        pg.locator('[data-testid="finance-tab-ledger"]').first.click(); pg.wait_for_timeout(2500); unfold(pg)
        t2 = pg.inner_text('body')
        l = pg.locator('[data-testid="ledger-costs-no-payable"]')
        cm = re.search(r'([-\d,.]+)\s*L\.E\.', l.first.inner_text()) if l.count() else None
        eb = re.search(r'Equation Balanced \(([-\d,.]+) L\.E\.\)', t2)
        b.close()
        return {'variance': num(var.group(1)) if var else None, 'ok': (int(ok.group(1)), int(ok.group(2))) if ok else None, 'cards': cards,
                'cnp': num(cm.group(1)) if cm else 0.0, 'balanced': num(eb.group(1)) if eb else None}
def aprow(oid):
    s, j = call('GET', '/api/v1/ap', None, 'fin1')
    rows = [x for x in (j or {}).get('byOrderSupplier', []) if x.get('orderId') == oid]
    return round(sum(float(x.get('payable') or 0) for x in rows), 2) if rows else None

u0 = read_ui()
check('FB3731', "D1 Finance screens before any release: ORD-B1 card Supp. AP 1,140 (= its /api/v1/ap row) with the 'Balanced' badge, ORD-B3 0 Balanced, orders summary 0.00 Variance and 7/7 OK; Ledger 'Costs without a supplier payable' 342 and the equation balanced",
      u0['cards']['ORD-B1'] == (1140.0, True) and aprow('ob1') == 1140 and u0['cards']['ORD-B3'] == (0.0, True) and u0['variance'] == 0 and u0['ok'] == (7, 7) and u0['cnp'] == 342 and u0['balanced'] is not None, u0)
a1 = [act('ob1', 'consume-factory-component', {'itemId': 'ib1', 'compId': 'b1', 'qty': 2}), act('ob1', 'register-manufacturing', {'itemId': 'ib1', 'qty': 2, 'confirmRelease': True})]
u1 = read_ui()
check('FB3732', "D2 ORD-B1 after its PO lot release (4 x 250 delivered, 2 used, 2 released): the order card Supp. AP stays 1,140 = the /api/v1/ap ORD-B1 row 1,140 (was 570) and the card stays 'Balanced'; summary 0.00 Variance, 7/7 OK (was 228 Variance, 6/7)",
      a1 == [200, 200] and u1['cards']['ORD-B1'] == (1140.0, True) and aprow('ob1') == 1140 and u1['variance'] == 0 and u1['ok'] == (7, 7), {'act': a1, 'ui': u1, 'ap': aprow('ob1')})
a3 = [act('ob3', 'consume-factory-component', {'itemId': 'ib3', 'compId': 'b3', 'qty': 1}), act('ob3', 'register-manufacturing', {'itemId': 'ib3', 'qty': 1, 'confirmRelease': True})]
u3 = read_ui()
check('FB3733', "D3 ORD-B3, a lot paid in full (342) before its release (1 used, 2 released): card Supp. AP 0 = its /api/v1/ap row 0 and the card 'Balanced' (no per-order variance 228, which v1.0001333 also showed); summary 7/7 OK",
      a3 == [200, 200] and u3['cards']['ORD-B3'] == (0.0, True) and aprow('ob3') == 0 and u3['ok'] == (7, 7) and u3['variance'] == 0, {'act': a3, 'ui': u3, 'ap': aprow('ob3')})
check('FB3734', "D4 Ledger tab after both releases: 'Costs without a supplier payable' stays 342 (not negative; was -456 = B1 -570, B3 -228) and the equation is balanced with the same total as before the releases",
      u3['cnp'] == 342 and u3['balanced'] is not None and u3['balanced'] == u0['balanced'], {'before': [u0['cnp'], u0['balanced']], 'now': [u3['cnp'], u3['balanced']]})
sp, spj = call('POST', '/api/v1/supplierPayments', {'supplierId': 'supa', 'amount': 1140, 'poNumber': 'PO-B1-1', 'moneyAccount': 'ma_bank'}, 'fin1')
u4 = read_ui()
check('FB3735', "D5 paying PO-B1-1 1,140 after the release: ORD-B1 card Supp. AP 0 = its /api/v1/ap row 0, card 'Balanced'; summary 0.00 Variance and 7/7 OK (was 798 Variance, 5/7 OK); Ledger 'Costs without a supplier payable' 342 and balanced",
      sp == 200 and u4['cards']['ORD-B1'] == (0.0, True) and aprow('ob1') == 0 and u4['variance'] == 0 and u4['ok'] == (7, 7) and u4['cnp'] == 342 and u4['balanced'] is not None,
      {'pay': [sp, (spj or {}).get('allocations')], 'ui': u4, 'ap': aprow('ob1')})
u5 = read_ui('mgr1', 'u2')
check('FB3736', "D6 role variant and neighbours: mgr1 (management) sees the same ORD-B1 card 0 Balanced, ORD-B3 0 Balanced and 7/7 OK; ORD-A1 (unbought parts, ruling 6) card Supp. AP unchanged from step D1",
      u5['cards']['ORD-B1'] == (0.0, True) and u5['cards']['ORD-B3'] == (0.0, True) and u5['ok'] == (7, 7) and u5['cards']['ORD-A1'][0] is not None and u5['cards']['ORD-A1'] == u0['cards']['ORD-A1'],
      {'mgr': u5, 'a1_before': u0['cards']['ORD-A1']})
ok = sum(1 for x in results if x)
print('UI D %d of %d checks passed' % (ok, len(results)))
sys.exit(0 if ok == len(results) else 1)
