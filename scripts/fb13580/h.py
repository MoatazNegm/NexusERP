"""Private-server harness (made-up data only). Run inside unshare -m -n (see run.sh)."""
import json,os,subprocess,sys,time,signal,urllib.request,urllib.error
DEFSRC=None
SETTINGS={}
W='.'; LOG=sys.stderr
ROLES=['admin','management','sourcing','order_management','planning','procurement','finance','inventory','sales']
KEY=lambda r:'madeup-key-'+r
users=[{'id':'u_'+r,'username':'t_'+r,'name':r,'roles':[r],'groupIds':[]} for r in ROLES]
keys=[{'name':r,'username':'t_'+r,'key':KEY(r),'allowLive':True,'roles':[r]} for r in ROLES]
T='2026-12-02T08:00:00.000Z'
END='Technical study finalized and pushed to Procurement'
def E(msg,status,ts='2026-12-01T08:00:00.000Z'): return {'timestamp':ts,'message':msg,'status':status,'user':'seed'}
ended=lambda: [E('Order acquisition recorded','LOGGED'),E(END,'WAITING_SUPPLIERS',T)]
opened=lambda: [E('Order acquisition recorded','LOGGED')]
def P(i,status='NEW',**m):
    p={'id':'c_'+i,'description':'Widget '+i,'quantity':2,'unit':'pcs','unitCost':50,'taxPercent':14,'source':'PROCUREMENT','status':status,'componentNumber':'CMP-'+i}
    if status is None: del p['status']
    p.update(m); return p
def L(i,parts,price=1000,kind='MANUFACTURING',**m):
    l={'id':'i_'+i,'description':'Widget '+i,'quantity':2,'unit':'pcs','pricePerUnit':price,'taxPercent':14,'productionType':kind,'isAccepted':True,'logs':[],'components':parts}
    l.update(m); return l
def O(i,status,logs,lines,**more):
    o={'id':i,'internalOrderNumber':'INT-'+i,'customerName':'Acme Test','customerReferenceNumber':'PO-'+i,'orderDate':'2026-12-01','dataEntryTimestamp':'2026-12-01T08:00:00Z','status':status,'items':lines}
    if logs is not None: o['logs']=logs
    o.update(more); return o
SUP=dict(supplierId='s1',supplierName='Sup One')
PROC=None
def start(orders,src=None,inventory=None,payments=None):
    global PROC,W,LOG
    W=sys.argv[1]; LOG=open(W+'/log.txt','a'); src=src or DEFSRC
    db={'settings':[{'id':'system_settings','minimumMarginPct':15,**SETTINGS}],'modules':[],'users':users,'userGroups':[],'orders':orders,
        'customers':[{'id':'cu1','name':'Acme Test','logs':[]}],'suppliers':[{'id':'s1','name':'Sup One','priceList':[],'logs':[]}],
        'inventory':inventory or [{'id':'inv1','sku':'W','description':'Stock widget','quantityInStock':10,'quantityReserved':0,'lastCost':50,'unit':'pcs'}],
        'procurement':[],'notifications':[],'ledger':[],'supplierPayments':payments or []}
    open(W+'/db.json','w').write(json.dumps(db)); run(src)
def run(src=None):
    global PROC
    src=src or DEFSRC
    env={'PATH':os.environ['PATH'],'HOME':W,'TMPDIR':W,'DB_PATH':W+'/db.json','UPLOADS_PATH':W+'/uploads','PORT':'3999','TURSO_ENABLED':'0','NEXUS_API_KEYS':json.dumps(keys)}
    PROC=subprocess.Popen(['node','server.js'],cwd=src or W+'/src',env=env,stdout=open(W+'/server.log','w'),stderr=subprocess.STDOUT)
    for _ in range(120):
        try:
            if call('GET','/api/v1/orders','admin')[0]==200: return
        except Exception: pass
        time.sleep(0.5)
    raise SystemExit('server did not start')
def stop():
    if PROC:
        PROC.send_signal(signal.SIGTERM)
        try: PROC.wait(10)
        except Exception: PROC.kill()
def call(m,path,role,body=None):
    h={'Content-Type':'application/json','x-api-key':KEY(role)}
    q=urllib.request.Request('http://127.0.0.1:3999'+path,method=m,data=None if body is None else json.dumps(body).encode(),headers=h)
    try:
        with urllib.request.urlopen(q,timeout=20) as r: s,b=r.status,json.loads(r.read() or 'null')
    except urllib.error.HTTPError as e:
        s=e.code; t=e.read().decode()
        try: b=json.loads(t)
        except Exception: b=t[:200]
    LOG.write('%s %s %s -> %s %s\n'%(role,m,path,s,(b.get('error','') if isinstance(b,dict) else '')[:300])); return s,b
def orders(): return json.load(open(W+'/db.json'))['orders']
def get(i): return [o for o in orders() if o['id']==i][0]
def act(i,role,a,pl={}): return call('POST','/api/v1/orders/%s/dispatch-action'%i,role,{'action':a,'payload':pl})
def put(i,role,body): return call('PUT','/api/v1/orders/'+i,role,body)
def parts(i): return [c for x in get(i)['items'] for c in (x.get('components') or []) if c]
def ap():
    s,b=call('GET','/api/v1/ap','admin')
    r=[x for x in b.get('bySupplier',[]) if x.get('supplierId')=='s1']
    return round(float(r[0].get('payable',0)),2) if r else 0
def brief(c): return '%s/%s%s%s%s'%(c.get('source'),c.get('status'),' sup' if c.get('supplierId') else '',' po' if c.get('poNumber') else '',' rq%s'%c['receivedQty'] if c.get('receivedQty') else '')
