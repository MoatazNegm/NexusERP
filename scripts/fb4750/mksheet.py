# FB4750 sheet (critical batch C2 on top of fix-crit1): writes test-sheets/FB4750.md and FB4750.json. usage: python3 mksheet.py <test-sheets dir>
import json, sys, os
V = ('Version: the build after v1.0001348 that carries critical batch C1 and the critical fixes ERP-HARDDEL-UNDELIVERED-PAY (an admin hard '
     'delete moves the money paid on the order\'s undelivered supplier POs to the supplier general wallet instead of erasing it) and '
     'ERP-ORDER-CREATE-NOGATE (the order create takes the order line role gate). Private test copy only, made-up data (runner seed.mjs), '
     'Turso / Dropbox / mail off, no outside network; requests name a made-up user in the x-user header (one user per role: adm1 admin, mgr1 '
     'management, fin1 finance, sales1 sales, om1 order_management, fac1 factory, wh1 warehouse, inv1 inventory, shp1 shipment, crm1 crm, gov1 '
     'Gov.EInvoice, pln1 planning, proc1 procurement, src1 sourcing, sup1 suppliers; norole with no role; salfac with sales + factory; clerk1 with '
     'role clerk, which Settings maps to the Order Management menu). Supplier payments are read from GET /api/v1/supplierPayments as '
     '[amount, unallocated advance (supplier general wallet), allocations].')
S = []
def st(sid, sec, title, desc, sym): S.append((sid, sec, title, desc, sym))
A = ('section A (admin hard delete; supplier Alpha Parts; parts 100 + 14% tax; ORD-H1 part h1 PO-H1-1 ORDERED 2 x 100 nothing received, paid 228 '
     'by sp_h1; ORD-H2 / ORD-H3 parts h2 / h3 ORDERED 1 x 100, one payment sp_h23 228 = 114 + 114; ORD-H4 part h4 ORDERED, sp_h4 164 = 114 on h4 + '
     '50 already unallocated; ORD-H5 part h5a PO-H5A-1 received 1 and part h5b PO-H5B-1 ORDERED, sp_h5 228 = 114 + 114; ORD-H6 REJECTED with kept '
     'delivered part h6 PO-H6-1 paid 114 by sp_h6; ORD-H7 part h7 ORDERED unpaid; ORD-H8 / ORD-H9 same shape as ORD-H1, paid 228 by sp_h8 / sp_h9)')
st('FB4750', A, 'normal path: paid undelivered PO, the money is kept',
   'As adm1 POST /api/v1/orders/oh1/dispatch-action {action: hard-delete-order}. Read the order list and sp_h1 (amount, unallocated advance, '
   'allocations, allocation moves).',
   '200; ORD-H1 gone; sp_h1 is [228, 228, no allocations] with one RELEASE move of 228 for ORD-H1. Before the fix: sp_h1 was deleted, so the 228 '
   'paid to Alpha Parts vanished from the AP, the supplier ledger and the statement.')
st('FB4751', A, 'neighbouring views: AP and supplier ledger after that delete',
   'After FB4750: GET /api/v1/ap?supplierId=supa and GET /api/v1/supplier-ledger/supa as fin1.',
   'The AP has no row for ORD-H1 (the order is gone); the supplier ledger answers 200 and still lists payment sp_h1. Before the fix: sp_h1 was '
   'missing from the ledger.')
st('FB4752', A, 'edge: one payment shared by two orders',
   'As adm1 hard-delete-order on oh2. Read sp_h23 and the order list.',
   '200; sp_h23 is [228, 114, h3: 114]: ORD-H3 keeps its 114 and ORD-H2\'s 114 goes to the supplier general wallet; ORD-H3 still there. Before '
   'the fix: sp_h23 was cut to 114 (the other 114 vanished).')
st('FB4753', A, 'edge: payment that already holds supplier general wallet money',
   'As adm1 hard-delete-order on oh4. Read sp_h4.',
   '200; sp_h4 is [164, 164, no allocations]. Before the fix: sp_h4 was deleted, so even the 50 that was never allocated to ORD-H4 vanished.')
st('FB4754', A, 'negative (N3 kept): one delivered paid PO and one undelivered paid PO',
   'As adm1 hard-delete-order on oh5. Read the order list and sp_h5.',
   '400 "Refused: order ORD-H5 cannot be hard deleted while supplier payments are recorded on its delivered supplier POs (PO-H5A-1: 114.00). A '
   'hard delete would erase those payments. Cancel the order instead: ..." (English and Arabic); ORD-H5 still there; sp_h5 [228, 0, h5a: 114, '
   'h5b: 114]. Same as before the fix (C1 N3 refusal unchanged).')
