# FB4900 sheet (R49 ERP-DELIVERY-OVERRIDE): writes test-sheets/FB4900.md and FB4900.json. usage: python3 mksheet.py <test-sheets dir>
import json, sys, os
V = ('Version: the build after v1.0001353 that carries R49 ERP-DELIVERY-OVERRIDE (for one customer; Settings switch "Inventory Keeper '
     'Delivery (Finance Delegated)", on when not stored): the inventory keeper may deliver goods at the hub to the customer without waiting '
     'for the finance approval (dispatch-action keeper-deliver {items:[{itemId, qty}], requestId}: the part finance has not approved is '
     'approved under the keeper\'s delegation and kept as delegatedDispatchQty, then the normal release, shipment and delivery steps run), '
     'and may receive from the supplier and deliver the same quantity in one step (keeper-receive-deliver {itemId, compId, qty, requestId}: '
     'the normal receipt, then the same chain); one write at the end, so a refusal at any step stores nothing; a repeated requestId is '
     'refused 409; each delivery gets a delivery note (GET /api/v1/orders/<id>/delivery-note/<delivery id>, HTML file in English and '
     'Arabic). Private test copy only, made-up data (runner seed.mjs), Turso / Dropbox / mail off, no outside network; requests name a '
     'made-up user in the x-user header (adm1 admin, inv1 inventory keeper, fin1 finance, mgr1 management, sales1 sales, om1 order '
     'management, crm1 crm). "Receive" = the normal receipt dispatch-action receive-component by inv1; "normal path" = fin1 '
     'approve-dispatch-receipt, inv1 release-delivery, ship-items and confirm-delivery with a signed note file.')
DATA = ('customers c1 Alpha Trading, c2 Beta Co; supplier s1; trading orders ORD-<K> (id o<k>, line i<k> "widget <k>", 10 x 100 tax 14 '
        'unless said, one supplier part p<k> ORDERED on SPO-p<k>) in WAITING_SUPPLIERS; ORD-B2: older line of 3 with 5 at the hub; '
        'ORD-B3: on hold with 2 at the hub; ORD-C2 (Beta Co, 6); ORD-D2: line 5 with a part of 8; ORD-D3: older line of 5 with 2 '
        'delivered and none shipped; ORD-D4: kit line with two supplier parts; ORD-D5: manufacturing line; ORD-H1 / H2 (Beta Co, 4) and '
        'ORD-H3 / H4 (Beta Co, 3) twins; the Settings switch is not stored')
NOTHING = 'nothing changed (the order\'s lines, status, deliveries, log count and request list and the stock row are as before)'
S = []
def st(sid, sec, title, desc, sym): S.append((sid, sec, title, desc, sym))
st('FB4900', 'section A', 'keeper delivers part of the hub stock',
   'Receive 10 on ORD-A1; as inv1 keeper-deliver 4 (new request id).',
   '200; line hub 10, approved 4, dispatched 4, shipped 4, delivered 4, delegatedDispatchQty 4; stock row CMP-pa1 10 -> 6; one delivery record (lines ia1 x 4, delegated, keeper inv1, mode from-stock, no signed note file); status not DELIVERED. Before the fix: 400 Unknown action.')
st('FB4901', 'section A', 'keeper delivers the rest', 'Keeper-deliver 6 more (new request id).',
   '200; delivered 10, approved 10 of which 10 delegated; stock row 0; status DELIVERED (not paid); two delivery records.')
st('FB4902', 'section A', 'finance approval is used first', 'Receive 10 on ORD-A2; fin1 approves 3 (approve-dispatch-receipt); inv1 keeper-deliver 5.',
   '200; approved 5 of which 2 delegated; delivered 5; the order log has one line "Delivered under inventory-keeper delegation (finance approval waived): 5 pcs of widget a2 (2 approved under the delegation) ... finance approval delegated for 2 unit(s)".')
st('FB4903', 'section A', 'an admin may use it', 'Receive 5 on ORD-A3; adm1 keeper-deliver 5.', '200; delivered 5.')
st('FB4910', 'section B', 'more than the stock for the order', 'Receive 5 on ORD-B1; keeper-deliver 6.',
   '400 "... 6 of widget b1 is more than the 5 in stock for this order; nothing was delivered." with an Arabic text; ' + NOTHING + '.')
