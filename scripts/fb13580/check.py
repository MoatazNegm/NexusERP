"""FB13580-FB13587 (t249, t252): a cost sheet file that an order line referred to can always be found again. Made-up data only."""
import base64,h,copy,os,json,datetime,urllib.request
def B(cost): return 'data:text/csv;base64,'+base64.b64encode(('Name,Total Cost,Total Invoice\nAlpha Beta,%d,%d\nTotal,%d,%d\n'%(cost,cost*2,cost,cost*2)).encode()).decode()
DIR='uploads/cost_sheets/'; OLD=DIR+'old.csv'
def rec(i,f=None,**m): return dict(dict(id='cs_'+i,fileName=i+'.csv',uploadedAt='2026-11-02T10:00:00.000Z',fileData=f or DIR+i+'.csv',workingResourceCount=1,realCost=100,invoiceTotal=114,monthLabel='Nov 2026'),**m)
def order(n,**m):
    d=dict(costSheets=[rec('a'),rec('b')],costSheetFile=OLD,costSheetFileName='old.csv',workingResourceCount=1,realCost=100,invoiceTotal=114); d.update(m)
    return h.O('o'+n,'WAITING_SUPPLIERS',h.ended(),[h.L(n,[h.P(n)],kind='OUTSOURCING',**d)])
ok=bad=0
def T(name,cond,info=''):
    global ok,bad
    if cond: ok+=1
    else: bad+=1; print('FAIL',name,str(info)[:300])
line=lambda n:h.get('o'+n)['items'][0]
live=lambda l:[r['fileData'] for r in l.get('costSheets') or [] if r]
gone=lambda l:[r['fileData'] for r in l.get('removedCostSheets') or [] if r and r.get('fileData')]
files=lambda l:{f for f in [l.get('costSheetFile'),*live(l),*gone(l)] if f}
def iso(s):
    try: datetime.datetime.strptime(s,'%Y-%m-%dT%H:%M:%S.%fZ'); return True
    except Exception: return False
marks=lambda l:all(r.get('removedBy') and iso(r.get('removedAt')) for r in l.get('removedCostSheets') or [])
def nothing_lost(name,n,was,s):
    a=line(n); T(name+': accepted',s==200,s); T(name+': every older file is still named',files(was)<=files(a),sorted(files(was)-files(a))); T(name+': marked with who and when',gone(a) and marks(a),a.get('removedCostSheets')); T(name+': nothing twice',len(gone(a))==len(set(gone(a))),gone(a)); return a
act=lambda n,a,**p:h.act('o'+n,'admin',a,dict(itemId='i_'+n,**p))
def osave(n,**m):
    o=h.get('o'+n); l=o['items'][0]
    for k,v in m.items():
        if v is KeyError: l.pop(k,None)
        else: l[k]=v
    return h.put('o'+n,'admin',o)[0]
lsave=lambda n,**m:h.call('PUT','/api/v1/orders/o%s/items/i_%s'%(n,n),'admin',m)[0]
def fetch(p):
    try:
        with urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:3999/'+p,headers={'x-api-key':h.KEY('admin')}),timeout=20) as r: return r.read()
    except Exception as e: return repr(e).encode()
