"""python3 -B live.py <work folder> <tree> [section] : FB12500-FB12504 (t193), started by run.sh. Uses the harness scripts/fb7800/h.py."""
import sys, json
sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[2] + '/scripts/fb7800')
from h import *
import h
W, TREE, ONLY = sys.argv[1], sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else '')
h.DEFSRC = TREE
OM = 'order_management'
ok = n = 0
CONTRACTS = [{'id': 'K-1', 'customerName': 'Acme Test', 'title': 't'}]
CUSTOMERS = [{'id': 'cu2', 'name': 'Beta Test', 'logs': []}, {'id': 'cu3', 'name': 'Gamma Test', 'logs': []}]
popen = subprocess.Popen
def seeded(*a, **m):  # the made-up contracts and customers go into the test copy right before the server starts
    d = json.load(open(W + '/db.json')); d['contracts'] = CONTRACTS; d['customers'] += CUSTOMERS
    with open(W + '/db.json', 'w') as f: f.write(json.dumps(d))
    return popen(*a, **m)
h.subprocess.Popen = seeded
def check(name, got, want):
    global ok, n
    n += 1
    if got == want: ok += 1
    else: print('FAIL %s: got %r want %r' % (name, got, want))
def od(i, price=110, status='WAITING_SUPPLIERS', **m): return O(i, status, ended(), [L(i, [P(i, 'AWARDED', quantity=2, unitCost=100, awardId='a_' + i, **SUP)], price=price)], **m)
def po(o): return act(o, 'procurement', 'issue-po-batch', {'components': ['c_' + o], 'poNumber': 'PO-X-' + o})[0]
def two(b): return bool(isinstance(b, dict) and b.get('error') and any('\u0600' <= c <= '\u06ff' for c in b.get('errorAr') or ''))
def state(i):  # as the server reads it: the hold mark itself is stored with the next write
    o = [o for o in call('GET', '/api/v1/orders', 'admin')[1] if o['id'] == i][0]
    return (o['status'], bool(o.get('marginHoldOpen')))
BL = lambda **m: dict(od('BL', price=500, blanketOrder=True), **m)

def A():  # FB12500 free text exempts nothing
    for i in ['A1', 'A2', 'A3']:
        check('%s purchase before any save' % i, po(i), 400)
        text = (get(i).get('contractId'), get(i).get('blanketContractId'))
        check('%s plain save: accepted, held, text kept' % i, (put(i, OM, {'notes': 'x'})[0], state(i), (get(i).get('contractId'), get(i).get('blanketContractId'))), (200, ('NEGATIVE_MARGIN', True), text))
        check('%s purchase after the save' % i, po(i), 400)
    check('A4 good margin with free text', (put('A4', OM, {'notes': 'x'})[0], state('A4'), po('A4')), (200, ('WAITING_SUPPLIERS', False), 200))
    check('A5 free text added to an order that is not held', (put('A5', OM, {'contractId': 'NO-SUCH'})[0], state('A5'), po('A5')), (200, ('WAITING_SUPPLIERS', False), 200))
    check('A6 the line price then falls under the minimum', (put('A6', 'admin', {'items': [dict(get('A6')['items'][0], pricePerUnit=105)]})[0], state('A6'), po('A6')), (200, ('NEGATIVE_MARGIN', True), 400))
SA = lambda: [od('A1', contractId='see email'), od('A2', blanketContractId='tbd'), od('A3', contractId='x', blanketContractId='y'), od('A4', price=500, contractId='see email'), od('A5', price=500), od('A6', price=500, contractId='see email')]

def B():  # FB12501 real references, blanket and stock orders as before
    for i in ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7']:
        check('%s exempt: saved, not held, bought' % i, (put(i, OM, {'notes': 'x'})[0], state(i), po(i)), (200, ('WAITING_SUPPLIERS', False), 200))
    check('B8 no reference: held', (put('B8', OM, {'notes': 'x'})[0], state('B8'), po('B8')), (200, ('NEGATIVE_MARGIN', True), 400))
    check('B9 blanket of another customer: held', po('B9'), 400)
    check('B10 cancelled blanket: held', po('B10'), 400)
SB = lambda: [BL(), od('B1', contractId='K-1'), od('B2', contractId=' K-1 '), od('B3', blanketContractId='K-1'), od('B4', blanketContractId='INT-BL'), od('B5', blanketContractId='PO-BL'), od('B6', contractId='BL'),
              od('B7', blanketOrder=True), od('B8'), od('B9', blanketContractId='INT-BL', customerName='Beta Test'), dict(od('RJ', price=500, blanketOrder=True), status='REJECTED'), od('B10', blanketContractId='INT-RJ')]

