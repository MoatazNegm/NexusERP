"""FB11431-FB11438 (t143 g1): a line changed to OUTSOURCING: each part is judged by the one stored part it stands for. Made-up data, run by run.sh."""
import copy
from h import *
ONLY=sys.argv[2] if len(sys.argv)>2 else ''
OS=[]; n=[0,0]
WAYS=['act','line','save']
def ok(name,cond,got=''):
    n[1]+=1; n[0]+=bool(cond)
    if not cond: print('FAIL',name,str(got)[:300])
def part(i,d,st='ORDERED',**m):
    p=P(i,st,description=d,**dict(SUP,**m))
    if st in ('ORDERED','RECEIVED'): p.setdefault('poNumber','PO-%s-%s'%(d,i))
    return p
def noid(p): p=dict(p); del p['id']; return p
def seed(i,make,more=()):
    """One order per way of saving: its first line is switched, the lines in `more` stay as they are."""
    for w in WAYS:
        k=i+w; lines=[L(k,make(k))]+[L(k+str(j),f(k)) for j,f in enumerate(more)]
        OS.append(O(k,'WAITING_SUPPLIERS',ended(),lines,technicalReviewFinishedAt=T))
def switch(k,w,edit=None):
    if w=='act': return act(k,'admin','set-production-type',{'itemId':'i_'+k,'type':'OUTSOURCING'})
    o=copy.deepcopy(get(k)); l=o['items'][0]; l['productionType']='OUTSOURCING'
    if edit: l['components']=edit(l['components'])
    return call('PUT','/api/v1/orders/%s/items/i_%s'%(k,k),'admin',l) if w=='line' else put(k,'admin',o)
def case(name,i,keep,lose,edit=None,ways=WAYS,rise=0):
    """keep / lose: descriptions of the parts that must have / must not have a supplier afterwards."""
    for w in ways:
        k=i+w; a=ap(); before=parts(k); r=switch(k,w,edit); t='%s (%s)'%(name,w)
        ok(t+': accepted, the line is OUTSOURCING',r[0]==200 and get(k)['items'][0]['productionType']=='OUTSOURCING',r)
        now=get(k)['items'][0]['components']
        ok(t+': kept suppliers',sorted(c['description'] for c in now if c.get('supplierId') and c.get('supplierName'))==sorted(keep),[(c['description'],brief(c)) for c in now])
        ok(t+': the others have none',sorted(c['description'] for c in now if not c.get('supplierId') and not c.get('supplierName'))==sorted(lose),[(c['description'],brief(c)) for c in now])
        po={c['poNumber'] for c in now if c.get('poNumber')}; ok(t+': PO numbers of kept parts stay',{c['poNumber'] for c in before if c.get('poNumber') and c['description'] in keep}<=po,po)
        ok(t+': supplier payables change by %s'%rise,round(ap()-a,2)==rise,(a,ap()))
new=lambda c,**m: dict(c,**m)
def opened_copy(c,d='extra'):
    c=dict(c,description=d,status='PENDING_OFFER'); c.pop('poNumber',None); return c
# A: one id, sent as stored, both orders
seed('A1',lambda k:[part(k,'bought'),part(k,'open','PENDING_OFFER')]); seed('A2',lambda k:[part(k,'open','PENDING_OFFER'),part(k,'bought')])
seed('A3',lambda k:[part(k,'bought',st) if st!='o' else part(k,'open','PENDING_OFFER') for st in ('RECEIVED','o')])
def A(): case('bought, open','A1',['bought'],['open']); case('open, bought','A2',['bought'],['open']); case('received, open','A3',['bought'],['open'])
# B: no ids
seed('B1',lambda k:[noid(part(k,'bought')),noid(part(k,'open','PENDING_OFFER'))])
def B(): case('no ids','B1',['bought'],['open'])
# C: a part whose RFP is sent or which is awarded
seed('C1',lambda k:[part(k,'bought','AWARDED'),part(k,'open','PENDING_OFFER')]); seed('C2',lambda k:[part(k,'bought','RFP_SENT'),part(k,'open','PENDING_OFFER')])
def C():
    case('awarded, open','C1',['bought'],['open']); case('RFP sent, open','C2',['bought'],['open'])
