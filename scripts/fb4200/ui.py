# FB4200 screen checks (section B, ERP-UI-SUPPLIER-REFUND-ORDERS): the real Ledger > Add entry window and the Finance Operations Ledger tab
# in headless Chromium against ONE private test server (made-up data, seed.mjs). Started by launch.sh (BASE, OUT_DIR, APP_DIR, CHROME).
# First, through the app as proc1, the PO of ORD-A1 is reverted (its 1,140 goes back to the Alpha Parts wallet: 300 -> 1,440). The
# harness page (entry.tsx, page.html) is bundled from the throwaway copy; every /api call of the page goes to BASE, any other address
# is refused. One PASS / FAIL line per check (step id first).
import json, os, re, subprocess, sys, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; APP = os.environ['APP_DIR']; OUT = os.environ['OUT_DIR']
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
H = os.path.join(APP, 'scripts', 'fb4200')
sys.path.insert(0, os.path.join(APP, 'scripts'))
from side_menu import unfold  # t272: the balance sheet, the project wallets and the rows start folded
results = []
def check(sid, name, cond, info=''):
    results.append((sid, bool(cond))); print(('PASS ' if cond else 'FAIL ') + sid + ' ' + name + ((' :: ' + str(info)[:900]) if not cond else ''), flush=True)
def api(path, user='fin1', body=None):
    req = urllib.request.Request(BASE + path, headers={'x-user': user, 'content-type': 'application/json'}, data=(json.dumps(body).encode() if body is not None else None), method=('POST' if body is not None else 'GET'))
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e: return e.code, None
def acct(key):
    s, j = api('/api/v1/finance/position')
    return next((a['balance'] for a in (j or {}).get('accounts', []) if a.get('key') == key), None)

rv = api('/api/v1/orders/oa/dispatch-action', 'proc1', {'action': 'revert-po', 'payload': {'itemId': 'ia1', 'componentId': 'pa1', 'reason': 'made-up revert'}})[0]
sg0 = acct('SUP_GEN:supa')
if rv != 200 or sg0 is None or abs(sg0 - 1440) > 0.005:
    print('FAIL FB4207 setup (revert-po of ORD-A1) :: %s %s' % (rv, sg0)); print('UI 0 of 1 checks passed'); sys.exit(1)

r = subprocess.run([os.path.join(APP, 'node_modules', 'esbuild', 'bin', 'esbuild'), os.path.join(H, 'entry.tsx'), '--bundle', '--outfile=' + os.path.join(OUT, 'bundle.js'),
                    '--loader:.tsx=tsx', '--define:import.meta.env={"VITE_BACKEND_URL":""}', '--define:process.env.NODE_ENV="production"', '--log-level=error'], capture_output=True, text=True, cwd=H)
if r.returncode != 0:
    print('FAIL bundle :: ' + r.stderr[-400:]); print('UI 0 of 1 checks passed'); sys.exit(1)
PAGE = open(os.path.join(H, 'page.html')).read(); BUNDLE = open(os.path.join(OUT, 'bundle.js'), 'rb').read()

def session(user, mode, fn, lang='en'):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        c = b.new_context(viewport={'width': 1400, 'height': 1100})
        c.add_init_script("localStorage.setItem('nexus_user', JSON.stringify(%s));%s" % (json.dumps({'id': 'u_' + user, 'username': user, 'name': user, 'roles': []}), ("localStorage.setItem('nexus_lang_global','%s');" % lang)))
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
        pg.set_default_timeout(8000)
        pg.goto('http://harness.invalid/?m=' + mode); pg.wait_for_timeout(2500)
        try: fn(pg)
        except Exception as e: print('screen action failed: ' + str(e).splitlines()[0][:200])  # the check below then FAILs on what is missing
        finally:
            if errs: print('page errors: ' + ' | '.join(errs[:3]))
            b.close()

def pick(pg, tid, key):
    pg.locator('[data-testid="%s-open"]' % tid).first.click(); pg.wait_for_timeout(300)
    o = pg.locator('[data-testid="%s-opt"][data-key="%s"]' % (tid, key))
    if o.count() == 0: return False
    o.first.click(); pg.wait_for_timeout(500); return True
def offered_lines(pg):
    # add one CnP line and read every account its picker offers (data-key = CnP account id); the picker is closed again
    if pg.locator('[data-testid="cnp-line"]').count() == 0:
        pg.locator('[data-testid="cnp-line-add"]').first.click(); pg.wait_for_timeout(300)
    pg.locator('[data-testid="cnp-line-account-open"]').last.click(); pg.wait_for_timeout(300)
    keys = pg.evaluate("() => Array.from(document.querySelectorAll('[data-testid=\"cnp-line-account-opt\"]')).map(x => x.getAttribute('data-key'))")
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    return keys
ORD = ['ORDER:oa', 'ORDER:ob', 'ORDER:oc', 'ORDER:od', 'ORDER:oe']
def orders_in(keys): return [k for k in ORD if k in (keys or [])]

