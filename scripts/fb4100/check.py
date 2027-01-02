"""fb4100 checks. usage (through run.sh): check.py <app tree> <out dir> <sections>"""
import json, os, re, subprocess, sys, traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lib import Server, api, act, login, nav, flat, CHROME, _cookies  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402
sys.path.insert(0, os.path.join(HERE, '..'))
from side_menu import side_tab  # noqa: E402

TREE, OUT, SECTIONS = sys.argv[1], sys.argv[2], sys.argv[3].upper()
results = []


def step(sid, what, ok, detail=''):
    results.append((sid, bool(ok)))
    print('%s %s %s | %s' % (sid, 'PASS' if ok else 'FAIL', what, str(detail)[:260]), flush=True)


def guard(sid, what, fn):
    try:
        ok, detail = fn()
    except Exception as e:
        ok, detail = False, 'error: ' + str(e).split('\n')[0]
    step(sid, what, ok, detail)


def click_button(page, pattern):
    page.get_by_role('button', name=re.compile(pattern, re.I)).first.click()
    page.wait_for_timeout(1500)


def stored(run):
    return json.load(open(os.path.join(run, 'db.json')))


def stored_part(run, cid):
    for o in stored(run)['orders']:
        for it in o['items']:
            for c in it.get('components') or []:
                if c.get('id') == cid:
                    return c
    return {}


def open_order(page, ref):
    """Order details from the dashboard's order list."""
    nav(page, 'fa-gauge-high')
    page.locator('#ledger-view tbody tr', has_text=ref).first.click()
    modal = page.locator('div.fixed.inset-0', has=page.get_by_role('button', name=re.compile('export order pdf', re.I))).first
    modal.wait_for()
    page.wait_for_timeout(800)
    return modal


def export_pdf(page, run, name):
    with page.expect_download() as d:
        click_button(page, 'export order pdf')
    path = os.path.join(run, name + '.pdf')
    d.value.save_as(path)
    raw = open(path, 'rb').read().decode('latin-1')
    return [re.sub(r'\\(.)', r'\1', t) for t in re.findall(r'\(((?:\\.|[^\\()])*)\) Tj', raw)]


# ---------------------------------------------------------------- A: order details PDF
def section_a(b, run):
    page = login(b, run, 'adm1')
    modal = open_order(page, 'PO-PDF-1')
    screen = flat(modal.inner_text())
    lines = export_pdf(page, run, 'adm')
    items = {m.group(1): (m.group(2), m.group(3)) for t in lines
             for m in [re.match(r'\d+\. (.*?)\s+qty (\S*)\s+price ?(\S*)$', t)] if m}
    print('pdf lines', items)
    step('FB4100', 'lowered line prints the lowered quantity and its price', items.get('Lowered pump') == ('6', '250'), items.get('Lowered pump'))
    step('FB4101', 'second lowered line (decimal price)', items.get('Lowered cable') == ('40', '7.25'), items.get('Lowered cable'))
    step('FB4102', 'line that was not lowered keeps its quantity; price with thousands separator', items.get('Plain valve') == ('3', '1,234.5'), items.get('Plain valve'))

    def same_as_screen():
        bad = [d for d, (q, p) in items.items() if ('%s pcs @ %s ' % (q, p)) not in screen]
        return len(items) == 3 and not bad, 'differs: %s' % bad
    guard('FB4103', 'every PDF line shows the same quantity and price as the window line', same_as_screen)
    step('FB4104', 'header lines and history heading are still in the PDF',
         all(any(t.startswith(k) for t in lines) for k in ('Order ORD-PDF', 'PO reference: PO-PDF-1', 'Customer: Cust One', 'Status:', 'Line items', 'History')), lines[:5])
    p2 = login(b, run, 'mgt1')
    open_order(p2, 'PO-PDF-1')
    other = [t for t in export_pdf(p2, run, 'mgt') if re.match(r'\d+\. ', t)]
    step('FB4105', 'management role gets the same line items', other == [t for t in lines if re.match(r'\d+\. ', t)] and other and 'price 250' in other[0], other)


