"""FB12860-FB12864 (t210 g1): revert-po acts on the part whose PO number is given when parts of one line share an id. Made-up data, run by run.sh."""
import h
import re
from h import *
ONLY=sys.argv[2] if len(sys.argv)>2 else ''
PAY=[]; OS=[]; n=[0,0]
def ok(name,cond,got=''):
    n[1]+=1; n[0]+=bool(cond)
    if not cond: print('FAIL',name,str(got)[:220])
def add(i,ms,pays=(),lines=False,kind='MANUFACTURING'):
    ps=[P(i,m.get('st','ORDERED'),**dict(dict(poNumber='PO-%d-%s'%(k+1,i),sendPoId='s%d%s'%(k+1,i),**SUP),**{a:b for a,b in m.items() if a!='st'})) for k,m in enumerate(ms)]
    OS.append(O(i,'WAITING_SUPPLIERS',ended(),[L(i+'ab'[k],[p],kind=kind) for k,p in enumerate(ps)] if lines else [L(i+'a',ps,kind=kind)]))
    for k,m in pays:
        PAY.append({'id':'sp_%s_%d'%(i,len(PAY)),'supplierId':'s1','supplierName':'Sup One','amount':float(m),'date':'2026-12-03','unallocatedAdvance':0,
          'allocations':[{'componentId':'c_'+i,'amount':m,'itemDescription':'w','orderId':i,'orderNumber':'INT-'+i,'poNumber':'PO-%d-%s'%(k,i)}]})
NO=object()
def rev(i,po=NO,line='a',cid=None):
    pl={'itemId':'i_'+i+line,'componentId':cid or 'c_'+i,'reason':'t'}
    if po is not NO: pl['poNumber']=po
    return act(i,'procurement','revert-po',pl)
pos=lambda i:[c.get('poNumber') for c in parts(i)]
adv=lambda i:sum(p['unallocatedAdvance'] for p in json.load(open(h.W+'/db.json'))['supplierPayments'] if p['id'].startswith('sp_%s_'%i))
snap=lambda i:(get(i),adv(i),ap(),json.load(open(h.W+'/db.json'))['inventory'])
def refused(name,i,do,words=()):
    b=snap(i); r=do(); e=r[1] if isinstance(r[1],dict) else {}
    ok(name+': 400',r[0]==400,r); ok(name+': nothing changed',b==snap(i))
    ok(name+': both languages, PO numbers named',all(w in (e.get(k) or '') for k in ('error','errorAr') for w in words) and re.search('[\u0600-\u06ff]',e.get('errorAr') or ''),e)
def done(name,i,k,do,owed,back):
    a,w,p=ap(),adv(i),pos(i); r=do(); q=pos(i); ok(name+': 200',r[0]==200,r)
    ok(name+': only the part asked for lost its PO',q==[None if j==k else x for j,x in enumerate(p)] and parts(i)[k]['status']=='AWARDED',q)
    ok(name+': owed and wallet',round(a-ap(),2)==owed and round(adv(i)-w,2)==back,(a,ap(),w,adv(i)))
