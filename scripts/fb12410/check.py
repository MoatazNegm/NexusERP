"""FB12410-FB12414 (t210 g2): a deposit below the price of one unit still counts on its PO after the PO was amended to 0 units.
Made-up data, run by run.sh. Part A and part B carry one id; unit 50 + 14 % = 57, 2 units each = 114, one supplier."""
import h
from h import *
ONLY=sys.argv[2] if len(sys.argv)>2 else ''
PAY=[]; OS=[]; n=[0,0]
def ok(name,cond,got=''):
    n[1]+=1; n[0]+=bool(cond)
    if not cond: print('FAIL',name,'|',str(got)[:220])
def pay(i,m,**al):
    PAY.append({'id':'sp%d_%s'%(len(PAY),i),'supplierId':'s1','supplierName':'Sup One','amount':m,'date':'2026-12-0%d'%(3+len(PAY)%5),'unallocatedAdvance':0,
                'allocations':[dict({'componentId':'c_'+i,'amount':m,'itemDescription':'w'},**al)]})
part=lambda i,m: dict(P(i,'ORDERED'),**m)
def mk(i,a={},b={},two=False,kind='MANUFACTURING'):
    pa=part(i,dict(dict(poNumber='PO-A-'+i,sendPoId='sa'+i,**SUP),**a)); pb=part(i,dict(dict(poNumber='PO-B-'+i,sendPoId='sb'+i,**SUP),**b))
    la,lb=L(i+'a',[pa],kind=kind),L(i+'b',[pb],kind=kind)
    if two: OS.extend([O(i,'WAITING_SUPPLIERS',ended(),[la]),O(i+'z','WAITING_SUPPLIERS',ended(),[lb])])
    else: OS.append(O(i,'WAITING_SUPPLIERS',ended(),[la,lb]))
pt=lambda i,x,o=None: [c for l in get(o or i)['items'] if l['id']=='i_'+i+x for c in l['components'] if c['id']=='c_'+i][0]
amd=lambda i,x='a',o=None: act(o or i,'procurement','amend-po-extension',{'itemId':'i_'+i+x,'compId':'c_'+i,'reason':'t'})
one=lambda i,x='a',o=None,**m: act(o or i,'procurement','cancel-component-po',dict({'itemId':'i_'+i+x,'compId':'c_'+i,'reason':'t'},**m))
bat=lambda i,x='a',o=None,**m: act(o or i,'procurement','cancel-po-batch',dict({'sendPoId':'s'+x+i,'reason':'t'},**m))
def snap(o): # without the lines that the app's own alert check adds once a minute
    d=dict(get(o)); d['logs']=[x for x in d.get('logs') or [] if x.get('user')!='System']; return json.dumps(d,sort_keys=True),ap()
def zero(name,i,x='a'):
    r=amd(i,x); p=pt(i,x); ok(name+': amended to 0 units, PO kept',r[0]==200 and p['quantity']==0 and p.get('poNumber')=='PO-A-'+i,(r[0],p['quantity'],p.get('poNumber'),r[1]))
def refused(name,i,do,x='a',text='50 L.E. paid',num=None):
    b4=snap(i); r=do(); p=pt(i,x)
    ok(name+': refused, the text says "%s"'%text,r[0]==400 and text in str(r[1]),r)
    ok(name+': PO and supplier stay, nothing stored, owed as before',snap(i)==b4 and p.get('poNumber')==(num or 'PO-%s-%s'%(x.upper(),i)) and p.get('supplierId')=='s1',(p.get('poNumber'),b4[1],ap()))
def kept(name,i,do):
    a0=ap(); do(); p=pt(i,'a'); ok(name+': PO, supplier and what is owed stay',p.get('poNumber')=='PO-A-'+i and p.get('supplierId')=='s1' and ap()==a0,(p.get('poNumber'),a0,ap()))
def goes(name,i,x,do):
    r=do(); p=pt(i,x); ok(name+': cancelled',r[0]==200 and not p.get('poNumber') and p['status']=='PENDING_OFFER',(r[0],p.get('poNumber'),r[1]))
