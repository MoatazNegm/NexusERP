"""FB12300-FB12304 (t210 g1): a PO is not cancelled when money that names no PO may have paid it. Made-up data, run by run.sh."""
import h
import re
from h import *
ONLY=sys.argv[2] if len(sys.argv)>2 else ''
PAY=[]; OS=[]; n=[0,0]
def ok(name,cond,got=''):
    n[1]+=1; n[0]+=bool(cond)
    if not cond: print('FAIL',name,str(got)[:200])
def pay(i,m=114,sup='s1',**x):
    al={'componentId':'c_'+i,'amount':m,'itemDescription':'w','orderId':i,'orderNumber':'INT-'+i}; al.update(x)
    PAY.append({'id':'sp_%s_%d'%(i,len(PAY)),'supplierId':sup,'supplierName':'Sup One','amount':float(m),'date':'2026-12-03','allocations':[{k:v for k,v in al.items() if v is not None}],'unallocatedAdvance':0})
def add(i,a={},b={},third=None,money=True,kind='MANUFACTURING',**more):
    ps=[]
    for k,m in enumerate([a,b]+([third] if third is not None else [])):
        m=dict(m); ps.append(P(i,m.pop('st','ORDERED'),**dict(dict(poNumber='PO-%d-%s'%(k+1,i),sendPoId='s%d%s'%(k+1,i),**SUP),**m)))
    OS.append(O(i,'WAITING_SUPPLIERS',ended(),[L(i+'abc'[k],[p],kind=kind) for k,p in enumerate(ps)],**more))
    if money: pay(i)
one=lambda i,x='b',**m: act(i,'procurement','cancel-component-po',dict({'itemId':'i_'+i+x,'compId':'c_'+i,'reason':'t'},**m))
bat=lambda i,k='2',**m: act(i,'procurement','cancel-po-batch',dict({'sendPoId':'s'+k+i,'reason':'t'},**m))
amd=lambda i,x='b',**m: act(i,'procurement','amend-po-extension',dict({'itemId':'i_'+i+x,'compId':'c_'+i,'reason':'t'},**m))
rev=lambda i,x: act(i,'procurement','revert-po',{'itemId':'i_'+i+x,'componentId':'c_'+i,'reason':'t'})
po=lambda i,k: parts(i)[k].get('poNumber')
wallet=lambda i:[(p['allocations'],p['unallocatedAdvance']) for p in json.load(open(h.W+'/db.json'))['supplierPayments'] if p['id'].startswith('sp_%s_'%i)]
def refused(name,i,do,names=('PO-1-','PO-2-'),money='114.00'):
    b4=(get(i)['items'],len(get(i)['logs']),wallet(i),ap()); r=do(); b=r[1] if isinstance(r[1],dict) else {}
    ok(name+': 400',r[0]==400,r); ok(name+': nothing changed',b4==(get(i)['items'],len(get(i)['logs']),wallet(i),ap()))
    en,ar=b.get('error') or '',b.get('errorAr') or ''
    ok(name+': both languages name the order, the money, the POs and the way out',all(w in t for t in (en,ar) for w in ['INT-'+i,money,'c_'+i,'revert-po']+[x+i for x in names]) and re.search('[\u0600-\u06ff]',ar),en)
def goes(name,i,do,k=1):
    a=ap(); r=do(); ok(name+': accepted',r[0]==200,r); ok(name+': its PO is gone, the first stays',po(i,k)!='PO-%d-%s'%(k+1,i) and po(i,0),parts(i)); ok(name+': 114 less owed',round(a-ap(),2)==114,(a,ap()))

# section A
for x in ['A1','A2','A3','A4','A5']: add(x)
def A():
    refused('one part','A1',lambda:one('A1')); refused('batch','A2',lambda:bat('A2')); refused('one part, extension','A3',lambda:one('A3',isExtension=True))
    refused('batch, extension','A4',lambda:bat('A4',isExtension=True)); refused('amend','A5',lambda:amd('A5'))
# section B
add('B1',third={}); add('B2',{},dict(sendPoId='s1B2')); add('B3',dict(st='RUNNING_CONTRACT'),dict(st='RUNNING_CONTRACT'),kind='OUTSOURCING')
add('B4',money=False); pay('B4',orderId=None,orderNumber=None); add('B5',money=False); pay('B5',100); pay('B5',14,poNumber='PO-1-B5'); add('B6',dict(poNumber=None)); add('B7',money=False); pay('B7','114')
def B():
    refused('three parts, third','B1',lambda:one('B1','c'),('PO-1-','PO-2-','PO-3-')); refused('one batch with two PO numbers, extension','B2',lambda:bat('B2','1',isExtension=True))
    refused('outsourcing','B3',lambda:one('B3')); refused('money names no order','B4',lambda:one('B4')); refused('100 unnamed, 14 named','B5',lambda:one('B5'),money='100.00')
    refused('first part without a PO number','B6',lambda:one('B6'),('PO-2-',)); refused('amount stored as text','B7',lambda:one('B7'))
