# FB5300 sheet (critical C8: ERP-RECV-STOCK-DELETE, judge J-N9): writes test-sheets/FB5300.md and FB5300.json. usage: python3 mksheet.py <test-sheets dir>
import json, sys, os
V = ('Version: the build after v1.0001356 that carries the critical fix ERP-RECV-STOCK-DELETE: a receipt (dispatch action receive-component, '
     'also used by the keeper receive-and-deliver of R49) never deletes warehouse rows. Before, receiving a TRADING part whose source was not '
     'PROCUREMENT (a part taken from stock, an older part without source) deleted the part\'s own warehouse row AND every row whose orderRef was '
     'the order number (any warehouse receipt of the order stamps that on a shared row): stock counts, other orders\' reservations and costs were '
     'lost (200). Now receive-component refuses, 400 with an English and an Arabic text and nothing changed: a part taken from own stock (source '
     'STOCK or CONSUMED) on any order; a goods part not open on a supplier PO (status other than ORDERED, ORDERED_FOR_STOCK, PARTIALLY_RECEIVED); '
     'a customer TRADING part bought for the customer whose source is not PROCUREMENT. Outsourcing service receipts keep their own statuses. '
     'update-component, the line edit and the order save refuse (400) moving an own-stock part to ORDERED, ORDERED_FOR_STOCK, PARTIALLY_RECEIVED, RECEIVED or '
     'STOCKED (before, ORDERED put it on the reception screens). Private test copy only, made-up data (runner seed.mjs), Turso / Dropbox / mail '
     'off, no outside network, identity gate ON: every user signs in with POST /api/v1/login and sends only the session cookie. Stored values '
     'are read back from the copy\'s data file.')
DATA = ('made-up users adm1 admin, inv1 inventory, wh1 warehouse, src1 sourcing, log1 logistics, mgr1 management, sales1 sales, fin1 finance, '
        'om1 order_management; warehouse rows inv_A Widget A 100 in stock / 30 reserved, inv_B Gadget B 40 (orderRef ORD-T1), inv_C Thing C 7, '
        'inv_D Bolt D 20 (orderRef ORD-T6), inv_P Gear P 2, inv_M Plate M 1, inv_F Nut F 0; orders (customer Alpha Trading, WAITING_SUPPLIERS): '
        'ORD-T1 / ORD-T2 trading lines with STOCK parts cs1 (5) / cs2 (25) of inv_A, RESERVED; ORD-T3 trading part cp3 Gear P 10 ORDERED on PO-T3; '
        'ORD-T4 one trading line Thing C 10 = STOCK part cs4 5 of inv_C + procurement part cp4 5 on PO-T4; ORD-T5 manufacturing line with STOCK '
        'part cm5 (2 of inv_C), procured Plate M cp5 4 on PO-T5 and a CONSUMED part cc5; ORD-T6 older parts: trading cn6 no source ORDERED '
        '(linked inv_B), trading cr6 no source RESERVED (linked inv_D), trading cq6 source COMPANY_COST ORDERED, manufacturing cl6 Plate M no '
        'source ORDERED; ORD-T7 internal stock order Bolt D 6 on PO-T7; ORD-T8 trading part cf8 Nut F 6 ORDERED_FOR_STOCK on PO-T8; ORD-T9 '
        'outsourcing service 3 months RUNNING_OUTSOURCING_CONTRACT; ORD-T10 trading part cp10 Gear P 4 PENDING_OFFER; ORD-T11 older STOCK parts '
        'cso11 in ORDERED (inv_B) and csf11 ORDERED_FOR_STOCK (inv_C). The keeper delivery override is on')
