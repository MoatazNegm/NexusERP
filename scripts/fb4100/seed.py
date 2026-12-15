#!/usr/bin/env python3
"""fb4100 made-up data. usage: seed.py <run dir> [main|clean] ; writes db.json and pw (mode 600) there.
"clean" has no unreadable stored figure."""
import hashlib, json, os, secrets, sys

run = sys.argv[1]
CLEAN = len(sys.argv) > 2 and sys.argv[2] == 'clean'
os.makedirs(run, exist_ok=True)
PW = 'Fx-' + secrets.token_hex(6)
TS = '2026-06-01T09:00:00.000Z'

def user(uid, name, roles):
    return {'id': uid, 'username': uid, 'name': name, 'email': uid + '@example.invalid', 'roles': roles,
            'password': hashlib.sha256(PW.encode()).hexdigest(), 'liveAccess': True}

def line(lid, desc, qty, price, tax=14, comps=None, **kw):
    d = {'id': lid, 'orderNumber': lid.upper(), 'description': desc, 'quantity': qty, 'unit': 'pcs',
         'pricePerUnit': price, 'taxPercent': tax, 'logs': [], 'isAccepted': True, 'productionType': 'TRADING',
         'components': comps or []}
    d.update(kw)
    return d

def part(cid, desc, status, qty=1, cost=100, **kw):
    d = {'id': cid, 'componentNumber': 'CN-' + cid, 'description': desc, 'quantity': qty, 'unit': 'pcs',
         'unitCost': cost, 'taxPercent': 14, 'status': status, 'source': 'PROCUREMENT', 'statusUpdatedAt': TS}
    d.update(kw)
    return d

def bought(cid, desc, status, po, sup='sup1', supname='Alpha Parts', **kw):
    return part(cid, desc, status, supplierId=sup, supplierName=supname, poNumber=po, sendPoId='sp' + cid,
                awardId='aw' + cid, **kw)

def order(oid, ref, cust, status, items, **kw):
    d = {'id': oid, 'internalOrderNumber': oid.upper(), 'customerReferenceNumber': ref, 'customerName': cust,
         'orderDate': '2026-06-01', 'dataEntryTimestamp': TS, 'status': status, 'items': items, 'logs': [],
         'payments': [], 'paymentSlaDays': 30, 'currency': 'L.E.', 'appliesWithholdingTax': False,
         'technicalReviewFinishedAt': TS}
    d.update(kw)
    return d

recancel = {'lastAction': 'CANCELLED', 'cancellationReason': 'first supplier late', 'cancelledPoNumber': 'PO-OLD-1'}
orders = [
    # PDF: lowered lines
    order('ord-pdf', 'PO-PDF-1', 'Cust One', 'WAITING_SUPPLIERS', [
        line('ln1', 'Lowered pump', 10, 250, alteredQty=6),
        line('ln2', 'Plain valve', 3, 1234.5),
        line('ln3', 'Lowered cable', 100, 7.25, alteredQty=40),
    ]),
    # history: cancel label
    order('ord-hist', 'PO-HIST-1', 'Cust One', 'WAITING_SUPPLIERS', [
        line('lnh', 'History line', 1, 5000, comps=[
            bought('h1', 'Reawarded received cabinet', 'RESERVED', 'PN4', **recancel),
            bought('h2', 'Reordered sensor', 'ORDERED', 'PN5', **recancel),
            part('h3', 'Still cancelled relay', 'PENDING_OFFER', **recancel),
            part('h4', 'Old record cancelled fuse', 'PENDING_OFFER', cancellationReason='dropped by supplier'),
            part('h5', 'Retendered motor', 'RFP_SENT', rfpId='rfp5', **recancel),
            part('h6', 'Awarded again switch', 'AWARDED', awardId='aw6', supplierId='sup1', supplierName='Alpha Parts', **recancel),
            part('h7', 'Cancelled with order gasket', 'CANCELLED', **recancel),
            bought('h8', 'Never cancelled bolt', 'RESERVED', 'PN8'),
        ]),
    ]),
    order('ord-live', 'PO-LIVE-1', 'Cust One', 'WAITING_SUPPLIERS', [
        line('lnl', 'Live line', 1, 5000, comps=[part('h9', 'Cancel then reaward live filter', 'PENDING_OFFER', **recancel)]),
    ]),
    # finance billing cards
    order('ord-bill', 'PO-BILL-2026-000123', 'A customer with a rather long trading name', 'INVOICED',
          [line('lnb', 'Billed part', 2, 700)], invoiceNumber='INV-1'),
    order('ord-bill2', 'PO-B2', 'Cust Two', 'DELIVERED', [line('lnb2', 'Billed part 2', 1, 900)], invoiceNumber='INV-2'),
    # blanket with a call-off waiting for the Gov. e-invoice
    order('ord-blk', 'BL-1', 'Cust Gov', 'WAITING_SUPPLIERS', [line('lnk', 'Blanket item', 100, 10)],
          blanketOrder=True, contractId='con1'),
    order('ord-call', 'BL-1-C1', 'Cust Gov', 'WAITING_GOVE', [line('lnc', 'Blanket item', 20, 10)],
          blanketOrderId='ord-blk', parentBlanketOrderId='ord-blk'),
]