st = {}
def refund_window(pg):
    st['p'] = pick(pg, 'cnp-payer', 'supplier:supa'); st['r'] = pick(pg, 'cnp-receiver', 'money:ma_bank')
    st['keys'] = offered_lines(pg)
    st['note'] = pg.locator('[data-testid="cnp-note"]').first.inner_text() if pg.locator('[data-testid="cnp-note"]').count() else ''
    st['wallet'] = 'PARTY:supplier:supa' in (st['keys'] or [])
    # FB4208: book 100 against ORD-B1 on the screen
    pg.locator('[data-testid="cnp-line-account-open"]').last.click(); pg.wait_for_timeout(300)
    o = pg.locator('[data-testid="cnp-line-account-opt"][data-key="ORDER:ob"]')
    st['pickedOb'] = o.count() > 0
    if st['pickedOb']: o.first.click(); pg.wait_for_timeout(300)
    pg.locator('[data-testid="cnp-amount"]').first.fill('100'); pg.locator('[data-testid="cnp-description"]').first.fill('refund for PO-B1-1 (made-up)')
    pg.wait_for_timeout(1800)
    d = pg.locator('[data-testid="cnp-destination"]')
    st['dest'] = d.first.inner_text() if d.count() else ''
    st['rows'] = pg.evaluate("() => Array.from(document.querySelectorAll('[data-testid=\"cnp-destination-row\"]')).map(x => [x.getAttribute('data-target'), x.innerText.replace(/\\s+/g, ' ')])")
    pg.locator('[data-testid="cnp-save"]').first.click(); pg.wait_for_timeout(2500)
    st['closed'] = pg.evaluate('() => !!window.__closed'); st['err'] = pg.locator('[data-testid="cnp-error"]').first.inner_text() if pg.locator('[data-testid="cnp-error"]').count() else ''
session('fin1', 'entry', refund_window)
s, led = api('/api/v1/ledger')
newrow = [e for e in (led or []) if e.get('category') == 'Supplier Refund']
sg1 = acct('SUP_GEN:supa')
check('FB4207', "Ledger > Add entry, payer Alpha Parts, receiver Bank A (a refund the supplier pays us): the CnP picker offers our orders to Alpha Parts ORD-A1 (its PO was reverted), ORD-B1 and ORD-E1 and the Alpha Parts wallet, but not Beta Metals' ORD-C1 nor the never-bought ORD-D1; the note says the money comes out of the supplier's wallet and the order is analysis only",
      st.get('p') and st.get('r') and orders_in(st.get('keys')) == ['ORDER:oa', 'ORDER:ob', 'ORDER:oe'] and st.get('wallet') and 'Refund from the supplier' in st.get('note', '') and 'analysis only' in st.get('note', ''),
      {k: st.get(k) for k in ('p', 'r', 'keys', 'note')})
check('FB4208', "pick PO ORD-B1, amount 100: 'Where the money goes' shows one row 'Out of the supplier wallet of Alpha Parts, about PO ORD-B1' 100.00 and the text 'booked against PO ORD-B1'; Save records it (window closes, no error): one Supplier Refund ledger row of 100 with the CnP line ORDER:ob and no orderId, Alpha Parts wallet 1,440 -> 1,340",
      st.get('pickedOb') and any(t == 'WALLET' and 'about PO ORD-B1' in x and '100.00' in x for t, x in (st.get('rows') or [])) and 'booked against PO ORD-B1' in st.get('dest', '')
      and st.get('closed') and not st.get('err') and len(newrow) == 1 and abs(newrow[0].get('amount', 0) - 100) < 0.005 and any(l.get('cnpId') == 'ORDER:ob' for l in (newrow[0].get('cnp') or [])) and not newrow[0].get('orderId')
      and sg1 is not None and abs(sg1 - 1340) < 0.005,
      {'rows': st.get('rows'), 'dest': st.get('dest', '')[:300], 'closed': st.get('closed'), 'err': st.get('err'), 'newrow': newrow[:1], 'sg1': sg1})

st2 = {}
def other_pairs(pg):
    pick(pg, 'cnp-payer', 'money:ma_bank'); pick(pg, 'cnp-receiver', 'supplier:supa')
    st2['pay'] = offered_lines(pg)
    pg.goto('http://harness.invalid/?m=entry'); pg.wait_for_timeout(2500)
    pick(pg, 'cnp-payer', 'supplier:supb'); pick(pg, 'cnp-receiver', 'money:ma_bank')
    st2['supb'] = offered_lines(pg)
