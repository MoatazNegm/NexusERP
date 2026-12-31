"""FB12390-FB12395 (t157): no part of an outsourcing line starts to owe a supplier; the issued PO number stays readable. Made-up data, run by run.sh."""
import h
from h import *
ONLY=sys.argv[2] if len(sys.argv)>2 else ''
n=[0,0]; OS=[]
def ap(): # what is owed to every supplier together, also one without id or name (h.ap counts s1 only)
    r=call('GET','/api/v1/ap','admin')[1]['bySupplier']; return round(sum(float(x.get('payable') or 0) for x in r),2)
def ok(name,cond,got=''):
    n[1]+=1; n[0]+=bool(cond)
    if not cond: print('FAIL',name,str(got)[:240])
def add(i,lines,st='WAITING_SUPPLIERS'): OS.append(O(i,st,ended(),lines))
def part(i,x,st='NEW',**m): return P(i,st,**dict(dict(id='%s_%s'%(x,i)),**dict(SUP,**m)))
sup=lambda c: c.get('supplierId') or c.get('supplierName')
issue=lambda i,ids,no,**m: act(i,'procurement','issue-po-batch',dict(components=ids,poNumber=no,**m))
def owes(name,do,want,code=200):
    a=ap(); r=do(); ok(name+': answer %d'%code,r[0]==code,r); ok(name+': owed %+d'%want,round(ap()-a,2)==want,(a,ap())); return r

# section A: a new outsourcing line, by itself or in the whole order save
add('A1',[L('A1a',[])]); add('A2',[L('A2a',[part('A2','a')])]); add('A3',[L('A3a',[])])
def A():
    owes('line added',lambda:call('POST','/api/v1/orders/A1/items','management',L('A1n',[part('A1','n',noRfpNeeded=True)],kind='OUTSOURCING')),0,201)
    ok('line added: stored, no supplier',[bool(sup(c)) for c in parts('A1')]==[False],parts('A1'))
    o=get('A2'); o['items'][0].update(id='i_other',productionType='OUTSOURCING'); owes('other line id and type together',lambda:put('A2','management',o),0); ok('no supplier',not sup(parts('A2')[0]),parts('A2'))
    o=get('A3'); o['items'].append(L('A3n',[part('A3','n','ORDERED')],kind='OUTSOURCING')); owes('whole save with a new outsourcing line, part sent as ordered',lambda:put('A3','management',o),0)
# section B: an existing outsourcing line
for x in ['B1','B2']: add(x,[L(x+'a',[part(x,'a','PENDING_OFFER')],kind='OUTSOURCING')])
add('B3',[L('B3a',[part('B3','a','ORDERED',poNumber='PO-OLD')],kind='OUTSOURCING')])
def B():
    l=get('B1')['items'][0]; l['components'].append(part('B1','n')); owes('line edit, part added',lambda:call('PUT','/api/v1/orders/B1/items/'+l['id'],'management',l),0)
    o=get('B2'); o['items'][0]['components'].append(part('B2','n')); owes('order save, part added',lambda:put('B2','management',o),0)
    o=get('B3'); o['items'][0]['components'].append(part('B3','n')); owes('beside an older debt: the debt stays, no new one',lambda:put('B3','management',o),0); ok('the older part keeps its supplier',sup(parts('B3')[0]) and parts('B3')[0]['poNumber']=='PO-OLD',parts('B3'))
# section C: the PO of an awarded outsourcing part
add('C1',[L('C1a',[part('C1','a','AWARDED',noRfpNeeded=False,awardId='aw1')],kind='OUTSOURCING')]); add('C2',[L('C2a',[part('C2','a','AWARDED',noRfpNeeded=False,awardId='aw1')])])
add('C3',[L('C3a',[part('C3','a','AWARDED',noRfpNeeded=False,awardId='aw1')],kind='OUTSOURCING'),L('C3b',[part('C3','b','AWARDED',noRfpNeeded=False,awardId='aw1')])])
def C():
    owes('PO issued',lambda:issue('C1',['a_C1'],'PO-C1',contractNumber='CON-5',contractStartDate='2099-01-01'),0); c=parts('C1')[0]
    ok('number stays on the part, the receiver apart',[c.get(k) for k in ('poNumber','supplierId','issuedPoNumber','issuedToId','issuedToName','contractNumber')]==['PO-C1',None,'PO-C1','s1','Sup One','CON-5'],c)
    owes('saved again',lambda:put('C1','management',get('C1')),0); ok('still kept',parts('C1')[0].get('issuedPoNumber')=='PO-C1',parts('C1'))
    o=get('C2'); o['items'][0]['productionType']='OUTSOURCING'; owes('awarded, then turned to outsourcing',lambda:put('C2','management',o),0); owes('its PO issued',lambda:issue('C2',['a_C2'],'PO-C2'),0)
    owes('one PO for an outsourcing and a manufacturing part: only the second is owed',lambda:issue('C3',['a_C3','b_C3'],'PO-C3'),114); ok('second part as before',parts('C3')[1].get('poNumber')=='PO-C3' and sup(parts('C3')[1]),parts('C3'))
