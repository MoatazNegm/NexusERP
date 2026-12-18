# FB4700 sheet (critical batch C1 on v1.0001348): writes test-sheets/FB4700.md and FB4700.json. usage: python3 mksheet.py <test-sheets dir>
import json, sys, os
V = ('Version: the build after v1.0001348 that carries the critical fixes ERP-CONSUME-NO-ROLEGATE (factory production actions only for the '
     'factory role, admin and management), ERP-1339-O4 (order line / price writes refused for roles with no order-line screen), ERP-T73-ROUNDING '
     '(blanket close uses each call-off\'s AR figure), ERP-1334-NONCRIT (a) (a raise of a released PO part takes its units back from free stock) '
     'and ERP-1340-R2-NOTES N3 (admin hard delete refused while the order\'s delivered POs carry supplier payments). Private test copy only, made-up '
     'data (runner seed.mjs), Turso / Dropbox / mail off, no outside network; requests name a made-up user in the x-user header (one user per '
     'role: adm1 admin, mgr1 management, fin1 finance, sales1 sales, om1 order_management, fac1 factory, wh1 warehouse, inv1 inventory, shp1 '
     'shipment, crm1 crm, gov1 Gov.EInvoice, pln1 planning, proc1 procurement, src1 sourcing, sup1 suppliers; norole with no role; salfac with '
     'sales + factory; clerk1 with role clerk, which Settings maps to the Order Management menu).')
S = []
def st(sid, sec, title, desc, sym): S.append((sid, sec, title, desc, sym))
A = 'section A (factory gate; ORD-A1 MANUFACTURING line ia1 2 x 1,000 with own-stock part fa1 "Bolt MU" 4 of stock row inA 10 on hand / 4 reserved; ORD-A2 WAITING_FACTORY; ORD-A3 MANUFACTURING line ia3 2 x 500)'
st('FB4700', A, 'negative: the 12 non-factory roles may not consume',
   'As each of fin1, sales1, om1, wh1, inv1, shp1, crm1, gov1, pln1, proc1, src1, sup1: POST /api/v1/orders/oa1/dispatch-action '
   '{action: consume-factory-component, payload: {itemId: ia1, compId: fa1, qty: 2}}. Read stock row inA and part fa1.',
   'Every call answers 403 "refused: factory role required (Factory Build)" with an Arabic errorAr naming the factory role. inA stays 10 on hand / 4 reserved; fa1 consumed stays 0. '
   'Before the fix: 200 for any role (inA 10 -> 8). This replaces FB2150 (platform 3351) step 13, which expected 200 for all 12 roles: from '
   'this build only factory, admin and management get 200; the other 9 roles get 403 and inv1 / inv2 stay 10 / 0.')
st('FB4701', A, 'normal path: factory, admin and management consume',
   'As fac1 consume 2 of fa1; then as adm1 consume 1; then as mgr1 consume 1. Read inA and fa1 after each.',
   'All three answer 200. inA 10 / 4 -> 8 / 2 after fac1, -> 6 / 0 at the end; fa1 consumed 4.')
st('FB4702', A, 'start-production gated',
   'As sales1, fin1, wh1, pln1: dispatch start-production on oa2 (WAITING_FACTORY). Read the status. Then as fac1 the same.',
   'The four non-factory calls answer 403 and ORD-A2 stays WAITING_FACTORY; fac1 answers 200 and ORD-A2 is MANUFACTURING.')
st('FB4703', A, 'register-manufacturing and finish-production gated',
   'As crm1, fin1, inv1: register-manufacturing {itemId: ia3, qty: 1} on oa3. Then fac1 the same. Then wh1 and shp1: finish-production on oa3; '
   'then fac1 finish-production.',
   'crm1 / fin1 / inv1: 403, manufactured stays 0. fac1 register: 200, manufactured 1. wh1 / shp1 finish: 403, status stays MANUFACTURING. '
   'fac1 finish: 200.')
