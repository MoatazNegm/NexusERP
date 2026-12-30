"""python3 -B live.py <work folder> <tree> [section] : FB12350-FB12354 (t204), started by run.sh. Uses the harness scripts/fb7800/h.py."""
import sys, json
sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[2] + '/scripts/fb7800')
from h import *
import h
W, TREE, ONLY = sys.argv[1], sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else '')
h.DEFSRC = TREE
OM = 'order_management'
ok = n = 0
def check(name, got, want):
    global ok, n
    n += 1
    if got == want: ok += 1
    else: print('FAIL %s: got %r want %r' % (name, got, want))
def od(i, price=110, **m): return O(i, 'WAITING_SUPPLIERS', ended(), [L(i, [P(i, 'AWARDED', quantity=2, unitCost=100, awardId='a_' + i, **SUP)], price=price)], **m)
def good(i, **m): return od(i, price=500, **m)
def k(i, **m): return dict({'id': i, 'customerName': 'Acme Test', 'title': 't'}, **m)
def db(): return json.load(open(W + '/db.json'))
def contracts(): return [c['id'] for c in db().get('contracts') or []]
def con(i): return call('POST', '/api/v1/contracts', OM, k(i))
def delete(i): return call('DELETE', '/api/v1/contracts/' + i.replace(' ', '%20'), OM)
def po(o): return act(o, 'procurement', 'issue-po-batch', {'components': ['c_' + o], 'poNumber': 'PO-X-' + o})[0]
def two(b): return bool(isinstance(b, dict) and b.get('error') and any('\u0600' <= c <= '\u06ff' for c in b.get('errorAr') or ''))
def new(num, **m): return call('POST', '/api/v1/orders', OM, dict({'internalOrderNumber': num, 'customerName': 'Acme Test', 'customerReferenceNumber': 'R-' + num, 'orderDate': '2026-12-01', 'items': [L(num, [], price=500)]}, **m))
def names(b, *who): return two(b) and all(w in b['error'] and w in b['errorAr'] for w in who)

def A():  # FB12350 a contract an order names is not deleted
    for i in ['K-1', 'K-2', 'K-3', 'K-4', 'K-5', 'K-6', 'K-7']: check('A0 contract ' + i, con(i)[0], 201)
    def refused(name, i, who):
        s, b = delete(i); check(name, (s, two(b), b.get('linkedOrders') if isinstance(b, dict) else b, i in contracts()), (400, True, who, True))
    refused('A1 named in contractId', 'K-1', ['INT-A1'])
    refused('A2 named only in blanketContractId', 'K-2', ['INT-A2'])
    refused('A3 blanks around the reference, both fields', 'K-3', ['INT-A3', 'INT-A3b'])
    refused('A4 a rejected order names it', 'K-4', ['INT-A4'])
    refused('A5 both fields of one order: listed once', 'K-5', ['INT-A5'])
    check('A6 only another letter case names it', (delete('K-6')[0], 'K-6' in contracts()), (200, False))
    check('A7 nobody names it', (delete('K-7')[0], 'K-7' in contracts()), (200, False))
    check('A8 unknown id', (delete('nope')[0], two(delete('nope')[1])), (404, True))
    check('A9 the reference is cleared, then it can go', (put('A2', OM, {'blanketContractId': ''})[0], delete('K-2')[0], 'K-2' in contracts()), (200, 200, False))
SA = lambda: [good('A1', contractId='K-1'), good('A2', blanketContractId='K-2'), good('A3', contractId=' K-3 '), good('A3b', blanketContractId='K-3 '),
              dict(good('A4', blanketContractId='K-4'), status='REJECTED'), good('A5', contractId='K-5', blanketContractId='K-5'), good('A6', contractId='k-6')]

def B():  # FB12351 ordinary writes go on
    check('B1 new contract nobody names, edit, new id', (con('K-20')[0], call('PUT', '/api/v1/contracts/K-20', OM, {'title': 'u'})[0], call('PUT', '/api/v1/contracts/K-20', OM, {'id': 'K-21'})[0]), (201, 200, 200))
    check('B2 contract a good margin order names', (con('K-22')[0], po('B2')), (201, 200))
    check('B3 new order, new blanket order', (new('N-50')[0], new('BL-50', blanketOrder=True)[0]), (201, 201))
    check('B4 order edit', put('B4', OM, {'notes': 'x'})[0], 200)
    check('B5 rollback, plain and as a blanket nobody names', (act('B4', 'management', 'rollback-to-logged', {'reason': 't', 'isBlanket': False})[0], act('B5', 'management', 'rollback-to-logged', {'reason': 't', 'isBlanket': True})[0]), (200, 200))
    check('B6 held order without a reference stays held', (con('K-23')[0], po('B6')), (201, 400))
