# FB3710 section S3 (round 1342 critical batch, sheet FB3701 ids FB4080-FB4082, 3 checks): the real Finance screen on seed variant s.
# ERP-AP-CARD-UNKNOWN: the Finance payables card and the Ledger read the outsourcing parts (no supplier) as cost, not as payable to 'Unknown',
# and the accounting equation stays balanced; ERP-STOCKCANCEL-KEPT: after the cancel of stock order ORD-Z1 (its rods all used by ORD-Y1,
# cancelled first) Finance > Supplier PO Orders lists PO-Z1-1 with its 228.00 paid. Started by launch.sh (BASE, APP_DIR, OUT_DIR) on ONE
# private test server; the real FinanceModule is bundled from APP_DIR/scripts/fb3650 (esbuild) and read in a headless Chromium; every /api
# call of the page goes to the private server. Prints PASS/FAIL lines only (S_DEBUG=1: the figures read).
import json, os, re, subprocess, sys, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; APP = os.environ['APP_DIR']; OUT = os.environ['OUT_DIR']
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
H = os.path.join(APP, 'scripts', 'fb3650')
sys.path.insert(0, os.path.join(APP, 'scripts'))
from side_menu import unfold  # t272: the balance sheet, the project wallets and the rows start folded
def check(sid, name, cond, info=''):
    print(('PASS ' if cond else 'FAIL ') + sid + ' ' + name + ('' if cond else ' :: ' + json.dumps(info)[:900]), flush=True)
