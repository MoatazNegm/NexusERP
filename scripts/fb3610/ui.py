# FB3610 screen checks (sections B and C): the real Procurement and Finance Operations modules in headless Chromium against ONE
# private test server (made-up data, scripts/fb3610/seed.mjs). Started by launch.sh (BASE, OUT_DIR, APP_DIR, SECTION, NODE, CHROME).
# The harness page (entry.tsx, page.html) is bundled from the throwaway copy; every /api and /uploads call of the page is passed to
# BASE, any other address is refused. One PASS / FAIL line per check (step id first).
import json, os, re, subprocess, sys, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; APP = os.environ['APP_DIR']; OUT = os.environ['OUT_DIR']
SEC = (os.environ.get('SECTION') or 'all').upper()
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
H = os.path.join(APP, 'scripts', 'fb3610')
sys.path.insert(0, os.path.join(APP, 'scripts'))
from side_menu import unfold  # t272: the rows start short
def want(s): return SEC == 'ALL' or s in SEC.split(',')
results = []
def check(sid, name, cond, info=''):
    results.append((sid, bool(cond))); print(('PASS ' if cond else 'FAIL ') + sid + ' ' + name + ((' :: ' + str(info)[:500]) if not cond else ''), flush=True)
def api(path, user='fin1'):
    req = urllib.request.Request(BASE + path, headers={'x-user': user})
    with urllib.request.urlopen(req) as r: return json.loads(r.read() or b'null')

r = subprocess.run([os.path.join(APP, 'node_modules', 'esbuild', 'bin', 'esbuild'), os.path.join(H, 'entry.tsx'), '--bundle', '--outfile=' + os.path.join(OUT, 'bundle.js'),
                    '--loader:.tsx=tsx', '--define:import.meta.env={"VITE_BACKEND_URL":""}', '--define:process.env.NODE_ENV="production"', '--log-level=error'], capture_output=True, text=True, cwd=H)
if r.returncode != 0:
    print('FAIL bundle :: ' + r.stderr[-400:]); print('UI 0 of 1 checks passed'); sys.exit(1)
PAGE = open(os.path.join(H, 'page.html')).read(); BUNDLE = open(os.path.join(OUT, 'bundle.js'), 'rb').read()

def session(mode, user, fn):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        c = b.new_context(viewport={'width': 1400, 'height': 1000})
        c.add_init_script("localStorage.setItem('nexus_user', JSON.stringify(%s))" % json.dumps({'id': 'u_' + user, 'username': user, 'name': user, 'roles': []}))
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
        pg = c.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        pg.goto('http://harness.invalid/?m=' + mode); pg.wait_for_timeout(2500)
        try: fn(pg)
        finally:
            if errs: print('page errors: ' + ' | '.join(errs[:3]))
            b.close()

def po_docs(pg):
    for n in range(4):
        pg.locator('button:has-text("Download PO")').first.click(); pg.wait_for_timeout(700)
        pg.locator('button:has-text("Grouped by Supplier")').first.click(); pg.wait_for_timeout(300)
        pg.locator('button:has-text("Download Combined PO")').nth(n).click(); pg.wait_for_timeout(3500)
    docs = {}
    for t in pg.evaluate('window.__poTexts'):
        flat = ' | '.join(x.strip() for x in t.split('\n') if x.strip())
        sup = next((s for s in ['Zero Vat Supplies', 'Five Pct Supplies', 'Full Vat Supplies', 'Old Data Supplies'] if s in t), '?')
        m = re.search(r'SUBTOTAL \| ([\d,.]+) LE \| TAX \(([^)]*)\) \| ([\d,.]+) LE \| TOTAL \| ([\d,.]+) LE', flat)
        docs[sup] = m.groups() if m else ('?', flat[flat.find('SUBTOTAL'):flat.find('SUBTOTAL') + 90])
    return docs

if want('B'):
    def b_flow(pg):
        d = po_docs(pg)
        check('FB3620', 'PO of the 0 percent supplier (Zero Vat Supplies, 1 x 2,000): SUBTOTAL 2,000, TAX (0%) 0, TOTAL 2,000', d.get('Zero Vat Supplies') == ('2,000', '0%', '0', '2,000'), d.get('Zero Vat Supplies'))
        check('FB3621', 'PO of the 5 percent supplier (4 x 800): SUBTOTAL 3,200, TAX (5%) 160, TOTAL 3,360', d.get('Five Pct Supplies') == ('3,200', '5%', '160', '3,360'), d.get('Five Pct Supplies'))
        check('FB3622', 'PO at 14 percent (2 x 500): TAX (14%) 140, TOTAL 1,140; old-data PO (one part with no stored percent, one null): TAX (14%) 28, TOTAL 228 (as before)',
              d.get('Full Vat Supplies') == ('1,000', '14%', '140', '1,140') and d.get('Old Data Supplies') == ('200', '14%', '28', '228'), [d.get('Full Vat Supplies'), d.get('Old Data Supplies')])
        # award dialog prefill of a part stored at 0 percent (ORD-B2, RFP sent to Zero Vat Supplies)
        pg.locator('button:has-text("Expand All")').first.click(); pg.wait_for_timeout(800)
        aw = pg.locator('button:has-text("Award Tender")')
        if aw.count() == 0: check('FB3623', 'award dialog of the 0 percent part offers 0 percent', False, 'no Award Tender button'); return
        aw.first.click(); pg.wait_for_timeout(800)
        body = pg.inner_text('body'); m = re.search(r'Tax Amount \(([^)]*)\)', body)
        check('FB3623', 'Award Tender on the part stored at 0 percent (ORD-B2) opens with tax 0 percent ("Tax Amount (0%)")', bool(m) and m.group(1) == '0%', m.group(0) if m else body[:200])
    session('proc', 'adm1', b_flow)

