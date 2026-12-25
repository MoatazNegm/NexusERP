"""Sheet FB9720-FB9729: each stock part without an id needs a stored part of its own source. Made-up data only.
Run: bash scripts/fb9720/run.sh <tree>"""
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
def E2(cost,**m):
    p=noid(E_('z',quantity=4,unitCost=cost)); p.update(m); return p
def pair(i,a=100,b=10,**mb): return order(i,[E2(a),E2(b,**mb)])
def at(k,**m):
    def f(c): c[k].update(m)
    return f
def bothcheap(c): c[0]=copy.deepcopy(c[1])
def twice(c): c.append(copy.deepcopy(c[0]))
def swap(c): c.reverse()
def dropcheap(c): del c[1]
src=order('so9',[B('src',quantity=40)]); src['id']='so9'
orders=[src,pair('M0'),pair('M1'),pair('M2'),order('M3',[E2(100)]),pair('M4'),
    order('M5',[E2(100,taxPercent=14),E2(100,taxPercent=5)]),
    order('M6',[E2(100),E2(10,allocatedFromStockCompId='c_other')]),pair('M7'),
    pair('M8',status='CANCELLED'),pair('M9',status='CANCELLED')]
try:
    start(orders)
    expect('FB9720','two prices of one source: the cheap part sent twice in place of both','M0',bothcheap,400)
    a=AP(); s=save('M1',same); check('FB9721','two prices of one source saved unchanged',(s,round(a-AP(),2)),(200,0))
    a=AP(); s=save('M2',swap); check('FB9722','two prices of one source saved in the other order',(s,round(a-AP(),2)),(200,0))
    expect('FB9723','one extra row of the same source','M3',twice,400)
    s=save('M4',dropcheap); check('FB9724','one of two parts given back',(s,len(parts('M4'))),(200,1))
    expect('FB9725','the higher tax lowered to the other part\'s tax, twice','M5',at(0,taxPercent=5),400)
    expect('FB9726','two sources: the dear source sent at the other source\'s price','M6',at(0,unitCost=10),400)
    s=save('M7',at(0,unitCost=120)); check('FB9727','price raised',(s,parts('M7')[0]['unitCost']),(200,120))
    a=AP(); s=save('M8',same); check('FB9728','a cancelled row of the same source saved unchanged',(s,round(a-AP(),2)),(200,0))
    expect('FB9729','a cancelled row never stands for the owed part at its price','M9',at(0,unitCost=10),400)
finally:
    stop()
print('t139: %d of %d passed'%(sum(res),len(res)))
