# FB4500 sheet (non-critical batch 1347): writes test-sheets/FB4500.md and FB4500.json. usage: python3 mksheet.py <test-sheets dir>
import json, sys, os
V = 'Version: the build after v1.0001346 that carries the non-critical batch 1347. Private test copy only, made-up data (runner seed.mjs), Turso / Dropbox / mail off, no outside network; requests name a made-up user in the x-user header (adm1 admin, fin1 finance, proc1 procurement, sales1 sales).'
S = []
def st(sid, sec, title, desc, sym): S.append((sid, sec, title, desc, sym))
A = 'section A (server input checks; ORD-A, ORD-O, ORD-P, ORD-L, Alpha Parts wallet 500)'
st('FB4500', A, 'A1 amount texts "1e3" and "0x10" (ERP-1341-NONCRIT, regression: already refused on v1.0001346)', 'As fin1 send record-payment on ORD-P (moneyAccount Bank A) with amount "1e3", then "0x10".', 'Both refused 400; the paid figure of ORD-P and the number of ledger rows are unchanged.')
st('FB4501', A, 'A1 amount above 1,000,000,000,000 (ERP-1341-NONCRIT)', 'As fin1 send record-payment on ORD-P with amount 5000000000000 (number) and "5000000000000" (text).', 'Both refused 400 with English and Arabic text naming at most 1,000,000,000,000; nothing written (paid figure and ledger rows unchanged). Before: accepted and booked.')
st('FB4503', A, 'A1 normal payments', 'As fin1 record 250.50 (number) and then "100" (text) on ORD-P.', 'Both 200; the order paid figure rises by 250.50 and then by 100.')
st('FB4502', A, 'A1 edge at the limit', 'Send 1000000000000.01, then exactly 1000000000000.', 'The first is refused 400 and writes no ledger row; the second is accepted 200.')
st('FB4504', A, 'A2 award with no supplier (ERP-AWARD-NOSUPPLIER)', 'As proc1 award ORD-A part pa1 (TRADING line) at 450 with no supplierId, then with supplierId "   ".', 'Both refused 400 (English and Arabic: the award must name the supplier); pa1 stays PENDING_OFFER with no supplier. Before: 200, AWARDED to nobody.')
st('FB4505', A, 'A2 award to an unknown supplier', 'As proc1 award pa1 with supplierId "nosuch".', 'Refused 400 (supplier not found); pa1 unchanged.')
st('FB4506', A, 'A2 award normal', 'As proc1 award pa1 at 450 to Beta Metals (supb).', '200; pa1 AWARDED, supplier supb, unit cost 450.')
st('FB4507', A, 'A2 outsourcing part needs no supplier (user ruling 2026-12-14)', 'As proc1 award ORD-O part po1 (OUTSOURCING line) at 1,000 with no supplier.', '200; po1 AWARDED with no supplier.')
st('FB4508', A, 'A2 role variant', 'As sales1 try to award pa1.', 'Refused (role); pa1 keeps supplier supb.')
st('FB4509', A, 'A3 issue-po with an empty PO number (ERP-AWARD-NOSUPPLIER)', 'As proc1 issue a PO for pa1 + pa2 with poNumber "", then "   ", then with no poNumber.', 'All refused 400 (English and Arabic: a PO number is required); both parts stay AWARDED with no PO number. Before: ORDERED on a PO with no number.')
st('FB4510', A, 'A3 issue-po normal', 'As proc1 issue the PO with poNumber PO-A-1.', '200; pa1 and pa2 ORDERED on PO-A-1.')
st('FB4511', A, 'A4 supplier refund naming an order or PO (ERP-REFUND-ORDERID)', 'As fin1 POST /api/v1/supplierRefunds for Alpha Parts 100 into Bank A with orderId "op", then with poNumber "PO-P-1".', 'Both refused 400 (English and Arabic, the way out: Ledger > Add entry with the order as analysis line); no new supplier record, no ledger row, the Alpha Parts wallet stays 500. Before: 201 with orderId / poNumber stored.')
st('FB4512', A, 'A4 refund normal', 'As fin1 refund 100 with orderId "" and poNumber null.', '201; the Alpha Parts wallet 500 -> 400; the record has no orderId / poNumber.')
st('FB4519', A, 'A4 edge: blank and numeric orderId', 'As fin1 refund 10 with orderId "   " and poNumber "", then 10 with orderId 0 (a number).', 'The first is a plain refund (201, wallet 400 -> 390); the second is refused 400.')
st('FB4513', A, 'A4 role variant', 'As sales1 refund 50.', 'Refused 403.')
st('FB4514', A, 'A4 neighbour: AP unchanged', 'Read GET /api/v1/ap.', 'Alpha Parts payable 570 (PO-P-1 456 + PO-A-1 bolt 114).')
st('FB4515', A, 'A5 line edit with id null / empty (ERP-1338-NOTES c)', 'As adm1 PUT ORD-L line il1 with {id: null, description: "line L1 renamed"}, then {id: "", description: "line L1 again"}.', 'Both 200; the line keeps id il1 and takes the new description; still 2 lines. Before: the line got a new generated id and the second edit answered 404.')
st('FB4516', A, 'A5 neighbour: rename to a free id (round 1338 d)', 'PUT il1 with id il9, then il9 back to il1.', 'Both 200; ids il9 then il1, il2.')
st('FB4517', A, 'A5 neighbour: id of the other line', 'PUT il1 with id il2.', 'Refused 400; ids il1, il2 unchanged.')
st('FB4535', A, 'A5 edge: id of blank text', 'PUT il1 with {id: "   ", description: "line L1 spaces"}.', '200; the line keeps id il1 with the new description; still 2 lines.')
st('FB4518', A, 'A5 neighbour: quantity edit with no id', 'PUT il2 with {quantity: 2}.', '200; il2 stores quantity 2.')
C = 'section C (hub, report cost, supplier advance fill; Beta Metals parts)'
st('FB4520', C, 'C1 part ordered for stock at the hub move (ERP-1340-NONCRIT)', 'ORD-H1 line ih1 2 x 500: receive hinge h1a 2, then convert-to-stock-order latch h1b.', 'Order IN_PRODUCT_HUB with hub 2; hinge Manufactured; latch keeps ORDERED_FOR_STOCK. Before: latch Manufactured.')
st('FB4521', C, 'C1 its later receipt', 'Receive the latch 2.', '200; latch stock +2 (free warehouse stock), latch STOCKED, hub still 2.')
st('FB4522', C, 'C2 kit line hub count (ERP-1340-NONCRIT)', 'ORD-H2 kit line of 4 (bolt 4 + nut 4): receive bolt 4, then nut 2.', 'Hub 4 after the bolts and still 4 after nut 2 (never above the line); order WAITING_SUPPLIERS. Before: 6.')
st('FB4523', C, 'C2 kit complete', 'Receive the last 2 nuts.', 'Order IN_PRODUCT_HUB, hub 4.')
st('FB4524', C, 'C2 neighbour single part', 'ORD-H3 line of 2: receive panel 1, then 1.', 'Hub 1, then 2; order IN_PRODUCT_HUB.')
st('FB4525', C, 'C2 edge: dispatch receipt', 'Authorise the dispatch of ORD-H2 for 5, then 4.', '5 refused, 4 accepted.')
st('FB4526', C, 'C3 own stock released after production (ERP-OWNSTOCK-RELEASED-COST)', 'ORD-M4 own stock spring 4 x 50: consume 2, register production 1 of 1 with release; read GET /api/v1/reports/orders.', 'Report cost 200 before, 100 after (2 used x 50; the released 2 are free stock again). Part quantity 2. Before: 200 after.')
st('FB4527', C, 'C3 neighbour stock', 'Read the spring stock row inM4.', '8 in stock, 0 reserved.')
st('FB4528', C, 'C3 neighbour PO part (ruling R31)', 'ORD-M1 PO part 4 x 250 on PO-M1-1: consume 2, register 2 of 2 with release.', 'Report cost 1,000 before and after (whole PO lot); part quantity 2, poReleasedQty 2.')
st('FB4529', C, 'C4 older supplier payment without its advance (ERP-1329-NICE 2)', 'As fin1 read GET /api/v1/supplierPayments (sp_nofill 300 to Beta Metals, stored without unallocatedAdvance).', 'Reads 300 with exactly one audit line ending ": 300". Before: no audit line.')
st('FB4530', C, 'C4 the next write stores it once', 'Refund 50 from Beta Metals; read the stored data file and the API again.', '201; stored sp_nofill 250 with exactly one audit line; a later read adds none.')
st('FB4531', C, 'C4 backup copy read (ERP-1329-NICE 1)', 'Make db.json unreadable and put a backup copy (db.json.local.bak) holding sp_bak 120 without unallocatedAdvance; read supplier payments.', '200; sp_bak reads 120 with its audit line. Before: served with no advance.')
st('FB4532', C, 'C4 older refund record', 'Read sp_ref0 (refund -40, no refundOf, no stored advance).', 'Reads -40 with one audit line ending ": -40".')
st('FB4533', C, 'C4 neighbour stored 0', 'Read sp_has0 (stored advance 0).', 'Keeps 0, no audit line.')
U = 'section U (screens in headless Chromium: the real Order details window, Factory module and dashboard notice, no sign-in)'
st('FB4540', U, 'U1 PDF of a line lowered to 0 (ERP-PDF-ALTQTY, FB4100 style check)', 'Open Order details of ORD-Z and press Export Order PDF.', "The line 'Zero line' (3 ordered, lowered to 0) prints qty 0.")
st('FB4541', U, 'U1 PDF other lines', 'Same PDF.', "'Two line' (5 lowered to 2) prints qty 2; 'Plain line' prints qty 3.")
st('FB4542', U, 'U2 Est. Mfg Cost of a released PO part (ERP-1334-NONCRIT c)', 'ORD-M1: consume 2 and register 2 of 2 with release (API); open Order details, expand line M1.', 'Est. Mfg Cost 1,000 (4 x 250, the whole PO lot). Before: 500.')
st('FB4543', U, 'U2 the part row', 'Same window, part row of bought plate.', "Quantity 2 with '+ 2 released to free stock (on the PO)' under it; subtotal 1,000.")
st('FB4544', U, 'U3 Factory progress bars', 'Open the Factory module (ORD-Z holds a line lowered to 0 units).', 'No progress bar has a NaN width.')
st('FB4545', U, 'U3 the 0-unit line (ERP-1341-NONCRIT)', 'Same screen.', 'The Zero line bar reads 100 % (nothing left to make); the other lines 0 %. Before: the bar had no width (NaN).')
st('FB4546', U, 'U4 dashboard notice, Arabic screen (ERP-N1-NOTES)', 'Dashboard notice with the stored unit cost text "1,000" on ORD-U; no language chosen (Arabic default).', 'Arabic text, right to left, lists 1,000. Before: English.')
st('FB4547', U, 'U4 dashboard notice, English screen', 'Same with English chosen.', 'English text, left to right (unchanged).')
st('FB4548', U, 'U5 blanket close message (ERP-N1-NOTES)', 'Read the built Finance screen code.', "English 'is closed and all its call-offs are settled (each call-off keeps its own status)' and the Arabic twin; the old 'closed with all its call-offs' is gone.")
st('FB4549', U, 'U4 neighbour: nothing unreadable', 'Dashboard notice for ORD-A only (no unreadable figure), Arabic screen.', 'No notice is shown.')
st('FB4539', U, 'U4 Arabic notice has no English sentence', 'Same Arabic notice as FB4546.', 'No English sentence in it.')
W = 'section W (Apply from Wallet tick key, shared/walletView.js walletRateKey; no server)'
st('FB4550', W, 'W1 L.E. order given rate 1 later (ERP-USDWALLET-OBS O1)', 'Key of an L.E. order stored without a rate, and of the same order with rate 1.', 'Equal (the tick stays). Before: different (tick cleared for nothing).')
st('FB4551', W, 'W1 other rates on an L.E. order', 'Rates 0, 50 and text on the L.E. order.', 'Key unchanged.')
st('FB4552', W, 'W2 neighbour USD rate change', 'USD order rate 50 -> 40, or cleared.', 'Key changes (tick cleared, as before).')
st('FB4553', W, 'W2 neighbour currency switch', 'L.E. order switched to USD at rate 1 or 50.', 'Key changes.')
st('FB4554', W, 'W2 neighbour customer / project', 'Customer or project changed.', 'Key changes.')
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s %s: %s] %s %s' % (sid, sec.split(' (')[0], t, V if i == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, t, d, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB4500.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB4500 Non-critical batch 1347 (input checks, hub, report cost, screens, wallet tick)', '', '- **Area / version / common data:** ' + V,
      '- **Ids:** FB4500-FB4554 (%d steps); sections A, C, U and W each start from the seed data on their own private copy and are judged on their own.' % len(S),
      '- **Runner:** scripts/fb4500/run.sh <app tree> <out dir> [A|C|U|W|all] (summary only; full detail in <out dir>/full-<section>.log).', '']
for i, (sid, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (i + 1, sid, sec.split(' (')[0], t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB4500.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
