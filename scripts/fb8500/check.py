"""t140 sheet FB8500-FB8508: revert-po on a part with no PO number cannot wipe out money owed to a supplier. Made-up data only.
Run: bash scripts/fb8500/run.sh <tree>"""
import sys,json,copy
from h import *
def AP(): return round(float(call('GET','/api/v1/ap','admin')[1].get('total',0)),2)
def B(i,status='ORDERED',**m):   # a bought part, 2 x 100 + 14% = 228
    d=dict(quantity=2,unitCost=100,**SUP); d.update(m); return P(i,status,**d)
def order(i,parts,status='WAITING_SUPPLIERS',kind='MANUFACTURING'): return O(i,status,ended(),[L(i,parts,kind=kind)])
def two(i,kind='MANUFACTURING',**m): return order(i,[B(i,**m),B(i+'x',poNumber='PO-'+i+'x')],kind=kind)
res=[]
def check(i,what,got,want):
    res.append(got==want); print(i,'PASS' if got==want else 'FAIL',what,'got',got,'want',want)
def part(o): return parts(o)[0]
def rv(o,role='admin',c=None): return act(o,role,'revert-po',{'itemId':'i_'+o,'componentId':c or 'c_'+o,'reason':'made-up'})
def refused(o,way,role='admin'):
    before,a=get(o)['items'],AP(); s,b=rv(o,role)
    b=b if isinstance(b,dict) else {}; t=b.get('error',''); ar=b.get('errorAr','')
    return (s,t.startswith('Refused:'),'revert-po' in t,any('\u0600'<=x<='\u06ff' for x in ar),
            ('cancel-component-po' in t, 'cancel-component-po' in ar), 'amend-po-extension' in t+ar, get(o)['items']==before, AP()==a)
def want(way): return (400,True,True,True,(way,way),False,True,True)
orders=[two('N1'),two('N2',poNumber='   '),two('N3',sendPoId='XN3'),two('D1'),two('D2',status='RECEIVED',receivedQty=2),two('PD'),
    two('OS',kind='OUTSOURCING',status='RUNNING_CONTRACT'),
    order('CO',[B('CO','RUNNING_CONTRACT',supplierId=None,supplierName='',contractNumber='CT-1')],kind='OUTSOURCING'),
    two('OK',poNumber='PO-OK'),two('RO'),two('W1'),two('W2',kind='OUTSOURCING',status='WAITING_CONTRACT_START')]
pay=[{'id':'sp1','supplierId':'s1','supplierName':'Sup One','amount':70,'date':'2026-12-02','method':'CASH',
      'allocations':[{'orderId':'PD','componentId':'c_PD','amount':70}]}]
start(orders,sys.argv[2],payments=pay)
try:
    for o in ('N1','N2','N3'): check('FB8500','ordered, supplier, no PO number (%s): refused, names the way out, nothing changed'%o,refused(o,True),want(True))
    check('FB8501','money paid, no PO number: refused, no way out named',refused('PD',False),want(False))
    for o in ('D1',):
        check('FB8502','nothing paid or delivered (ORDERED): way out named',refused(o,True),want(True))
    check('FB8502','units delivered (RECEIVED), no PO number: refused, no way out named',refused('D2',False),want(False))
    check('FB8503','outsourcing contract part with a supplier, no PO number: refused',refused('OS',True),want(True))
    before=AP(); s,b=rv('CO')
    check('FB8504','outsourcing part with no supplier (a cost, not owed): goes on as before, AP unchanged',(s,part('CO')['status'],AP()==before),(200,'AWARDED',True))
    a=AP(); s,b=rv('OK')
    check('FB8505','numbered part still reverts to award',(s,part('OK')['status'],round(a-AP(),2)),(200,'AWARDED',228.0))
    before,a=get('RO')['items'],AP(); s,b=rv('RO','finance')
    check('FB8506','role without procurement rights refused by the gate',(s,get('RO')['items']==before,AP()==a),(403,True,True))
    check('FB8507','procurement role gets the money refusal',refused('RO',True,'procurement'),want(True))
    for o in ('W1','W2'):
        a=AP(); s,b=act(o,'admin','cancel-component-po',{'itemId':'i_'+o,'compId':'c_'+o,'reason':'made-up'})
        check('FB8508','the named way out works (%s): Cancel PO accepted, only that part leaves the AP'%o,(s,round(a-AP(),2)),(200,228.0))
finally:
    stop()
print('t140: %d of %d passed'%(sum(res),len(res)))
sys.exit(0 if res and all(res) else 1)
