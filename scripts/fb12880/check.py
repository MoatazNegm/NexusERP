"""FB12880-FB12888 (t143 g1 g1): an owed part without a status, edited while an open look-alike is sent beside it, stays owed. Made-up data, run by run.sh."""
import copy
from h import *
ONLY=sys.argv[2] if len(sys.argv)>2 else ''
OS=[]; n=[0,0]
WAYS=['line','save']; TYPES=['same','switch']
def ok(name,cond,got=''):
    n[1]+=1; n[0]+=bool(cond)
    if not cond: print('FAIL',name,str(got)[:300])
def part(i,d,st='ORDERED',**m):
    p=P(i,st,description=d,**SUP); p.update(m)
    if st=='ORDERED': p.setdefault('poNumber','PO-%s-%s'%(d,i))
    return p
owed=lambda k,**m: part(k,'nut',None,**m)          # 2 x 50 with 14 % tax: 114
other=lambda k,**m: part(k,'washer','RFP_SENT',**m)
def noid(p): p=dict(p); p.pop('id',None); return p
def seed(i,make,price=1000):
    """One order per way of saving, with the line type kept or changed to OUTSOURCING."""
    for w in WAYS:
        for t in TYPES: k=i+w+t; OS.append(O(k,'WAITING_SUPPLIERS',ended(),[L(k,make(k),price)],technicalReviewFinishedAt=T))
def save(k,w,t,edit):
    o=copy.deepcopy(get(k)); l=o['items'][0]; l['components']=edit(l['components'])
    if t=='switch': l['productionType']='OUTSOURCING'
    return call('PUT','/api/v1/orders/%s/items/i_%s'%(k,k),'admin',l) if w=='line' else put(k,'admin',o)
new=lambda c,**m: dict(c,**m)
def look(c,st='PENDING_OFFER',**m): return dict(c,status=st,**m)   # the open look-alike: one field differs
def edited(c,**m): return dict(c,**dict(dict(description=c['description']+' new',quantity=3),**m))
def case(name,i,edit,rise,owes,rest,whole='refused',held=False):
    """owes: descriptions of the parts that must stay owed; rest: the others. whole: what the whole order save answers ('refused': an older guard, nothing stored)."""
    for w in WAYS:
        for t in TYPES:
            k=i+w+t; a=ap(); b=parts(k); r=save(k,w,t,edit); m='%s (%s, type %s)'%(name,w,t); now=parts(k); got=[(c['description'],brief(c)) for c in now]
            if w=='save' and whole=='refused':
                ok(m+': refused, nothing changed',r[0]==400 and now==b and ap()==a,(r[0],a,ap(),got)); continue
            ok(m+': accepted',r[0]==200,r)
            ok(m+': the supplier is owed %s more'%rise,round(ap()-a,2)==rise,(a,ap(),got))
            # on a line that became OUTSOURCING the owed part has the status of a running contract, unless the order is held for its margin
            free=lambda c: bool(c.get('supplierId')) and (c.get('status') or None)==(None if t=='same' or held else 'RUNNING_OUTSOURCING_CONTRACT')
            ok(m+': the owed parts keep the supplier',sorted(c['description'] for c in now if free(c))==sorted(owes),got)
            ok(m+': the others are not owed parts',sorted(c['description'] for c in now if not free(c))==sorted(rest),got)
two=lambda k:[owed(k),other(k)]
# A: the look-alike in front, one id
seed('A1',two)
def A(): case('look-alike first, text and quantity changed','A1',lambda c:[look(c[0]),edited(c[0]),c[1]],57,['nut new'],['nut','washer'])
# B: no ids
seed('B1',lambda k:[noid(owed(k)),noid(other(k))])
def B(): case('no ids','B1',lambda c:[noid(look(c[0])),noid(edited(c[0])),noid(c[1])],57,['nut new'],['nut','washer'])
# C: other places, other edits
for x in ['C1','C2','C3']: seed(x,two)
def C():
    case('look-alike last','C1',lambda c:[edited(c[0]),c[1],look(c[0])],57,['nut new'],['nut','washer'])
    case('text, quantity and cost changed','C2',lambda c:[look(c[0]),edited(c[0],unitCost=60),c[1]],91.2,['nut new'],['nut','washer'])
    case('quantity lowered','C3',lambda c:[look(c[0]),edited(c[0],quantity=1),c[1]],-57,['nut new'],['nut','washer'])
# D: two owed parts at once
seed('D1',lambda k:[owed(k),part(k,'bolt',None,unitCost=20),other(k)])
def D(): case('two owed parts, each with a look-alike','D1',lambda c:[look(c[0]),look(c[1]),edited(c[1]),edited(c[0]),c[2]],79.8,['nut new','bolt new'],['nut','bolt','washer'])
# E: a stored empty status
seed('E1',lambda k:[owed(k,status=''),other(k)]); seed('E2',lambda k:[owed(k,status=None),other(k)])
def E_():
    for x,s in [('E1',"''"),('E2','null')]: case('stored status '+s,x,lambda c:[look(c[0]),edited(c[0]),c[1]],57,['nut new'],['nut','washer'])
# F: beside a bought part
seed('F1',lambda k:[owed(k),part(k,'washer')])
def F(): case('beside a bought part','F1',lambda c:[look(c[0]),edited(c[0]),c[1]],57,['nut new'],['nut','washer'])
# G: neighbours: nothing starts to owe that did not
for x in ['G1','G2','G3']: seed(x,two)
def G():
    case('sent as stored','G1',lambda c:c,0,['nut'],['washer'],'accepted')
    case('look-alike added, owed part as stored','G2',lambda c:[look(c[0]),c[0],c[1]],0,['nut'],['nut','washer'])
    case('a new part without a status beside the owed one is not owed','G3',lambda c:[c[0],edited(c[0],quantity=9,unitCost=70),c[1]],0,['nut'],['nut new','washer'],'accepted')
# H: saved once more
seed('H1',two)
def H():
    case('look-alike first','H1',lambda c:[look(c[0]),edited(c[0]),c[1]],57,['nut new'],['nut','washer'])
    for w in WAYS:
        for t in TYPES:
            k='H1'+w+t; a=ap(); view=lambda:[(c['description'],c.get('status'),c.get('supplierId'),c['quantity']) for c in parts(k)]; b=view(); r=put(k,'admin',get(k))
            ok('saved again as stored (%s, type %s): accepted, nothing changed'%(w,t),r[0]==200 and b==view() and a==ap(),(r[0],b,view(),a,ap()))
# I: the same on an order held for its margin (price 60 a unit): the line change does not start the service
seed('I1',two,60)
def I(): case('order held for its margin','I1',lambda c:[look(c[0]),edited(c[0]),c[1]],57,['nut new'],['nut','washer'],held=True)
try:
    start(OS)
    for k,f in [('A',A),('B',B),('C',C),('D',D),('E',E_),('F',F),('G',G),('H',H),('I',I)]:
        if not ONLY or k in ONLY: f()
finally: stop()
print('%d of %d cases passed'%tuple(n))
sys.exit(n[0]!=n[1])