# section D: what reads the number
for x in ['D1','D2','D3','D4']: add(x,[L(x+'a',[part(x,'a','AWARDED',noRfpNeeded=False,awardId='aw1')],kind='OUTSOURCING')])
add('D5',[L('D5a',[part('D5',x,'AWARDED',noRfpNeeded=False,awardId='aw1') for x in 'ab'],kind='OUTSOURCING')])
def Dd():
    issue('D1',['a_D1'],'PO-D1',contractNumber='CON-7'); r=act('D1','management','remove-component',{'itemId':'i_D1a','compId':'a_D1'}); t=str(r[1]); ok('removal refused, number named',r[0]==400 and 'PO-D1' in t,r)
    issue('D2',['a_D2'],'PO-D2'); owes('PO cancelled',lambda:act('D2','procurement','cancel-po-batch',{'sendPoId':parts('D2')[0]['sendPoId'],'reason':'t'}),0); c=parts('D2')[0]; ok('cancelled number recorded',c.get('cancelledPoNumber')=='PO-D2' and not c.get('issuedPoNumber') and not c.get('issuedToId') and not c.get('poNumber'),c)
    issue('D3',['a_D3'],'PO-D3'); owes('reverted to award',lambda:act('D3','procurement','revert-po',{'itemId':'i_D3a','componentId':'a_D3','reason':'t'}),0); c=parts('D3')[0]; ok('AWARDED to its supplier again',[c['status'],c.get('supplierId'),c.get('issuedPoNumber')]==['AWARDED','s1',None],c)
    o=get('D4'); o['items'][0]['components'][0].update(issuedPoNumber='FAKE',issuedToId='s2'); put('D4','management',o); ok('a sent issued number is not stored',not parts('D4')[0].get('issuedPoNumber'),parts('D4'))
    for x in 'ab': issue('D5',[x+'_D5'],'PO-D5'+x)
    o=get('D5'); o['items'][0]['productionType']='TRADING'; r=put('D5','management',o); ok('turned to TRADING: both issued contracts stay',sorted(c.get('poNumber') or '' for c in parts('D5'))==['PO-D5a','PO-D5b'],(r[0],parts('D5')))
# section E: other lines as before, odd data
add('E1',[L('E1a',[part('E1','a','AWARDED',noRfpNeeded=False,awardId='aw1')])]); add('E2',[L('E2a',[part('E2','a','PENDING_OFFER')],kind='OUTSOURCING')])
def Ee():
    owes('manufacturing part: its PO is owed as before',lambda:issue('E1',['a_E1'],'PO-E1'),114); c=parts('E1')[0]; ok('it keeps its supplier and number',[c.get('supplierId'),c.get('poNumber'),c.get('issuedPoNumber')]==['s1','PO-E1',None],c)
    o=get('E2'); o['items'][0]['components']+=[None,part('E2','n',unitCost='50')]; a=ap(); r=put('E2','management',o); ok('empty entry and a cost sent as text: no crash, nothing owed',r[0] in (200,400) and ap()==a,(r[0],ap()-a))
