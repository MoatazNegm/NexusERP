"""Sheet FB9700-FB9709: money owed to a supplier on older records (shared or missing part id). Made-up data only.
Run: bash scripts/fb9700/run.sh <tree>"""
import sys,copy
from h import *
def AP():
    s,b=call('GET','/api/v1/ap','admin'); return round(float(b.get('total',0)),2)
def B(i,**m):   # a bought part, 2 x 100 + 14% = 228
    d=dict(quantity=2,unitCost=100,poNumber='PO-B',**SUP); d.update(m); return P(i,'ORDERED',**d)
def E_(i,**m):  # a stock entry: taken from stock that record so9 bought
    d=dict(poNumber='PO-E',allocatedFromStockOrderId='so9',allocatedFromStockCompId='c_src'); d.update(m); return B(i,**d)
def noid(p): del p['id']; return p
def order(i,parts): return O(i,'WAITING_SUPPLIERS',ended(),[L(i,parts)])
res=[]
def check(i,what,got,want):
    res.append(got==want); print(i,'PASS' if got==want else 'FAIL',what,'got',got,'want',want)
def save(o,fn):
    it=copy.deepcopy(get(o)['items']); fn(it[0]['components']); return put(o,'admin',{'items':it})[0]
def expect(i,what,o,fn,want):
    a=AP(); s=save(o,fn); b=AP()
    check(i,what,(s,round(a-b,2)),(want,0) if want else None)
def same(c): pass
def first(**m):
    def f(c): c[0].update(m)
    return f
def nolink(c):   # the stock entry is sent without its link and the bought part is left out
    e=next(p for p in c if p.get('allocatedFromStockOrderId')); e.pop('allocatedFromStockOrderId'); c[:]=[e]
def dropbought(c): c[:]=[p for p in c if p.get('allocatedFromStockOrderId')]
def clearsup(c):
    next(p for p in c if not p.get('allocatedFromStockOrderId')).update(supplierId='',supplierName='')
def two(i): return order(i,[B('s'+i),E_('s'+i)])
def lone(i): return order(i,[noid(E_('z',quantity=4))])
src=order('so9',[B('src',quantity=40,poNumber='PO-E')]); src['id']='so9'
orders=[src,two('A0'),order('A1',[E_('d'),P('d','NEW',allocatedFromStockOrderId='so9',unitCost=0)]),
    two('A2'),two('A3'),two('A4'),lone('N5'),lone('N6'),lone('N7'),lone('N8'),lone('N9')]
try:
    start(orders)
    expect('FB9700','shared id: entry and bought part, saved unchanged','A0',same,200)
    expect('FB9701','shared id: two entries, one owing nothing, saved unchanged','A1',same,200)
    expect('FB9702','shared id: the bought part dropped, the entry kept','A2',dropbought,400)
    expect('FB9703','shared id: the entry sent without its link in place of the bought part','A3',nolink,400)
    expect('FB9704','shared id: the bought part loses its supplier','A4',clearsup,400)
    expect('FB9705','entry without id made free','N5',first(unitCost=0),400)
    expect('FB9706','entry without id made cheaper','N6',first(unitCost=1),400)
    a=AP(); save('N7',first(supplierId='s2',supplierName='Two'))
    check('FB9707','entry without id: another supplier sent, the stored supplier stays',(parts('N7')[0].get('supplierId'),round(a-AP(),2)),('s1',0))
    a=AP(); s=save('N8',same)
    check('FB9708','control: entry without id saved unchanged',(s,round(a-AP(),2)),(200,0))
    s=save('N9',first(quantity=1))
    check('FB9709','control: entry without id, quantity lowered',(s,parts('N9')[0]['quantity']),(200,1))
finally:
    stop()
print('t118-left: %d of %d passed'%(sum(res),len(res)))
