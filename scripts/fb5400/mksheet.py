# FB5400 sheet (critical C9: ERP-INV-WRITE-NOROLEGATE, V-R50 N8): writes test-sheets/FB5400.md and FB5400.json. usage: python3 mksheet.py <test-sheets dir>
import json, sys, os
V = ('Version: the build after v1.0001358 that carries the critical fix ERP-INV-WRITE-NOROLEGATE: the Inventory row writes had no role check, '
     'so any signed-in role (sales, finance, crm, warehouse ...) changed the quantity on hand, cost, price, reserved quantity or order reference of a '
     'part (POST /api/v1/inventory/adjust and PUT /api/v1/inventory/:id answered 200). Now POST /api/v1/inventory (Inventory > Add item), '
     'PUT /api/v1/inventory/:id, POST /api/v1/inventory/adjust and DELETE /api/v1/inventory/:id are written only by admin, management and the '
     'roles the Inventory & Hub screen is mapped to in Settings (roleMappings.inventory, default inventory; roles of the user\'s groups count where '
     'the identity gate lets the user through, the same people as the R50 inventory opening balance); others get 403 with an English and an '
     'Arabic text and nothing changed; a user with no role gets the no-role text. Reads are unchanged. Stock moved by order work (reception, hub, '
     'stock take, dispatch) keeps its own action gates. Private test copy only, made-up data (runner seed.mjs), Turso / Dropbox / mail off, no '
     'outside network, identity gate ON (section G: OFF): every user signs in with POST /api/v1/login and sends only the session cookie '
     '(section G: the x-user header; section H: an API key made by the copy\'s admin). Stored values are read back from the copy\'s data file.'
     ' Since v1.0001364 (t100, stock per supplier) stock that comes in names its supplier: every adjust up, Add item with stock and opening line carries supplierId s1 (Sup Y).')
DATA = ('made-up users adm1 admin, mgr1 management, inv1 inventory, grp1 no own role but member of group g_inv (roles inventory), fin1 finance, '
        'sales1 sales, crm1 crm, wh1 warehouse, log1 logistics, om1 order_management, nor1 no role; Settings roleMappings.inventory [inventory]; '
        'Inventory rows inv_A Widget A (W-A) 100 on hand / 30 reserved, cost 50, price 80; inv_B Gadget B (G-B) 40, cost 20, orderRef ORD-T1; '
        'inv_C Thing C (T-C) 7, cost 9; inv_P Gear P (P-G) 2, cost 12; order ORD-T3 (o3) trading part cp3 Gear P 10 ORDERED on PO-T3')
ADJ = 'POST /api/v1/inventory/adjust {id or sku, delta, reason}'
REF = '403 with an English text ("... nothing was changed") and an Arabic text; the Inventory rows are byte-for-byte unchanged.'
REFN = '403; the Inventory rows are byte-for-byte unchanged.'
S = []
def st(sid, sec, title, desc, sym): S.append((sid, sec, title, desc, sym))
for sid, u, what in [('FB5400', 'sales1', 'sales'), ('FB5401', 'fin1', 'finance'), ('FB5402', 'crm1', 'crm'), ('FB5403', 'wh1', 'warehouse (not mapped to Inventory)'),
                     ('FB5404', 'log1', 'logistics (not mapped)'), ('FB5405', 'om1', 'order management')]:
    st(sid, 'section A', '%s: stock adjust is refused (403), rows unchanged' % what, 'As %s %s on inv_A, delta 7.' % (u, ADJ), REF + ' Before the fix: 200 and inv_A on hand 107.')