session('fin1', 'entry', other_pairs)
def arabic(pg):
    pick(pg, 'cnp-payer', 'supplier:supa'); pick(pg, 'cnp-receiver', 'money:ma_bank')
    st2['arKeys'] = offered_lines(pg)
    st2['arNote'] = pg.locator('[data-testid="cnp-note"]').first.inner_text() if pg.locator('[data-testid="cnp-note"]').count() else ''
    pg.locator('[data-testid="cnp-line-account-open"]').last.click(); pg.wait_for_timeout(300)
    o = pg.locator('[data-testid="cnp-line-account-opt"][data-key="ORDER:oa"]')
    if o.count(): o.first.click(); pg.wait_for_timeout(300)
    pg.locator('[data-testid="cnp-amount"]').first.fill('50'); pg.locator('[data-testid="cnp-description"]').first.fill('made-up')
    pg.wait_for_timeout(1800)
    st2['arRows'] = pg.evaluate("() => Array.from(document.querySelectorAll('[data-testid=\"cnp-destination-row\"]')).map(x => [x.getAttribute('data-target'), x.innerText.replace(/\\s+/g, ' ')])")
session('fin1', 'entry', arabic, 'ar')
s, led2 = api('/api/v1/ledger')
check('FB4209', "neighbours and Arabic: paying Alpha Parts (Bank A -> Alpha Parts) still offers only the orders with an open PO of Alpha Parts (ORD-B1, ORD-E1; not the reverted ORD-A1); a refund from Beta Metals offers only its own order ORD-C1; in Arabic the refund window offers the same orders, its note starts 'رد من المورد' and picking ORD-A1 for 50 shows the row 'من محفظة المورد Alpha Parts، على أمر الشراء ORD-A1' (nothing saved)",
      orders_in(st2.get('pay')) == ['ORDER:ob', 'ORDER:oe'] and orders_in(st2.get('supb')) == ['ORDER:oc'] and orders_in(st2.get('arKeys')) == ['ORDER:oa', 'ORDER:ob', 'ORDER:oe']
      and st2.get('arNote', '').startswith('رد من المورد') and any(t == 'WALLET' and 'من محفظة المورد Alpha Parts، على أمر الشراء ORD-A1' in x for t, x in (st2.get('arRows') or []))
      and len([e for e in (led2 or []) if e.get('category') == 'Supplier Refund']) == 1,
      {'pay': st2.get('pay'), 'supb': st2.get('supb'), 'arKeys': st2.get('arKeys'), 'arNote': st2.get('arNote', '')[:80], 'arRows': st2.get('arRows')})

st3 = {}
def ledger_tab(pg):
    pg.locator('[data-testid="finance-tab-ledger"]').first.click(); pg.wait_for_timeout(3000); unfold(pg)
    t = pg.inner_text('body')
    st3['bal'] = bool(re.search(r'Equation Balanced \(', t)); st3['var'] = re.search(r'Variance: [\d.]+ L\.E\.', t).group(0) if re.search(r'Variance: [\d.]+ L\.E\.', t) else None
    st3['chip'] = pg.evaluate("""() => Array.from(document.querySelectorAll('tr')).filter(tr => /refund for PO-B1-1 \\(made-up\\)/.test(tr.innerText))
        .map(tr => ({ chips: Array.from(tr.querySelectorAll('[data-testid="ledger-cnp-chip"]')).map(x => x.getAttribute('data-cnp-id') + ':' + x.getAttribute('data-locked') + ':' + x.innerText.trim()),
            tags: Array.from(tr.querySelectorAll('[data-testid="ledger-cnp-tag"]')).map(x => x.getAttribute('data-id')) }))""")
session('fin1', 'fin', ledger_tab)
check('FB4210', "Finance Operations > Ledger after the screen refund: 'Equation Balanced' with no Variance line, and the one ledger row of that refund ('refund for PO-B1-1 (made-up)') carries the CnP line chip of ORD-B1 (ledger-cnp-chip ORDER:ob, PO ORD-B1 100) next to its automatic tags Alpha Parts and Bank A",
      st3.get('bal') and not st3.get('var') and len(st3.get('chip') or []) == 1 and any(x.startswith('ORDER:ob:') and 'ORD-B1' in x for x in st3['chip'][0]['chips'])
      and {'SUPPLIER:supa', 'MONEY:ma_bank'} <= set(st3['chip'][0]['tags']), st3)

n = sum(1 for _, ok in results if ok)
print('UI %d of %d checks passed' % (n, len(results)))
sys.exit(0 if n == len(results) else 1)
