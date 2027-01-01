# FB5200 section U (R50 inventory opening balance, screens): headless Chromium against the private server of launch.sh (made-up data
# of seed.mjs, identity gate off in the throwaway copy, so the app is opened as a made-up user put in localStorage, no password).
# Prints 'PASS FBnnnn name' / 'FAIL FBnnnn name: detail' per check. Env: BASE, OUT_DIR (the data folder is next to it).
import json, os, sys, urllib.request
from playwright.sync_api import sync_playwright
sys.dont_write_bytecode = True; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); from side_menu import open_side_menu, side, side_tab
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
def lines(): return (api('GET', '/api/v1/inventory/opening-balance', None, 'inv1')[1] or {}).get('lines') or []
def inv(sku): return next((x for x in (api('GET', '/api/v1/inventory')[1] or []) if x.get('sku') == sku), None)
def settings():
    st = api('GET', '/api/v1/settings')[1] or [{}]
    return st[0] if isinstance(st, list) and st else st
def open_app(p, user, lang='en'):
    b = p.chromium.launch(executable_path=CHROME)
    ctx = b.new_context(viewport={'width': 1500, 'height': 1000})
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.goto(B + '/'); pg.wait_for_timeout(600)
    pg.evaluate("a => { ['global','finance','settings','inventory','procurement','factory','sourcing','orders'].forEach(k => localStorage.setItem('nexus_lang_'+k, a[0])); localStorage.setItem('nexus_user', JSON.stringify(a[1])); }", [lang, USERS[user]])
    pg.reload(); pg.wait_for_timeout(2500)
    return b, pg, errs
T = lambda pg, t: pg.locator(f'[data-testid="{t}"]')
def nav(pg, icon): pg.locator(f':is(button,a):has(.{icon}):visible').first.click(); pg.wait_for_timeout(1500)
def txt(pg, t): return T(pg, t).inner_text() if T(pg, t).count() else ''
def fill(pg, pn, desc, cost, price, qty):
    T(pg, 'r50-pn').fill(pn); T(pg, 'r50-desc').fill(desc); T(pg, 'r50-cost').fill(cost); T(pg, 'r50-price').fill(price); T(pg, 'r50-qty').fill(qty); T(pg, 'r50-supplier').select_option('s1')  # t100: the supplier is required

