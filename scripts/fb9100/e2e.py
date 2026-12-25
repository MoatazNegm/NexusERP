"""t133 real-app check: a margin hold survives rollback and save (made-up data)."""
import sys
from h import *
W=sys.argv[1]; R=[0,0]
def ok(name,c,extra=''):
    R[0]+=1; R[1]+=bool(c); print('PASS' if c else 'FAIL',name,'' if c else extra)
def mk(i,price=10,**m): return O(i,'TECHNICAL_REVIEW',opened(),[L(i,[P(i)],price=price)],**m)
BK=O('BK','LOGGED',opened(),[L('BK',[P('BK')],price=1000)],blanketOrder=True)
ids=['A','B','C','D','E','S','G','REL','HL','HP','R1','R2','R3','R4','HM','OH','RJ','RN','RN2','MG','MG2']
CUST={'RN':('cuR','Ren Co'),'RN2':('cuR2','Ren Two'),'MG':('cuM','Merge Co'),'MG2':('cuM2','Merge Two')}
start([mk(i,customerName=CUST[i][1]) if i in CUST else mk(i) for i in ids if i not in ('HL','HP')]+[mk('HL',1000),mk('HP',1000),BK],customers=CUST.values())
def prep(i):
    c='c_'+i
    act(i,'admin','finalize-study'); act(i,'admin','send-rfp-batch',{'components':[c],'supplierIds':['s1']}); act(i,'admin','award-tender-batch',{'components':[{'id':c,'unitCost':50}],'supplierId':'s1','supplierName':'Sup One'})
def rb(i,flag,role='admin'):
    return act(i,role,'rollback-to-logged',{'reason':'x','comment':'x','isBlanket':flag})
def save(i,extra={},role='order_management'):
    o=get(i); o.update(extra); return put(i,role,o)
def buy(i):
    c=parts(i)[-1]['id']; r=[]
    for a,pl in (('finalize-study',{}),('send-rfp-batch',{'components':[c],'supplierIds':['s1']}),('award-tender-batch',{'components':[{'id':c,'unitCost':50}],'supplierId':'s1','supplierName':'Sup One'}),('issue-po-batch',{'components':[c],'poNumber':'P'+i})):
        r.append(act(i,'admin',a,pl)[0])
    return r
def newpart(i):
    o=get(i); o['items'][0]['components']=[P('n'+i)]; o['items'][0]['isAccepted']=True; return put(i,'admin',o)
