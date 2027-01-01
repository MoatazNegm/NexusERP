# FB4900 section U (R49 ERP-DELIVERY-OVERRIDE, screens): headless Chromium against the private server of launch.sh (made-up data of
# seed.mjs, identity gate off in the throwaway copy, so the app is opened as a made-up user put in localStorage, no password).
# Prints 'PASS FBnnnn name' / 'FAIL FBnnnn name: detail' per check. Env: BASE, OUT_DIR (the data folder is next to it).
import json, os, re, sys, urllib.request
from playwright.sync_api import sync_playwright
sys.dont_write_bytecode = True; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); from side_menu import side_tab
CHROME = os.environ.get('CHROME') or '/home/qlean/pw/browsers/chromium-1223/chrome-linux64/chrome'
B = os.environ['BASE']; DATA = os.path.join(os.path.dirname(os.environ['OUT_DIR']), 'data')
USERS = {u['username']: u for u in json.load(open(DATA + '/db.json'))['users']}
failed = 0
def check(i, name, cond, detail=''):
    global failed
    if not cond: failed += 1
    print(('PASS' if cond else 'FAIL'), 'FB%d' % i, name + ('' if cond else ': ' + str(detail)[:400]), flush=True)
def api(m, path, body=None, user='adm1'):
    rq = urllib.request.Request(B + path, method=m, data=(json.dumps(body).encode() if body is not None else None), headers={'content-type': 'application/json', 'x-user': user})
    try:
        with urllib.request.urlopen(rq) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'null')
def order(oid): return api('GET', '/api/v1/orders/' + oid)[1] or {}
def open_app(p, user, lang='en'):
    b = p.chromium.launch(executable_path=CHROME)
    ctx = b.new_context(viewport={'width': 1500, 'height': 1000}, accept_downloads=True)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.goto(B + '/'); pg.wait_for_timeout(600)
    pg.evaluate("a => { ['global','finance','settings','inventory','procurement','factory','sourcing','orders'].forEach(k => localStorage.setItem('nexus_lang_'+k, a[0])); localStorage.setItem('nexus_user', JSON.stringify(a[1])); }", [lang, USERS[user]])
    pg.reload(); pg.wait_for_timeout(2500)
    return b, pg, errs
T = lambda pg, t: pg.locator(f'[data-testid="{t}"]')
def nav(pg, icon): pg.locator(f':is(button,a):has(.{icon}):visible').first.click(); pg.wait_for_timeout(1500)
def download(pg):
    with pg.expect_download(timeout=15000) as d: T(pg, 'r49-note').click()
    dl = d.value; path = os.path.join(os.environ['OUT_DIR'], dl.suggested_filename); dl.save_as(path)
    return dl.suggested_filename, open(path, encoding='utf-8').read()

