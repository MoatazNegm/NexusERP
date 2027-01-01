# FB5800 sheet (critical t99b: ERP-ORDER-HOLD-CHECKS): writes test-sheets/FB5800.md and FB5800.json. usage: python3 mksheet.py <test-sheets dir>
# The step titles are read from api.mjs (one source); the calls and the success symptoms are below.
import json, sys, os, re
HERE = os.path.dirname(os.path.abspath(__file__))
V = ('Version: v1.0001364 or later (critical fix ERP-ORDER-HOLD-CHECKS). Before, the checks read only the current status, IN_HOLD, so a hold opened a locked order for '
     'price changes and let a fulfilled order be rolled back. Now every check uses the status before the hold (statusBeforeHold); a refusal says so and changes '
     'nothing. Holding and releasing work as before. Private test copy only, made-up data (runner seed.mjs), Turso / Dropbox / mail off, no outside network, identity '
     'gate ON: every user signs in with POST /api/v1/login and sends only the session cookie. Stored values are read back from the copy\'s data file.')
DATA = ('made-up users adm1 admin, om1 order_management, sales1 sales, pln1 planning, proc1 procurement, fin1 finance, inv1 inventory, fac1 factory, gov1 Gov.EInvoice; '
        'orders with one line (2 x 100) each: olock, olockb, olock2, oroll, oadm, oadm2, oexp, omix WAITING_SUPPLIERS; odone FULFILLED; osent HUB_RELEASED; ohub IN_PRODUCT_HUB; '
        'olog, olog2, onewl LOGGED; oneg NEGATIVE_MARGIN; orev TECHNICAL_REVIEW; already IN_HOLD: oold and oold2 (no statusBeforeHold), ooldb (blank), ooldi (IN_HOLD), '
        'ospell ("waiting suppliers"), orejh (REJECTED); service orders ofmade MANUFACTURING and ofmadh held from MANUFACTURING (part RECEIVED), ofnew LOGGED (part NEW), '
        'ofwaith held from WAITING_SUPPLIERS (part PENDING_OFFER)')