RC = 'POST /api/v1/orders/<id>/dispatch-action {action receive-component, payload {itemId, compId, qty}}'
REF = '400 with an English and an Arabic text; the warehouse rows and the order are byte-for-byte unchanged.'
S = []
def st(sid, sec, title, desc, sym): S.append((sid, sec, title, desc, sym))
st('FB5300', 'section A', 'keeper receipt of a STOCK trading part is refused, rows unchanged', 'As inv1 ' + RC + ' on ORD-T1 cs1, qty 5.', REF + ' Before the fix: 200, rows inv_A and inv_B deleted.')
st('FB5301', 'section A', 'same part without a quantity is refused', 'As inv1 receive ORD-T1 cs1 with no qty.', REF)
st('FB5302', 'section A', 'STOCK part of a manufacturing line is refused (no stock added twice)', 'As inv1 receive ORD-T5 cm5 qty 2.', REF + ' Before: 200 and inv_C raised by 2 (stock counted twice).')
st('FB5303', 'section A', 'part already consumed from stock (CONSUMED) is refused', 'As inv1 receive ORD-T5 cc5 qty 1.', REF)
st('FB5304', 'section A', 'older STOCK part already in ORDERED is refused, its row and the stamped row stay', 'As inv1 receive ORD-T11 cso11 qty 4.', REF + ' Before: 200 and inv_B deleted.')
st('FB5305', 'section A', 'STOCK part marked for stock (ORDERED_FOR_STOCK) is refused', 'As inv1 receive ORD-T11 csf11 qty 3.', REF)
st('FB5310', 'section B', 'other order keeps its reservation on the same row', 'As inv1 receive ORD-T1 cs1 qty 5; read inv_A and ORD-T2 cs2.', '400; inv_A still 100 in stock / 30 reserved; cs2 RESERVED, still linked to inv_A. Before: inv_A deleted, cs2 linked to a missing row.')
st('FB5311', 'section B', 'unrelated row stamped with the order number stays', 'As inv1 receive ORD-T1 cs1 qty 5; read inv_B.', '400; inv_B still 40 with orderRef ORD-T1. Before: deleted.')
st('FB5312', 'section B', 'row stamped by a receipt of the same order stays when its stock part is received', 'As inv1 receive ORD-T4 cp4 qty 5 (procurement), then ORD-T4 cs4 qty 5 (stock).', 'First 200 (inv_C 12, orderRef ORD-T4); second ' + REF + ' inv_C still 12.')
st('FB5313', 'section B', 'warehouse keeper on the other order\'s stock part is refused too', 'As wh1 receive ORD-T2 cs2 qty 25.', REF)
st('FB5314', 'section B', 'after attempts by all four keeper roles no row, unit or reservation is lost', 'As inv1, wh1, src1, log1 receive ORD-T1 cs1 qty 5 and ORD-T2 cs2 qty 25.', 'Every attempt 400; row count, total units in stock and total reserved the same as before.')
st('FB5320', 'section C', 'procurement trading receipt (part of the PO) unchanged', 'As inv1 receive ORD-T3 cp3 qty 3.', '200; cp3 received 3, still ORDERED, linked to inv_P; inv_P 5; 7 rows.')
st('FB5321', 'section C', 'rest of the procurement part: reserved for the order, order moves to the hub', 'As inv1 receive ORD-T3 cp3 with no qty.', '200; cp3 received 10, RESERVED, via the warehouse; inv_P 12; ORD-T3 IN_PRODUCT_HUB.')
st('FB5322', 'section C', 'receiving more than ordered keeps its old refusal text', 'As inv1 receive ORD-T3 cp3 qty 1 again.', '400 "Cannot receive more than ordered (Left: 0)"; rows unchanged.')
st('FB5323', 'section C', 'procured part of a manufacturing line unchanged', 'As inv1 receive ORD-T5 cp5 qty 4.', '200; cp5 received 4, RESERVED; inv_M 5.')
st('FB5324', 'section C', 'internal stock order receipt unchanged (STOCKED)', 'As wh1 receive ORD-T7 cp7 qty 6.', '200; cp7 received 6, STOCKED; inv_D 26.')
st('FB5325', 'section C', 'part of a customer line ordered for stock unchanged (STOCKED, into the warehouse)', 'As inv1 receive ORD-T8 cf8 qty 6.', '200; cf8 received 6, STOCKED; inv_F 6.')
st('FB5326', 'section C', 'outsourcing service month received as before, no stock movement', 'As inv1 receive ORD-T9 sv9 qty 1.', '200; sv9 received 1, received value 1000; rows unchanged.')
st('FB5330', 'section D', 'mixed line: the stock half is refused, rows unchanged', 'As inv1 receive ORD-T4 cs4 qty 5.', REF)
st('FB5331', 'section D', 'mixed line: the bought half is received into its row', 'As inv1 receive ORD-T4 cp4 qty 5.', '200; cp4 received 5, RESERVED; inv_C 12.')
st('FB5332', 'section D', 'mixed line: stock half again after the receipt stamped the row: refused, row stays', 'As log1 receive ORD-T4 cs4 qty 5.', REF + ' Still 7 rows. Before: inv_C deleted.')
st('FB5333', 'section D', 'mixed line: the stock half keeps its link and reservation', 'Read ORD-T4 cs4.', 'Source STOCK, RESERVED, linked to inv_C, no received quantity.')
st('FB5334', 'section D', 'mixed line: the order moves to the hub as before (stock half counts as ready)', 'Read ORD-T4.', 'IN_PRODUCT_HUB; the line has a hub count above 0.')
st('FB5340', 'section E', 'older trading part with no source (ORDERED) is refused; its row and the stamped row stay', 'As inv1 receive ORD-T6 cn6 qty 3.', REF + ' Before: 200, inv_B and inv_D deleted.')
st('FB5341', 'section E', 'older trading part with no source (RESERVED) is refused', 'As inv1 receive ORD-T6 cr6 qty 2.', REF)
st('FB5342', 'section E', 'trading part with a non-procurement source (COMPANY_COST) is refused', 'As inv1 receive ORD-T6 cq6 qty 2.', REF)
st('FB5343', 'section E', 'older manufacturing part with no source on a PO is still received', 'As inv1 receive ORD-T6 cl6 qty 1.', '200; cl6 received 1; inv_M 2.')
st('FB5344', 'section E', 'part not ordered yet (PENDING_OFFER) is refused (no stock from nothing)', 'As inv1 receive ORD-T10 cp10 qty 4.', REF + ' Before: 200 and a Gear P stock rise of 4 with no PO.')
st('FB5345', 'section E', 'after the older-part attempts every seeded row is still there', 'Read the warehouse rows.', 'inv_A, inv_B (40), inv_C, inv_D (20), inv_P, inv_F all present.')
UC = 'POST /api/v1/orders/<id>/dispatch-action {action update-component, payload {itemId, compId, updates}}'
st('FB5350', 'section F', 'admin cannot set a STOCK part to ORDERED (update-component)', 'As adm1 ' + UC + ' on ORD-T1 cs1 with {status ORDERED}.', REF + ' Before: 200 and the part listed on the reception screens.')
st('FB5351', 'section F', 'admin cannot set a STOCK part to ORDERED_FOR_STOCK', 'As adm1 update-component ORD-T2 cs2 {status ORDERED_FOR_STOCK}.', REF)
st('FB5352', 'section F', 'other spelling (ordered, lower case) is refused too', 'As adm1 update-component ORD-T5 cm5 {status " ordered "}.', REF)
st('FB5353', 'section F', 'making a part own stock and ORDERED in one update is refused', 'As adm1 update-component ORD-T10 cp10 {source STOCK, status ORDERED, inventoryItemId inv_P}.', REF)
st('FB5354', 'section F', 'a normal update of a STOCK part still saves', 'As adm1 update-component ORD-T1 cs1 {notes "FB5300 note"}.', '200; the note is stored; cs1 still source STOCK linked to inv_A; inv_A still there.')
st('FB5355', 'section F', 'line edit cannot set a STOCK part to ORDERED', 'As adm1 PUT /api/v1/orders/ORD-T2/items/it2 with cs2 status ORDERED.', REF)
st('FB5356', 'section F', 'no STOCK part of the seeded orders ends up on the reception list', 'Read cs1, cs2, cs4, cm5.', 'None is ORDERED or ORDERED_FOR_STOCK.')
st('FB5357', 'section F', 'order save cannot set a STOCK part to ORDERED', 'As adm1 PUT /api/v1/orders/ORD-T2 (o2) with cs2 status ORDERED.', REF)
st('FB5358', 'section F', 'order save cannot add a new STOCK part already ORDERED', 'As adm1 PUT /api/v1/orders/ORD-T5 (o5) adding a new part cnew5 source STOCK, status ORDERED, linked to inv_C.', REF)
st('FB5359', 'section F', 'order save sending older data back unchanged still saves', 'As adm1 PUT /api/v1/orders/ORD-T11 (o11) as stored plus a note.', '200; cso11 still STOCK / ORDERED as stored; inv_B still there.')
KRD = 'POST /api/v1/orders/<id>/dispatch-action {action keeper-receive-deliver, payload {requestId, itemId, compId, qty}}'
st('FB5360', 'section G', 'keeper receive-and-deliver of a STOCK part stays refused, rows unchanged', 'As inv1 ' + KRD + ' on ORD-T1 cs1 qty 5.', REF)
st('FB5361', 'section G', 'keeper receive-and-deliver of an older no-source trading part is refused, rows stay', 'As inv1 keeper-receive-deliver ORD-T6 cn6 qty 3.', REF + ' Before: the chained receipt deleted inv_B and inv_D.')
st('FB5362', 'section G', 'keeper receive-and-deliver of a part not ordered yet is refused', 'As inv1 keeper-receive-deliver ORD-T10 cp10 qty 4.', REF)
st('FB5363', 'section G', 'keeper receive-and-deliver of a part on a PO still works', 'As inv1 keeper-receive-deliver ORD-T3 cp3 qty 2.', '200; cp3 received 2; a delegated delivery recorded.')
st('FB5364', 'section G', 'after the keeper attempts no row is lost', 'Read the warehouse rows.', 'inv_A 100 / 30, inv_B 40, inv_D 20, inv_C, inv_M, inv_F present.')
for sid, u, exp in [('FB5370', 'inv1', 400), ('FB5371', 'wh1', 400), ('FB5372', 'src1', 400), ('FB5373', 'log1', 400), ('FB5374', 'adm1', 400), ('FB5375', 'mgr1', 400), ('FB5376', 'sales1', 403), ('FB5377', 'fin1', 403)]:
    st(sid, 'section H', '%s: receipt of a STOCK part answers %d, nothing changed' % (u, exp), 'As %s receive ORD-T1 cs1 qty 5.' % u,
       ('%d with an Arabic text' % exp if exp == 400 else '403 (receipts are for the inventory roles)') + '; rows and order unchanged.')