# ---------------------------------------------------------------- B: purchase history tags
def history_rows(page):
    nav(page, 'fa-diagram-project')
    side_tab(page, 'procurement', 'history')
    rows = page.locator('table tbody tr')
    out = {}
    for i in range(rows.count()):
        t = flat(rows.nth(i).inner_text())
        m = re.search(r'CN-(h\d)\b.*? - .*?( CANCELLED| RESERVED| ORDERED| IN TRANSIT[^0-9]*\([^)]*\)| RFP[^0-9]*| AWARDED[^0-9]*| REVERTED[^0-9]*| IN PROCUREMENT[^0-9]*\([^)]*\)| PO [^0-9]*)? ?\d+ pcs', t)
        k = re.search(r'CN-(h\d)\b', t)
        if k:
            out[k.group(1)] = t.split(' pcs')[0].upper()
    return out


def section_b(b, run):
    page = login(b, run, 'adm1')
    rows = history_rows(page)
    for k in sorted(rows):
        print(k, rows[k])
    tagged = lambda k: 'CANCELLED 1' in rows.get(k, '') and rows[k].rsplit(' ', 2)[-2] == 'CANCELLED'
    shown = lambda k: rows.get(k, '?')
    step('FB4110', 're-awarded and received part (reserved) is not tagged CANCELLED', k_ok(rows, 'h1') and not tagged('h1') and 'RESERV' in shown('h1'), shown('h1'))
    step('FB4111', 're-ordered part is not tagged CANCELLED', k_ok(rows, 'h2') and not tagged('h2'), shown('h2'))
    step('FB4112', 'part still waiting after a PO cancel keeps the CANCELLED tag', tagged('h3'), shown('h3'))
    step('FB4113', 'older record (reason only, no last action) keeps the CANCELLED tag', tagged('h4'), shown('h4'))
    step('FB4114', 're-tendered and re-awarded parts show their present status', k_ok(rows, 'h5') and k_ok(rows, 'h6') and not tagged('h5') and not tagged('h6'), (shown('h5'), shown('h6')))
    step('FB4115', 'part cancelled with its order stays CANCELLED; a never-cancelled part is unchanged', tagged('h7') and not tagged('h8') and 'RESERV' in shown('h8'), (shown('h7'), shown('h8')))

    def live():
        s1, r1 = act(run, 'adm1', 'ord-live', 'award-tender-batch', {'components': [{'id': 'h9', 'unitCost': 100}], 'supplierId': 'sup1', 'supplierName': 'Alpha Parts'})
        s2, r2 = act(run, 'adm1', 'ord-live', 'issue-po-batch', {'components': ['h9'], 'poNumber': 'PO-NEW-9'})
        c = stored_part(run, 'h9')
        print('award', s1, 'issue', s2, str(r2)[:200] if s2 != 200 else '', c.get('status'), c.get('lastAction'))
        page.reload()
        page.wait_for_timeout(2500)
        page.mouse.move(1390, 500)
        now = history_rows(page)
        ok = s1 == 200 and s2 == 200 and c.get('status') != 'PENDING_OFFER' and 'CANCELLED 1' not in now.get('h9', 'CANCELLED 1')
        return ok, (s1, s2, c.get('status'), c.get('lastAction'), now.get('h9'))
    guard('FB4116', 'real award and PO issue after a cancel removes the tag', live)


def k_ok(rows, k):
    return k in rows


# ---------------------------------------------------------------- C: finance billing list on a phone
def widths(page):
    return page.evaluate('() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]')


