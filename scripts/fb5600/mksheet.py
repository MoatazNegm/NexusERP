# FB5600 sheet (critical t98: ERP-ORDER-STALE-SAVE): writes test-sheets/FB5600.md and FB5600.json. usage: python3 mksheet.py <test-sheets dir>
# The step titles are read from api.mjs (one source); the calls and the success symptoms are below.
import json, sys, os, re
HERE = os.path.dirname(os.path.abspath(__file__))
V = ('Version: v1.0001362 or later (critical fix ERP-ORDER-STALE-SAVE). Before, a save made from an old copy of an order was accepted and silently reverted what '
     'another user had saved in between. Now every order reply carries recordRev (computed from the stored order, never stored); a save that sends the recordRev of '
     'an old copy is refused and changes nothing. Private test copy only, made-up data (runner seed.mjs), Turso / Dropbox / mail off, no outside network, identity '
     'gate ON: every user signs in with POST /api/v1/login and sends only the session cookie. Stored values are read back from the copy\'s data file. '
     'Since v1.0001366 a request without a body gets the clean 403, 404 or 400 of the route again (it was 500), and the order screen shows the refusal in English, then Arabic (section U: Chromium, '
     'identity gate off in its copy, a built dist/ needed).')
DATA = ('made-up users adm1 admin, sales1 sales, om1 order_management, fin1 finance, shp1 shipment; orders of Alpha Trading, status LOGGED, one line 10 x 100.00: oprice, '
        'oagain, ohead, owhole, orev, oadd, ochg, odel, odrop, oback, oplain, ohold, orace, okey, oboot; olocked WAITING_SUPPLIERS; oroot a closed blanket contract (customer reference REF-root) with its call-off ocall; oen and oar for the screens; oold1 and oold2 old records with few fields')