st('FB4704', A, 'role variants: no role, sales + factory',
   'As norole: consume-factory-component on oa1. As salfac (sales + factory): register-manufacturing {itemId: ia1, qty: 1} on oa1; read inA before '
   'and after.',
   'norole: 403 with the text "... has no role assigned, so it may not do this. Ask an admin ..." . salfac: 200 (one of its roles is factory); '
   'inA unchanged by the register.')
B = 'section B (order line gate; ORD-B1 FULFILLED line ib1 2 x 100 at 14%; ORD-B2 LOGGED line ib2 1 x 50)'
st('FB4710', B, 'negative: roles with no order-line screen may not rewrite lines or prices',
   'As each of wh1, inv1, shp1, crm1, fac1, gov1, sup1: PUT /api/v1/orders/ob1 {items: [line ib1 with quantity 3, pricePerUnit 1]}. Read ORD-B1.',
   'Every call answers 403 "Refused: your role may not change the lines or prices of an order (Order Management). Nothing was changed." with an Arabic errorAr; '
   'ORD-B1 still 2 x 100 (AR unchanged). Before the fix: 200 and the FULFILLED order became 3 x 1.')
st('FB4711', B, 'normal path: the roles with order screens keep saving lines',
   'As each of om1, sales1, pln1, proc1, src1, fin1, adm1, mgr1 in turn: PUT /api/v1/orders/ob2 {items: [ib2 with pricePerUnit 51, 52, ... 58]}.',
   'Every call answers 200 and the stored price is the one sent (51 ... 58).')
st('FB4712', B, 'regression: the order lock stays',
   'As om1 and as sales1: PUT /api/v1/orders/ob1 {items: [ib1 with quantity 3]} (FULFILLED order).',
   'Both 403 "This order is locked: it has passed Technical Review and can no longer be edited."; ORD-B1 quantity stays 2.')
st('FB4713', B, 'line routes gated the same way',
   'As wh1 POST /api/v1/orders/ob2/items {description: extra line, unit: pcs, quantity 1, pricePerUnit 10}; as crm1 PUT /api/v1/orders/ob2/items/ib2 '
   '{pricePerUnit: 1}; as fac1 DELETE /api/v1/orders/ob2/items/ib2. Then as om1 PUT /api/v1/orders/ob2/items/ib2 {pricePerUnit: 70}.',
   'wh1 / crm1 / fac1: 403 (same text), ORD-B2 keeps one line and its price. om1: 200, price 70.')
st('FB4714', B, 'Settings role mapping, no role, saves without lines',
   'As clerk1 (role clerk, mapped to the Order Management menu): PUT ob2 with items price 77. As norole: PUT ob2 with items price 5. As wh1: PUT '
   'ob2 {notes: made-up note} (no items).',
   'clerk1: 200, price 77. norole: 403 "... has no role assigned ..."; price stays 77. wh1 without items: not refused by the line gate (no '
   '"may not change the lines or prices" text).')
C = 'section C (blanket close; contracts ORD-R1..R6, each with its own customer (general wallet 0) and DELIVERED call-offs; finance user fin1 closes)'
st('FB4720', C, 'normal path: the 3-decimal case of the board item (two lines 1 x 1.004 at 14%)',
   'Call-off ORD-C1 of ORD-R1 has two lines 1 x 1.004 at 14% (AR = round(2.008 x 1.14) = 2.29) and is paid 2.29. As fin1 dispatch '
   'close-blanket-order on or1. Read ORD-R1, the general wallet of Cust R1 and the ledger.',
   '200. closedDeliveredGross 2.29; Cust R1 general wallet 0; no TRANSFER ledger row for ORD-R1; the close log names no over- or underpayment. '
   'Before the fix: delivered gross 2.28, "overpayment 0.01" moved to the general wallet with a TRANSFER row of 0.01.')
