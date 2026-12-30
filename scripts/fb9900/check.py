# FB9900-FB9907: start-up repair of NEGATIVE_MARGIN orders with odd stored history (made-up data only).
import json,time,copy,h
NM='NEGATIVE_MARGIN'
def O(i,logs='__none__',lines=None,**m):
    o={'id':i,'internalOrderNumber':'INT-'+i,'customerName':'Acme Test','customerReferenceNumber':'PO-'+i,'orderDate':'2026-12-01',
       'dataEntryTimestamp':'2026-12-01T08:00:00Z','status':NM,'items':lines or [],'payments':[]}
    if logs!='__none__': o['logs']=logs
    o.update(m); return o
ACC=[{'id':'l1','description':'Widget','quantity':1,'unit':'pcs','pricePerUnit':10,'productionType':'MANUFACTURING','isAccepted':True,'logs':[],'components':[]}]
TEXT='made-up text'; OBJ={'note':'x'}
odd={'text':TEXT,'object':OBJ,'number':7,'true':True}
empty={'absent':'__none__','null':None,'blank':'','zero':0,'false':False}
lst=[{'timestamp':'2026-12-01T08:00:00.000Z','message':'earlier','status':'LOGGED','user':'seed'},'old line']
orders=[O('t_'+k,v) for k,v in odd.items()]+[O('e_'+k,v) for k,v in empty.items()]+[O('list',lst)]
orders+=[O('b_text',TEXT,blanketOrder=True),O('b_num',7,ACC,blanketOrder=True),O('after')]  # t193: a contractId that names no stored contract is free text, so the flag makes it a blanket
skip=[O('s_logged',TEXT,status='LOGGED'),O('s_cost',True,[{'id':'l2','description':'W','quantity':1,'pricePerUnit':100,'logs':[],'components':[{'id':'c1','quantity':2,'unitCost':5}]}])]
fails=[]
def ok(tag,cond,why):
    if not cond: fails.append(tag+': '+why)
def hist(o):  # history without the audit's own alert lines
    l=o.get('logs'); return [x for x in l if not (isinstance(x,dict) and str(x.get('message','')).startswith('[SYSTEM]'))] if isinstance(l,list) else l
def server_up(): return h.PROC.poll() is None and h.call('GET','/api/health','admin')[0]==200
try:
    # records the repair does not apply to, alone: nothing changes
    h.start(copy.deepcopy(skip)); time.sleep(2)
    d={o['id']:o for o in h.orders()}
    for o in skip:
        # t156: a kept value that is no list stays first in a list once the audit adds its own alert line
        kept=o['logs'] if isinstance(o['logs'],list) or d[o['id']].get('logs')==o['logs'] else [o['logs']]
        ok('FB9904',d[o['id']]['status']==o['status'] and hist(d[o['id']])==kept,o['id']+' changed')
    h.stop()
    h.start(copy.deepcopy(orders))
    time.sleep(2)
    d={o['id']:dict(o,logs=hist(o)) if 'logs' in o else o for o in h.orders()}
    def entry(i,st='LOGGED'):
        l=d[i]['logs']; return isinstance(l,list) and l[-1].get('user')=='System' and l[-1].get('status')==st and d[i]['status']==st
    for k,v in odd.items():
        tag='FB9900' if k=='text' else 'FB9901'
        l=d['t_'+k].get('logs')
        ok(tag,entry('t_'+k) and len(l)==2 and l[0]==v and type(l[0])==type(v),'%s history not kept first'%k)
    for k,v in empty.items():
        l=d['e_'+k].get('logs'); keep=k in ('zero','false')  # t156: 0 and false are stored values and are kept first
        ok('FB9902',entry('e_'+k) and len(l)==(2 if keep else 1) and (not keep or (l[0]==v and type(l[0])==type(v))),'%s history'%k)
    ok('FB9903',entry('b_text') and d['b_text']['logs'][0]==TEXT and len(d['b_text']['logs'])==2,'blanket text')
    ok('FB9903',entry('b_num','TECHNICAL_REVIEW') and d['b_num']['logs'][0]==7,'blanket accepted line, number')
    ok('FB9903',entry('after'),'record after odd ones')
    ok('FB9904',entry('list') and d['list']['logs'][:2]==lst and len(d['list']['logs'])==3,'list history')
    # readers: order list, reports and finance screens over the repaired records
    for p in ['/api/v1/orders','/api/v1/reports/orders','/api/v1/finance/operations-log','/api/v1/finance/position',
              '/api/v1/finance/treasury-report','/api/v1/finance/money-accounts','/api/v1/finance/account-status?type=customer&id=cu1']:
        s,_=h.call('GET',p,'admin'); ok('FB9906',s<500,'%s -> %s'%(p,s))
    ok('FB9906',server_up(),'server down after reads')
    srv=open(h.W+'/server.log').read()
    ok('FB9907','Unhandled error in initial audit' not in srv and 'TypeError' not in srv,'error in server log')
    h.stop()
    before={o['id']:hist(o) for o in h.orders()}
    # second start on the repaired file
    saved=h.orders(); h.start(saved); time.sleep(2)
    after={o['id']:hist(o) for o in h.orders()}
    ok('FB9905',server_up() and before==after,'second start changed history')
except SystemExit as e:
    fails.append('FB9900: '+str(e))
    for t in ['FB990%d'%i for i in range(1,8)]: fails.append(t+': '+str(e))
finally:
    h.stop()
bad=sorted({f.split(':')[0] for f in fails})
print('%d of 8 passed'%(8-len(bad)))
for f in fails[:12]: print(' FAIL',f)