st('FB4755', A, 'wording: an already cancelled order is not told to cancel',
   'As adm1 hard-delete-order on oh6 (REJECTED, kept delivered PO-H6-1 paid 114). Read errorAr, the order list and sp_h6.',
   '400 naming "PO-H6-1: 114.00" and saying "The order is already cancelled: its delivered POs and their payments stay on it as kept records; '
   'keep the order." (no "Cancel the order instead"); errorAr says "الطلب ملغى بالفعل ..." (no "قم بإلغاء الطلب بدلاً من ذلك"); ORD-H6 still '
   'there; sp_h6 [114, 0, h6: 114]. Before the fix: the text told the user to cancel the cancelled order.')
st('FB4756', A, 'regression / role variant: unpaid order and non-admin',
   'Read all supplier payments. As fin1 hard-delete-order on oh7, then as adm1 the same. Read the order list and the payments again.',
   'fin1: 403 "Refused: only an admin can hard delete an order."; adm1: 200 and ORD-H7 gone; no supplier payment made or changed.')
st('FB4757', A, 'consistency: cancel and hard delete end the same',
   'As adm1 dispatch reject-order {reason: made-up cancel} on oh8; hard-delete-order on oh9. Read sp_h8 and sp_h9.',
   'Both 200; sp_h8 and sp_h9 are both [228, 228, no allocations]: a cancel and a hard delete put the paid undelivered PO money in the supplier '
   'general wallet alike. Before the fix: the cancel kept 228 but the hard delete erased sp_h9.')
B = ('section B (order create; customer Bravo Co; blanket contract ORD-BR1 LOGGED 100 x 10; each create is POST /api/v1/orders {customerName: '
     'Bravo Co, own customerReferenceNumber, orderDate 2026-12-10, one TRADING line 3 x 1,000 at 14%})')
st('FB4760', B, 'negative: roles with no Order Management screen may not create orders',
   'Count the orders. As each of wh1, crm1, shp1, fac1, gov1, sup1, inv1: create an order. Count again.',
   'Every call answers 403 "Refused: your role may not create orders (Order Management). Nothing was created." with errorAr "مرفوض: دورك لا '
   'يسمح بإنشاء الطلبات ..."; the order count is unchanged. Before the fix: 201 and a LOGGED order with AR for every one of them.')
st('FB4761', B, 'role variant: a user with no role',
   'As norole: create an order. Count the orders before and after.',
   '403 with the no-role text ("... has no role assigned ..."); nothing created. Before the fix: 201.')
st('FB4762', B, 'normal path: the roles that edit orders still create them',
   'As each of om1, sales1, pln1, proc1, src1, fin1, adm1, mgr1: create an order.',
   'Each answers 201 with status LOGGED (same as before the fix).')
st('FB4763', B, 'role variants: Settings mapping and mixed roles',
   'As clerk1 (role clerk, mapped to Order Management in Settings) and as salfac (sales + factory): create an order.',
   'Both 201, status LOGGED.')
st('FB4764', B, 'money: a refused create adds no receivable',
   'Read GET /api/v1/ar?customerName=Bravo Co. As wh1 create an order; read the AR again. As om1 create an order; read the AR again.',
   'wh1: 403 and the AR of Bravo Co unchanged; om1: 201 and its new order appears in the AR. Before the fix: the wh1 order added 3,420 of AR.')
st('FB4765', B, 'flow: blanket call-off create',
   'As wh1 create an order with blanketContractId ORD-BR1; then as om1 the same.',
   'wh1: 403 with the create text; om1: 201 and the new order carries blanketContractId ORD-BR1. Before the fix: wh1 201.')
st('FB4766', B, 'flow: stock order create (customer Internal Stock)',
   'As inv1 create an order for customer Internal Stock (reference STOCK-inv1); then as proc1 the same (reference STOCK-proc1).',
   'inv1: 403 with the create text; proc1: 201. Before the fix: inv1 201.')
st('FB4767', B, 'order: the order lock still answers order management',
   'As om1 create an order with status MANUFACTURING; as wh1 the same.',
   'om1: 403 "This order is locked: it has passed Technical Review and can no longer be edited." (CREATE-LOCK unchanged); wh1: 403 with the '
   'create role text. Before the fix: wh1 201.')
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s %s: %s] %s %s' % (sid, sec.split(' (')[0], t, V if i == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, t, d, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB4750.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB4750 Critical batch C2: hard delete keeps paid undelivered PO money, order create role gate', '',
      '- **Area / version / common data:** ' + V,
      '- **Ids:** FB4750-FB4757, FB4760-FB4767 (%d steps, one grouped sheet, one section per fix); each section starts from the seed data on its own private copy; within a section every step uses its own orders and payments, so each step is judged on its own.' % len(S),
      '- **Runner:** scripts/fb4750/run.sh <app tree> <out dir> [A|B|all] (summary only; full detail in <out dir>/full-<section>.log). Expect 16 of 16.', '']
for i, (sid, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (i + 1, sid, sec.split(' (')[0], t), '', '**Data:** ' + sec.split(' (', 1)[1].rstrip(')'), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB4750.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
