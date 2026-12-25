"""Screen check of the release button (made-up data, private no-network sandbox): python3 ui.py <work dir with src/dist>"""
import sys, json, time
from h import *
from playwright.sync_api import sync_playwright
W=sys.argv[1]; R=[0,0]
def ok(n,c,x=''):
    R[0]+=1; R[1]+=bool(c); print('PASS' if c else 'FAIL',n,'' if c else x)
def mk(i,price=10,**m): return O(i,'TECHNICAL_REVIEW',opened(),[L(i,[P(i)],price=price)],**m)
start([mk('BLK'),mk('RET'),mk('HLD'),mk('EXM'),mk('NVR',1000)])
def prep(i):
    c='c_'+i
    act(i,'admin','finalize-study'); act(i,'admin','send-rfp-batch',{'components':[c],'supplierIds':['s1']}); act(i,'admin','award-tender-batch',{'components':[{'id':c,'unitCost':50}],'supplierId':'s1','supplierName':'Sup One'})
def back(i):
    act(i,'admin','rollback-to-logged',{'reason':'x','comment':'x','isBlanket':False}); o=get(i); [x.update(isAccepted=True) for x in o['items']]; put(i,'admin',o)
try:
    for i in ('BLK','RET','HLD','EXM','NVR'): prep(i)
    back('RET'); back('HLD'); put('HLD','admin',dict(get('HLD'),status='IN_HOLD'))
    back('EXM')
    d=json.load(open(W+'/db.json'))
    for o in d['orders']:
        if o['id']=='EXM': o['blanketOrder']=True   # an exempt record that still carries the mark (made by hand)
    open(W+'/db.json','w').write(json.dumps(d))
    ok('setup: marks',[get(i).get('marginHoldOpen') for i in ('BLK','RET','HLD','EXM','NVR')]==[True,True,True,True,None],[(get(i)['status'],get(i).get('marginHoldOpen')) for i in ('BLK','RET','HLD','EXM','NVR')])
    with sync_playwright() as p:
        br=p.chromium.launch(channel='chromium',args=['--no-sandbox']); pg=br.new_page(viewport={'width':1600,'height':900})
        def route(r):
            u=r.request.url
            if not u.startswith('http://127.0.0.1:3999') and not u.startswith('http://localhost:3999'): return r.abort()
            h=dict(r.request.headers); h['x-api-key']=KEY('admin'); r.continue_(headers=h)
        pg.route('**/*',route)
        user=[u for u in d['users'] if u['id']=='u_admin'][0]
        pg.add_init_script("localStorage.setItem('nexus_user', %s); localStorage.setItem('nexus_lang_global','en')" % json.dumps(json.dumps(user)))
        pg.goto('http://127.0.0.1:3999/',wait_until='domcontentloaded')
        errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)[:200])); pg.on('console',lambda m: errs.append(m.text[:200]) if m.type=='error' else None)
        pg.locator('i.fa-hand-holding-dollar').first.wait_for(state='attached',timeout=30000)
        pg.locator('i.fa-hand-holding-dollar').first.dispatch_event('click')   # sidebar: Finance Operations (icon font is not loaded offline)
        if errs: print('ERR',errs[:4])
        btn='button[title="Force Margin Authorization"]'
        def row(i): return pg.locator('tr',has_text='INT-'+i).first
        try: row('RET').wait_for(timeout=20000)
        except Exception as e:
            pg.screenshot(path=W+'/screen.png'); raise
        for i,n in (('BLK',1),('RET',1),('HLD',0),('EXM',0),('NVR',0)):
            ok('%s (%s): release button %s'%(i,get(i)['status'],'shown' if n else 'absent'),row(i).locator(btn).count()==n,row(i).locator(btn).count())
        pg.screenshot(path=W+'/screen.png')
        st=get('RET')['status']
        row('RET').locator(btn).click()
        box=pg.locator('textarea').last; box.fill('agreed by test')
        pg.get_by_test_id('decision-confirm').click(timeout=8000)
        for _ in range(20):
            if not get('RET').get('marginHoldOpen'): break
            time.sleep(0.5)
        ok('screen release: mark gone, status unchanged',not get('RET').get('marginHoldOpen') and get('RET')['status']==st,(get('RET')['status'],get('RET').get('marginHoldOpen')))
        for _ in range(60):
            if row('RET').locator(btn).count()==0: break
            time.sleep(0.5)
        left=row('RET').locator(btn).count()
        if left:
            pg.screenshot(path=W+'/after.png'); print('ERR after',errs[:4]); pg.reload(); pg.locator('i.fa-hand-holding-dollar').first.wait_for(state='attached',timeout=30000); pg.locator('i.fa-hand-holding-dollar').first.dispatch_event('click'); row('RET').wait_for(timeout=30000)
            print('after reload: buttons on RET',row('RET').locator(btn).count())
        ok('button gone after release (no reload)',left==0,left)
        br.close()
    print('%d of %d'%(R[1],R[0]))
finally: stop()