st('FB4721', C, 'edge: recorded repro A (5 x 2.449 at 14%)',
   'Call-off ORD-C2 of ORD-R2: 5 x 2.449 at 14% (AR 13.96), paid 13.96. Close ORD-R2 as fin1.',
   '200. closedDeliveredGross 13.96; no "underpayment" in the log; wallet 0. Before the fix: 13.97 and "underpayment 0.01 stays in Accounts Receivable".')
st('FB4722', C, 'edge: two call-offs, each rounded once',
   'ORD-R3 has call-offs ORD-C3A and ORD-C3B, each 1 x 1.004 at 14% (AR 1.14 each), each paid 1.14. Close ORD-R3 as fin1.',
   '200. closedDeliveredGross 2.28 (1.14 + 1.14); Cust R3 wallet 0; no TRANSFER row.')
st('FB4723', C, 'regression: a real overpayment still goes to the general wallet',
   'Call-off ORD-C4 of ORD-R4: two lines 1 x 1.004 (AR 2.29), paid 3.00. Close ORD-R4 as fin1.',
   '200. closedDeliveredGross 2.29; Cust R4 general wallet 0.71; exactly one TRANSFER ledger row of 0.71 for ORD-R4. Before the fix: 0.72.')
st('FB4724', C, 'variants: USD contract, underpayment',
   'ORD-R5 / ORD-C5 in USD at rate 50, two lines 1 x 1.004 USD (AR 2.29 USD), paid 2.29 USD: close. ORD-R6 / ORD-C6 two lines 1 x 1.004, '
   'paid 2.00: close.',
   'USD: 200, closedDeliveredGross 2.29, Cust R5 wallet 0, no TRANSFER row (before: 2.28 and 0.50 L.E. to the wallet). Underpaid: 200, '
   'closedDeliveredGross 2.29, the log says "underpayment 0.29", Cust R6 wallet 0.')
D = 'section D (released PO lot; ORD-D1..D5 MANUFACTURING line iDn 2 x 3,000, part dn bought on PO-Dn-1 from Alpha Parts, RECEIVED 4 x 250 at 14%, stock row inDn 4 on hand / 4 reserved; set-up per step: fac1 consumes 2 and registers 2 with confirmRelease, so the part reads quantity 2, poReleasedQty 2 and inDn 2 / 0)'
st('FB4730', D, 'normal path: the M1 shape of the board item',
   'After the set-up on ORD-D1, as adm1 PUT /api/v1/orders/od1/items/iD1 with part d1 at quantity 4. Read d1 and inD1.',
   '200. d1 quantity 4, poReleasedQty 0; inD1 2 on hand / 2 reserved (the units are on the order, not free). Before the fix: inD1 2 / 0, so '
   'the same 2 units counted on the order and as free stock.')
st('FB4731', D, 'partial raise through the order save',
   'After the set-up on ORD-D2, PUT /api/v1/orders/od2 with all items, part d2 at quantity 3.',
   '200. d2 quantity 3, poReleasedQty 1; inD2 2 / 1.')
st('FB4732', D, 'raise then lower',
   'After the set-up on ORD-D3: line edit d3 to 4, then to 3, then to 2.',
   'All 200. At 4: poReleasedQty 0, inD3 2 / 2. At 3: 1, 2 / 1. At 2: 2, 2 / 0 (the lowering gives the units back to free stock).')
st('FB4733', D, 'negative: released units no longer all free',
   'After the set-up on ORD-D4, as adm1 PUT /api/v1/inventory/inD4 {quantityInStock: 1} (a count: one released unit is gone). Line edit d4 to 4; '
   'then to 3.',
   'Raise to 4: 400 "Refused: order ORD-D4 would raise a part whose unused PO units production released to free stock, but those units are '
   'no longer all free: ... takes back 2 released units, only 1 still free ... Nothing was changed." (with errorAr); d4 stays 2, poReleasedQty 2, '
   'inD4 1 / 0. Raise to 3: 200, d4 3, poReleasedQty 1, inD4 1 / 1.')
