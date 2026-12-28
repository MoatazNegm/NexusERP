# FB5500 sheet (critical t99: ERP-ORDER-STATUS-ROLES): writes test-sheets/FB5500.md and FB5500.json. usage: python3 mksheet.py <test-sheets dir>
# The step titles are read from api.mjs (one source); the calls and the success symptoms are below.
import json, sys, os, re
HERE = os.path.dirname(os.path.abspath(__file__))
V = ('Version: v1.0001363 or later (critical fix ERP-ORDER-STATUS-ROLES). Before, a plain order save or a create stored any valid status for every role, '
     'and several order actions had no role or status check. Now a plain save changes the status only for admin and management (the rollback to LOGGED keeps its '
     'own checks), an order starts in LOGGED, and the named actions check the role and the current status; a refusal changes nothing. An open technical review stays in TECHNICAL_REVIEW until it is finished. Private test copy only, '
     'made-up data (runner seed.mjs), Turso / Dropbox / mail off, no outside network, identity gate ON: every user signs in with POST /api/v1/login and sends '
     'only the session cookie. Stored values are read back from the copy\'s data file.')
DATA = ('made-up users adm1 admin, mgr1 management, om1 order_management, sales1 sales, pln1 planning, proc1 procurement, src1 sourcing, fin1 finance, inv1 inventory, '
        'wh1 warehouse, log1 logistics, shp1 shipment, fac1 factory, gov1 Gov.EInvoice, crm1 crm, grpf crm + group finance, grpm crm + group management, nor1 no role; '
        'orders with one line each: olog LOGGED; owait, onote, ohold, oown, ogrp, oodd, oback WAITING_SUPPLIERS; odone FULFILLED; omade MANUFACTURING_COMPLETED; '
        'ofac WAITING_FACTORY; osvch (service) IN_HOLD; osvcd (service) FULFILLED; orej REJECTED; olow NEGATIVE_MARGIN; sections I and J: LOGGED orders with one or two lines not yet accepted (or1-or16, oz1, oz2, oz4, oy1-oy4), a stock order ostk, '
        'and orders seeded in their status (oa1, oa3, oa6, od2-od6, on0-on3, oe0-oe3, oo0-oo3)')
