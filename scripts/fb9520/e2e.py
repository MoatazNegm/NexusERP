"""FB9520 real-app check: a flagged margin hold stays until a management release (made-up data)."""
import os,sys
sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','fb9100'))
from h import *
R={}
def ok(n,c):
    R[n]=R.get(n,True) and bool(c)
    if not c: print('FAIL step',n,flush=True)
def held(i,**m): return O(i,'WAITING_SUPPLIERS',ended(),[L(i,[P(i,'AWARDED',**SUP)],price=52)],**m)
start([held('a'),held('b'),held('c'),held('d'),held('e'),held('m',customerName='Merge Co')],customers=[('cu2','Low Cust'),('cuM','Merge Co')])
def po(i): return act(i,'procurement','issue-po-batch',{'components':['c_'+i],'poNumber':'P-'+i,'supplierId':'s1'})[0]
def cust(i,role,body): return call('PUT','/api/v1/customers/'+i,role,body)[0]
def blocked(i): return po(i)==400 and parts(i)[0]['status']=='AWARDED' and get(i).get('marginHoldOpen') is True
call('GET','/api/v1/orders','admin')
# 1: the customer's own minimum lowered
ok('1',cust('cu1','sales',{'minimumMarginPct':-99})==200); ok('1',blocked('a')); cust('cu1','admin',{'minimumMarginPct':15})
# 2: the order saved under a low-minimum customer, then back
cust('cu2','sales',{'minimumMarginPct':-99}); put('b','sales',{'customerName':'Low Cust'}); ok('2',blocked('b'))
put('b','sales',{'customerName':'Acme Test'}); ok('2',blocked('b'))
# 3: figures recover: still held; sales cannot release; management releases and buys
put('c','admin',{'items':[dict(get('c')['items'][0],pricePerUnit=1000)]}); ok('3',blocked('c'))
ok('3',act('c','sales','release-margin',{'reason':'x'})[0]!=200)
ok('3',act('c','management','release-margin',{'reason':'agreed'})[0]==200); ok('3',po('c')==200)
# 4: a flagged order cannot be saved as an exempt kind, nor its customer renamed to the stock customer
ok('4',put('d','admin',{'contractId':'k'})[0]==400 and not get('d').get('contractId'))
ok('4',cust('cu1','sales',{'name':'Internal Stock'})==400); ok('4',blocked('d'))
# 5: merge into a low-minimum customer is refused and nothing moves
s,b=call('POST','/api/v1/customers/merge','finance',{'primaryId':'cu2','secondaryIds':['cuM']})
ok('5',s==400 and get('m')['customerName']=='Merge Co'); ok('5',blocked('m'))
# 6: release at low figures stays released after a new read
ok('6',act('e','management','release-margin',{'reason':'agreed'})[0]==200)
call('GET','/api/v1/orders','admin'); ok('6',not get('e').get('marginHoldOpen') and po('e')==200)
stop()
print('%d of %d steps passed'%(sum(R.values()),len(R)))
