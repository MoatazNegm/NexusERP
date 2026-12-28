#!/usr/bin/env python3
"""Writes test-sheets/FB4100.json and FB4100.md (grouped sheet, one section per fix). usage: mksheet.py <repo root>"""
import json, os, sys

AREA = 'ERP non-critical screen and text batch N1'
COMMON = ('Data: scripts/fb4100/seed.py on a private copy (Turso off, mail off, no outside network), users adm1 (admin), '
          'fin1 (finance), mgt1 (management), om1 (order management). Each section starts from fresh data.')

S = []


def sec(letter, title, steps):
    S.append((letter, title, steps))


sec('A', 'Order details PDF prints the lowered quantity and the line price (ERP-PDF-ALTQTY)', [
    ('FB4100', 'As adm1 open the order PO-PDF-1 from the dashboard list and press Export Order PDF. Read line "Lowered pump" (quantity 10 lowered to 6, price 250).', 'The PDF line reads qty 6 price 250.'),
    ('FB4101', 'Same PDF, line "Lowered cable" (100 lowered to 40, price 7.25).', 'qty 40 price 7.25.'),
    ('FB4102', 'Same PDF, line "Plain valve" (not lowered, price 1234.5).', 'qty 3 price 1,234.5.'),
    ('FB4103', 'Compare every PDF line with the line in the order window.', 'Same quantity and price on each of the three lines.'),
    ('FB4104', 'Same PDF, header and History.', 'Order, PO reference, Customer, Status, Line items and History are present as before.'),
    ('FB4105', 'As mgt1 export the same order.', 'The same three line texts as for adm1.'),
])
sec('B', 'Purchase history tags CANCELLED only while the part still waits (ERP-HIST-CANCEL-LABEL)', [
    ('FB4110', 'As adm1 open Procurement > History. Part CN-h1 (cancelled once, now re-awarded and received, status RESERVED).', 'Tag is the present status (reserved), not CANCELLED.'),
    ('FB4111', 'Part CN-h2 (cancelled once, ordered again).', 'Not tagged CANCELLED.'),
    ('FB4112', 'Part CN-h3 (PO cancelled, still PENDING_OFFER).', 'Tagged CANCELLED.'),
    ('FB4113', 'Part CN-h4 (older record: cancellation reason only, PENDING_OFFER).', 'Tagged CANCELLED.'),
    ('FB4114', 'Parts CN-h5 (re-tendered, RFP_SENT) and CN-h6 (re-awarded, AWARDED) after a cancel.', 'Each shows its present status, not CANCELLED.'),
    ('FB4115', 'Parts CN-h7 (cancelled with its order, status CANCELLED) and CN-h8 (never cancelled, RESERVED).', 'h7 CANCELLED, h8 reserved.'),
    ('FB4116', 'By API as adm1 on order ORD-LIVE: award-tender-batch for part h9 (PENDING_OFFER after a cancel), then issue-po-batch PO-NEW-9; reload History.', 'h9 is ORDERED and tagged with the PO status, not CANCELLED.'),
])
sec('C', 'Finance billing list does not scroll the page sideways on a phone (ERP-FIN-BILL-375-SCROLL)', [
    ('FB4120', 'As fin1 at 375 px width open Finance Operations > Orders.', 'Page width equals the screen width (no sideways page scroll). The order table itself still scrolls inside its box.'),
    ('FB4121', 'Press Expand All.', 'Still no sideways page scroll.'),
    ('FB4122', 'Choose the Fulfilled filter.', 'Still no sideways page scroll.'),
    ('FB4123', 'Back to Active; read the summary header.', 'Title, Active and Fulfilled buttons and the order count are all shown.'),
    ('FB4124', 'Switch Finance to Arabic at 375 px.', 'No sideways page scroll.'),
    ('FB4125', 'At 1366 px width.', 'The header is on one line as before; no page scroll.'),
])
sec('D', 'Hard delete refusal names the admin only (ERP-HARDDEL-MSG)', [
    ('FB4130', 'As fin1 send hard-delete-order for ORD-BILL2.', '403 "Refused: only an admin can hard delete an order."'),
    ('FB4131', 'Read errorAr of the same answer.', 'Arabic text naming the admin only (no management).'),
    ('FB4132', 'As om1 send the same.', '403 "Refused: only an admin can hard delete an order."'),
    ('FB4133', 'As mgt1 send the same.', '403 "Refused: only an admin can hard delete an order." (unchanged).'),
    ('FB4134', 'Read the stored orders.', 'ORD-BILL2 is still there.'),
    ('FB4135', 'As adm1 send the same.', '200 and the order is gone.'),
])
sec('E', 'Blanket close wording matches what the close does (ERP-BLANKET-CLOSE-MSG)', [
    ('FB4140', 'As fin1 send settle-blanket-order for ORD-BLK.', 'Refused; the text names close-blanket-order, the customer general wallet and Accounts Receivable.'),
    ('FB4141', 'Read the same text.', 'It says the close settles all its call-offs and each call-off keeps its own status.'),
    ('FB4142', 'Finance Operations > Blanket Contracts > Settle (English).', 'The window note says the same.'),
    ('FB4143', 'The same window in Arabic.', 'The Arabic note says the call-offs are settled and keep their status.'),
    ('FB4144', 'As fin1 send close-blanket-order for ORD-BLK.', 'ORD-BLK is FULFILLED and contractClosed.'),
    ('FB4145', 'Read the call-off ORD-CALL.', 'It keeps its status WAITING_GOVE.'),
])
sec('F', 'Supplier ledger QTY prints the number the totals use (ERP-FIFO-QTYTEXT)', [
    ('FB4150', 'As fin1 open Suppliers AP & Reporting > Supplier Accounts & Ledgers > Beta Metals Statement; row PF1 (quantity 12).', 'QTY 12, total 1,368.'),
    ('FB4151', 'Row PF2 (stored text " 007 ").', 'QTY 7, total 798.'),
    ('FB4152', 'Row PF3 (stored text "1,000").', 'QTY 0 (with the mark), total 0.'),
    ('FB4153', 'Row PF4 (stored text "twelve").', 'QTY 0 (with the mark), total 0.'),
    ('FB4154', 'Press the QTY column header.', 'Rows are ordered by the shown numbers.'),
    ('FB4155', 'Read the stored parts.', 'Quantities are stored as before (12, " 007 ", "1,000", "twelve").'),
])
sec('G', 'Unreadable stored figures have a sign on screen (ERP-UNREADABLE-MARK)', [
    ('FB4160', 'As adm1 read the dashboard (data holds price "1,000", unit cost "abc", part quantities "1,000" and "twelve", a supplier payment "2,500").', 'A notice lists the order line and part figures; no payment amount.'),
    ('FB4161', 'Open order PO-BAD-1.', 'The window notice lists only that order\'s two figures.'),
    ('FB4162', 'As fin1 open Finance Operations.', 'The notice lists the part quantities and the supplier payment amount.'),
    ('FB4163', 'In the Beta Metals ledger, look at the QTY cells.', 'PF3 and PF4 carry a mark whose hover text shows the stored value; PF1 and PF2 do not.'),
    ('FB4164', 'Switch Finance to Arabic.', 'The notice is in Arabic.'),
    ('FB4165', 'Read the stored line and part.', 'Price and unit cost are stored as before.'),
    ('FB4166', 'Clean data variant (seed.py <dir> clean: numeric text, empty, null and missing figures only): dashboard, order details, Finance, ledger.', 'No notice and no mark anywhere.'),
])