R3 = '403 with an English and an Arabic text; every stored order is byte for byte as before.'
R4 = '400 with an English and an Arabic text; every stored order is byte for byte as before.'
R2 = '200; technicalReviewFinishedAt is stored and the order log has one new line "Technical study finalized and pushed to Procurement".'
BLK = 'Lines accepted, unitCost 900 on the part to buy (NEGATIVE_MARGIN), release-margin as mgr1: '
BUY = 'Then award-tender-batch and issue-po-batch as proc1, receive-component as inv1.'
PUT, ACT = 'PUT /api/v1/orders/<id> ', 'POST /api/v1/orders/<id>/dispatch-action '
D = {
 'FB5500': (PUT + '{status: "FULFILLED"} on olog as sales1.', R3 + ' The text names LOGGED and FULFILLED. Before: 200 and FULFILLED stored.'),
 'FB5501': (PUT + '{status: "fulfilled"} on olog as om1.', R3), 'FB5502': (PUT + '{status: "technical review"} on owait as sales1.', R3 + ' Before: 200.'),
 'FB5503': (PUT + '{status: "INVOICED"} on owait as pln1, proc1, src1, fin1, inv1, wh1, log1, shp1, fac1, gov1, crm1.', 'Each ' + R3),
 'FB5504': ('The same save as nor1.', '403 with the no-role text; nothing changed.'), 'FB5505': ('The same save as grpm.', R3),
 'FB5506': (PUT + '{status: "Cancelled"}, then {status: "REJECTED"} on owait as sales1.', '400 each, as before the fix; nothing changed.'),
 'FB5510': (PUT + '{status: "IN_PRODUCT_HUB"} on owait as adm1.', '200; IN_PRODUCT_HUB stored.'), 'FB5511': ('The same on oodd as mgr1.', '200; IN_PRODUCT_HUB stored.'),
 'FB5512': (PUT + '{notes} and then {notes, status: "waiting suppliers"} on onote as sales1.', '200 each; the note is stored, the status stays WAITING_SUPPLIERS.'),
 'FB5513': (PUT + '{status: "LOGGED"} on oback as sales1.', '200; LOGGED.'), 'FB5514': (PUT + '{status: "LOGGED"} on onote as inv1.', '403 (the rollback role check); nothing changed.'),
 'FB5520': ('POST /api/v1/orders as sales1 without a status and as om1 with LOGGED.', '201 each; status LOGGED.'),
 'FB5521': ('POST /api/v1/orders {..., status: "FULFILLED"} as pln1, proc1, src1, fin1.', 'Each 403 with an English and an Arabic text; no order added.'),
 'FB5522': ('POST /api/v1/orders with IN_HOLD and with REJECTED as sales1 and om1.', 'Each 403 with an English and an Arabic text; no order added.'),
 'FB5523': ('POST /api/v1/orders {..., status: "WAITING_SUPPLIERS"} as adm1 and mgr1.', '201 each.'),
 'FB5524': ('POST /api/v1/orders {..., statusBeforeHold: "FULFILLED", marginReleasedSig: "x"} as sales1.', '201; neither field is stored.'),
 'FB5530': (ACT + 'toggle-hold {hold: true, reason}, then {hold: false} on ohold as fin1, sales1, om1.', '200 each; IN_HOLD, then WAITING_SUPPLIERS.'),
 'FB5531': (ACT + 'toggle-hold {hold: true} on ohold as proc1, pln1, inv1, shp1, crm1.', 'Each ' + R3),
 'FB5532': ('Hold oown as fin1; ' + PUT + '{statusBeforeHold: "FULFILLED"} as sales1; release as fin1.', 'The save is 200 and stores no other value; the release gives WAITING_SUPPLIERS. Before: FULFILLED.'),
 'FB5533': (PUT + '{marginReleasedSig: "x", notes} on olow as sales1.', '200; still NEGATIVE_MARGIN, the field is not stored.'),
 'FB5534': ('Hold and release ogrp as grpf.', '200 each; IN_HOLD, then WAITING_SUPPLIERS.'), 'FB5535': (ACT + 'toggle-hold {hold: true} on orej as fin1 and adm1.', 'Each ' + R4),
 'FB5540': (ACT + 'add-component, update-component, remove-component, alter-line-item-qty, set-production-type on onote as crm1, shp1, inv1.', 'Each ' + R3),
 'FB5541': (ACT + 'update-component {updates: {notes}} on onote as proc1 and pln1.', '200 each; the status stays WAITING_SUPPLIERS.'),
 'FB5542': (ACT + 'receive-hub on omade as crm1 and sales1, then as inv1.', '403 twice, nothing changed; then 200, IN_PRODUCT_HUB.'),
 'FB5543': (ACT + 'confirm-delivery on owait as sales1 and fin1.', 'Each ' + R3),
 'FB5544': (ACT + 'attach-einvoice {einvoiceFile} on owait as fin1 and sales1, then as gov1.', '403 twice, nothing changed; then 200.'),
 'FB5545': (ACT + 'upload-cost-sheet and allocate-stock-component on onote as sales1.', 'Each ' + R3),
 'FB5546': ('confirm-delivery with no lines on owait as wh1; as adm1 set roleMappings.shipment to [shipment, warehouse]; the same call as wh1.', '403 first; after the change 400 "Items array" (the role check passed); nothing changed.'),
 'FB5550': (ACT + 'finalize-study on odone as pln1 and adm1.', 'Each ' + R4 + ' Before: 200, the order went back to an earlier status.'),
 'FB5551': (ACT + 'start-production on owait and finish-production on ofac as fac1.', 'Each ' + R4), 'FB5552': (ACT + 'receive-hub on owait and odone as inv1.', 'Each ' + R4),
 'FB5553': ('Hold ohold as fin1; ' + ACT + 'confirm-delivery as shp1.', R4),
 'FB5554': (ACT + 'upload-cost-sheet {itemId, costSheetFile} on osvch and osvcd as proc1.', 'osvch: 400 (not possible in status IN_HOLD, t104), nothing changed. osvcd: 200; the sheet is filed, the status stays FULFILLED.'),
 'FB5555': (ACT + 'start-production, then finish-production on ofac as fac1.', '200 each; MANUFACTURING, then MANUFACTURING_COMPLETED.'),
 'FB5560': ('POST /api/v1/orders with one trading line (2 x 100, 14%) as sales1.', '201; LOGGED.'), 'FB5561': (ACT + 'toggle-acceptance {itemId}, then finalize-study as pln1.', 'TECHNICAL_REVIEW, then WAITING_SUPPLIERS.'),
 'FB5562': (ACT + 'send-rfp-batch, award-tender-batch (Sup Y), issue-po-batch (PO-FB5500) as proc1.', '200 each; WAITING_SUPPLIERS.'),
 'FB5563': (ACT + 'receive-component {qty: 2} as inv1.', '200; IN_PRODUCT_HUB.'), 'FB5564': (ACT + 'issue-invoice, approve-dispatch-receipt {qty: 2} as fin1.', '200 each; INVOICED after the invoice.'),
 'FB5565': (ACT + 'release-delivery and ship-items as inv1, confirm-delivery as shp1 (2 units each).', 'HUB_RELEASED after the release, DELIVERED at the end.'),
 'FB5566': (ACT + 'record-payment {amount: 228} as fin1.', '200; WAITING_GOVE.'), 'FB5567': (ACT + 'attach-einvoice as gov1.', '200; FULFILLED.'),
 'FB5570': ('As adm1 make an API key for sales1 (never printed); with it ' + PUT + '{status: "FULFILLED"} on olog.', R3),
 'FB5571': ('Hold ohold as fin1; ' + PUT + '{status: "FULFILLED"} as sales1. Then the server is stopped and started again on the same data.', 'IN_HOLD; then ' + R3),
 'FB5572': ('Read ohold and olog.', 'IN_HOLD and LOGGED.'), 'FB5573': ('Release ohold as fin1; ' + PUT + '{status: "FULFILLED"} as sales1.', 'WAITING_SUPPLIERS; then ' + R3),
 'FB5580': ('As pln1: ' + ACT + 'upload-cost-sheet, toggle-acceptance on or1 and or2 (one outsourcing line, LOGGED); then finalize-study on or1 as pln1, on or2 as adm1.', 'TECHNICAL_REVIEW before the finish. ' + R2 + ' RUNNING_OUTSOURCING_CONTRACT.'),
 'FB5581': ('The same on or3 (accepted before the sheet), or4 (blanket), or5 (two lines), or6 (blanket, two lines, one sheet).', 'TECHNICAL_REVIEW before the finish. ' + R2),
 'FB5582': ('Sheet and acceptance on or7, hold as fin1, finalize-study as pln1 and adm1; release as fin1, finalize-study as pln1.', 'On hold each ' + R4 + ' The release gives TECHNICAL_REVIEW. After the release: ' + R2),
 'FB5583': ('or9 (outsourcing line, factory line from stock): sheet, both accepted, update-component {noRfpNeeded: false}; or10 (outsourcing) and or11 (trading): accepted, unitCost 500 (NEGATIVE_MARGIN), release-margin as mgr1; finalize-study as pln1.', 'TECHNICAL_REVIEW after each release and before each finish. ' + R2 + ' or9: WAITING_FACTORY and the outsourcing part is PENDING_OFFER (t158; before: left NEW, never listed by Procurement); or10: RUNNING_OUTSOURCING_CONTRACT, part RUNNING_OUTSOURCING_CONTRACT; or11: WAITING_SUPPLIERS, part PENDING_OFFER.'),
 'FB5584': ('or12: a part taken from the stock order ostk, a dear part (900) added (NEGATIVE_MARGIN) and removed again; finalize-study.', R2),
 'FB5585': ('or13: accepted, finalize-study, unitCost 500, a part added while blocked, unitCost 10; finalize-study again.', R2 + ' The added part goes from NEW to PENDING_OFFER.'),
 'FB5586': ('or14: finished, finalize-study again, a new sheet, finalize-study again; or8: finished, held, released, finalize-study again; as pln1 and adm1.', 'TECHNICAL_REVIEW before each first finish. Every second finish ' + R4),
 'FB5587': ('or15: finished, rollback-to-logged, order saved; or16: finished, saved with {status: "LOGGED"}; each reviewed again, finalize-study.', 'TECHNICAL_REVIEW before every finish. ' + R2),
 'FB5588': ('finalize-study on oa1 (log line only), oa6 (technicalReviewFinishedAt only) as pln1 and adm1, and oa3 (neither) as pln1.', 'oa1 and oa6 each ' + R4 + ' oa3 ' + R2),
 'FB5589': ('finalize-study on od2 INVOICED, od3 IN_HOLD, od4 MANUFACTURING, od5 IN_PRODUCT_HUB, od6 DELIVERED as pln1 and adm1 (review open, no part to buy).', 'Each ' + R4),
 'FB5590': (BLK + 'oz1 (a line from stock, a line to buy) is back in TECHNICAL_REVIEW; finalize-study as pln1, then again as pln1 and adm1.', R2 + ' WAITING_SUPPLIERS, the part is PENDING_OFFER; then ' + R4),
 'FB5591': (BLK + 'The same on oz2, unitCost 10 again before the finish. ' + BUY, 'TECHNICAL_REVIEW after the release. ' + R2 + ' WAITING_SUPPLIERS; after the receipt IN_PRODUCT_HUB.'), 'FB5592': (BLK + 'The same on oz4 (one line, one piece from stock, one to buy). ' + BUY, 'TECHNICAL_REVIEW after the release. ' + R2 + ' WAITING_SUPPLIERS; after the receipt IN_PRODUCT_HUB.'),
 'FB5593': (BLK + 'oy1 (a factory line, one part from stock, one to buy) is back in TECHNICAL_REVIEW; start-production as fac1; finalize-study as pln1. ' + BUY + ' Then start-production as fac1, finalize-study as pln1 and adm1.', 'The first start-production is 400, nothing changed. ' + R2 + ' WAITING_SUPPLIERS; after the receipt WAITING_FACTORY, then MANUFACTURING. The last finalize-study is 400.'),
 'FB5594': ('The same on oy2, with finish-production after start-production and before the last finalize-study.', 'The first start-production is 400. ' + R2 + ' WAITING_SUPPLIERS; after the receipt WAITING_FACTORY, then MANUFACTURING and MANUFACTURING_COMPLETED. The last finalize-study is 400.'),
 'FB5595': (BLK + 'oy3 is back in TECHNICAL_REVIEW; issue-invoice as fin1; finalize-study as pln1. ' + BUY + ' Then issue-invoice as fin1, finalize-study as pln1 and adm1.', 'The first issue-invoice is 400, nothing changed. ' + R2 + ' WAITING_SUPPLIERS; after the receipt IN_PRODUCT_HUB, then INVOICED. The last finalize-study is 400.'),
 'FB5596': ('The same on oy4, with void-invoice as fin1 after the invoice and before the last finalize-study.', 'The first issue-invoice is 400. ' + R2 + ' WAITING_SUPPLIERS; after the receipt IN_PRODUCT_HUB, then INVOICED and ISSUE_INVOICE. The last finalize-study is 400.'),
 'FB5597': ('finalize-study on on0 MANUFACTURING, on1 MANUFACTURING_COMPLETED, on2 INVOICED, on3 ISSUE_INVOICE as pln1 and adm1.', 'Each ' + R4), 'FB5598': ('The same on oe0 to oe3 (log line and field of the finish are there).', 'Each ' + R4),
 'FB5599': ('finalize-study as pln1 on oo0 to oo3 (MANUFACTURING, MANUFACTURING_COMPLETED, INVOICED, ISSUE_INVOICE; a factory line from stock and an outsourcing line with a NEW part that needs an offer), then again as pln1 and adm1.', 'Each: ' + R2 + ' WAITING_FACTORY, the part is PENDING_OFFER; then ' + R4),
}
SEC = {'0': 'A', '1': 'B', '2': 'C', '3': 'D', '4': 'E', '5': 'F', '6': 'G', '7': 'H', '8': 'I', '9': 'J'}
T = re.findall(r"check\('(FB55\d\d)', '((?:[^'\\]|\\.)*)'", open(os.path.join(HERE, 'api.mjs'), encoding='utf-8').read())
assert [i for i, _ in T] == sorted(D), 'the steps of api.mjs and of this sheet differ'
S = [(i, 'section ' + SEC[i[4]], t.replace("\\'", "'"), D[i][0], D[i][1]) for i, t in T]
out = sys.argv[1]
wr = lambda n, s: open(os.path.join(out, n), 'w', encoding='utf-8', newline='\n').write(s)
wr('FB5500.json', json.dumps([{'step_number': str(n + 1), 'description': '[%s %s: %s] %s %s' % (i, sec, t, V + ' Seed: ' + DATA + '.' if n == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for n, (i, sec, t, d, sym) in enumerate(S)], ensure_ascii=False, indent=2))
md = ['# NexusERP-AI FB5500 Critical t99: the server checks every order status change by role and by status', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + DATA + '.',
      '- **Ids:** FB5500-FB5506, FB5510-FB5514, FB5520-FB5524, FB5530-FB5535, FB5540-FB5546, FB5550-FB5555, FB5560-FB5567, FB5570-FB5573, FB5580-FB5589, FB5590-FB5599 (%d steps, one grouped sheet, 10 sections); each section runs on its own fresh private server and is judged on its own.' % len(S),
      '- **Runner:** scripts/fb5500/run.sh <app tree> <out dir> [A..J|all] (summary only; full detail in <out dir>/full-<section>.log). Expect %d of %d.' % (len(S), len(S)), '']
for n, (i, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (n + 1, i, sec, t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
wr('FB5500.md', '\n'.join(md)); print(len(S), 'steps')