# section F (the critical fault of the second full validation): an issued contract whose cost sheet set RUNNING_OUTSOURCING_CONTRACT stays protected
F_=['F1','F2','F3','F4','F5','F6','F7','F8']
for k,x in enumerate(F_): add(x,[L(x+'a',[part(x,'a','RUNNING_OUTSOURCING_CONTRACT',**dict(dict(poNumber='PO-'+x,issuedPoNumber='PO-'+x,issuedToId='s1',issuedToName='Sup One',supplierId=None,supplierName=None,contractNumber='CON-F',awardId='aw1',sendPoId='g'+x),**({'noRfpNeeded':True} if k%2==0 else {})))],kind='OUTSOURCING'),L(x+'b',[part(x,'b','PENDING_OFFER')])])
def F():
    def save(x,f): o=get(x); f(o['items'][0]); return put(x,'management',o)
    def line(x,f): l=get(x)['items'][0]; f(l); return call('PUT','/api/v1/orders/%s/items/%s'%(x,l['id']),'management',l)
    ways=[('part removed',lambda x:act(x,'management','remove-component',{'itemId':'i_%sa'%x,'compId':'a_'+x})),('order saved without the part',lambda x:save(x,lambda l:l.update(components=[]))),('line saved without the part',lambda x:line(x,lambda l:l.update(components=[]))),
      ('line deleted',lambda x:call('DELETE','/api/v1/orders/%s/items/i_%sa'%(x,x),'management')),('turned to TRADING',lambda x:act(x,'management','set-production-type',{'itemId':'i_%sa'%x,'type':'TRADING'})),('rolled back to Logged',lambda x:act(x,'management','rollback-to-logged',{'reason':'t'})),
      ('price changed',lambda x:save(x,lambda l:l['components'][0].update(unitCost=70))),('awarded again',lambda x:act(x,'procurement','award-tender-batch',{'components':[{'id':'a_'+x,'unitCost':70}],'componentIds':['a_'+x],'supplierId':'s1','supplierName':'Sup One','taxPercent':14}))]
    for x,(name,do) in zip(F_,ways):
        r=owes(name,lambda:do(x),0,400); c=parts(x)[0]; ok(name+': the contract is still there',[c.get('id'),c.get('poNumber'),c.get('unitCost'),c.get('status')]==['a_'+x,'PO-'+x,50,'RUNNING_OUTSOURCING_CONTRACT'],c)
# section G: units of an issued outsourcing contract, allocated from a stock order to another order, are owed to nobody there either
G_=[('G1','OUTSOURCING',2,'2099-01-01'),('G2','MANUFACTURING',2,'2099-01-01'),('G3','TRADING',2,'2099-01-01'),('G4','OUTSOURCING',1,'2026-01-01'),('G5','MANUFACTURING',1,'2026-01-01')]
def stock(x,kind): OS.append(O(x+'s','WAITING_SUPPLIERS',ended(),[L(x+'sa',[part(x+'s','a','AWARDED',noRfpNeeded=False,awardId='aw1')],kind=kind)],customerName='Internal Stock',customerReferenceNumber='STOCK-'+x))
for x,kind,q,start in G_: stock(x,'OUTSOURCING'); add(x+'t',[L(x+'ta',[],kind=kind)],'TECHNICAL_REVIEW')
stock('G6','MANUFACTURING'); add('G6t',[L('G6ta',[])],'TECHNICAL_REVIEW')
def G():
    alloc=lambda x,q:act(x+'t','management','allocate-stock-component',{'itemId':'i_%sta'%x,'stockOrderId':x+'s','stockCompId':'a_%ss'%x,'allocateQty':q,'remainderQty':0})
    entry=lambda x:([c for c in parts(x+'t') if c.get('allocatedFromStockOrderId')] or [{}])[0]
    for x,kind,q,start in G_:
        issue(x+'s',['a_%ss'%x],'PO-'+x,contractNumber='CON-G',contractStartDate=start); owes('%d of 2 allocated to a line of type %s'%(q,kind),lambda:alloc(x,q),0); c=entry(x)
        ok('the record goes with the units',[c.get(k) for k in ('quantity','poNumber','issuedPoNumber','issuedToId','issuedToName','supplierId')]==[q,'PO-'+x,'PO-'+x,'s1','Sup One',None],c)
        owes('saved again',lambda:put(x+'t','management',get(x+'t')),0)
    issue('G6s',['a_G6s'],'PO-G6'); owes('a real supplier PO allocated: owed once, as before',lambda:alloc('G6',2),0); c=entry('G6'); ok('it keeps its supplier, no record',[c.get('poNumber'),c.get('supplierId'),'issuedPoNumber' in c]==['PO-G6','s1',False],c)
try:
    h.start(OS)
    for k,f in [('A',A),('B',B),('C',C),('D',Dd),('E',Ee),('F',F),('G',G)]:
        if not ONLY or k in ONLY: f()
finally: h.stop()
print('%d of %d cases passed'%tuple(n))
sys.exit(n[0]!=n[1])