# D: the parts change places or are edited in the same save
for x in ['D1','D2','D3']: seed(x,lambda k:[part(k,'bought'),part(k,'open','PENDING_OFFER')])
def D():
    case('sent in the other order','D1',['bought'],['open'],lambda c:[c[1],c[0]],WAYS[1:])
    case('quantity of the open part changed','D2',['bought'],['open'],lambda c:[c[0],new(c[1],quantity=7)],WAYS[1:])
    case('description of both changed','D3',['bought 2'],['open 2'],lambda c:[new(x,description=x['description']+' 2') for x in c],WAYS[1:])
# E: a part added or taken out in the same save
seed('E1',lambda k:[part(k,'bought')]); seed('E2',lambda k:[part(k,'bought')])
def E_():
    case('open copy added after','E1',['bought'],['extra'],lambda c:[c[0],opened_copy(c[0])],WAYS[1:])
    case('open copy added before','E2',['bought'],['extra'],lambda c:[opened_copy(c[0]),c[0]],WAYS[1:])
# F: a stored part without a status that owes its supplier
owed=lambda k,**m: part(k,'owed',None,**m)
for x in ['F1','F2','F3']: seed(x,lambda k:[owed(k),part(k,'open','PENDING_OFFER')])
def F():
    case('owed, open','F1',['owed'],['open'])
    case('open copy added before','F2',['owed'],['extra','open'],lambda c:[opened_copy(c[0]),c[0],c[1]],WAYS[1:])
    case('description, quantity and cost of the owed part changed: it now owes 4 x 55 with tax','F3',['owed 2'],['open'],lambda c:[new(c[0],description='owed 2',quantity=4,unitCost=55),c[1]],WAYS[1:],136.8)
# G: neighbours
seed('G1',lambda k:[part(k,'bought')]); seed('G2',lambda k:[part(k,'open','PENDING_OFFER')]); seed('G3',lambda k:[part(k,'bought'),part(k,'open','PENDING_OFFER',id='d_'+k)])
seed('G4',lambda k:[part(k,'bought'),part(k,'open','PENDING_OFFER')],[lambda k:[part(k,'other line','PENDING_OFFER')]])
def G():
    case('only a bought part','G1',['bought'],[]); case('only an open part','G2',[],['open']); case('two ids','G3',['bought'],['open'])
    case('a second line of the order','G4',['bought'],['open'])
    for w in WAYS: ok('the second line keeps its type and supplier (%s)'%w,(lambda l:l['productionType']=='MANUFACTURING' and l['components'][0].get('supplierId')=='s1')(get('G4'+w)['items'][1]),get('G4'+w)['items'][1])
# H: the order saved again
seed('H1',lambda k:[part(k,'bought'),part(k,'open','PENDING_OFFER')])
def H():
    case('switched','H1',['bought'],['open'])
    for w in WAYS:
        k='H1'+w; a=ap(); b=[(c['description'],c.get('supplierId'),c.get('poNumber')) for c in parts(k)]; r=put(k,'admin',get(k))
        ok('saved again as stored (%s): accepted, nothing changed'%w,r[0]==200 and b==[(c['description'],c.get('supplierId'),c.get('poNumber')) for c in parts(k)] and a==ap(),r)
try:
    start(OS)
    for k,f in [('A',A),('B',B),('C',C),('D',D),('E',E_),('F',F),('G',G),('H',H)]:
        if not ONLY or k in ONLY: f()
finally: stop()
print('%d of %d cases passed'%tuple(n))
sys.exit(n[0]!=n[1])