st('FB5406', 'section A', 'a user with no role: stock adjust is refused (403), rows unchanged', 'As nor1 adjust sku W-A delta -5.', REFN)
st('FB5407', 'section A', 'sales by part number and a negative delta: refused, quantity and reserved unchanged', 'As sales1 adjust sku g-b (other case) delta -40.', REF + ' inv_B still 40.')
st('FB5410', 'section B', 'sales: quantity on hand change refused (403), rows unchanged', 'As sales1 PUT /api/v1/inventory/inv_A {quantityInStock 999}.', REF + ' Before: 200 and 999 stored.')
st('FB5411', 'section B', 'finance: cost change refused (403), rows unchanged', 'As fin1 PUT inv_A {lastCost 1}.', REF)
st('FB5412', 'section B', 'crm: price change refused (403), rows unchanged', 'As crm1 PUT inv_A {price 1}.', REF)
st('FB5413', 'section B', 'order management: reserved quantity change refused (403), rows unchanged', 'As om1 PUT inv_A {quantityReserved 0}.', REF)
st('FB5414', 'section B', 'warehouse: order reference change refused (403), rows unchanged', 'As wh1 PUT inv_B {orderRef ORD-X, poNumber PO-X}.', REF)
st('FB5415', 'section B', 'a user with no role: whole-row change refused (403), rows unchanged', 'As nor1 PUT inv_C with the whole row and quantityInStock 0.', REFN)
st('FB5416', 'section B', 'sales: PUT of an unknown id (a create through PUT) refused, no row added', 'As sales1 PUT /api/v1/inventory/inv_NEW {id inv_NEW, sku NEW-1, quantityInStock 50}.', REF + ' No row inv_NEW.')
ITEM = '{sku, description, quantityInStock 25, unit pcs, lastCost 4, category Mechanical, quantityReserved 0} (the Inventory > Add item payload)'
st('FB5420', 'section C', 'sales: Add item refused (403), no row added', 'As sales1 POST /api/v1/inventory ' + ITEM + ', sku S-1.', REF + ' No row S-1.')
st('FB5421', 'section C', 'finance: Add item refused (403), no row added', 'As fin1 POST /api/v1/inventory, sku F-1.', REF + ' No row F-1.')
st('FB5422', 'section C', 'crm and warehouse: Add item refused (403), no row added', 'As crm1 (sku C-1) and wh1 (sku WH-1) POST /api/v1/inventory.', REF + ' No row C-1 or WH-1.')
st('FB5423', 'section C', 'a user with no role: Add item refused (403), no row added', 'As nor1 POST /api/v1/inventory, sku N-1.', REFN + ' No row N-1.')
st('FB5424', 'section C', 'sales and finance: delete of a row refused (403), the row stays', 'As sales1 DELETE /api/v1/inventory/inv_A; as fin1 DELETE /api/v1/inventory/inv_B.', REF + ' inv_A and inv_B still there.')
st('FB5425', 'section C', 'the keeper\'s delete answers as before (no delete route): the row stays', 'As inv1 DELETE /api/v1/inventory/inv_C.', 'Not 403 (the answer the app gave before: there is no Inventory delete route); inv_C and every row unchanged.')
st('FB5430', 'section D', 'keeper (inventory): stock adjust +5 then -3 stored, with a log line', 'As inv1 adjust inv_C delta 5, then sku t-c delta -3.', 'Both 200; inv_C 9 on hand; its log has "Stock level adjusted from 12 to 9".')
st('FB5431', 'section D', 'keeper: Inventory > Add item (screen payload) stores the row', 'As inv1 POST /api/v1/inventory, sku K-1, quantityInStock 12, lastCost 3.', '2xx; row K-1 with 12 on hand and cost 3.')
st('FB5432', 'section D', 'keeper: edit of description and cost stored, nothing else changes', 'As inv1 PUT inv_B {description Gadget B v2, lastCost 21}.', '200; stored; on hand and orderRef unchanged.')
st('FB5433', 'section D', 'admin: adjust, edit and Add item work', 'As adm1 adjust inv_P +4, PUT inv_P {price 30}, POST sku AD-1.', '200 / 200 / 2xx; inv_P 6 on hand, price 30; row AD-1.')
st('FB5434', 'section D', 'management: adjust, edit and Add item work', 'As mgr1 adjust inv_A +2, PUT inv_A {minStockLevel 10}, POST sku MG-1.', '200 / 200 / 2xx; inv_A 102, minimum 10; row MG-1.')
st('FB5435', 'section D', 'reads unchanged: sales, finance and crm still read the Inventory list and a row (200)', 'As sales1, fin1, crm1 GET /api/v1/inventory and GET /api/v1/inventory/inv_A.', 'All 200; the list has every row.')
st('FB5436', 'section D', 'the reserved-floor check of the adjust is unchanged for the keeper (400, nothing changed)', 'As inv1 adjust inv_A delta -95 (would leave 7, below 30 reserved).', '400; rows unchanged.')
st('FB5440', 'section E', 'group-only inventory user, gate ON: refused (403) by the existing no-role refusal, rows unchanged (pre-existing, V-R50 N1)', 'As grp1 adjust inv_C +1.', '403 with the no-role text (the identity gate counts only admin from groups; same for every role gate, known item N1); rows unchanged.')
st('FB5441', 'section E', 'Settings maps Inventory to inventory + warehouse: the warehouse user adjusts (200, stored)', 'As adm1 PUT /api/v1/settings/system_settings roleMappings.inventory [inventory, warehouse]; as wh1 adjust inv_C +2.', '200 / 200; inv_C 9.')
st('FB5442', 'section E', 'with that mapping the warehouse user edits and adds rows (200)', 'As wh1 PUT inv_C {lastCost 10}; POST sku WH-2.', '200 / 2xx; stored.')
st('FB5443', 'section E', 'mapping back to inventory only: the warehouse user is refused again (403), rows unchanged', 'As adm1 set roleMappings.inventory [inventory]; as wh1 adjust inv_C +1.', '200; then ' + REF)
st('FB5444', 'section E', 'Inventory mapped to warehouse only: the inventory-role user is refused (the mapping decides), admin and management still write', 'As adm1 set roleMappings.inventory [warehouse]; as inv1 adjust inv_C +1; as adm1 and mgr1 adjust inv_C +1 each; mapping set back.', 'inv1 ' + REF + ' adm1 and mgr1 200; inv_C 11.')
st('FB5445', 'section E', 'the refusal text names the mapped roles (English) and has an Arabic text', 'As sales1 PUT inv_A {quantityInStock 1}.', '403; the text says "inventory roles (inventory)"; Arabic text present.')
st('FB5450', 'section F', 'keeper: inventory opening balance line still stored (R50 route)', 'As inv1 POST /api/v1/inventory/opening-balance {partNumber OB-1, description, unit pcs, cost 5, price 9, quantity 8}.', '2xx; row OB-1 with 8 on hand and one opening line.')
st('FB5451', 'section F', 'sales: inventory opening balance still refused (403), rows unchanged', 'As sales1 POST /api/v1/inventory/opening-balance {partNumber OB-2 ...}.', REF)
st('FB5452', 'section F', 'keeper plain edit with forged opening lines keeps the stored ones (R50 protection kept)', 'As inv1 PUT the OB-1 row {description Opening part v2, openingLots [forged 999], openingBaseline 999}.', '200; description stored; openingLots and openingBaseline as before.')
st('FB5453', 'section F', 'sales: adjust of the opening row refused, its lots and quantity unchanged', 'As sales1 adjust the OB-1 row +50.', REF)
st('FB5454', 'section F', 'keeper receipt of a PO part (order dispatch action, not these routes) still raises the stock', 'As inv1 POST /api/v1/orders/o3/dispatch-action {action receive-component, payload {itemId it3, compId cp3, qty 3}}.', '200; inv_P 5; cp3 received 3.')
st('FB5455', 'section F', 'sales receipt of the same part is refused by its own action gate (403), rows unchanged', 'As sales1 the same receipt, qty 1.', '403 (reception is for the inventory roles); rows unchanged.')
st('FB5460', 'section G', 'gate OFF: sales adjust and edit refused (403), rows unchanged', 'Identity gate OFF in the copy, callers name themselves with x-user. As sales1 adjust inv_A +3 and PUT inv_A {lastCost 2}.', REF)
st('FB5461', 'section G', 'gate OFF: keeper adjust stored (200)', 'As inv1 adjust inv_A +3.', '200; inv_A 103.')
st('FB5462', 'section G', 'gate OFF: group-only inventory user writes (group roles count, as on the R50 routes)', 'As grp1 adjust inv_A +1 and POST sku GR-1.', '200 / 2xx; inv_A 104; row GR-1.')
st('FB5463', 'section G', 'gate OFF: a user with no role gets the no-role text (403), rows unchanged', 'As nor1 adjust inv_A +1.', '403 with "has no role assigned" and an Arabic text; rows unchanged.')
st('FB5464', 'section G', 'gate OFF: no user named at all is refused (401 or 403), rows unchanged', 'No x-user: adjust inv_A +1, POST sku AN-1, PUT inv_A {quantityInStock 1}.', '401 (Authentication required) or 403 each; rows unchanged, no row AN-1.')
st('FB5470', 'section H', 'sales API key: adjust refused (403), rows unchanged', 'As adm1 POST /api/v1/api-keys {name, username sales1, allowLive true} (also for fin1, inv1, mgr1, crm1; key text never printed); with the sales1 key (x-api-key) adjust inv_A +9.', REF)
st('FB5471', 'section H', 'finance API key: cost edit refused (403), rows unchanged', 'With the fin1 key PUT inv_A {lastCost 0}.', REF)
st('FB5472', 'section H', 'crm API key: Add item refused (403), no row added', 'With the crm1 key POST sku CK-1.', REF + ' No row CK-1.')
st('FB5473', 'section H', 'keeper API key: adjust stored (200)', 'With the inv1 key adjust inv_C +4.', '200; inv_C 11.')
st('FB5474', 'section H', 'management API key: edit stored (200)', 'With the mgr1 key PUT inv_C {price 15}.', '200; price 15 stored.')
st('FB5480', 'section I', 'before restart: keeper adjust +5 stored, sales adjust refused', 'As inv1 adjust inv_A +5 (reason "FB5400 before restart"); as sales1 adjust inv_A +50. Then the server is stopped and started again on the same data.', '200; then ' + REF + ' inv_A 105.')
st('FB5481', 'section I', 'after restart: the keeper\'s adjust is kept (105 on hand, 30 reserved, log line)', 'Read inv_A.', '105 on hand, 30 reserved, log line with the reason.')
st('FB5482', 'section I', 'after restart: the refused change left nothing (no sales log line, other rows as seeded)', 'Read the Inventory rows.', 'No log line by sales1; inv_B 40, inv_C 7, inv_P 2; 4 rows.')
st('FB5483', 'section I', 'after restart: sales adjust still refused (403)', 'As sales1 adjust inv_A +1.', REF)
st('FB5484', 'section I', 'after restart: finance edit and crm Add item still refused (403)', 'As fin1 PUT inv_B {lastCost 0}; as crm1 POST sku CR-9.', REF)
st('FB5485', 'section I', 'after restart: keeper edit still stored (200)', 'As inv1 PUT inv_C {lastCost 11}.', '200; stored.')
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s %s: %s] %s %s' % (sid, sec, t, V + ' Seed: ' + DATA + '.' if i == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, t, d, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB5400.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB5400 Critical C9: Inventory rows are written only by the Inventory roles, management or an admin', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + DATA + '.',
      '- **Ids:** FB5400-FB5407, FB5410-FB5416, FB5420-FB5425, FB5430-FB5436, FB5440-FB5445, FB5450-FB5455, FB5460-FB5464, FB5470-FB5474, FB5480-FB5485 (%d steps, one grouped sheet, 9 sections); each section runs on its own fresh private server and is judged on its own.' % len(S),
      '- **Runner:** scripts/fb5400/run.sh <app tree> <out dir> [A..I|all] (summary only; full detail in <out dir>/full-<section>.log). Expect %d of %d.' % (len(S), len(S)), '']
for i, (sid, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (i + 1, sid, sec, t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB5400.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