R = '409 with code STALE_COPY, an English and an Arabic text ("open the order again"); every stored order is byte for byte as before.'
O, P, L = 'GET /api/v1/orders/<id>', 'PUT /api/v1/orders/<id>', '/api/v1/orders/<id>/items'
TWO = 'Open the order as adm1 (B); as sales1 (A) save price 110; '
D = {
 'FB5600': ('Open oprice (' + O + ') as sales1 (A) and as adm1 (B). A saves (' + P + ', whole form with the recordRev of the copy) price 110; B saves the old copy with quantity 12.', 'A 200. B ' + R + ' Stored 10 x 110. Before: 200 and 12 x 100.'),
 'FB5601': ('B opens oprice again and saves quantity 12.', '200; stored 12 x 110.'),
 'FB5602': ('Open oagain as sales1, save quantity 11, then save quantity 13 with the recordRev of the first reply.', '200 each; stored quantity 13.'),
 'FB5603': ('Open ohead as om1; sales1 saves {notes}; om1 saves the old copy with quantity 12.', R + ' The note stays.'),
 'FB5604': ('Open owhole as adm1; sales1 saves price 110; adm1 sends the whole order object it had read.', R),
 'FB5605': ('GET /api/v1/orders as sales1, ' + O + ' for orev as adm1, then POST /api/v1/orders {..., recordRev: "made-up"} as sales1.', 'Every order has recordRev, the same in the list and alone; the create is 201 with its own recordRev; the data file holds no recordRev.'),
 'FB5610': (TWO + 'as adm1 POST ' + L + ' on oadd with the old recordRev, then with the one of a fresh copy.', 'First ' + R + ' Then 201, two lines.'),
 'FB5611': (TWO + 'as adm1 PUT ' + L + '/ichg {quantity: 12} with the old recordRev, then with a fresh one.', 'First ' + R + ' Then 200, stored 12 x 110.'),
 'FB5612': ('Add a second line to odel. ' + TWO + 'as adm1 DELETE ' + L + '/<second line> without a body, header x-record-rev old, then fresh.', 'First ' + R + ' Then 200, one line left.'),
 'FB5613': ('The same with recordRev in the body of the DELETE.', 'First ' + R + ' Then 200, one line left.'),
 'FB5614': ('sales1 and adm1 open odrop; sales1 saves it with one more line; adm1 saves the old copy with quantity 12.', R + ' The added line stays.'),
 'FB5615': ('Add a second line to oback; sales1 and adm1 open it; sales1 saves it without the second line; adm1 saves the old copy with both lines.', R + ' The removed line does not come back.'),
 'FB5620': ('GET /api/v1/orders and ' + O + ' for oold1 and oold2 as sales1.', 'recordRev in the replies; the stored orders are byte for byte as before.'),
 'FB5621': ('As om1 open oold1 and oold2 and save quantity 7; as adm1 save the copy from before with quantity 8.', '200 and quantity 7 stored; then ' + R),
 'FB5622': (P + ' on oplain as sales1 with {notes} only, with recordRev null and with recordRev ""; then PUT ' + L + '/iplain {quantity: 9}.', '200 each; the notes are stored; the data file holds no recordRev.'),
 'FB5623': ('As adm1 open every order and save {notes, recordRev of that copy}.', '200 each.'),
 'FB5630': ('As sales1 on olocked with recordRev "old": save {items: []}, add a line, change the line, delete the line.', '403 each (the order lock); nothing changed.'),
 'FB5631': ('As shp1 on oplain with recordRev "old": save {items: []}, add a line.', '403 each (the role check).'),
 'FB5632': ('Open ohold as adm1; as fin1 POST /api/v1/orders/<id>/dispatch-action toggle-hold {hold: true}; adm1 saves the copy from before.', 'The hold is 200 and its reply carries the current recordRev; then ' + R),
 'FB5633': ('Open orace as adm1; send five saves of that copy at the same time (quantity 21 to 25).', 'One 200, four 409; the stored quantity is the one of the accepted save.'),
 'FB5634': ('GET /api/v1/customers as adm1.', '200; no recordRev.'),
 'FB5640': ('Make an API key for adm1 (live allowed, never printed); with it open okey; sales1 saves price 110; with the key save the old copy, then a fresh one.', 'First ' + R + ' Then 200.'),
 'FB5641': ('Make an API key for adm1 without live access (its calls go to the personal sandbox); create a customer and an order there, open it, save price 6, save the old copy with quantity 2, then a fresh copy.', 'The old copy is 409 and the sandbox order stays 1 x 6; the fresh copy 200; the live orders are byte for byte as before.'),
 'FB5642': ('Open oboot as adm1; sales1 saves price 110. Then the server is stopped and started again on the same data.', '200; both replies carry recordRev.'),
 'FB5643': ('Open oboot as adm1.', 'The same recordRev as in the reply of the save before the restart.'),
 'FB5644': ('As adm1 save the copy opened before the change, quantity 12.', R),
 'FB5645': ('As sales1 save the current copy from before the restart, quantity 12.', '200; stored 12 x 110.'),
 'FB5650': ('As adm1, no request body: ' + P + ' and PUT /api/v1/customers/<id> with an id that does not exist.', '404 each, not found; nothing stored. Before: 500 for the order.'),
 'FB5651': ('As adm1, no request body: POST ' + L + ' on an order that does not exist, then on ocall.', '404, then 400 (call-off of a closed blanket contract); nothing stored. Before: 404, then 500.'),
 'FB5652': ('As adm1, no request body: PUT ' + L + '/<line> on an order that does not exist, on a line of oplain that does not exist, and on ocall.', '404, 404, 400 (call-off of a closed blanket contract); nothing stored. Before: 404, 500, 500.'),
 'FB5653': ('No request body: as sales1 add and change a line of olocked, as shp1 add a line to ocall.', '403 each (the order lock, the role); nothing stored.'),
 'FB5654': ('As adm1, first without a body and without a Content-Type header, then with the plain text body hello (Content-Type text/plain): POST /api/v1/orders, ' + P + ' on oplain, PUT /api/v1/customers/<id> of the first customer.', '400 each, a JSON reply with an English and an Arabic text (the new order: the customer name is required; the others: no JSON body); the data file is as before. Before: 500 with an HTML page that shows server paths.'),
 'FB5655': ('Sent both ways of FB5654: POST ' + L + ' on oplain and PUT ' + L + '/iplain.', '400 each, no JSON body, in English and Arabic; the data file is as before. Before: 500 as in FB5654.'),
 'FB5660': ('Saved language English. As adm1 open Order Management, Logged, Resume Record of oen; sales1 saves {notes} by ' + P + '; adm1 types 47 in Payment SLA (Days) and saves.', 'The answer is 409. The message shows the English text, then the Arabic one. The form keeps the typed 47; the stored order keeps the note of sales1 and does not get the 47.'),
 'FB5661': ('The same with saved language Arabic, on oar.', 'As FB5660. Before: the Arabic text only.'),
}
SEC = {'0': 'A', '1': 'B', '2': 'C', '3': 'D', '4': 'E', '5': 'F', '6': 'U'}
T = re.findall(r"check\('(FB56\d\d)', '((?:[^'\\]|\\.)*)'", open(os.path.join(HERE, 'api.mjs'), encoding='utf-8').read())
LG = {'FB5660': 'en', 'FB5661': 'ar'}
T += [(i, 'saved language %s: an old copy saved on the order screen is refused in English, then Arabic; the form stays as typed' % LG[i]) for i in sorted(LG)]
assert [i for i, _ in T] == sorted(D), 'the steps of api.mjs and of this sheet differ'
S = [(i, 'section ' + SEC[i[4]], t.replace("\\'", "'"), D[i][0], D[i][1]) for i, t in T]
out = sys.argv[1]
wr = lambda n, s: open(os.path.join(out, n), 'w', encoding='utf-8', newline='\n').write(s)
wr('FB5600.json', json.dumps([{'step_number': str(n + 1), 'description': '[%s %s: %s] %s %s' % (i, sec, t, V + ' Seed: ' + DATA + '.' if n == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for n, (i, sec, t, d, sym) in enumerate(S)], ensure_ascii=False, indent=2))
md = ['# NexusERP-AI FB5600 Critical t98: a save made from an old copy of an order is refused', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + DATA + '.',
      '- **Ids:** FB5600-FB5605, FB5610-FB5615, FB5620-FB5623, FB5630-FB5634, FB5640-FB5645, FB5650-FB5655, FB5660-FB5661 (%d steps, one grouped sheet, 7 sections); each section runs on its own fresh private server and is judged on its own.' % len(S),
      '- **Runner:** scripts/fb5600/run.sh <app tree> <out dir> [A..F|U|all] (summary only; full detail in <out dir>/full-<section>.log). Expect %d of %d.' % (len(S), len(S)), '']
for n, (i, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (n + 1, i, sec, t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
wr('FB5600.md', '\n'.join(md)); print(len(S), 'steps')
