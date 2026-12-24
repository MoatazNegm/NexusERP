"""t118 sheet FB7800-FB7815: a write cannot make money owed to a supplier disappear. Made-up data only.
Run: bash scripts/fb7800/run.sh <tree>"""
import sys,json,copy
from h import *
def AP():
    s,b=call('GET','/api/v1/ap','admin'); return round(float(b.get('total',0)),2)
def B(i,status='ORDERED',**m):   # a bought part, 2 x 100 + 14% = 228
    d=dict(quantity=2,unitCost=100,**SUP); d.update(m); return P(i,status,**d)
def order(i,parts,status='WAITING_SUPPLIERS',**m): return O(i,status,ended(),[L(i,parts,**m)])
def kept(i): return B(i,'RECEIVED',poNumber='PO-'+i,sendPoId='X'+i,receivedQty=2,keptOnOrderCancel=True,lastAction='KEPT_ON_ORDER_CANCEL')
W=sys.argv[1]
res=[]
def check(i,what,got,want):
    res.append(got==want); print(i,'PASS' if got==want else 'FAIL',what,'got',got,'want',want)
def items(o): return copy.deepcopy(get(o)['items'])
def save(o,fn):
    it=items(o); fn(it); return put(o,'admin',{'items':it})[0]
def line(o,fn):
    it=items(o); fn(it); return call('PUT','/api/v1/orders/%s/items/%s'%(o,it[0]['id']),'admin',it[0])[0]
def upd(o,c,u): return act(o,'admin','update-component',{'itemId':'i_'+o,'compId':c,'updates':u})[0]
def setp(**m):
    def f(it): it[0]['components'][0].update(m)
    return f
def drop(it): it[0]['components'].pop(0)
def same(it): pass
def two(i): return order(i,[B(i),B(i+'x')])
nopo=['N1','N2','N3','N4','N5','N6','N7','D1','D2','D3','OK1','OK2','OK3','OK4']
orders=[two(n) for n in nopo]+[order('Po1',[B('Po1',poNumber='PO-Po1',sendPoId='XPo1'),B('Po1x')]),
    order('C1',[kept('C1'),kept('C1x')],status='REJECTED'),
    order('Q1',[P('Q1','RFP_SENT'),P('Q1x','NEW')]),
    order('S1',[B('S1','ORDERED',quantity=4,poNumber='PO-S1',allocatedFromStockOrderId='so9'),B('S1x')])]
def expect(i,what,o,write,want):
    a=AP(); s=write(); b=AP()
    got=(s,) if want[0]==200 else (s,round(a-b,2))
    check(i,what,got,want)
R=(400,0); A=(200,)
try:
    start(orders)
    expect('FB7800','whole save sets a bought part back to NEW','N1',lambda:save('N1',setp(status='NEW')),R)
    a=AP(); s=save('N2',setp(source='procurement'))
    check('FB7801','whole save with another source spelling: source stays as bought',(s,parts('N2')[0]['source'],round(a-AP(),2)),(200,'PROCUREMENT',0))
    expect('FB7802','whole save clears its supplier','N3',lambda:save('N3',setp(supplierId='',supplierName='')),R)
    expect('FB7803','whole save without the part','N4',lambda:save('N4',drop),R)
    expect('FB7804','line edit sets it to RFP_SENT','N5',lambda:line('N5',setp(status='RFP_SENT')),R)
    expect('FB7805','line edit without the part','N6',lambda:line('N6',drop),R)
    expect('FB7806','update-component: status CANCELLED, source changed','N7',lambda:max(upd('N7','c_N7',{'status':'CANCELLED'}),upd('N7','c_N7',{'source':'STOCK'})),R)
    expect('FB7807','remove-component of a bought part with no PO number','D1',lambda:act('D1','admin','remove-component',{'itemId':'i_D1','compId':'c_D1'})[0],R)
    expect('FB7808','line delete with bought parts and no PO number','D2',lambda:call('DELETE','/api/v1/orders/D2/items/i_D2','admin')[0],R)
    s,b=call('PUT','/api/v1/orders/D3','admin',{'items':[]})
    check('FB7809','the refusal text: Refused, record, part, Arabic',(s,str(b.get('error','')).startswith('Refused:'),'INT-D3' in b.get('error',''),'Widget D3' in b.get('error',''),'INT-D3' in b.get('errorAr','')),(400,True,True,True,True))
    expect('FB7810','control: unchanged whole save and line edit','OK1',lambda:max(save('OK1',same),line('OK1',same)),A)
    expect('FB7811','control: change the description, add a part','OK2',lambda:save('OK2',lambda it:(setp(description='Widget renamed')(it),it[0]['components'].append(P('new')))),A)
    expect('FB7812','control: the two parts change places','OK3',lambda:save('OK3',lambda it:it[0]['components'].reverse()),A)
    expect('FB7813','control: parts not bought yet can be removed','Q1',lambda:max(save('Q1',drop),act('Q1','admin','remove-component',{'itemId':'i_Q1','compId':'c_Q1x'})[0]),A)
    a=AP(); s=act('Po1','admin','cancel-component-po',{'itemId':'i_Po1','compId':'c_Po1','reason':'x','comment':'x'})[0]
    check('FB7814','control: the named Cancel PO action still undoes a purchase',(s,round(a-AP(),2)),(200,228))
    got=[]
    for m in (dict(quantity=1),dict(unitCost=1),dict(keptOnOrderCancel=False,lastAction='')):
        a=AP(); s=save('C1',setp(**m)); got.append((s,round(a-AP(),2)))
    check('FB7815','cancelled order: kept purchase quantity, cost, kept mark lowered',got,[R]*3)
    a=AP(); s=save('C1',setp(supplierId='s2',supplierName='Two'))
    check('FB7818','cancelled order: another supplier sent, the stored supplier stays',(parts('C1')[0]['supplierId'],round(a-AP(),2)),('s1',0))
    a=AP(); s=line('C1',setp(unitCost=1))
    check('FB7819','cancelled order: line edit lowering the cost',(s,round(a-AP(),2),parts('C1')[0]['unitCost']),(400,0,100))
    a=AP(); s=save('C1',same); check('FB7816','control: cancelled order saved unchanged',(s,round(a-AP(),2)),(200,0))
    expect('FB7817','stock entry still on order made cheaper','S1',lambda:save('S1',setp(unitCost=1)),R)
finally:
    stop()
print('t118: %d of %d passed'%(sum(res),len(res)))