Z={'quantity':0,'isExtension':True,'supersededOriginalPo':True,'status':'RESERVED'}
for i in ['a1','a2','a3','a4','a5']: mk(i); pay(i,50,orderId=i)
mk('b1',two=True); pay('b1',50)
mk('b2',b={'poNumber':'PO-A-b2'}); pay('b2',50,orderId='b2',poNumber='PO-A-b2')
mk('b3'); pay('b3',20,orderId='b3'); pay('b3',30,orderId='b3')
mk('b4',kind='TRADING'); pay('b4',50)
mk('c1',a=dict(Z,originalPoQuantity=2)); pay('c1',50,orderId='c1')
mk('c2',a=dict(Z,quantity='0')); pay('c2',56.99,orderId='c2')
mk('c3',b=dict(Z,poNumber='PO-B-c3')); pay('c3',114,orderId='c3',poNumber='PO-A-c3'); pay('c3',50,orderId='c3',poNumber='PO-B-c3')
mk('d1'); mk('d2'); pay('d2',50,orderId='d2',poNumber='PO-A-d2')
mk('d3',a=Z); mk('d4',a=dict(Z,supplierId='s2',supplierName='Two')); pay('d4',50,orderId='d4')
mk('d5',b=Z); pay('d5',114,orderId='d5',poNumber='PO-A-d5')
mk('e1'); pay('e1',50,orderId='e1'); mk('e2',b=Z); pay('e2',114,orderId='e2')
mk('e3'); pay('e3',57,orderId='e3')
def A():
    zero('cancel PO','a1'); refused('cancel PO','a1',lambda:one('a1'))
    zero('cancel PO batch','a2'); refused('cancel PO batch','a2',lambda:bat('a2'),text='Cannot cancel PO directly')
    zero('cancel PO with extension','a3'); kept('cancel PO with extension','a3',lambda:one('a3',isExtension=True))
    zero('batch with extension','a4'); kept('batch with extension','a4',lambda:bat('a4',isExtension=True))
    zero('amended a second time','a5'); kept('amended a second time','a5',lambda:amd('a5')); refused('then cancel','a5',lambda:one('a5'))
def B():
    zero('parts in two orders','b1'); refused('parts in two orders','b1',lambda:one('b1'))
    zero('both parts on one PO number','b2'); refused('both parts on one PO number','b2',lambda:one('b2'))
    zero('two deposits, 20 and 30','b3'); refused('two deposits, 20 and 30','b3',lambda:one('b3'))
    zero('trading line, money names no order','b4'); refused('trading line, money names no order','b4',lambda:one('b4'))
def C():
    refused('stored at 0 units before the fix','c1',lambda:one('c1'))
    refused('units stored as text, 56.99 of 57','c2',lambda:one('c2'),text='56.99 L.E. paid')
    refused('second part at 0 units, each PO named','c3',lambda:one('c3','b'),x='b')
def Dd():
    goes('no money','d1','a',lambda:one('d1'))
    zero('deposit names the first PO','d2'); goes('deposit names the first PO, the second','d2','b',lambda:one('d2','b'))
    goes('0 units, no money','d3','a',lambda:one('d3'))
    goes('0 units, the money is another supplier\'s','d4','a',lambda:one('d4'))
    goes('second at 0 units, the money names the first PO','d5','b',lambda:one('d5','b'))
def Ee():
    zero('unnamed deposit','e1'); refused('unnamed deposit, the second part','e1',lambda:one('e1','b'),x='b')
    refused('first paid in full by unnamed money, the second at 0 units','e2',lambda:one('e2','b'),x='b',text='names no PO')
    r=amd('e3'); ok('57 pays one unit: amended to 1 unit',r[0]==200 and pt('e3','a')['quantity']==1,(r[0],pt('e3','a')['quantity'])); refused('57 pays one unit','e3',lambda:one('e3'),text='57 L.E. paid')
try:
    h.start(OS,payments=PAY)
    for k,f in [('A',A),('B',B),('C',C),('D',Dd),('E',Ee)]:
        if not ONLY or k in ONLY: f()
finally: h.stop()
print('%d of %d cases passed'%tuple(n))
sys.exit(n[0]!=n[1])