def ordered(i): return any(c.get('status')=='ORDERED' for c in parts(i))
def mark(i): return get(i).get('marginHoldOpen')
try:
    for i in ids:
        if i!='HP': prep(i)
    ok('held orders stored as negative margin',get('A')['status']=='NEGATIVE_MARGIN')
    s,b=rb('A',False); ok('A standard rollback ok',s==200,b); ok('A mark kept, parts gone',mark('A') is True and not parts('A'))
    o=get('A'); [x.update(isAccepted=True) for x in o['items']]; s,b=put('A','admin',o); ok('A save ok',s==200,b)
    before=get('A'); s,b=rb('A',True); ok('A second rollback as blanket refused',s==400 and 'blanket' in str(b.get('error','')),(s,b if s>=400 else '')); ok('A unchanged',get('A')==before)
    newpart('A'); buy('A'); ok('A new part not ordered',not ordered('A'),parts('A'))
    rb('B',False); s,b=save('B',{'blanketOrder':True}); ok('B save blanket after rollback refused',s==400 and not get('B').get('blanketOrder'),s)
    for i,k,v in (('C','blanketOrder',True),('D','blanketContractId','BK'),('E','contractId','zz'),('S','customerName','Internal Stock')):
        before=get(i); s,b=save(i,{k:v}); ok(i+' held save '+k+' refused',s==400 and get(i)==before,(s,b if s>=400 else ''))
        buy(i); ok(i+' still not ordered',not ordered(i))
    save('G',{'marginHoldOpen':False},'admin'); ok('G client cannot remove mark',mark('G') is True)
    s,b=act('REL','management','release-margin',{'reason':'x'}); ok('release ok and mark removed',s==200 and not mark('REL'),(s,mark('REL')))
    s,b=rb('REL',True); ok('released: blanket rollback ok',s==200 and get('REL').get('blanketOrder') is True,(s,b if s>=400 else ''))
    s,b=rb('HL',True); ok('healthy: blanket rollback ok',s==200 and get('HL').get('blanketOrder') is True,b if s>=400 else '')
    s,b=save('HP',{'blanketOrder':True},'admin'); ok('healthy: blanket save ok, no mark',s==200 and not mark('HP'),(s,b if s>=400 else ''))
    s,b=call('POST','/api/v1/orders','order_management',{'id':'NEW9','customerName':'Acme Test','customerReferenceNumber':'NEW9','internalOrderNumber':'INT-N9','orderDate':'2026-12-01','marginHoldOpen':True,'items':[L('N9',[],price=1000)]})
    ok('create cannot set the mark',not [o for o in orders() if o.get('customerReferenceNumber')=='NEW9' and o.get('marginHoldOpen')])
    # ---- release of a held order that no longer shows the margin block ----
    def heldback(i):
        rb(i,False); o=get(i); [x.update(isAccepted=True) for x in o['items']]; put(i,'admin',o)
    def rel(i,role='management'): return act(i,role,'release-margin',{'reason':'agreed'})
    def unchanged_release(i,label):
        st=get(i)['status']; before=get(i)
        ok(label+' shows no margin block but keeps the mark',st!='NEGATIVE_MARGIN' and mark(i) is True,(st,mark(i)))
        for role in ('finance','order_management','sales'):
            s,b=rel(i,role); ok(label+' release by '+role+' refused',s>=400 and get(i)==before,(s,b if s>=400 else ''))
        ok(label+' GET carries the mark',[o for o in call('GET','/api/v1/orders','management')[1] if o['id']==i][0].get('marginHoldOpen') is True)
        s,b=rel(i); ok(label+' management release accepted',s==200,(s,b if s>=400 else ''))
        o=get(i); ok(label+' status unchanged, mark gone, sig set, logged',o['status']==st and not mark(i) and o.get('marginReleasedSig') and any('Margin block manually bypassed: agreed' in l.get('message','') for l in o['logs']),(st,o['status'],mark(i)))
    for i in ('R1','R2','R3'): heldback(i); unchanged_release(i,i+' returned')
    s,b=save('R1',{'blanketOrder':True},'admin'); ok('R1 then blanket save accepted',s==200 and get('R1').get('blanketOrder') is True,(s,b if s>=400 else ''))
    s,b=rb('R2',True); ok('R2 then blanket return accepted',s==200 and get('R2').get('blanketOrder') is True,(s,b if s>=400 else ''))
    s,b=save('R3',{'blanketContractId':'BK'},'admin'); ok('R3 then new call-off link accepted',s==200 and get('R3').get('blanketContractId')=='BK',(s,b if s>=400 else ''))
    o=get('HM'); o['items'][0]['pricePerUnit']=1000; s,b=put('HM','admin',o); ok('HM price raised',s==200,(s,b if s>=400 else ''))
    unchanged_release('HM','HM margin recovered')
    ok('second release refused',rel('HM')[0]>=400)
    before=get('HL'); ok('release of a never held order refused',rel('HL')[0]>=400 and get('HL')==before)
    s,b=put('OH','admin',dict(get('OH'),status='IN_HOLD')); before=get('OH')
    s2,b2=rel('OH'); ok('order on strategic hold: release refused',before['status']=='IN_HOLD' and s2>=400 and get('OH')==before,(s,before['status'],s2))
    s,b=act('RJ','admin','reject-order',{'reason':'x','comment':'x'}); before=get('RJ')
    s2,b2=rel('RJ'); ok('cancelled order: release refused',before['status']=='REJECTED' and s2>=400 and get('RJ')==before,(s,before['status'],s2))
    s,b=rb('RJ',False); s2,b2=rel('RJ'); ok('reopened as standard, then release accepted',s==200 and s2==200 and not mark('RJ'),(s,s2,b2 if s2>=400 else b if s>=400 else ''))
    ok('blocked order release moves the status as before',get('REL')['status']!='NEGATIVE_MARGIN' and not mark('REL'))
    # ---- customer rename and merge into Internal Stock ----
    def db(): return json.load(open(W+'/db.json'))
    def snap(): d=db(); return (d['orders'],d['customers'])
    def cust(i,name): return call('PUT','/api/v1/customers/'+i,'admin',{'name':name})
    def refused_by_hold(label,fn,i):
        before=snap(); s,b=fn(); t=b if isinstance(b,dict) else {}
        ok(label,s==400 and get(i)['internalOrderNumber'] in str(t.get('error','')) and t.get('errorAr') and snap()==before,(s,t.get('error')))
    ok('RN held, no payment',get('RN')['status']=='NEGATIVE_MARGIN' and mark('RN') is True and not get('RN').get('payments'))
    for n in ('Internal Stock','  internal   STOCK '): refused_by_hold('rename held customer to '+repr(n)+' refused',lambda: cust('cuR',n),'RN')
    buy('RN'); ok('RN still not ordered',not ordered('RN'))
    heldback('RN2'); refused_by_hold('rename partless held customer refused',lambda: cust('cuR2','Internal Stock'),'RN2')
    s,b=cust('cuR2','Ren Two B'); ok('ordinary rename accepted, mark kept',s==200 and get('RN2')['customerName']=='Ren Two B' and mark('RN2') is True,(s,b if s>=400 else ''))
    rel('RN2'); s,b=cust('cuR2','Internal Stock'); ok('after release: rename to Internal Stock accepted',s==200 and get('RN2')['customerName']=='Internal Stock',(s,b if s>=400 else ''))
    def merge(into,sec): return call('POST','/api/v1/customers/merge','admin',{'primaryId':into,'secondaryIds':[sec]})
    refused_by_hold('merge held customer into Internal Stock refused',lambda: merge('cuR2','cuM'),'MG')
    s,b=merge('cu1','cuM2'); ok('merge into an ordinary customer accepted, mark kept',s==200 and get('MG2')['customerName']=='Acme Test' and mark('MG2') is True,(s,b if s>=400 else ''))
    heldback('MG'); refused_by_hold('merge partless held customer into Internal Stock refused',lambda: merge('cuR2','cuM'),'MG')
    rel('MG'); s,b=merge('cuR2','cuM'); ok('after release: merge into Internal Stock accepted',s==200 and get('MG')['customerName']=='Internal Stock',(s,b if s>=400 else ''))
    print('%d of %d'%(R[1],R[0]))
finally: stop()