st('FB4911', 'section B', 'more than the order still needs', 'ORD-B2 (line 3, 5 at the hub): keeper-deliver 4, then 3.',
   '4: 400 "... more than the order still needs (3) ..."; ' + NOTHING + '. 3: 200, delivered 3.')
st('FB4912', 'section B', 'roles without the right', 'Receive 5 on ORD-B4; keeper-deliver 1 as sales1, fin1, mgr1, crm1 and om1.',
   'Each 403 "Refused: delivering to the customer under the finance delegation is done by the inventory roles (inventory) or an admin." with an Arabic text; ' + NOTHING + '.')
st('FB4913', 'section B', 'Settings switch off', 'As adm1 save the settings with inventoryDeliveryOverrideEnabled false; inv1 keeper-deliver 1 on ORD-B4.',
   '403 "... switched off in Settings; nothing was changed."; ' + NOTHING + '.')
st('FB4914', 'section B', 'repeat press', 'Receive 5 on ORD-B5; keeper-deliver 2 with request id R; again 2 with the same R.',
   'First 200; second 409 "Refused: this delivery was already recorded (the same request was sent again); nothing was changed."; delivered stays 2, one delivery record.')
st('FB4915', 'section B', 'bad requests', 'On ORD-B5 keeper-deliver with quantity 1.5, with 0, without a request id, with an unknown line; on ORD-B3 (on hold) 1.',
   'Each 400 (the hold one names IN_HOLD); ' + NOTHING + '.')
st('FB4920', 'section C', 'receive and deliver part in one step', 'ORD-C1: as inv1 keeper-receive-deliver 4 of part pc1.',
   '200; part received 4; line hub 4, approved 4 (4 delegated), dispatched / shipped / delivered 4; stock row CMP-pc1 in 4, out 4 = 0; delivery record mode receive-and-deliver, keeper inv1; the normal "Trading Component Receipt: 4" log and one delegation log line "... received from the supplier and delivered in one step, by inv1 ..."; status not DELIVERED.')
st('FB4921', 'section C', 'receive and deliver the rest', 'Keeper-receive-deliver 6 more.', '200; part received 10; delivered 10; status DELIVERED; stock row 0.')
st('FB4922', 'section C', 'an admin, whole order', 'ORD-C2 (Beta Co, 6): adm1 keeper-receive-deliver 6.', '200; delivered 6; status DELIVERED.')
st('FB4930', 'section D', 'more than still expected from the supplier', 'ORD-D2 (part 8): keeper-receive-deliver 9.',
   '400 "... 9 is more than the 8 still expected from the supplier; nothing was received or delivered." with Arabic; ' + NOTHING + '.')
st('FB4931', 'section D', 'more than the order still needs', 'ORD-D2 (line 5, part 8): keeper-receive-deliver 6.', '400 "... more than the order still needs (5) ..."; ' + NOTHING + '.')
st('FB4932', 'section D', 'all or nothing', 'ORD-D3 (older line: 2 delivered, none shipped): keeper-receive-deliver 3.',
   '400 "Cannot deliver 3 units of widget d3. Only 1 units are in transit on a truck." (the delivery step refuses after the receipt step passed); NO receipt stored (part received 0), no stock row change, no log, no delivery: ' + NOTHING + '. Design: one write at the end, so the receipt is not left half done; the keeper uses the normal receipt for such a line.')
st('FB4933', 'section D', 'kit and manufacturing lines', 'Keeper-receive-deliver 1 on ORD-D4 part pd4a (kit line, two supplier parts) and on ORD-D5 (manufacturing).',
   'Kit: 400 "... this line has several supplier parts; receive them with the normal receipt, then deliver from the hub."; manufacturing: 400 "... only for trading lines ..."; ' + NOTHING + '.')
st('FB4934', 'section D', 'roles, repeat, switch off', 'ORD-D6: keeper-receive-deliver 1 as sales1, fin1, mgr1; inv1 2 with request id R; again with R; switch off; inv1 1.',
   'Roles 403; first 200; repeat 409; switch off 403 "... switched off ..."; after each refusal ' + NOTHING + '; part received stays 2.')