H3 = '403; the text ends with "The order is on hold: its status before the hold counts."; every stored order is byte for byte as before.'
H4 = '400; the text says that the order is on hold; every stored order is byte for byte as before.'
PUT, ACT, HOLD = 'PUT /api/v1/orders/<id> ', 'POST /api/v1/orders/<id>/dispatch-action ', 'toggle-hold {hold: true, reason}'
D = {
 'FB5800': (ACT + HOLD + ', then ' + PUT + '{items with pricePerUnit 999}: on olock as sales1, on olockb as om1.', 'The hold is 200, IN_HOLD. The save is ' + H3 + ' An Arabic text is there too. Before: 200, price 999.'),
 'FB5801': (ACT + 'add-component, update-component, remove-component, alter-line-item-qty, set-production-type on olock as sales1.', 'Each ' + H3 + ' Before: 200.'),
 'FB5802': ('As sales1 on olock: PUT .../items/ilock {pricePerUnit: 999}, POST .../items, DELETE .../items/ilock.', 'Each ' + H3 + ' Before: 200 / 201.'),
 'FB5803': ('Hold olock again and save price 999; release it (toggle-hold {hold: false}) and save price 999, all as sales1.', 'The saves are 403, the first with the hold text. The release gives WAITING_SUPPLIERS; the price is still 100.'),
 'FB5804': ('Hold olock2 as fin1; ' + PUT + '{notes} as sales1; PUT .../items/ilock2 {description} as proc1.', '200 each; both stored; still IN_HOLD.'),
 'FB5805': (PUT + '{items with pricePerUnit 9} on ospell as sales1.', H3),
 'FB5810': (ACT + HOLD + ', then rollback-to-logged on odone as sales1.', 'The hold is 200; the rollback ' + H4 + ' Before: 200, LOGGED.'),
 'FB5811': (PUT + '{status: "LOGGED"} on odone as sales1 and as adm1.', 'Each ' + H4 + ' Before: 200.'), 'FB5812': ('Release odone as sales1.', '200; FULFILLED.'),
 'FB5813': ('Hold olog2 and send rollback-to-logged as sales1.', H4), 'FB5814': ('Hold oroll and send rollback-to-logged as sales1.', '200; no longer IN_HOLD, rolledBackToLogged is true, no statusBeforeHold.'),
 'FB5820': ('Hold olog as fin1; issue-invoice as fin1, attach-einvoice as gov1, register-manufacturing as fac1.', 'Each ' + H4 + ' Before: 200.'),
 'FB5821': ('As fin1 on osent: hold, issue-invoice, release.', '200 each; the invoice number is stored, the status stays IN_HOLD, then HUB_RELEASED. Before: INVOICED, hold lost.'),
 'FB5822': ('As fin1 on ohub: hold, issue-invoice, release.', '200; IN_HOLD after the invoice, INVOICED after the release.'), 'FB5823': ('Hold onewl and add a trading line as sales1.', '201; the part of the new line is NEW. Before: PENDING_OFFER.'),
 'FB5824': ('Hold orev as fin1; add-component as pln1.', '200; IN_HOLD; the line is no longer accepted. Before: it stayed accepted.'),
 'FB5830': ('As sales1 on olog and oneg: hold, save price 120, release.', '200 each; price 120; LOGGED and NEGATIVE_MARGIN after the release.'),
 'FB5831': ('As sales1 on oold and ooldb: read, save price 130, release.', '200 each; price 130; no longer IN_HOLD.'), 'FB5832': ('As sales1 on ooldi: read, save price 130, release.', '200 each.'),
 'FB5833': ('rollback-to-logged on oold2 as sales1.', '200; no longer IN_HOLD.'),
 'FB5840': (PUT + '{status: "in hold"} on oadm as adm1; price 999 as sales1; release as sales1.', 'IN_HOLD; the price save ' + H3 + ' The release gives WAITING_SUPPLIERS. Before: the price was stored and the release did not return to WAITING_SUPPLIERS.'),
 'FB5841': ('Hold oadm2 as sales1; ' + PUT + '{status: "IN_HOLD", notes} as adm1; release as sales1.', '200 each; WAITING_SUPPLIERS at the end.'),
 'FB5842': ('Hold oexp as sales1; as adm1 save IN_PRODUCT_HUB, then IN_HOLD; release as sales1.', '200 each; no statusBeforeHold after the first save; IN_PRODUCT_HUB at the end.'),
 'FB5843': ('On orejh: record-payment as fin1, reject-order as sales1, receive-component as inv1, rollback-to-logged and ' + PUT + '{status: "LOGGED"} as sales1; release as fin1.', 'Each ' + H4 + ' The release gives REJECTED.'),
 'FB5850': ('Hold omix as sales1; ' + PUT + '{items with pricePerUnit 999, recordRev: "old"} as sales1.', H3),
 'FB5851': ('Open olog as sales1; hold it as fin1; save price 150 with the recordRev of the opened copy, then with a fresh one.', 'First 409, nothing changed; then 200, price 150, still IN_HOLD.'),
 'FB5852': ('Hold odone as sales1; ' + PUT + '{status: "LOGGED", recordRev: "old"} as inv1 and as sales1; the same with a fresh recordRev as sales1.', '403, 409, 400 (the hold text); nothing changed.'),
 'FB5853': (ACT + 'upload-cost-sheet {itemId, costSheetFile} on ofmade as proc1.', '200; the sheet is filed; MANUFACTURING; the part stays RECEIVED.'),
 'FB5854': ('The same on ofmadh; release as fin1.', '400 (not possible in status IN_HOLD); nothing changed; the part stays RECEIVED; then MANUFACTURING.'),
 'FB5855': ('The same on ofnew and ofwaith.', 'ofnew: 200, the sheet is filed; the order stays LOGGED and the part NEW. ofwaith: 400, nothing changed (order IN_HOLD, part as before).'),
}
SEC = {'0': 'A', '1': 'B', '2': 'C', '3': 'D', '4': 'E', '5': 'F'}
T = re.findall(r"check\('(FB58\d\d)', '((?:[^'\\]|\\.)*)'", open(os.path.join(HERE, 'api.mjs'), encoding='utf-8').read())
assert [i for i, _ in T] == sorted(D), 'the steps of api.mjs and of this sheet differ'
S = [(i, 'section ' + SEC[i[4]], t.replace("\\'", "'"), D[i][0], D[i][1]) for i, t in T]
out = sys.argv[1]
wr = lambda n, s: open(os.path.join(out, n), 'w', encoding='utf-8', newline='\n').write(s)
wr('FB5800.json', json.dumps([{'step_number': str(n + 1), 'description': '[%s %s: %s] %s %s' % (i, sec, t, V + ' Seed: ' + DATA + '.' if n == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for n, (i, sec, t, d, sym) in enumerate(S)], ensure_ascii=False, indent=2))
md = ['# NexusERP-AI FB5800 Critical t99b: a hold does not open what the status before it keeps shut', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + DATA + '.',
      '- **Ids:** FB5800-FB5805, FB5810-FB5814, FB5820-FB5824, FB5830-FB5833, FB5840-FB5843, FB5850-FB5855 (%d steps, one grouped sheet, 6 sections); each section runs on its own fresh private server and is judged on its own.' % len(S),
      '- **Runner:** scripts/fb5800/run.sh <app tree> <out dir> [A..F|all] (summary only; full detail in <out dir>/full-<section>.log). Expect %d of %d.' % (len(S), len(S)), '']
for n, (i, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (n + 1, i, sec, t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
wr('FB5800.md', '\n'.join(md)); print(len(S), 'steps')