st('FB4734', D, 'regression: AP of the PO lot and the PO-lot cap',
   'GET /api/v1/ap?supplierId=supa rows of ORD-D5 before the set-up, after it and after a line edit of d5 to 4; then line edit d5 to 5.',
   'AP of ORD-D5 1,140 at all three points (4 x 250 x 1.14, counted once). The raise to 5 answers 400 "... above that PO ..." (rule M2 '
   'unchanged); d5 stays 4, inD5 2 / 2, AP 1,140.')
E = 'section E (admin hard delete; ORD-E1 delivered part e1 PO-E1-1 2 x 100 paid 228; ORD-E2 same unpaid; ORD-E3 REJECTED with kept delivered PO-E3-1 paid 114; ORD-E4 / ORD-E5 delivered POs paid 50 / 64 by one shared supplier payment of 114)'
st('FB4740', E, 'negative: paid delivered PO blocks the hard delete',
   'As adm1 dispatch hard-delete-order on oe1. Read the order list, supplier payment sp_e1 and stock row inE1.',
   '400 "Refused: order ORD-E1 cannot be hard deleted while supplier payments are recorded on its delivered supplier POs (PO-E1-1: 228.00). '
   'A hard delete would erase those payments. Cancel the order instead ... Nothing was changed." with an Arabic errorAr. ORD-E1 still there, '
   'sp_e1 228 with its allocation, inE1 2 / 2. Before the fix: 200, order and payment gone.')
st('FB4741', E, 'delivered but unpaid order: the hard delete is refused',
   'As adm1 hard-delete-order on oe2.',
   '400 "Refused: order ORD-E2 cannot be hard deleted while it holds delivered supplier POs that are not paid yet (PO-E2-1). ... Nothing was changed." '
   '(with errorAr); ORD-E2 still there; inE2 2 on hand / 2 reserved (unchanged). Changed in the NC6 batch (ERP-HARDDEL-UNPAID-DELIVERED, '
   'ruling 2026-12-17 (5)); before: 200, ORD-E2 gone, inE2 0 / 0.')
st('FB4742', E, 'edge: cancelled order with a kept delivered PO',
   'As adm1 hard-delete-order on oe3 (REJECTED, part e3 kept on cancel, paid 114).',
   '400 with "PO-E3-1: 114.00"; ORD-E3 still there; sp_e3 114.')
st('FB4743', E, 'edge: one payment shared by two orders',
   'As adm1 hard-delete-order on oe4, then on oe5. Read sp_e45.',
   'Both 400 ("PO-E4-1: 50.00", "PO-E5-1: 64.00"); sp_e45 keeps 114 and both allocations.')
st('FB4744', E, 'role variants: only admin reaches the delete',
   'As mgr1, fin1, om1: hard-delete-order on oe1.',
   'Each 403 with an "only an admin can hard delete" text; ORD-E1 and sp_e1 unchanged.')
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s %s: %s] %s %s' % (sid, sec.split(' (')[0], t, V if i == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, t, d, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB4700.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB4700 Critical batch C1: factory gate, order line gate, blanket close rounding, released PO raise, hard delete with paid POs', '',
      '- **Area / version / common data:** ' + V,
      '- **Ids:** FB4700-FB4704, FB4710-FB4714, FB4720-FB4724, FB4730-FB4734, FB4740-FB4744 (%d steps, one grouped sheet, one section per fix); each section starts from the seed data on its own private copy and every step is judged on its own.' % len(S),
      '- **Runner:** scripts/fb4700/run.sh <app tree> <out dir> [A|B|C|D|E|all] (summary only; full detail in <out dir>/full-<section>.log). Expect 25 of 25.',
      '- **FB2150 (platform 3351) step 13 changes with ERP-CONSUME-NO-ROLEGATE:** it expected 200 for all 12 roles; from this build only factory, admin and management consume (200), the other roles get 403 and the stock rows do not move (step FB4700 / FB4701 here).', '']
for i, (sid, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (i + 1, sid, sec.split(' (')[0], t), '', '**Data:** ' + sec.split(' (', 1)[1].rstrip(')'), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB4700.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