with sync_playwright() as p:
    b, pg, errs = open_app(p, 'inv1'); nav(pg, 'fa-warehouse'); open_side_menu(pg, 'inventory')
    has_tab = side(pg, 'inventory-tab-opening').count(); tab_text = side(pg, 'inventory-tab-opening').inner_text() if has_tab else ''
    if has_tab: side_tab(pg, 'inventory', 'opening')
    check(5195, 'U1 keeper: Inventory & Hub has the tab "Opening Balance" with the entry form and an empty list', has_tab == 1 and 'OPENING BALANCE' in tab_text.upper() and T(pg, 'r50-form').count() == 1 and 'No opening lines yet' in txt(pg, 'r50-table'), [has_tab, txt(pg, 'r50-table')[:120]])
    fill(pg, 'NP-U1', 'made-up gear', '20', '35', '1.5'); T(pg, 'r50-review').click(); pg.wait_for_timeout(500)
    check(5196, 'U2 quantity 1.5 is refused on the screen ("whole number"), nothing is stored', 'whole number' in txt(pg, 'r50-error') and T(pg, 'r50-review-box').count() == 0 and lines() == [], txt(pg, 'r50-error'))
    T(pg, 'r50-qty').fill('10'); T(pg, 'r50-review').click(); pg.wait_for_timeout(500)
    rv = txt(pg, 'r50-review-box'); stored_before = len(lines())
    T(pg, 'r50-confirm').click(); pg.wait_for_timeout(2000)
    row = T(pg, 'r50-row-NP-U1'); it = inv('NP-U1') or {}
    check(5197, 'U3 Review (step 1 of 2) shows 10 pcs of NP-U1 at cost 20.00, price 35.00, stock value 200.00 and saves nothing; Confirm (step 2 of 2) saves: Saved notice, the row with value 200.00, Inventory 10 on hand',
          stored_before == 0 and '10 pcs' in rv and '200.00' in rv and 'Saved' in txt(pg, 'r50-notice') and row.count() == 1 and '200.00' in row.inner_text() and it.get('quantityInStock') == 10 and it.get('lastCost') == 20, [rv[:200], txt(pg, 'r50-notice'), it.get('quantityInStock')])
    T(pg, 'r50-edit-NP-U1').click(); pg.wait_for_timeout(400); T(pg, 'r50-edit-qty').fill('12'); T(pg, 'r50-edit-save').click(); pg.wait_for_timeout(1800)
    check(5198, 'U4 Edit the line to 12: the row shows 12 pcs, Inventory has 12 on hand, the line names the editor', '12 pcs' in T(pg, 'r50-row-NP-U1').inner_text() and (inv('NP-U1') or {}).get('quantityInStock') == 12 and 'edited by inv1' in T(pg, 'r50-row-NP-U1').inner_text(), T(pg, 'r50-row-NP-U1').inner_text()[:200])
    i1 = inv('NP-U1')
    api('POST', '/api/v1/orders/om1/dispatch-action', {'action': 'add-component', 'payload': {'itemId': 'im1', 'component': {'description': i1['description'], 'quantity': 2, 'unit': 'pcs', 'unitCost': 20, 'taxPercent': 14, 'source': 'STOCK', 'inventoryItemId': i1['id'], 'status': 'RESERVED'}}}, 'plan1')
    pg.reload(); pg.wait_for_timeout(2500); nav(pg, 'fa-warehouse'); side_tab(pg, 'inventory', 'opening')
    r = T(pg, 'r50-row-NP-U1')
    check(5199, 'U5 after 2 units are taken for ORD-M1 the row shows "Used" naming ORD-M1 and 2 reserved, without Edit / Remove', r.count() == 1 and 'ORD-M1' in r.inner_text() and '2 reserved' in r.inner_text() and T(pg, 'r50-edit-NP-U1').count() == 0 and T(pg, 'r50-remove-NP-U1').count() == 0, r.inner_text()[:240] if r.count() else '')
    check(5175, 'U5b no page errors on the keeper screens', not errs, errs[:2])
    b.close()
    b, pg, errs = open_app(p, 'inv1', 'ar'); nav(pg, 'fa-warehouse'); open_side_menu(pg, 'inventory')
    t_ar = side(pg, 'inventory-tab-opening').inner_text() if side(pg, 'inventory-tab-opening').count() else ''
    if t_ar: side_tab(pg, 'inventory', 'opening')
    check(5176, 'U6 Arabic: the tab reads "الرصيد الافتتاحي", the button "مراجعة (الخطوة 1 من 2)", the page is right-to-left', 'الرصيد الافتتاحي' in t_ar and 'مراجعة (الخطوة 1 من 2)' in txt(pg, 'r50-review') and pg.locator('[dir="rtl"]').count() > 0, [t_ar, txt(pg, 'r50-review')])
    b.close()
    b, pg, errs = open_app(p, 'adm1'); nav(pg, 'fa-gears'); side_tab(pg, 'settings', 'thresholds')
    card = txt(pg, 'r50-settings'); ti = T(pg, 'r50-setting-showInventoryOpeningTab'); tf = T(pg, 'r50-setting-showFinanceOpeningTab'); tc = T(pg, 'r50-setting-inventoryOpeningClosed')
    shown = ti.count() == 1 and tf.count() == 1 and tc.count() == 1 and ti.get_attribute('aria-pressed') == 'true' and tf.get_attribute('aria-pressed') == 'true' and tc.get_attribute('aria-pressed') == 'false'
    if ti.count(): ti.click(); pg.wait_for_timeout(1500)
    st = settings()
    b.close()
    b2, pg2, errs2 = open_app(p, 'inv1'); nav(pg2, 'fa-warehouse'); open_side_menu(pg2, 'inventory'); gone = side(pg2, 'inventory-tab-opening').count(); b2.close()
    check(5177, 'U7 Settings (admin): card "Opening Balances" with the switches Show finance tab (on), Show inventory tab (on), Close (off); switching the inventory one off stores false and the keeper no longer sees the tab',
          shown and 'Show inventory opening balance tab' in card and st.get('showInventoryOpeningTab') is False and gone == 0, [shown, st.get('showInventoryOpeningTab'), gone])
    b, pg, errs = open_app(p, 'adm1'); nav(pg, 'fa-gears'); side_tab(pg, 'settings', 'thresholds')
    T(pg, 'r50-setting-showFinanceOpeningTab').click(); pg.wait_for_timeout(1500); off = settings().get('showFinanceOpeningTab'); b.close()
    b, pg, errs = open_app(p, 'fin1'); nav(pg, 'fa-hand-holding-dollar'); open_side_menu(pg, 'finance'); fin_off = side(pg, 'finance-tab-initial_balances').count(); b.close()
    b, pg, errs = open_app(p, 'adm1'); nav(pg, 'fa-gears'); side_tab(pg, 'settings', 'thresholds')
    T(pg, 'r50-setting-showFinanceOpeningTab').click(); pg.wait_for_timeout(1500); on_again = settings().get('showFinanceOpeningTab'); b.close()
    b, pg, errs = open_app(p, 'fin1'); nav(pg, 'fa-hand-holding-dollar'); open_side_menu(pg, 'finance'); fin_on = side(pg, 'finance-tab-initial_balances').count(); b.close()
    check(5178, 'U8 hiding the finance opening tab in Settings removes Finance > Initial Balances for finance; showing it again brings it back', off is False and fin_off == 0 and on_again is True and fin_on == 1, [off, fin_off, on_again, fin_on])
sys.exit(1 if failed else 0)