root = sys.argv[1]
steps, md = [], ['# NexusERP-AI FB4100 %s' % AREA, '',
                 '- **Common data:** ' + COMMON,
                 '- **Ids:** FB4100-FB4166, sections A-G, one section per fix, each runnable and judged on its own.',
                 '- **Runner:** `scripts/fb4100/run.sh <built app tree> <out dir> [ABCDEFG]` (summary only; screen steps in headless Chromium; copy in `/home/erp/runners-pending/fb4100`).', '']
n = 0
for letter, title, items in S:
    md += ['## Section %s: %s' % (letter, title), '']
    for sid, desc, ok in items:
        n += 1
        steps.append({'step_number': str(n), 'description': '[%s section %s: %s] %s %s' % (sid, letter, title, COMMON, desc),
                      'success_symptom': ok, 'points': 1, 'record': 'status'})
        md += ['### Step %d (%s)' % (n, sid), '', '**Description:** ' + desc, '', '**Success symptom:** ' + ok, '']
os.makedirs(os.path.join(root, 'test-sheets'), exist_ok=True)
json.dump(steps, open(os.path.join(root, 'test-sheets', 'FB4100.json'), 'w'), ensure_ascii=False, indent=1)
open(os.path.join(root, 'test-sheets', 'FB4100.md'), 'w').write('\n'.join(md))
print('steps', n)
