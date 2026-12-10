# made-up data only
TREASURY = {
 "from":"2026-12-01","to":"2026-12-10",
 "accounts":[
  {"id":"cash1","kind":"cash","name":"Main cash box","nameAr":"الخزينة الرئيسية","active":True,"openingBalance":1000,"entered":500.5,"paid":200.25,"closingBalance":1300.25,"movementCount":3,
   "movements":[
     {"day":"2026-12-02","source":"MANUAL","amount":500.5,"description":"Cash sale","entered":500.5,"paid":0,"balance":1500.5},
     {"day":"2026-12-04","source":"MANUAL","amount":-100.25,"description":"Stationery","entered":0,"paid":100.25,"balance":1400.25},
     {"day":"2026-12-06","source":"MANUAL","amount":-100,"description":"Taxi","entered":0,"paid":100,"balance":1300.25}]},
  {"id":"bank1","kind":"bank","name":"Made Up Bank","nameAr":"بنك وهمي","active":True,"openingBalance":5000,"entered":0,"paid":0,"closingBalance":5000,"movementCount":0,"movements":[]},
  {"id":"bank2","kind":"bank","name":"Second Bank","nameAr":"البنك الثاني","active":False,"openingBalance":0,"entered":2500,"paid":0,"closingBalance":2500,"movementCount":1,
   "movements":[{"day":"2026-12-05","source":"MANUAL","amount":2500,"description":"Transfer in","entered":2500,"paid":0,"balance":2500}]}
 ],
 "totals":{"openingBalance":6000,"entered":3000.5,"paid":200.25,"closingBalance":8800.25},
 "cashBank":{"openingBalance":6000,"entered":3000.5,"paid":200.25,"closingBalance":8800.25}
}
MONEY_ACCOUNTS={"accounts":[{"id":"cash1","kind":"cash","name":"Main cash box","nameAr":"الخزينة الرئيسية","active":True},{"id":"bank1","kind":"bank","name":"Made Up Bank","nameAr":"بنك وهمي","active":True}],"canEdit":False}
def item(q,p,comps): return {"id":"i","quantity":q,"pricePerUnit":p,"description":"Made-up line","components":comps}
def comp(q,u,st="ORDERED",src="PROCUREMENT"): return {"quantity":q,"unitCost":u,"status":st,"source":src}
ORDERS=[
 {"id":"o1","internalOrderNumber":"MU-001","customerName":"Made Up Co","status":"LOGGED","currency":"L.E.","items":[item(3,1000,[comp(3,200)])],"orderDate":"2026-12-01"},
 {"id":"o2","internalOrderNumber":"MU-002","customerName":"Made Up Co","status":"DELIVERED","currency":"L.E.","invoiceNumber":"INV-2","items":[item(2,2500.5,[comp(2,900.25)])],"orderDate":"2026-11-20"},
 {"id":"o3","internalOrderNumber":"MU-003","customerName":"Other Made Up","status":"FULFILLED","currency":"EUR","conversionRate":50,"items":[item(1,400,[comp(1,150,"NEW")])],"orderDate":"2026-12-03"},
 {"id":"o5","internalOrderNumber":"MU-005","customerName":"Other Made Up","status":"LOGGED","currency":"L.E.","items":[item(3,333.1,[comp(3,0.7)])],"orderDate":"2026-12-06"},
 {"id":"o4","internalOrderNumber":"MU-004","customerName":"Other Made Up","status":"LOGGED","currency":"L.E.","items":[item(5,10,[comp(5,3,"RECEIVED")])],"orderDate":"2026-12-05"},
]
CUSTOMERS=[{"id":"c1","name":"Made Up Co"},{"id":"c2","name":"Other Made Up"}]
SUPPLIERS=[{"id":"s1","name":"Made Up Supplier"},{"id":"s2","name":"Second Supplier"}]
SUPLEDGER={"summary":{"totalCommitted":10000.5,"totalDelivered":6000,"totalPaid":4000.25,"totalPending":4000.5},
 "components":[{"orderNumber":"MU-001","poNumber":"PO-1","description":"Made-up part A","quantity":3,"unitCost":200,"totalCost":600,"receivedQty":3,"deliveredValue":600,"allocatedPayments":600,"status":"RECEIVED"},
               {"orderNumber":"MU-002","poNumber":"PO-2","description":"Made-up part B","quantity":2,"unitCost":900.25,"totalCost":1800.5,"receivedQty":0,"deliveredValue":0,"allocatedPayments":100.5,"status":"ORDERED"}],
 "payments":[{"id":"p1","date":"2026-12-02","amount":700.5,"memo":"first","user":"mu_fin","allocations":[{"orderNumber":"MU-001","description":"Made-up part A","allocatedAmount":600},{"orderNumber":"MU-002","description":"Made-up part B","allocatedAmount":100.5}]},
             {"id":"p2","date":"2026-12-04","amount":3299.75,"memo":"","user":"mu_fin","allocations":[]}],
 "supplier":{"id":"s1","name":"Made Up Supplier"}}