customers = [{'id': 'c%d' % i, 'name': n, 'paymentSlaDays': 30, 'walletBalances': {}, 'walletBalance': 0, 'logs': []}
             for i, n in enumerate(['Cust One', 'Cust Two', 'Cust Gov', 'A customer with a rather long trading name'])]
suppliers = [{'id': 'sup1', 'name': 'Alpha Parts', 'items': [], 'logs': []},
             {'id': 'sup2', 'name': 'Beta Metals', 'items': [], 'logs': []}]

# supplier ledger quantities stored as text
orders.append(order('ord-fifo', 'PO-FIFO-1', 'Cust Two', 'WAITING_SUPPLIERS', [
    line('lnf', 'Ledger line', 1, 100000, comps=[
        bought('f1', 'Qty number', 'ORDERED', 'PF1', sup='sup2', supname='Beta Metals', qty=12),
        bought('f2', 'Qty padded text', 'ORDERED', 'PF2', sup='sup2', supname='Beta Metals', qty=' 007 '),
        bought('f3', 'Qty thousands text', 'ORDERED', 'PF3', sup='sup2', supname='Beta Metals', qty='1,000'),
        bought('f4', 'Qty word text', 'ORDERED', 'PF4', sup='sup2', supname='Beta Metals', qty='twelve'),
    ])]))

payments = []
if CLEAN:
    f = [o for o in orders if o['id'] == 'ord-fifo'][0]['items'][0]
    f['components'] = f['components'][:2]
    f['components'][1]['quantity'] = '7'
    # none of these is an unreadable figure: missing, null, empty text, numeric text
    orders.append(order('ord-edge', 'PO-EDGE-1', 'Cust Two', 'WAITING_SUPPLIERS', [
        line('lne', 'Edge line', '3', '100', tax=None, comps=[part('e1', 'Edge part', 'PENDING_OFFER', qty='', cost=None)])]))
else:
    orders.append(order('ord-bad', 'PO-BAD-1', 'Cust Two', 'WAITING_SUPPLIERS', [
        line('lnx', 'Bad price line', 2, '1,000', comps=[part('x1', 'Bad cost part', 'PENDING_OFFER', cost='abc')])]))
    payments = [{'id': 'pay-bad', 'supplierId': 'sup2', 'supplierName': 'Beta Metals', 'amount': '2,500',
                 'date': '2026-06-02', 'memo': 'PAY-BAD', 'allocations': []}]

mail = {'smtpServer': '', 'smtpPort': 0, 'username': '', 'password': '', 'senderName': '', 'senderEmail': '', 'useSsl': False}
db = {'settings': [{'emailConfig': mail, 'useTurso': False}], 'modules': [], 'userGroups': [],
      'users': [user('adm1', 'Admin One', ['admin']), user('fin1', 'Finance One', ['finance']),
                user('mgt1', 'Manager One', ['management']), user('prc1', 'Buyer One', ['procurement']),
                user('om1', 'Orders One', ['order_management'])],
      'orders': orders, 'customers': customers, 'inventory': [], 'suppliers': suppliers,
      'notifications': [],
      'contracts': [{'id': 'con1', 'customerName': 'Cust Gov', 'description': 'Framework', 'targetLineItems': 'Blanket item', 'createdAt': TS}], 'supplierPayments': payments, 'apiKeys': []}
json.dump(db, open(os.path.join(run, 'db.json'), 'w'), indent=1)
p = os.path.join(run, 'pw')
fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
os.write(fd, PW.encode())
os.close(fd)