def call(method, path, body=None, user='adm1'):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, method=method, data=data, headers={'x-user': user, 'content-type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'null')
        except Exception: return e.code, None
act = lambda oid, a, p, u='adm1': call('POST', '/api/v1/orders/%s/dispatch-action' % oid, {'action': a, 'payload': p}, u)[0]
r = subprocess.run([os.path.join(APP, 'node_modules', 'esbuild', 'bin', 'esbuild'), os.path.join(H, 'entry.tsx'), '--bundle', '--outfile=' + os.path.join(OUT, 'bundleS.js'),
                    '--loader:.tsx=tsx', '--define:import.meta.env={"VITE_BACKEND_URL":""}', '--define:process.env.NODE_ENV="production"', '--log-level=error'], capture_output=True, text=True, cwd=H)
if r.returncode != 0:
    print('FAIL FB4080 bundle of the Finance screen :: ' + r.stderr[-300:]); sys.exit(1)
PAGE = open(os.path.join(H, 'page.html')).read(); BUNDLE = open(os.path.join(OUT, 'bundleS.js'), 'rb').read()
num = lambda s: None if s is None else float(s.replace(',', ''))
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
def read_ui(po_tab=False):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        c = b.new_context(viewport={'width': 1600, 'height': 1200})
        c.add_init_script("localStorage.setItem('nexus_user', JSON.stringify(%s))" % json.dumps({'id': 'u3', 'username': 'fin1', 'name': 'fin1', 'roles': []}))
        c.route('**/*', route)
        pg = c.new_page(); pg.goto('http://harness.invalid/?m=fin'); pg.wait_for_timeout(3000); unfold(pg)
        t = pg.inner_text('body')
        var = re.search(r'([\d,.]+) Variance', t); ok = re.search(r'(\d+)/(\d+) OK', t)
        cards = {}
        for on in ('ORD-X1', 'ORD-X4', 'ORD-B1'):
            i = t.find(on); seg = t[i:i + 1500] if i >= 0 else ''
            m = re.search(r'Supp\. AP:\s*([-\d,.]+)[ \t]*\n?[ \t]*(Balanced)?', seg)
            cards[on] = (num(m.group(1)), bool(m.group(2))) if m else (None, False)
        pg.locator('[data-testid="finance-tab-ledger"]').first.click(); pg.wait_for_timeout(2500); unfold(pg)
        t2 = pg.inner_text('body')
        i = t2.find('Supplier Accounts Payable (AP)'); seg = t2[i:i + 400] if i >= 0 else ''
        apm = re.search(r'([-\d,]+\.\d\d)\s*L\.E\.', seg)
        l = pg.locator('[data-testid="ledger-costs-no-payable"]')
        cm = re.search(r'([-\d,.]+)\s*L\.E\.', l.first.inner_text()) if l.count() else None
        eb = re.search(r'Equation Balanced \(([-\d,.]+) L\.E\.\)', t2)
        res = {'variance': num(var.group(1)) if var else None, 'ok': (int(ok.group(1)), int(ok.group(2))) if ok else None, 'cards': cards,
               'apCard': num(apm.group(1)) if apm else None, 'cnp': num(cm.group(1)) if cm else None, 'balanced': num(eb.group(1)) if eb else None, 'unknownX': None, 'po': None}
        if po_tab:
            pg.locator('[data-testid="finance-tab-supplier_reporting"]').first.click(); pg.wait_for_timeout(2500)
            t3 = re.sub(r'\s+', ' ', pg.inner_text('body'))
            k = t3.find('PO-Z1-1 '); res['po'] = t3[k:k + 260] if k >= 0 and 'Beta Metals' in t3[k:k + 80] else None
            res['unknownX'] = len(re.findall(r'ORD-X[1-4]\b[^|]{0,80}Unknown', t3))
        b.close()
        return res
s, ap = call('GET', '/api/v1/ap', None, 'fin1')
u0 = read_ui()
if os.environ.get('S_DEBUG'): print('DEBUG u0', json.dumps(u0), 'ap', (ap or {}).get('total'))
check('FB4080', "S3-1 Finance > Ledger: the Supplier Accounts Payable card reads 11,582.40 = /api/v1/ap (v1.0001341: 30,962.40 with the outsourcing parts payable to 'Unknown'); 'Costs without a supplier payable' carries their cost instead: 20,964.60 = 1,584.60 + 19,380.00 (11,400 + 2,280 + 5,700); the accounting equation reads Balanced; orders summary 0.00 Variance, every order OK",
      u0['apCard'] == 11582.4 and (ap or {}).get('total') == 11582.4 and u0['cnp'] == 20964.6 and u0['balanced'] is not None and u0['variance'] == 0 and u0['ok'] is not None and u0['ok'][0] == u0['ok'][1], u0)
st = [call('POST', '/api/v1/supplierPayments', {'supplierId': 'supb', 'amount': 228, 'moneyAccount': 'ma_bank', 'date': '2026-12-13', 'poNumber': 'PO-Z1-1'}, 'fin1')[0],
      act('oy1', 'allocate-stock-component', {'itemId': 'iy1', 'stockOrderId': 'oz1', 'stockCompId': 'z1', 'allocateQty': 5})]
o = call('GET', '/api/v1/orders')[1] or []
e = next((c for x in o if x.get('id') == 'oy1' for it in x.get('items', []) for c in (it.get('components') or []) if c and c.get('allocatedFromStockOrderId') == 'oz1'), None)
st += [act('oy1', 'consume-factory-component', {'itemId': 'iy1', 'compId': e and e.get('id'), 'qty': 5}), act('oy1', 'reject-order', {'reason': 'made-up cancel'}), act('oz1', 'reject-order', {'reason': 'made-up cancel'})]
s2, ap2 = call('GET', '/api/v1/ap', None, 'fin1')
u1 = read_ui(True)
if os.environ.get('S_DEBUG'): print('DEBUG u1', json.dumps(u1), st)
check('FB4081', "S3-2 after the cancel of stock order ORD-Z1 (PO-Z1-1 paid 228.00, its 5 rods used by ORD-Y1, cancelled first) Finance > Supplier PO Orders lists PO-Z1-1 (Kept on order cancel) Beta Metals Paid: 228.00 L.E., Settled (v1.0001341: paid 0.00, due 228.00); the AP card = /api/v1/ap and the equation stays Balanced",
      st == [200, 200, 200, 200, 200] and u1['po'] is not None and 'Paid: 228.00 L.E.' in u1['po'] and 'Settled' in u1['po'] and u1['apCard'] == (ap2 or {}).get('total') and u1['balanced'] is not None, {'st': st, 'u1': u1, 'ap': (ap2 or {}).get('total')})
check('FB4082', "S3-3 neighbours on the same screen: orders summary 0.00 Variance with every order OK after the cancel, no outsourcing part of ORD-X1 .. ORD-X4 listed with an 'Unknown' supplier in Supplier PO Orders, ORD-B1 card Supp. AP 1,140 Balanced as before",
      u1['variance'] == 0 and u1['ok'] is not None and u1['ok'][0] == u1['ok'][1] and u1['unknownX'] == 0 and u1['cards'].get('ORD-B1') == (1140.0, True), u1)