def section_c(b, run):
    page = login(b, run, 'fin1', 375, 800)
    nav(page, 'fa-hand-holding-dollar')
    w = widths(page)
    step('FB4120', '375 px billing list: no sideways page scroll', w[0] <= w[1], w)
    click_button(page, '^expand all$')
    w = widths(page)
    step('FB4121', '375 px after Expand All: no sideways page scroll', w[0] <= w[1], w)
    page.locator('[data-testid=finance-scope-fulfilled]').click()
    page.wait_for_timeout(1000)
    w = widths(page)
    step('FB4122', '375 px Fulfilled filter: no sideways page scroll', w[0] <= w[1], w)
    page.locator('[data-testid=finance-scope-active]').click()
    page.wait_for_timeout(800)
    head = flat(page.locator('[data-testid=finance-scope-active]').locator('xpath=../..').inner_text())
    step('FB4123', 'the header still shows the title, both filters and the order count', re.search(r'ACTIVE ORDERS FINANCIAL SUMMARY ACTIVE FULFILLED \d+ ORDERS?', head.upper()), head)
    page.locator('button[title="Switch to Arabic"]').first.click()
    page.wait_for_timeout(1500)
    w = widths(page)
    step('FB4124', '375 px in Arabic: no sideways page scroll', w[0] <= w[1], w)
    p2 = login(b, run, 'fin1', 1366, 900)
    nav(p2, 'fa-hand-holding-dollar')
    boxes = [p2.locator('[data-testid=finance-scope-active]').locator('xpath=../..').evaluate(
        'e => [...e.children].map(c => Math.round(c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2))')]
    w = widths(p2)
    step('FB4125', 'desktop 1366 px: the header stays on one line, no page scroll', max(boxes[0]) - min(boxes[0]) <= 3 and w[0] <= w[1], (boxes, w))


# ---------------------------------------------------------------- D: hard delete refusal text
NEW_HD = 'Refused: only an admin can hard delete an order.'


def section_d(b, run):
    s, r = act(run, 'fin1', 'ord-bill2', 'hard-delete-order', {'reason': 'x'})
    step('FB4130', 'finance user: refused 403 with the admin-only text', s == 403 and r.get('error') == NEW_HD, (s, r.get('error')))
    step('FB4131', 'Arabic text of the same refusal names the admin, not the management', 'admin' in str(r.get('errorAr')) and 'الإدارة' not in str(r.get('errorAr')), r.get('errorAr'))
    s, r2 = act(run, 'om1', 'ord-bill2', 'hard-delete-order', {'reason': 'x'})
    step('FB4132', 'order management user gets the same text', s == 403 and r2.get('error') == NEW_HD, (s, r2.get('error')))
    s, r3 = act(run, 'mgt1', 'ord-bill2', 'hard-delete-order', {'reason': 'x'})
    step('FB4133', 'management user is still refused by the second layer (unchanged text)', s == 403 and r3.get('error') == 'Refused: only an admin can hard delete an order.', (s, r3.get('error')))
    step('FB4134', 'the order is still stored after the three refusals', any(o['id'] == 'ord-bill2' for o in stored(run)['orders']), '')
    s, r4 = act(run, 'adm1', 'ord-bill2', 'hard-delete-order', {'reason': 'x'})
    step('FB4135', 'admin can still hard delete', s == 200 and not any(o['id'] == 'ord-bill2' for o in stored(run)['orders']), (s, str(r4)[:120]))


# ---------------------------------------------------------------- E: blanket settle / close text
def section_e(b, run):
    s, r = act(run, 'fin1', 'ord-blk', 'settle-blanket-order', {})
    msg = str(r.get('error')) if isinstance(r, dict) else str(r)
    step('FB4140', 'settle refusal points to the close action and keeps the money rule', s >= 400 and 'close-blanket-order' in msg and 'customer general wallet' in msg and 'Accounts Receivable' in msg, (s, msg))
    step('FB4141', 'settle refusal says the call-offs are settled and keep their own status', 'settles all its call-offs' in msg and 'keeps its own status' in msg and 'closes the whole blanket contract and all its call-offs' not in msg, msg[:200])
    page = login(b, run, 'fin1')
    nav(page, 'fa-hand-holding-dollar')
    side_tab(page, 'finance', 'contracts')

    def dialog():
        page.locator('button[title^="Settle ="]').first.click()
        page.wait_for_timeout(1000)
        return flat(page.locator('[data-testid=settle-money-note]').locator('xpath=..').inner_text())

    def en():
        t = dialog()
        return 'settles all its call-offs' in t.lower() and 'keeps its own status' in t.lower(), t
    guard('FB4142', 'Settle window (English) says the same', en)

    def ar():
        p2 = login(b, run, 'fin1')
        nav(p2, 'fa-hand-holding-dollar')
        p2.locator('button[title="Switch to Arabic"]').first.click()
        p2.wait_for_timeout(1000)
        side_tab(p2, 'finance', 'contracts')
        p2.wait_for_timeout(1500)
        p2.locator('button[title^="تسوية ="]').first.click()
        p2.wait_for_timeout(1000)
        t = flat(p2.locator('[data-testid=settle-money-note]').locator('xpath=..').inner_text())
        return 'ويسوّي كل طلبات السحب' in t and 'يحتفظ كل طلب سحب بحالته' in t, t
    guard('FB4143', 'Settle window (Arabic) says the same', ar)
    s, r = act(run, 'fin1', 'ord-blk', 'close-blanket-order', {})
    o = {x['id']: x for x in stored(run)['orders']}
    step('FB4144', 'the real close marks the blanket contract fulfilled and closed', s == 200 and o['ord-blk']['status'] == 'FULFILLED' and o['ord-blk'].get('contractClosed') is True, (s, o['ord-blk']['status']))
    step('FB4145', 'the call-off keeps its own status, as the text now says', o['ord-call']['status'] == 'WAITING_GOVE', o['ord-call']['status'])