T2=[{},{}]
add('A1',T2,[(1,114)]); add('A2',T2,[(1,114)]); add('A3',T2,[(1,114)]); add('A4',T2,[(1,114)]); add('A5',T2,[(2,114)])
add('B1',[{},{},{}]); add('B2',[{},{'poNumber':'PO-1-B2'}],[(1,50)]); add('B3',[{},{'st':'AWARDED','poNumber':None,'sendPoId':None}]); add('B4',[{},{'poNumber':None,'sendPoId':None}])
add('C1',[{}],[(1,114)]); add('C2',[{}]); add('C3',[{}]); add('C4',T2,[(1,114)],lines=True); add('C5',T2); add('C6',[{},{'id':'d_C6'}])
add('D1',[{},{'st':'RECEIVED','receivedQty':2,'inventoryItemId':'inv1'}]); add('E1',[{'st':'RUNNING_CONTRACT'},{'st':'RUNNING_CONTRACT'}],[(1,114)],kind='OUTSOURCING')
# more shapes: a PO number stored as a number; no money; money that names no PO; a trading line with units at the hub; a free stock purchase of both in turn
add('A6',[{'poNumber':7001},{'poNumber':7002}],[]); add('A7',T2,[(1,114),(2,50)]); add('A8',T2); PAY.append({'id':'sp_A8_x','supplierId':'s1','supplierName':'Sup One','amount':114.0,'date':'2026-12-03','unallocatedAdvance':0,'allocations':[{'componentId':'c_A8','amount':114,'itemDescription':'w','orderId':'A8','orderNumber':'INT-A8'}]})
add('B5',[{},{'st':'AWARDED'}],[(1,114)]); add('B6',T2,[(1,114)])
RC=dict(st='RECEIVED',receivedQty=2,viaWarehouse=True)
add('D2',[dict(RC,inventoryItemId='invA',componentNumber='CA'),dict(RC,inventoryItemId='invB',componentNumber='CB')],[(1,114)],kind='TRADING'); OS[-1]['status']='IN_PRODUCT_HUB'; OS[-1]['items'][0].update(quantity=4,hubReceivedQty=4)
add('D3',[{'st':'RECEIVED','receivedQty':2,'inventoryItemId':'invA'},{}],[(1,114),(2,114)])
INV=[{'id':'inv1','sku':'W','description':'Stock widget','quantityInStock':10,'quantityReserved':0,'lastCost':50,'unit':'pcs'}]+[{'id':'inv'+x,'sku':'C'+x,'description':'Row '+x,'quantityInStock':2,'quantityReserved':2,'lastCost':50,'unit':'pcs'} for x in 'AB']
stock=lambda: sum(x['quantityInStock'] for x in json.load(open(h.W+'/db.json'))['inventory'])
# A: the part asked for loses its PO, the other one stays as it was
def Aa():
    done('second asked, first paid','A2',1,lambda:rev('A2','PO-2-A2'),114,0)
    a=ap(); w=adv('A3'); r=rev('A3','PO-1-A3'); ok('first asked, paid: money to the wallet, second stays',r[0]==200 and pos('A3')==[None,'PO-2-A3'] and round(adv('A3')-w,2)==114,(r,pos('A3'),adv('A3')))
    r=rev('A5',' PO-2-A5 '); ok('second asked with blanks around, paid: its money to the wallet',r[0]==200 and pos('A5')==['PO-1-A5',None] and adv('A5')==114,(r,pos('A5'),adv('A5')))
    done('three parts, third','B1',2,lambda:rev('B1','PO-3-B1'),114,0)
    refused('second has no PO yet, none given','B3',lambda:rev('B3'),('PO-1-B3',)); done('second has no PO yet, first asked','B3',0,lambda:rev('B3','PO-1-B3'),114,0)
    done('PO number stored as a number, asked as text','A6',1,lambda:rev('A6','7002'),114,0); done('then the first, asked as a number','A6',0,lambda:rev('A6',7001),114,0)
    r=rev('A7','PO-2-A7'); ok('both have money, second asked: only its 50 to the wallet',r[0]==200 and pos('A7')==['PO-1-A7',None] and adv('A7')==50,(r,adv('A7')))
    r=rev('A7','PO-1-A7'); ok('then the first: its 114 too',r[0]==200 and pos('A7')==[None,None] and adv('A7')==164,(r,adv('A7')))
    done('money that names no PO stays with the first part when the second is reverted','A8',1,lambda:rev('A8','PO-2-A8'),114,0)