if want('C'):
    ap = api('/api/v1/ap')
    rows = ap.get('byOrder') or ap.get('rows') or ap.get('byOrderSupplier') or []
    def ap_of(po): return round(sum(float(x.get('payable', x.get('committed', 0)) or 0) for x in rows if x.get('internalOrderNumber') == po), 2)
    def c_flow(pg):
        unfold(pg)
        t = pg.inner_text('body')
        def card(po):
            a = t.find(po + 'PO:'); seg = t[a:a + 900] if a >= 0 else ''; m_ = re.search(r'ORD-[A-Z0-9]+PO: ', seg[5:]); seg = seg if not m_ else seg[:m_.start() + 5]
            g = lambda rx: (re.search(rx, seg).group(1) if re.search(rx, seg) else None)
            return {'wip': g(r'WIP: ([\d,.]+)'), 'ap': g(r'Supp\. AP: ([\d,.]+)'), 'markup': g(r'([\d,.]+)% Markup'), 'profit': g(r'Profit: ([\d,.]+) L\.E\.')}
        def tile(label):
            a = t.find(label); seg = t[a:a + 600]; m = re.search(r'\n([\d,]+)\n', seg); return m.group(1) if m else None
        c1, c2, c3, c4 = card('ORD-C1'), card('ORD-C2'), card('ORD-C3'), card('ORD-C4')
        check('FB3640', 'ORD-C2 (both parts only AWARDED, no supplier PO): card WIP 0 and Supp. AP 0; the Suppliers AP figures (GET /api/v1/ap) hold nothing for ORD-C2',
              c2['wip'] == '0' and c2['ap'] == '0' and ap_of('ORD-C2') == 0, [c2, ap_of('ORD-C2')])
        check('FB3641', 'ORD-C1 (one part AWARDED 10 x 500, one ORDERED 2 x 1,000 at 14 percent): WIP 2,000, Supp. AP 2,280 = the AP figure of ORD-C1',
              c1['wip'] == '2,000' and c1['ap'] == '2,280' and ap_of('ORD-C1') == 2280, [c1, ap_of('ORD-C1')])
        check('FB3642', 'ORD-C3 (NEW, PENDING_OFFER, RFP_SENT, CANCELLED, STOCK, ORDERED, RECEIVED parts): WIP 1,800 (stock 500 + ordered 600 + received 700), Supp. AP 1,482 (bought parts only, since v1.0001348) = the AP figure of ORD-C3',
              c3['wip'] == '1,800' and c3['ap'] == '1,482' and ap_of('ORD-C3') == 1482, [c3, ap_of('ORD-C3')])
        check('FB3643', 'summary tiles: WIP Inventory Asset 10,200 and Committed Supplier AP 12,756 (only parts bought on a supplier PO, since v1.0001348)',
              tile('Work-In-Progress Inventory Asset') == '10,200' and tile('Committed Supplier Accounts Payable') == '12,756', [tile('Work-In-Progress Inventory Asset'), tile('Committed Supplier Accounts Payable')])
        check('FB3644', 'ORD-C4 (invoiced; one part AWARDED 1,000, one RECEIVED 2,000): Profit 3,000, Markup 150.0%, Supp. AP 2,280 = its AP figure',
              c4['profit'] == '3,000' and c4['markup'] == '150.0' and c4['ap'] == '2,280' and ap_of('ORD-C4') == 2280, [c4, ap_of('ORD-C4')])
        br = pg.evaluate("Array.from(document.querySelectorAll('[data-breach]')).map(e=>e.getAttribute('data-breach'))")
        check('FB3645', 'minimum-margin alert keeps the planned cost: ORD-C2 (Beta Ltd minimum 10 percent, planned cost 9,500 on 10,000) still shows the red alert; ORD-C1 does not',
              len(br) >= 4 and c2['markup'] == '100.0' and 'yes' in br and br.count('yes') == 1, [br, c2['markup']])
    session('fin', 'fin1', c_flow)

passed = sum(1 for _, ok in results if ok)
json.dump(results, open(os.path.join(OUT, 'ui-results.json'), 'w'))
print('UI %d of %d checks passed' % (passed, len(results)))
sys.exit(0 if passed == len(results) else 1)