# ---------------------------------------------------------------- F: supplier ledger quantity column
def ledger_rows(page):
    nav(page, 'fa-hand-holding-dollar')
    side_tab(page, 'finance', 'supplier_reporting')
    click_button(page, 'supplier accounts & ledgers|كشوف حسابات الموردين')
    page.locator('[data-testid=sup-statement-sup2]').locator('xpath=..').locator('button').first.click()
    table = page.locator('table', has=page.locator('th', has_text=re.compile('qty', re.I))).filter(has_text='PF1').last
    table.wait_for()
    page.wait_for_timeout(800)
    head = [flat(x).upper() for x in table.locator('thead th').all_inner_texts()]
    qi = [i for i, h in enumerate(head) if 'QTY' in h][0]
    ti = [i for i, h in enumerate(head) if 'TOTAL' in h][0]
    out = {}
    for i in range(table.locator('tbody tr').count()):
        cells = table.locator('tbody tr').nth(i).locator('td')
        po = re.search(r'PF\d', cells.nth(0).inner_text())
        if po:
            out[po.group(0)] = (flat(cells.nth(qi).inner_text()), flat(cells.nth(ti).inner_text()), cells.nth(qi))
    return table, qi, out


def section_f(b, run):
    page = login(b, run, 'fin1')
    table, qi, rows = ledger_rows(page)
    q = {k: v[0].replace('⚠', '').strip() for k, v in rows.items()}
    t = {k: v[1] for k, v in rows.items()}
    print('qty', q, 'total', t)
    step('FB4150', 'number quantity prints as before', q.get('PF1') == '12' and t.get('PF1') == '1,368', (q.get('PF1'), t.get('PF1')))
    step('FB4151', 'padded numeric text prints as the number the total uses', q.get('PF2') == '7' and t.get('PF2') == '798', (q.get('PF2'), t.get('PF2')))
    step('FB4152', 'text with a thousands separator prints 0, like its total', q.get('PF3') == '0' and t.get('PF3') == '0', (q.get('PF3'), t.get('PF3')))
    step('FB4153', 'word text prints 0, like its total', q.get('PF4') == '0' and t.get('PF4') == '0', (q.get('PF4'), t.get('PF4')))
    table.locator('thead th').nth(qi).click()
    page.wait_for_timeout(600)
    order_now = [re.search(r'PF\d', x).group(0) for x in table.locator('tbody tr').all_inner_texts() if re.search(r'PF\d', x)]
    step('FB4154', 'sorting by quantity orders by the shown numbers', order_now in (['PF3', 'PF4', 'PF2', 'PF1'], ['PF1', 'PF2', 'PF3', 'PF4'], ['PF4', 'PF3', 'PF2', 'PF1'], ['PF1', 'PF2', 'PF4', 'PF3']), order_now)
    qty = {c['id']: c['quantity'] for o in stored(run)['orders'] if o['id'] == 'ord-fifo' for c in o['items'][0]['components']}
    step('FB4155', 'stored quantities are not changed by looking', qty == {'f1': 12, 'f2': ' 007 ', 'f3': '1,000', 'f4': 'twelve'}, qty)