st('FB4940', 'section E', 'delivery note of a keeper delivery', 'Receive 10 on ORD-E1; keeper-deliver 4; as inv1 GET the delivery note of that delivery.',
   '200 text/html, attachment "DeliveryNote-ORD-E1-DEL-<n>.html"; titles "Delivery Note" and "إذن تسليم"; company Made Up Trading; deliver to Alpha Trading; customer PO CPO-ORD-E1; order ORD-E1; line widget e1, pcs, 4; note number = the delivery id; keeper inv1; the delegation text in English and Arabic; signature lines for the keeper and the customer.')
st('FB4941', 'section E', 'delivery note of a receive-and-deliver', 'Keeper-receive-deliver 3 on ORD-E2; GET its note.', '200; line widget e2 x 3; customer PO CPO-ORD-E2; the delegation text.')
st('FB4942', 'section E', 'who may download', 'GET the ORD-E1 note as fin1, sales1, crm1; GET an unknown delivery id and an unknown order.',
   'fin1 200, sales1 200, crm1 403 (with Arabic text); unknown delivery 404; unknown order 404.')
st('FB4943', 'section E', 'note of a normal delivery; re-download', 'Normal path for the other 6 of ORD-E1 (signed note uploads/pod/pod-1700000000000-10149.pdf); GET its note; GET the first note twice.',
   'The normal record keeps its signed note file and is not delegated; its note shows 6 and no delegation text; the first note downloads again unchanged (quantity 4).')
st('FB4950', 'section F', 'normal path: keeper cannot approve or release early', 'Receive 10 on ORD-F1; inv1 approve-dispatch-receipt 5; inv1 release-delivery 5.',
   'Approve 403 (finance only, as before); release 400 "... Finance receipt required ..." (as before).')
st('FB4951', 'section F', 'normal path: release', 'fin1 approves 5; sales1 release 5; inv1 release 6; inv1 release 5.', 'sales1 403; 6: 400; 5: 200; line 10 / 5 / 5 / 0 / 0.')
st('FB4952', 'section F', 'normal path: signed note still required', 'Ship 5; confirm-delivery 5 without a note; with uploads/pod/pod-1700000000000-10249.pdf.',
   'Without: 400 "Signed Delivery Note is required to confirm delivery."; with: 200, delivered 5, record with the note file, no delegation, no delegatedDispatchQty, no delegation log, no request list.')
st('FB4953', 'section F', 'normal path: whole order', 'Receive 10 on ORD-F2; normal path for 10.', 'Status DELIVERED, delivered 10, stock row 0, no keeper traces.')
st('FB4960', 'section G', 'switch on by default', 'Read the settings; receive 10 on ORD-G1; keeper-deliver 2.', 'The switch is not stored (or true); 200.')
st('FB4961', 'section G', 'switch off refuses both', 'adm1 saves the switch false; keeper-deliver 1 on ORD-G1; keeper-receive-deliver 1 on ORD-G2.',
   'Stored false; both 403 with English "switched off" and Arabic "غير مفعّل" texts; ' + NOTHING + '.')
st('FB4962', 'section G', 'switch off leaves the normal path', 'Normal path for 3 on ORD-G1.', 'Delivered 5 (2 + 3).')
st('FB4963', 'section G', 'switch on again', 'adm1 saves the switch true; keeper-deliver 1 on ORD-G1.', '200; delivered 6.')
st('FB4970', 'section H', 'twins: keeper delivery = normal path', 'Receive 4 on ORD-H1 and keeper-deliver 4; receive 4 on ORD-H2 and normal path 4. Compare.',
   'Same status, same line counts (hub / approved / dispatched / shipped / delivered), same stock row figures, same Finance Position PO account numbers and same Account Status PO account numbers.')
st('FB4971', 'section H', 'twins: receive-and-deliver = receipt + normal path', 'Keeper-receive-deliver 3 on ORD-H3; receive 3 on ORD-H4 and normal path 3. Compare.', 'As FB4970.')
st('FB4972', 'section H', 'order log and approval shown as delegated', 'Read ORD-H1.',
   'One log line "Delivered under inventory-keeper delegation (finance approval waived): 4 pcs of widget h1 (4 approved under the delegation) from the stock at the hub, by inv1; finance approval delegated for 4 unit(s); delivery note <the delivery id>" by user inv1, plus the normal step lines (Delivery Authorization Receipt ... - delegated to the inventory keeper (finance approval waived), Shipment Released from Hub: 4, Items transitioned to IN TRANSIT: 4, Customer Delivery Confirmed (Complete)); approvedForDispatchQty 4 and delegatedDispatchQty 4.')