named=dict(costSheetFile=DIR+'b.csv',costSheetFileName='b.csv')
def part1():
    seed=[order('%d'%n) for n in range(1,5)]+[order('5',**named),order('6'),order('7',costSheets=[rec('a')])]+[order('%d'%n) for n in range(20,40)]
    h.start(copy.deepcopy(seed))
    # FB13580 remove a record
    for n,r,cur,left in (('1','b','a',['a']),('2','a','b',['b'])):
        was=line(n); logs=len(h.get('o'+n)['logs']); s,_=act(n,'delete-cost-sheet-record',recordId='cs_'+r); a=nothing_lost('remove '+r,n,was,s)
        T('remove %s: the last record is current'%r,a['costSheetFile']==DIR+cur+'.csv' and live(a)==[DIR+x+'.csv' for x in left],(a['costSheetFile'],live(a)))
        T('remove %s: both are in the removed list, the old file with its name'%r,[x['fileName'] for x in a.get('removedCostSheets',[])]==[r+'.csv','old.csv'],gone(a))
        T('remove %s: figures as before'%r,(a['workingResourceCount'],a['realCost'],a['invoiceTotal'],a['components'][0]['realCost'])==(1,100,114,100),a['realCost'])
        T('remove %s: one log line'%r,sum('Cost sheet record deleted' in x['message'] for x in h.get('o'+n)['logs'])==1 and len(h.get('o'+n)['logs'])>logs)
    was=line('5'); s,_=act('5','delete-cost-sheet-record',recordId='cs_b'); a=line('5'); T('a named current file is kept once',s==200 and gone(a)==[DIR+'b.csv'],gone(a))
    for n,r in (('6','cs_zz'),('7','cs_a')):
        was=line(n); s,_=act(n,'delete-cost-sheet-record',recordId=r); T('refused removal %s changes nothing'%r,s>=400 and line(n)==was,s)
    # FB13582 / FB13583 saves
    cases=[('another file',dict(costSheetFile=DIR+'new.csv',costSheetFileName='new.csv'),[OLD]),('an empty file',dict(costSheetFile=''),[OLD]),('no file',dict(costSheetFile=None),[OLD]),('a shorter list',dict(costSheets=[rec('b')]),[DIR+'a.csv']),('an empty list and no file',dict(costSheets=[],costSheetFile=None),[DIR+'a.csv',DIR+'b.csv',OLD])]
    for base,save,what in ((20,osave,'order save'),(30,lsave,'line save')):
        for k,(nm,m,want) in enumerate(cases):
            n=str(base+k); was=line(n); a=nothing_lost('%s, %s'%(what,nm),n,was,save(n,**m)); T('%s, %s: exactly what left the line'%(what,nm),gone(a)==want,gone(a))
            save(n,**m); T('%s, %s: a second save adds nothing'%(what,nm),gone(line(n))==want,gone(line(n)))
            T('%s, %s: the caller can not clear it'%(what,nm),save(n,removedCostSheets=[])==200 and gone(line(n))==want,gone(line(n)))
        n=str(base+5); s,o=h.call('GET','/api/v1/orders/o'+n,'admin'); o=o if s==200 else [x for x in h.call('GET','/api/v1/orders','admin')[1] if x['id']=='o'+n][0]; was=line(n)
        s=h.put('o'+n,'admin',o)[0] if base==20 else lsave(n,**o['items'][0]); a=line(n); T(what+': an unchanged save from the screen keeps all and adds nothing',s==200 and files(a)==files(was) and 'removedCostSheets' not in a,(s,gone(a)))
    n='26'; was=line(n); s=osave(n,costSheets=KeyError,costSheetFile=KeyError); a=nothing_lost('order save without the fields',n,was,s)
    n='36'; s=lsave(n,description='Renamed'); a=line(n); T('line save without the fields',s==200 and a['costSheetFile']==OLD and live(a)==[DIR+'a.csv',DIR+'b.csv'] and 'removedCostSheets' not in a,a)
    # FB13585 after a restart
    before={n:line(n) for n in ('1','2','24','34')}; h.stop(); h.run()
    T('after a restart all is as it was',all(line(n)==v for n,v in before.items()))
    s,l=h.call('GET','/api/v1/orders','admin'); o=[x for x in l if x['id']=='o1'][0]; T('the order the app answers names the old file',OLD in gone(o['items'][0]),gone(o['items'][0]))
    T('an order nobody touched is unchanged',{k:line('3')[k] for k in ('costSheets','costSheetFile','costSheetFileName','realCost')}=={k:seed[2]['items'][0][k] for k in ('costSheets','costSheetFile','costSheetFileName','realCost')} and 'removedCostSheets' not in line('3'))
    h.stop()
def part2():
    # FB13581 a store of version 7: files inside the record; its upgrade gives the current file and the record of the same sheet two paths
    h.SETTINGS={'dbSchemaVersion':7}; h.start([order('8',costSheets=[rec('a',B(100)),rec('b',B(300))],costSheetFile=B(300),costSheetFileName='b.csv')])
    h.call('GET','/api/v1/orders','admin'); was=line('8'); T('upgrade: files on disk, the current one is named by no record',all(f.startswith(DIR) for f in files(was)) and was['costSheetFile'] not in live(was),files(was))
    s,_=act('8','delete-cost-sheet-record',recordId='cs_b'); a=nothing_lost('remove after the upgrade','8',was,s); T('figures of the last sheet',(a['realCost'],a['invoiceTotal'],a['components'][0]['unitCost'])==(100,200,100),a['realCost'])
    T('its file can be opened',b'Alpha Beta' in fetch(was['costSheetFile']),fetch(was['costSheetFile'])[:80])
    # FB13584 the whole life of a line by the screens' own calls
    seen=set()
    def step(nm,s):
        l=line('8'); seen.update(files(l)); T('life: '+nm,s==200 and seen<=files(l),(s,sorted(seen-files(l))))
    up=lambda c,**m:act('8','upload-cost-sheet',costSheetFile=B(c) if c else None,costSheetFileName='s%d.csv'%c if c else None,**m)[0]
    step('start',200); step('upload',up(400)); step('upload again',up(500)); step('remove the newest',act('8','delete-cost-sheet-record',recordId=line('8')['costSheets'][-1]['id'])[0])
    step('save another file',lsave('8',costSheetFile=DIR+'hand.csv',costSheetFileName='hand.csv')); step('remove the newest',act('8','delete-cost-sheet-record',recordId=line('8')['costSheets'][-1]['id'])[0])
    step('clear',up(0)); step('replace wrong data',up(600,replaceWrongData=True)); step('save without the file',osave('8',costSheetFile=None)); step('upload',up(700))
    l=line('8'); T('life: the line shows the last two sheets',len(live(l))==2 and l['costSheetFile']==live(l)[-1] and l['realCost']==700,(live(l),l['realCost']))
    T('life: every uploaded file can still be opened',all(b'Alpha Beta' in fetch(f) for f in seen if not f.endswith('hand.csv')))
    h.stop()