# goods at the hub for ORD-A1 (normal receipt by the keeper through the API)
api('POST', '/api/v1/orders/oa1/dispatch-action', {'action': 'receive-component', 'payload': {'itemId': 'ia1', 'compId': 'pa1', 'qty': 10}}, 'inv1')
with sync_playwright() as p:
    b, pg, errs = open_app(p, 'inv1'); nav(pg, 'fa-warehouse'); side_tab(pg, 'inventory', 'hub')
    row = pg.locator('[data-testid="r49-hub-deliver"] tr:has-text("ORD-A1")')
    check(4980, 'U1 keeper: Product Hub lists ORD-A1 (10 in stock) under "Deliver to customer from stock (finance delegated)" with the button', T(pg, 'r49-hub-deliver').count() == 1 and row.count() == 1 and 'DELIVER TO CUSTOMER (FINANCE DELEGATED)' in row.inner_text().upper(), T(pg, 'r49-hub-deliver').all_inner_texts()[:1])
    row.locator('[data-testid="r49-deliver"]').click(); pg.wait_for_timeout(500)
    mx = T(pg, 'r49-max').inner_text() if T(pg, 'r49-max').count() else ''
    T(pg, 'r49-qty').fill('11'); T(pg, 'r49-confirm').click(); pg.wait_for_timeout(500)
    err = T(pg, 'r49-error').inner_text() if T(pg, 'r49-error').count() else ''
    check(4981, 'U2 the dialog shows maximum 10 and refuses 11 on the screen (nothing sent)', mx == '10' and '1 to 10' in err and (order('oa1')['items'][0].get('deliveredQty') or 0) == 0, [mx, err])
    T(pg, 'r49-qty').fill('4'); T(pg, 'r49-confirm').click(); pg.wait_for_timeout(2500)
    o = order('oa1'); it = o['items'][0]
    check(4982, 'U3 confirm 4: success panel; the order has 4 delivered, 4 delegated', T(pg, 'r49-done').count() == 1 and it.get('deliveredQty') == 4 and it.get('delegatedDispatchQty') == 4, [T(pg, 'r49-done').count(), it.get('deliveredQty')])
    fn, html = download(pg)
    check(4983, 'U4 Download delivery note: file DeliveryNote-ORD-A1-DEL-....html with English and Arabic titles, customer Alpha Trading, quantity 4, keeper inv1', re.match(r'DeliveryNote-ORD-A1-DEL-\d+\.html$', fn) is not None and 'Delivery Note' in html and 'إذن تسليم' in html and 'Alpha Trading' in html and '<td class="n">4</td>' in html and '<b data-k="keeper">inv1</b>' in html, fn)
    pg.locator('[data-testid="r49-modal"] button:has-text("Close")').click(); pg.wait_for_timeout(1200)
    row = pg.locator('[data-testid="r49-hub-deliver"] tr:has-text("ORD-A1")')
    check(4984, 'U5 after the delivery the row shows 6 left in stock', row.count() == 1 and '6 pcs' in row.inner_text(), row.all_inner_texts()[:1])
    side_tab(pg, 'inventory', 'reception')
    rc1 = pg.locator('tr:has-text("SPO-pc1")'); rd4 = pg.locator('tr:has-text("SPO-pd4a")'); rd5 = pg.locator('tr:has-text("SPO-pd5")')
    check(4985, 'U6 Reception: "Receive and deliver to customer" on ORD-C1 (trading, one supplier part); not on the kit line ORD-D4 nor the manufacturing line ORD-D5; the normal receipt button stays on all', rc1.locator('[data-testid="r49-receive-deliver"]').count() == 1 and rd4.count() >= 1 and rd4.first.locator('[data-testid="r49-receive-deliver"]').count() == 0 and rd5.count() == 1 and rd5.locator('[data-testid="r49-receive-deliver"]').count() == 0 and rc1.locator('button').count() >= 2 and rd5.locator('button').count() >= 1, [rc1.count(), rd4.count(), rd5.count()])
    rc1.locator('[data-testid="r49-receive-deliver"]').click(); pg.wait_for_timeout(500)
    mx = T(pg, 'r49-max').inner_text(); T(pg, 'r49-qty').fill('3'); T(pg, 'r49-confirm').click(); pg.wait_for_timeout(2500)
    o = order('oc1'); it = o['items'][0]
    check(4986, 'U7 receive and deliver 3 of 10: part received 3, delivered 3, delegated 3', mx == '10' and T(pg, 'r49-done').count() == 1 and it['components'][0].get('receivedQty') == 3 and it.get('deliveredQty') == 3 and it.get('delegatedDispatchQty') == 3, [mx, it.get('deliveredQty')])
    fn, html = download(pg)
    check(4987, 'U8 its delivery note: ORD-C1, quantity 3, delegation text', fn.startswith('DeliveryNote-ORD-C1-DEL-') and '<td class="n">3</td>' in html and 'Delivered under inventory-keeper delegation' in html, fn)
    check(4988, 'U9 no page error on the keeper screens', not errs, errs)
    b.close()
    b, pg, errs = open_app(p, 'inv1', 'ar'); nav(pg, 'fa-warehouse'); side_tab(pg, 'inventory', 'hub', 'مركز المنتجات')
    t1 = T(pg, 'r49-hub-deliver').inner_text() if T(pg, 'r49-hub-deliver').count() else ''
    side_tab(pg, 'inventory', 'reception', 'الاستلام'); t2 = pg.inner_text('body')
    check(4989, 'U10 Arabic screen: both buttons and the table title in Arabic', 'تسليم للعميل (بتفويض المالية)' in t1 and 'تسليم للعميل من المخزن' in t1 and 'استلام وتسليم للعميل' in t2, t1[:200])
    b.close()
    b, pg, errs = open_app(p, 'adm1'); nav(pg, 'fa-gears')
    side_tab(pg, 'settings', 'thresholds'); tg = T(pg, 'r49-setting-toggle')
    check(4990, 'U11 Settings (admin) shows the switch "Inventory Keeper Delivery (Finance Delegated)", on', tg.count() == 1 and 'INVENTORY KEEPER DELIVERY' in T(pg, 'r49-setting').inner_text().upper() and 'bg-violet-600' in (tg.get_attribute('class') or ''), tg.count())
    if tg.count(): tg.click(); pg.wait_for_timeout(1500)
    st = (api('GET', '/api/v1/settings')[1] or [{}]); st = st[0] if isinstance(st, list) and st else st
    check(4991, 'U12 switching it off stores false', st.get('inventoryDeliveryOverrideEnabled') is False, st.get('inventoryDeliveryOverrideEnabled'))
    b.close()
    b, pg, errs = open_app(p, 'inv1'); nav(pg, 'fa-warehouse'); side_tab(pg, 'inventory', 'hub')
    h = T(pg, 'r49-hub-deliver').count(); side_tab(pg, 'inventory', 'reception'); rcv_btn = T(pg, 'r49-receive-deliver').count(); proc = pg.locator('tr:has-text("SPO-pc1")').count()
    check(4992, 'U13 switch off: the keeper sees neither the hub delivery table nor the receive-and-deliver button; the normal reception row stays', h == 0 and rcv_btn == 0 and proc == 1, [h, rcv_btn, proc])
    b.close()
    b, pg, errs = open_app(p, 'adm1'); nav(pg, 'fa-gears')
    side_tab(pg, 'settings', 'thresholds')
    if T(pg, 'r49-setting-toggle').count(): T(pg, 'r49-setting-toggle').click(); pg.wait_for_timeout(1500)
    st = (api('GET', '/api/v1/settings')[1] or [{}]); st = st[0] if isinstance(st, list) and st else st
    b.close()
    b, pg, errs = open_app(p, 'inv1'); nav(pg, 'fa-warehouse'); side_tab(pg, 'inventory', 'hub')
    check(4993, 'U14 switched on again (stored true): the hub delivery table is back', st.get('inventoryDeliveryOverrideEnabled') is True and T(pg, 'r49-hub-deliver').count() == 1, st.get('inventoryDeliveryOverrideEnabled'))
    b.close()
sys.exit(1 if failed else 0)