# B: refused when it is not clear which part is meant, nothing changed
def Bb():
    if not pos('A5')[1] is None: rev('A5','PO-2-A5')
    refused('two parts, no PO given','A1',lambda:rev('A1'),('PO-1-A1','PO-2-A1'))
    refused('a PO no part has','A4',lambda:rev('A4','PO-9'),('PO-1-A4','PO-2-A4','PO-9'))
    refused('the same request again','A5',lambda:rev('A5','PO-2-A5'),('PO-1-A5',))
    refused('both on one PO','B2',lambda:rev('B2','PO-1-B2'),('PO-1-B2',))
    b=snap('B4'); r=rev('B4',''); ok('the part without a number asked: refused by the older rule',r[0]==400 and 'no purchase order number' in str(r[1]) and b==snap('B4'),r)
    b=snap('B5'); r=rev('B5','PO-2-B5'); ok('the part asked for is AWARDED: refused for its own status, not taken for the first',r[0]==400 and 'not in a PO' in str(r[1]) and b==snap('B5'),r)
    for v in ({},[],True): refused('PO number that is no text or number (%s)'%type(v).__name__,'B6',lambda:rev('B6',v),('PO-1-B6','PO-2-B6'))
# C: every request that was clear before goes on as before
def Cc():
    r=rev('C1'); ok('one part, no PO given: as before',r[0]==200 and pos('C1')==[None] and adv('C1')==114,r)
    done('one part, its PO','C2',0,lambda:rev('C2','PO-1-C2'),114,0); refused('one part, another PO','C3',lambda:rev('C3','PO-8'),('PO-1-C3',))
    r=rev('C4',line='b'); ok('same id on two lines, no PO given: the line decides, as before',r[0]==200 and pos('C4')==['PO-1-C4',None] and adv('C4')==0,(r,pos('C4')))
    r=rev('C5','PO-1-C5',cid='zz'); ok('unknown id: as before',r[0]==400 and 'Component not found' in str(r[1]),r)
    r=rev('C6',cid='d_C6'); ok('two ids, no PO given: as before',r[0]==200 and pos('C6')==['PO-1-C6',None],r)
# D: received units, services, the hub
def Dd():
    r=rev('D1','PO-2-D1'); o=get('D1'); k=o.get('keptSupplierPos') or []; ok('second asked, received: its delivered units stay owed, first untouched',r[0]==200 and pos('D1')==['PO-1-D1',None] and [x.get('poNumber') for x in k]==['PO-2-D1'] and parts('D1')[0]['status']=='ORDERED',(r,pos('D1'),k))
    done('service line, second asked, first paid','E1',1,lambda:rev('E1','PO-2-E1'),114,0)
    s,a=stock(),ap(); r=rev('D2','PO-2-D2'); o=get('D2'); l=o['items'][0]; ok('trading line at the hub, second asked: 2 of 4 leave the hub, the first stays received',r[0]==200 and pos('D2')==['PO-1-D2',None] and l['hubReceivedQty']==2 and parts('D2')[0]['receivedQty']==2 and parts('D2')[0]['status']=='RECEIVED',(r,l.get('hubReceivedQty'),pos('D2')))
    ok('its delivered units stay owed, no unit is made or lost, the money of the first stays',ap()==a and stock()==s and adv('D2')==0 and [x.get('poNumber') for x in o.get('keptSupplierPos') or []]==['PO-2-D2'],(a,ap(),s,stock(),adv('D2')))
    a=ap(); r=rev('D3','PO-2-D3'); ok('second not delivered but paid: its 114 to the wallet, the delivered first is not touched',r[0]==200 and pos('D3')==['PO-1-D3',None] and parts('D3')[0]['receivedQty']==2 and adv('D3')==114 and not get('D3').get('keptSupplierPos') and ap()==a,(r,pos('D3'),adv('D3'),a,ap()))
# E: the screen sends the PO number of the part that was clicked
def Ee():
    t=open(h.DEFSRC+'/components/ProcurementModule.tsx',encoding='utf-8').read(); m=re.findall(r"dispatchAction\(order\.id, 'revert-po', \{(.*?)\}\)",t,re.S)
    ok('the one revert-po call of the screen sends poNumber',len(m)==1 and 'poNumber: comp.poNumber' in m[0],m)
try:
    h.start(OS,payments=PAY,inventory=INV)
    for k,f in [('A',Aa),('B',Bb),('C',Cc),('D',Dd),('E',Ee)]:
        if not ONLY or k in ONLY: f()
finally: h.stop()
print('%d of %d cases passed'%tuple(n)); sys.exit(n[0]!=n[1])
