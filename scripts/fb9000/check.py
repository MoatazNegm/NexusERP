"""t132 sheet FB9000-FB9007: putting a part back to pending drops the old supplier. Made-up data only.
Run: bash scripts/fb9000/run.sh <tree>"""
import os,sys
sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','fb7800'))
import h
h.DEFSRC=sys.argv[2]
from h import *
REVERT={'status':'PENDING_OFFER','unitCost':0}                      # Reset Award (undefined fields are not sent)
RESET={'status':'PENDING_OFFER','rfpSupplierIds':[]}                # Reset of a sent RFP
TICK={'noRfpNeeded':True,'status':'RUNNING_OUTSOURCING_CONTRACT'}
UNTICK={'noRfpNeeded':False,'status':'PENDING_OFFER'}
def part(i,status,**m):
    d=dict(quantity=2,unitCost=100,awardId='a_'+i,**SUP); d.update(m); return P(i,status,**d)
def order(i,status,kind='OUTSOURCING',**m): return O(i,'WAITING_SUPPLIERS',ended(),[L(i,[part(i,status,**m)],kind=kind)])
def upd(o,u): return act(o,'admin','update-component',{'itemId':'i_'+o,'compId':'c_'+o,'updates':u})[0]
def state(o):
    c=parts(o)[0]; return (c.get('supplierId') or '-', c.get('awardId') or '-')
def owed(): return ap()
res={}
def check(i,got,want):
    res.setdefault(i,[]).append(got==want); print(i,'PASS' if got==want else 'FAIL','got',got,'want',want)
NONE=('-','-')
orders=[order('R1','AWARDED'),order('R2','RFP_SENT'),order('R3','RUNNING_OUTSOURCING_CONTRACT',noRfpNeeded=True),
        order('R4','PENDING_OFFER'),order('R5','AWARDED',kind='TRADING'),order('R6','AWARDED'),order('R7','AWARDED'),order('R8','AWARDED',receivedQty=1)]
try:
    start(orders)
    total=owed()
    def delta(): return round(owed()-total,2)
    def step(i,o,u,code,st,d):
        global total
        total=owed(); got=upd(o,u); check(i,(got,state(o),delta()),(code,st,d))
    step('FB9000','R1',REVERT,200,NONE,0); step('FB9000','R1',TICK,200,NONE,0); step('FB9000','R1',{'unitCost':50},200,NONE,0)
    step('FB9001','R2',RESET,200,NONE,0); step('FB9001','R2',TICK,200,NONE,0); step('FB9001','R2',{'unitCost':50},200,NONE,0)
    step('FB9002','R3',UNTICK,400,('s1','a_R3'),0); step('FB9002','R3',TICK,200,('s1','a_R3'),0)
    step('FB9003','R3',REVERT,400,('s1','a_R3'),0); step('FB9003','R3',RESET,400,('s1','a_R3'),0)
    step('FB9004','R4',TICK,200,('s1','a_R4'),228)
    step('FB9005','R5',REVERT,200,NONE,0); step('FB9005','R5',TICK,200,NONE,0); step('FB9005','R5',{'unitCost':50},200,NONE,0)
    step('FB9006','R6',dict(REVERT,supplierId='s2',supplierName='Sup Two'),200,('s2','a_R6'),0)
    step('FB9007','R7',{'description':'Renamed'},200,('s1','a_R7'),0); step('FB9007','R8',REVERT,200,('s1','a_R8'),0)
finally:
    stop()
ok=sum(all(v) for v in res.values())
print('t132: %d of %d passed'%(ok,len(res))); sys.exit(0 if ok==len(res)==8 else 1)