SB = lambda: [good('B2', contractId='K-22'), good('B4'), good('B5'), od('B6')]

skipped = []
def live(sec):  # sections C to E judge the hold of an order whose reference names nothing: they need the rule of t193
    if po('PR') == 400: return True
    skipped.append(sec); return False

def C():  # FB12352 a new or renamed contract
    if not live('C'): return
    s, b = con('K-1'); check('C1 create the named contract (contractId; two orders)', (s, names(b, 'INT-C1', 'INT-C1b'), 'K-1' in contracts(), po('C1'), po('C1b')), (400, True, False, 400, 400))
    s, b = con('K-2'); check('C2 the same, blanketContractId', (s, names(b, 'INT-C2'), 'K-2' in contracts(), po('C2')), (400, True, False, 400))
    s, b = con(' K-3 '); check('C3 id with blanks', (s, names(b, 'INT-C3'), po('C3')), (400, True, 400))
    check('C4 an unnamed contract renamed to the named id', (con('K-77')[0], call('PUT', '/api/v1/contracts/K-77', OM, {'id': 'K-4'})[0], 'K-77' in contracts(), po('C4')), (201, 400, True, 400))
    check('C5 released first: the contract and the purchase go on', (act('C5', 'management', 'release-margin', {'reason': 't'})[0], con('K-5')[0], po('C5')), (200, 201, 200))
    check('C6 reference changed first', (put('C6', OM, {'contractId': ''})[0], con('K-6')[0], po('C6')), (200, 201, 400))
SC = lambda: [od('PR', contractId='nothing'), od('C1', contractId='K-1'), od('C1b', contractId='K-1'), od('C2', blanketContractId='K-2'), od('C3', contractId='K-3'), od('C4', contractId='K-4'), od('C5', contractId='K-5'), od('C6', contractId='K-6')]

def D():  # FB12353 an order that becomes the blanket order the held order names
    if not live('D'): return
    s, b = new('BL-1', blanketOrder=True); check('D1 new blanket order', (s, names(b, 'INT-D1'), len([o for o in orders() if o['internalOrderNumber'] == 'BL-1']), po('D1')), (400, True, 0, 400))
    s, b = put('G2', OM, {'blanketOrder': True}); check('D2 order edited into a blanket', (s, names(b, 'INT-D2'), bool(get('G2').get('blanketOrder')), po('D2')), (400, True, False, 400))
    check('D3 plain edit of that order', put('G2', OM, {'notes': 'x'})[0], 200)
SD = lambda: [od('PR', contractId='nothing'), od('D1', contractId='BL-1'), od('D2', contractId='INT-G2'), good('G2')]

def E_():  # FB12354 rollback to Logged as a blanket
    if not live('E'): return
    s, b = act('G1', 'sales', 'rollback-to-logged', {'reason': 't', 'isBlanket': True}); check('E1 rollback as the named blanket', (s, names(b, 'INT-E1'), get('G1')['status'], po('E1')), (400, True, 'WAITING_SUPPLIERS', 400))
    check('E2 the same order rolled back plainly', (act('G1', 'sales', 'rollback-to-logged', {'reason': 't', 'isBlanket': False})[0], po('E1')), (200, 400))
    check('E3 rollback as a blanket nobody names', act('G3', 'sales', 'rollback-to-logged', {'reason': 't', 'isBlanket': True})[0], 200)
    s, b = act('G4', 'management', 'rollback-to-logged', {'reason': 't', 'isBlanket': True}); check('E4 a rejected blanket order opened again', (s, names(b, 'INT-E4'), get('G4')['status'], po('E4')), (400, True, 'REJECTED', 400))
SE = lambda: [od('PR', contractId='nothing'), od('E1', contractId='INT-G1'), good('G1'), good('G3'), od('E4', blanketContractId='INT-G4'), dict(good('G4', blanketOrder=True), status='REJECTED')]

for name, seed, run in [('A', SA, A), ('B', SB, B), ('C', SC, C), ('D', SD, D), ('E', SE, E_)]:
    if ONLY and ONLY != name: continue
    sys.argv = ['', W]
    try: start(seed()); run()
    finally: stop()
if skipped: print('sections %s not run: this tree has no t193 yet (any reference text frees an order at once)' % ', '.join(skipped))
print('%d of %d cases passed' % (ok, n)); sys.exit(0 if ok == n else 1)