def C():  # FB12502 a held order: what a save may do with its references
    def no(name, i, body): s, b = put(i, OM, body); check(name, (s, two(b), po(i)), (400, True, 400))
    check('C1 text sent as stored, with blanks', (put('C1', OM, {'contractId': ' see email ', 'notes': 'x'})[0], po('C1')), (200, 400))
    no('C2 other text', 'C1', {'contractId': 'other'}); no('C3 a stored contract', 'C1', {'contractId': 'K-1'}); no('C4 blanket flag', 'C1', {'blanketOrder': True}); no('C5 text on an order without', 'C2', {'contractId': 'text'})
    no('C6 link to a stored blanket', 'C2', {'blanketContractId': 'INT-BL'})
    check('C7 text cleared', (put('C1', OM, {'contractId': ''})[0], get('C1').get('contractId'), po('C1')), (200, '', 400))
    check('C8 management releases, then the purchase', (act('C3', 'management', 'release-margin', {'reason': 't'})[0], state('C3'), po('C3')), (200, ('WAITING_SUPPLIERS', False), 200))
    check('C9 a release by another role', act('C2', 'procurement', 'release-margin', {'reason': 't'})[0] != 200, True)
SC = lambda: [BL(), od('C1', contractId='see email'), od('C2'), od('C3', contractId='see email')]

def D():  # FB12503 rollback to Logged without a choice, start-up repair, new minimum
    flag = lambda i: (act(i, 'management', 'rollback-to-logged', {'reason': 't'})[0], get(i).get('blanketOrder'))
    check('D1 free text makes no blanket', flag('D1'), (200, False)); check('D2 a stored contract does', flag('D2'), (200, True)); check('D3 a call-off stays one', flag('D3'), (200, False))
    check('D4 start-up repair: free text stays blocked', state('D4'), ('NEGATIVE_MARGIN', True)); check('D5 start-up repair: stored contract', state('D5')[0], 'TECHNICAL_REVIEW')
    s = json.load(open(W + '/db.json'))['settings'][0]
    check('D6 a higher minimum blocks free text, not a contract', (call('PUT', '/api/v1/settings/system_settings', 'admin', dict(s, minimumMarginPct=40))[0], state('D6'), state('D7')), (200, ('NEGATIVE_MARGIN', True), ('WAITING_SUPPLIERS', False)))
SD = lambda: [BL(), od('D1', price=500, contractId='see email'), od('D2', price=500, contractId='K-1'), od('D3', price=500, blanketContractId='INT-BL'), od('D4', status='NEGATIVE_MARGIN', contractId='see email'),
              od('D5', status='NEGATIVE_MARGIN', contractId='K-1'), od('D6', price=130, contractId='see email'), od('D7', price=130, contractId='K-1')]

def E_():  # FB12504 a customer merge or rename that would turn a held reference into a real one
    merge = lambda a, *b: call('POST', '/api/v1/customers/merge', 'admin', {'primaryId': a, 'secondaryIds': list(b)})
    s, b = merge('cu2', 'cu1'); check('E1 merge brings the named blanket order to the held order', (s, two(b), 'E1' in b.get('error', ''), get('BL')['customerName'], po('E1')), (400, True, True, 'Acme Test', 400))
    s, b = merge('cu1', 'cu2'); check('E2 the other way round', (s, two(b), get('E1')['customerName'], po('E1')), (400, True, 'Beta Test', 400))
    check('E3 released first, then merged', (act('E1', 'management', 'release-margin', {'reason': 't'})[0], merge('cu2', 'cu1')[0], get('BL')['customerName']), (200, 200, 'Beta Test'))
    check('E4 a held order with free text does not stop a merge or a rename', (merge('cu2', 'cu3')[0], call('PUT', '/api/v1/customers/cu2', 'admin', {'name': 'Beta New'})[0], get('E4')['customerName'], po('E4')), (200, 200, 'Beta New', 400))
    check('E5 the call-off is still one after the rename', (get('E5')['customerName'], po('E5')), ('Beta New', 200))
SE = lambda: [BL(), od('E1', blanketContractId='INT-BL', customerName='Beta Test'), od('E4', contractId='see email', customerName='Gamma Test'), od('E5', blanketContractId='INT-BL')]

for name, seed, run in [('A', SA, A), ('B', SB, B), ('C', SC, C), ('D', SD, D), ('E', SE, E_)]:
    if ONLY and ONLY != name: continue
    sys.argv = ['', W]
    try: start(seed()); run()
    finally: stop()
print('%d of %d cases passed' % (ok, n)); sys.exit(0 if ok == n else 1)