# ---------------------------------------------------------------- G: sign for unreadable stored figures
def notice(scope):
    n = scope.locator('[data-testid=unreadable-notice]')
    return flat(n.first.inner_text()) if n.count() else ''


def section_g(b, run):
    page = login(b, run, 'adm1')
    nav(page, 'fa-gauge-high')
    dash = notice(page)
    step('FB4160', 'dashboard names the unreadable line price and part cost', 'ORD-BAD' in dash and '1,000' in dash and 'abc' in dash and '2,500' not in dash, dash)
    modal = open_order(page, 'PO-BAD-1')
    od = notice(modal)
    step('FB4161', 'order details names only that order\'s unreadable figures', 'abc' in od and '1,000' in od and 'ORD-FIFO' not in od and '2,500' not in od, od)
    p2 = login(b, run, 'fin1')
    nav(p2, 'fa-hand-holding-dollar')
    fin = notice(p2)
    step('FB4162', 'finance names part quantities and the supplier payment amount', 'twelve' in fin and '2,500' in fin and 'Beta Metals' in fin, fin)

    def marks():
        _, _, rows = ledger_rows(p2)
        m = {k: v[2].locator('[data-testid=unreadable-mark]').count() for k, v in rows.items()}
        title = rows['PF4'][2].locator('[data-testid=unreadable-mark]').get_attribute('title') if m.get('PF4') else ''
        return m == {'PF1': 0, 'PF2': 0, 'PF3': 1, 'PF4': 1} and 'twelve' in title, (m, title)
    guard('FB4163', 'quantity cells that could not be read carry a mark with the stored text', marks)

    def arabic():
        p3 = login(b, run, 'fin1')
        nav(p3, 'fa-hand-holding-dollar')
        p3.locator('button[title="Switch to Arabic"]').first.click()
        p3.wait_for_timeout(1200)
        t = notice(p3)
        return 'لا يمكن قراءتها' in t and 'twelve' in t, t
    guard('FB4164', 'finance notice in Arabic', arabic)
    bad = [o for o in stored(run)['orders'] if o['id'] == 'ord-bad'][0]['items'][0]
    step('FB4165', 'stored values are not rewritten by looking', bad['pricePerUnit'] == '1,000' and bad['components'][0]['unitCost'] == 'abc', (bad['pricePerUnit'], bad['components'][0]['unitCost']))


def section_g_clean(b, run):
    page = login(b, run, 'adm1')
    nav(page, 'fa-gauge-high')
    seen = [notice(page)]
    modal = open_order(page, 'PO-EDGE-1')
    seen.append(notice(modal))
    p2 = login(b, run, 'adm1')
    nav(p2, 'fa-hand-holding-dollar')
    seen.append(notice(p2))
    _, _, rows = ledger_rows(p2)
    step('FB4166', 'no sign on clean data: numbers, numeric text, empty, null and missing figures are not flagged',
         seen == ['', '', ''] and rows and p2.locator('[data-testid=unreadable-mark]').count() == 0, (seen, len(rows)))


RUNS = {'A': [('main', section_a)], 'B': [('main', section_b)], 'C': [('main', section_c)], 'D': [('main', section_d)],
        'E': [('main', section_e)], 'F': [('main', section_f)], 'G': [('main', section_g), ('clean', section_g_clean)]}

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=CHROME)
    for letter in SECTIONS:
        for n, (variant, fn) in enumerate(RUNS[letter]):
            run = os.path.join(OUT, '%s%d' % (letter, n))
            subprocess.run([sys.executable, '-I', '-B', os.path.join(HERE, 'seed.py'), run, variant], check=True)
            _cookies.clear()
            try:
                with Server(TREE, run):
                    fn(browser, run)
            except Exception:
                traceback.print_exc()
                step('FB-%s%d' % (letter, n), 'section stopped on an error', False)
            for c in browser.contexts:
                c.close()
    browser.close()

print('SUMMARY %d of %d steps passed' % (sum(ok for _, ok in results), len(results)))
print('FAILED ' + (' '.join(s for s, ok in results if not ok) or 'none'))