st('FB5378', 'section H', 'admin and management still receive a part on a PO', 'As adm1 then mgr1 receive ORD-T3 cp3 qty 1 each.', 'Both 200; cp3 received 2; inv_P 4.')
st('FB5380', 'section I', 'before restart: STOCK receipt refused, PO receipt stored, ORDERED update refused', 'As inv1 receive ORD-T1 cs1 qty 5; as inv1 receive ORD-T3 cp3 qty 4; as adm1 update-component ORD-T2 cs2 {status ORDERED}. Then the server is stopped and started again on the same data.', '400, 200, 400; rows unchanged by the refusals.')
st('FB5381', 'section I', 'after restart: every seeded row is there with its units and reservations', 'Read the warehouse rows.', 'inv_A 100 / 30, inv_B 40 (orderRef ORD-T1), inv_C 7, inv_D 20; 7 rows.')
st('FB5382', 'section I', 'after restart: the PO receipt is kept', 'Read ORD-T3 cp3 and inv_P.', 'cp3 received 4, linked to inv_P; inv_P 6.')
st('FB5383', 'section I', 'after restart: the refused parts keep their stored state', 'Read ORD-T1 cs1 and ORD-T2 cs2.', 'Both RESERVED, linked to inv_A, no received quantity.')
st('FB5384', 'section I', 'after restart: the STOCK receipt is still refused', 'As inv1 receive ORD-T2 cs2 qty 25.', REF)
st('FB5385', 'section I', 'after restart: the ORDERED update is still refused and the order is readable', 'As adm1 update-component ORD-T1 cs1 {status ORDERED}; as inv1 GET /api/v1/orders/o1.', REF + ' The read answers 200.')
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s %s: %s] %s %s' % (sid, sec, t, V + ' Seed: ' + DATA + '.' if i == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, t, d, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB5300.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB5300 Critical C8: a receipt never deletes warehouse rows (stock parts are not received; no stock part on a PO status)', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + DATA + '.',
      '- **Ids:** FB5300-FB5305, FB5310-FB5314, FB5320-FB5326, FB5330-FB5334, FB5340-FB5345, FB5350-FB5359, FB5360-FB5364, FB5370-FB5378, FB5380-FB5385 (%d steps, one grouped sheet, 9 sections); each section runs on its own fresh private server and is judged on its own.' % len(S),
      '- **Runner:** scripts/fb5300/run.sh <app tree> <out dir> [A..I|all] (summary only; full detail in <out dir>/full-<section>.log). Expect %d of %d.' % (len(S), len(S)), '']
for i, (sid, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (i + 1, sid, sec, t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB5300.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