# section C
add('C1',money=False); pay('C1',poNumber='PO-1-C1'); add('C2',money=False); add('C3',b=dict(poNumber='PO-1-C3')); add('C4',b=dict(id='d_C4')); add('C5',b=dict(supplierId='s2',supplierName='Two')); add('C6',b=dict(receivedQty=1)); add('C7'); add('C8')
def C():
    goes('money names the first PO','C1',lambda:one('C1')); goes('no money','C2',lambda:bat('C2'))
    a=ap(); r=one('C3'); ok('both parts on one PO: accepted',r[0]==200,r); ok('both on one PO: 114 less owed',round(a-ap(),2)==114)
    goes('other part id','C4',lambda:act('C4','procurement','cancel-component-po',{'itemId':'i_C4b','compId':'d_C4','reason':'t'}))
    r=one('C5'); ok('other supplier: accepted',r[0]==200 and po('C5',1)!='PO-2-C5',r)
    r=amd('C6'); ok('one unit received, amend: accepted, the unit stays on its PO',r[0]==200 and po('C6',1)=='PO-2-C6' and parts('C6')[1]['quantity']==1,r)
    r=one('C7','a'); ok('the part that shows the money: refused as paid, as before',r[0]==400 and 'Cannot cancel PO directly' in str(r[1]),r)
    r=act('C8','management','reject-order',{'reason':'t'}); ok('cancel the whole order: accepted',r[0]==200 and get('C8')['status']=='REJECTED',r)
# section D
for x in ['D1','D2']: add(x)
add('D3',b=dict(poNumber=None,sendPoId=None)); add('D4',dict(poNumber=None,sendPoId=None),dict(poNumber=None,sendPoId=None))
def Dd():
    refused('paid for the first','D1',lambda:one('D1')); w=wallet('D1'); a=ap(); r=rev('D1','b'); ok('revert the unpaid part: accepted',r[0]==200,r); ok('the money stays where it is, 114 less owed',wallet('D1')==w and round(a-ap(),2)==114,wallet('D1'))
    r=one('D1'); ok('then its cancel goes on',r[0]==200,r)
    refused('paid for the second','D2',lambda:one('D2')); a=ap(); r=rev('D2','a'); ok('revert the part that holds the money: accepted',r[0]==200,r); ok('the money is in the supplier wallet',wallet('D2')==[([],114)],wallet('D2'))
    pid=[p['id'] for p in PAY if p['id'].startswith('sp_D2_')][0]; r=call('POST','/api/v1/supplierPayments/%s/allocate'%pid,'finance',{'poNumber':'PO-2-D2'})
    ok('allocated to the second PO, which it names',r[0]==200 and wallet('D2')[0][1]==0 and [x.get('poNumber') for x in wallet('D2')[0][0]]==['PO-2-D2'],r)
    r=one('D2'); ok('the paid PO is refused as paid',r[0]==400 and 'Cannot cancel PO directly' in str(r[1]),r)
    refused('second part has no PO number','D3',lambda:one('D3'),('PO-1-',)); r=rev('D3','a'); ok('revert the first: the money is in the wallet',r[0]==200 and wallet('D3')==[([],114)],r); r=one('D3'); ok('then the second is cancelled',r[0]==200,r)
    refused('no part has a PO number','D4',lambda:one('D4'),()); r=act('D4','inventory','receive-component',{'itemId':'i_D4b','compId':'c_D4','qty':2,'quantity':2,'receivedQty':2}); ok('its delivery can be recorded',r[0]==200 and parts('D4')[1].get('receivedQty')==2,r)
# section E: old and odd data
add('E1',dict(supplierId=None,supplierName=' sup ONE '),dict(supplierId=None,supplierName='Sup One')); add('E2',money=False); pay('E2',0.01); add('E3',money=False); pay('E3',orderId='E1',orderNumber='INT-E1')
add('E4'); OS[-1]['items'][0]['components'].append(None); add('E5',b=dict(st='AWARDED',poNumber=None))
def Ee():
    refused('supplier known by name only','E1',lambda:one('E1')); goes('a rest of 0.01','E2',lambda:one('E2')); goes('money that names another order','E3',lambda:one('E3'))
    r=one('E4'); ok('empty entries in the lists: refused, no crash',r[0]==400 and 'PO-1-E4' in str(r[1]),r)
    r=one('E5','a'); ok('second part has no PO yet: the paid first part is refused as before',r[0]==400 and 'Cannot cancel PO directly' in str(r[1]),r)
try:
    h.start(OS,payments=PAY)
    for k,f in [('A',A),('B',B),('C',C),('D',Dd),('E',Ee)]:
        if not ONLY or k in ONLY: f()
finally: h.stop()
print('%d of %d cases passed'%tuple(n))
sys.exit(n[0]!=n[1])