def part3():
    # FB13586 older orders hold a cost sheet and its history on the order itself
    ORD=DIR+'ord.csv'; own=dict(costSheets=[rec('o1'),rec('o2')],costSheetFile=ORD,costSheetFileName='ord.csv')
    def oo(n,**m): o=order(n); o.update(own); o.update(m); return o
    # FB13587 older histories with empty or odd entries
    odd=[('50',dict(costSheets=[None,rec('a'),rec('b')])),('51',dict(costSheets=[rec('a'),rec('b'),None])),('52',dict(costSheets=[None])),('53',dict(costSheets={'old':'by hand'})),('54',dict(costSheets=[DIR+'plain.csv',rec('a'),rec('b')],removedCostSheets=[None]))]
    h.SETTINGS={}; h.start([oo('40'),oo('41'),oo('42'),oo('43',costSheetFile=DIR+'o2.csv',removedCostSheets=[rec('x')])]+[order(n,**m) for n,m in odd])
    o_=lambda n:h.get('o'+n)
    was=o_('40'); s,_=h.put('o40','admin',dict(was,costSheets=[],costSheetFile=None)); a=o_('40'); T('order itself: accepted',s==200,s)
    T('order itself: emptied by a save, all is kept in order',gone(a)==[DIR+'o1.csv',DIR+'o2.csv',ORD] and marks(a),gone(a)); T('order itself: the old file with its name',(a.get('removedCostSheets') or [{}])[-1].get('fileName')=='ord.csv')
    s,_=h.put('o40','admin',dict(a,costSheets=[],costSheetFile=None)); T('order itself: a second save adds nothing',s==200 and gone(o_('40'))==gone(a),gone(o_('40')))
    for nm,v in (('empty',[]),('null',None),('made up',[rec('z')])):
        s,_=h.put('o40','admin',dict(o_('40'),removedCostSheets=v)); T('order itself: the caller can not change the list (%s)'%nm,s==200 and gone(o_('40'))==gone(a),gone(o_('40')))
    s,_=h.put('o41','admin',o_('41')); T('order itself: an unchanged save adds nothing',s==200 and 'removedCostSheets' not in o_('41') and files(o_('41'))=={DIR+'o1.csv',DIR+'o2.csv',ORD})
    s,_=h.put('o42','admin',dict(o_('42'),costSheets=[rec('o2')])); T('order itself: a shorter history',s==200 and gone(o_('42'))==[DIR+'o1.csv'] and o_('42')['costSheetFile']==ORD,gone(o_('42')))
    s,_=h.put('o43','admin',dict(o_('43'),costSheets=[rec('o1')],costSheetFile=None)); T('order itself: after what was there, a named file once',s==200 and gone(o_('43'))==[DIR+'x.csv',DIR+'o2.csv'],gone(o_('43')))
    stored=lambda n,t:t in json.dumps(line(n))
    for n,_m in odd:
        was=line(n); s,b=act(n,'upload-cost-sheet',costSheetFile=B(900),costSheetFileName='new.csv'); a=line(n)
        T('odd history %s: an upload is accepted and is the current sheet'%n,s==200 and a['costSheetFileName']=='new.csv' and a['realCost']==900,(s,b if s!=200 else ''))
        T('odd history %s: nothing is lost'%n,all(stored(n,t) for t in ([OLD]+[DIR+x+'.csv' for x in ('a','b','plain') if DIR+x+'.csv' in json.dumps(was)]+(['by hand'] if n=='53' else []))),a.get('removedCostSheets'))
    for n in ('50','51','54'):
        s,b=act(n,'delete-cost-sheet-record',recordId='cs_b'); a=line(n); T('odd history %s: a record can be removed'%n,s==200 and DIR+'b.csv' in gone(a) and a['costSheetFileName']=='new.csv',(s,b if s!=200 else ''))
        s,b=act(n,'upload-cost-sheet',costSheetFile=B(950),costSheetFileName='right.csv',replaceWrongData=True); a=line(n); T('odd history %s: replace keeps all'%n,s==200 and len(live(a))==1 and all(stored(n,t) for t in (OLD,DIR+'a.csv',DIR+'b.csv','new.csv')),(s,gone(a)))
    was=line('51'); s,_=act('51','delete-cost-sheet-record',recordId=was['costSheets'][0]['id']); T('odd history: the only record left can not be removed',s>=400 and line('51')==was,s)
    log=open(h.W+'/server.log').read(); T('no program error in the server log','TypeError' not in log and 'ReferenceError' not in log)
    h.stop()
try: part1(); part2(); part3()
finally: h.stop()
print('%d of %d passed'%(ok,ok+bad)+('  ALL OK' if not bad else ''))