st('FB4973', 'section H', 'twins after payment', 'fin1 records a payment of 456 (4 x 100 + 14% tax) on ORD-H1 and on ORD-H2. Compare again.', 'Both 200; same status and the same figures as in FB4970.')
st('FB4974', 'section H', 'customer AR', 'Read the AR row of Beta Co and Finance Position.', 'Paid 912 (both payments); both twin pairs keep equal Finance Position numbers.')
U = ('Screens (headless browser, built screens of the same tree; the app is opened as a made-up user without a password): ')
st('FB4980', 'section U', 'Product Hub table and button', U + 'receive 10 on ORD-A1; as inv1 open Inventory & Hub > Product Hub.',
   'A card "Deliver to customer from stock (finance delegated)" lists ORD-A1 with the button "Deliver to customer (finance delegated)".')
st('FB4981', 'section U', 'dialog maximum', 'Click the button; type 11; Confirm.', 'The dialog shows maximum 10 and says "Enter a whole number from 1 to 10"; nothing is sent (delivered stays 0).')
st('FB4982', 'section U', 'dialog delivers', 'Type 4; Confirm.', 'A success panel; ORD-A1 has 4 delivered, 4 delegated.')
st('FB4983', 'section U', 'download the note', 'Click "Download delivery note".', 'A file DeliveryNote-ORD-A1-DEL-<n>.html downloads, with "Delivery Note", "إذن تسليم", Alpha Trading, quantity 4 and keeper inv1.')
st('FB4984', 'section U', 'row after delivery', 'Close the dialog.', 'The ORD-A1 row shows 6 pcs in stock.')
st('FB4985', 'section U', 'Reception button', 'Open the Reception tab.',
   '"Receive and deliver to customer" shows on the ORD-C1 row (SPO-pc1); not on the kit line ORD-D4 nor the manufacturing line ORD-D5; the normal receipt button stays on every row.')
st('FB4986', 'section U', 'receive and deliver on the screen', 'Click it on ORD-C1; type 3; Confirm.', 'Maximum 10; success panel; part received 3, delivered 3, delegated 3.')
st('FB4987', 'section U', 'its note', 'Download the delivery note.', 'File DeliveryNote-ORD-C1-DEL-<n>.html with quantity 3 and the delegation text.')
st('FB4988', 'section U', 'no page error', 'During FB4980-FB4987.', 'No page error.')
st('FB4989', 'section U', 'Arabic', 'Open the screens in Arabic (Product Hub, Reception).', 'Texts "تسليم للعميل من المخزن (بتفويض المالية)", "تسليم للعميل (بتفويض المالية)" and "استلام وتسليم للعميل".')
st('FB4990', 'section U', 'Settings switch shown', 'As adm1 open Settings.', 'A switch "Inventory Keeper Delivery (Finance Delegated)", shown on.')
st('FB4991', 'section U', 'Settings switch off', 'Click it.', 'The settings store inventoryDeliveryOverrideEnabled false.')
st('FB4992', 'section U', 'buttons hidden when off', 'As inv1 open Product Hub and Reception.', 'No hub delivery card and no "Receive and deliver to customer" button; the normal Reception row stays.')
st('FB4993', 'section U', 'switch on again', 'As adm1 click the switch again; as inv1 open Product Hub.', 'Stored true; the card is back.')
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s %s: %s] %s %s' % (sid, sec, t, V + ' Seed: ' + DATA + '.' if i == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, t, d, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB4900.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB4900 R49: inventory keeper delivery under the finance delegation, receive and deliver in one step, delivery note', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + DATA + '.',
      '- **Ids:** FB4900-FB4903, FB4910-FB4915, FB4920-FB4922, FB4930-FB4934, FB4940-FB4943, FB4950-FB4953, FB4960-FB4963, FB4970-FB4974, FB4980-FB4993 (%d steps, one grouped sheet, 9 sections); each section starts from the seed data on its own private copy; within a section the steps run in order.' % len(S),
      '- **Runner:** scripts/fb4900/run.sh <app tree> <out dir> [A..H|U|all] (summary only; full detail in <out dir>/full-<section>.log; section U needs the built dist/ and the headless browser). Expect %d of %d.' % (len(S), len(S)), '']
for i, (sid, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (i + 1, sid, sec, t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB4900.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
