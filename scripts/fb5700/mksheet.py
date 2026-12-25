# FB5700 sheet (t100: stock per supplier): writes FB5700.md and FB5700.json; the titles come from api.mjs. usage: python3 -I mksheet.py <test-sheets dir>
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
V = ('Version: v1.0001365 or later (t100, stock per supplier). Every unit of stock keeps its supplier: a stock record holds supplierLots, an order '
     'part holds takenSupplierLots (whose units it took); both are written by the server only. Stock that comes in needs a supplier of the list '
     '(opening balance, Add item with stock, a raise by row edit or adjust); units nobody recorded stay without one. Private test copy only, '
     'made-up data (runner seed.mjs), Turso / Dropbox / mail off, no outside network, sign-in gate ON. Stored values are read from the copy\'s '
     'data file. After every step the lots of each record add up to its stock and reserved figures.')
DATA = ('suppliers Alpha (s1) and Delta Co. (s2); stock OLD-A 20 without lots, TWO-B 10 (Alpha 6, Delta Co. 4; 8 reserved), NEG-C -3, DEL-D 2 '
        '(Alpha), USE-E 5 (Delta Co.), LATE-F 6 (Alpha, 3 reserved); orders oMake (8 of TWO-B from stock), oBuy (10 of OLD-A on PO-1 of Delta Co.), oShip (5 of DEL-D on the '
        'way to the customer), oUsed (4 received from Alpha, all used, no PO on the part), oRoot (blanket contract, 3 of LATE-F from stock), oBase (blanket contract, customer reference REF-oBase) with its call-off oCall; users adm1, inv1 inventory, fac1 factory, sales1, fin1')
NO = 'with an English and an Arabic text; the inventory is unchanged.'
OB = '/api/v1/inventory/opening-balance'
D = {
 'FB5700': ('As inv1 POST %s for NEW-1, 6 pieces, once without supplierId and once with "nobody".' % OB, '400 each ' + NO),
 'FB5701': ('The same with supplierId s1 and a false supplierName.', '201; NEW-1 has 6, all Alpha; the line says Alpha.'),
 'FB5702': ('The same line again for s1; then 4 for s2.', '409 ' + NO + ' Then 201: 10 pieces, Alpha 6, Delta Co. 4, two lines.'),
 'FB5703': ('GET %s as inv1.' % OB, 'One line of Alpha, one of Delta Co.'),
 'FB5704': ('PUT the line of Alpha to 2, then to 5.', 'Alpha 2, then 5; Delta Co. stays 4.'),
 'FB5705': ('POST 5 of old-a for s1 (20 old units there); then PUT its supplierId s2.', '25: Alpha 5 and 20 without a supplier; then Delta Co. 5 and 20 without.'),
 'FB5706': ('DELETE that line.', '200; 20 without a supplier.'),
 'FB5707': ('As sales1 POST an opening line.', '403 ' + NO),
 'FB5710': ('As inv1 POST /api/v1/inventory with 7 pieces without a supplier; then with s2 and forged supplierLots.', '400 ' + NO + ' Then stored: Delta Co. 7.'),
 'FB5711': ('The same with 0 pieces and no supplier.', 'Stored.'),
 'FB5712': ('PUT the row: 9 without a supplier; 9 with s1; location with supplierLots []; 8 without a supplier.', '400 ' + NO + ' Then Alpha 2, Delta Co. 7; unchanged by the third call; the last is 200 and leaves 8.'),
 'FB5713': ('POST /api/v1/inventory/adjust on OLD-A: +3 without a supplier; +3 for s1; -4 for s1; -1 for s1.', '400; Alpha 3; 400 (he has only 3); Alpha 2. Refusals ' + NO),
 'FB5714': ('Adjust OLD-A: -5 with supplierId null; -16 with null; -1 with an empty text.', 'null means the units without a supplier: 15 left; 400 for 16; the last is 200, 16 on hand.'),
 'FB5715': ('Adjust NEG-C: -2; then +5 for s1.', 'Still -3; then 2, Alpha 2.'),
 'FB5720': ('GET /api/v1/inventory as inv1.', 'OLD-A: quantityIncoming 10, incomingEntries one entry of Delta Co. with 10.'),
 'FB5721': ('As inv1 receive 4 of oBuy (dispatch-action receive-component).', '200; OLD-A 24: Delta Co. 4, 20 without a supplier.'),
 'FB5722': ('As fac1 consume 3 of TWO-B for oMake (consume-factory-component).', '200; TWO-B 7; the part has takenSupplierLots Alpha 3.'),
 'FB5723': ('As adm1 save oMake with takenSupplierLots changed to 99 of Delta Co.; save it again without the field.', '200; the part still says Alpha 3.'),
 'FB5724': ('As adm1 confirm the delivery of 5 of oShip (2 in stock).', '200; DEL-D 0 without lots, 0 reserved; the part says Alpha 2; one new entry in the order log says that 3 of 5 units of DEL-D were not available, 2 taken.'),
 'FB5725': ('As adm1 hard-delete oUsed.', '200; USE-E 5, all Delta Co.'),
 'FB5726': ('As adm1 open oMake; as fac1 consume 1 more of TWO-B; as adm1 save the copy opened before; then save the order as the consume action returned it.', '409, stock and orders unchanged; then 200: TWO-B 6 (Alpha 2, Delta Co. 4), the part says Alpha 4.'),
 'FB5727': ('Save oMake with status MANUFACTURING_COMPLETED (this uses up the rest of its stock) and line quantity 0: as sales1 with an old recordRev; as adm1 with an old one; as adm1 with the right one. Then as adm1 with the right quantity.', '403, 409, 400, stock and orders unchanged each time; then 200: the 4 reserved units of Delta Co. leave first; TWO-B 2 (Alpha), the part says Alpha 4, Delta Co. 4.'),
 'FB5728': ('As adm1 save oRoot with status MANUFACTURING_COMPLETED and internal order number REF-oBase (oCall would then belong to oRoot); then without the new number.', '400 (would move call-off), stock and orders unchanged; then 200: LATE-F 3 (Alpha).'),
 'FB5730': ('As adm1 POST an order and then a line, both with made-up supplierLots and takenSupplierLots.', 'Both stored without these fields.'),
 'FB5731': ('As adm1 PUT the line lUsed with false takenSupplierLots, with an empty list and without the field; then update-component of cUsed with false ones.', 'The part still says Alpha 4 after each call.'),
 'FB5740': ('As inv1 adjust USE-E +1 for s1. Then the server is stopped and started again on the same data.', 'OLD-A is byte for byte as before; USE-E Alpha 1, Delta Co. 5.'),
 'FB5741': ('Read USE-E; adjust it +1 for s1.', 'As stored before; then Alpha 2, Delta Co. 5.'),
 'FB5750': ('As inv1, screens in English, open Inventory & Hub; choose the supplier Delta Co., then "No supplier recorded".', 'The list names Alpha, Delta Co. and the stock without a supplier. Delta Co.: only TWO-B and USE-E. No supplier: OLD-A, none of TWO-B, DEL-D, USE-E.'),
 'FB5751': ('All suppliers again; search for Delta, for the "No supplier recorded" text of that language, for DEL-D, for "made-up part USE-E".', 'TWO-B and USE-E; OLD-A and NEG-C; DEL-D; USE-E.'),
 'FB5752': ('Open the tabs reception, hub, dispatch and opening balance.', 'Each opens; no page error.'),
 'FB5753': ('As inv1, screens in Arabic, open Inventory & Hub; choose the supplier Delta Co., then "No supplier recorded".', 'The list names Alpha, Delta Co. and the stock without a supplier. Delta Co.: only TWO-B and USE-E. No supplier: OLD-A, none of TWO-B, DEL-D, USE-E.'),
 'FB5754': ('All suppliers again; search for Delta, for the "No supplier recorded" text of that language, for DEL-D, for "made-up part USE-E".', 'TWO-B and USE-E; OLD-A and NEG-C; DEL-D; USE-E.'),
 'FB5755': ('Open the tabs reception, hub, dispatch and opening balance.', 'Each opens; no page error.'),
}
SEC = {'0': 'A', '1': 'B', '2': 'C', '3': 'D', '4': 'E', '5': 'U'}
T = re.findall(r"check\('(FB57\d\d)', '((?:[^'\\]|\\.)*)'", open(os.path.join(HERE, 'api.mjs'), encoding='utf-8').read())
U = {'0': 'the list names the suppliers; the filter shows one supplier, then the stock without one', '1': 'the search finds a supplier, the stock without one, a part number and a description', '2': 'every inventory tab opens without a page error'}
T += [('FB575%d' % n, ('English: ' if n < 3 else 'Arabic: ') + U[str(n % 3)]) for n in range(6)]
assert [i for i, _ in T] == sorted(D), 'the steps of api.mjs and of this sheet differ'
S = [(i, 'section ' + SEC[i[4]], t.replace("\\'", "'"), D[i][0], D[i][1]) for i, t in T]
out = sys.argv[1]
wr = lambda n, s: open(os.path.join(out, n), 'w', encoding='utf-8', newline='\n').write(s)
wr('FB5700.json', json.dumps([{'step_number': str(n + 1), 'description': '[%s %s: %s] %s %s' % (i, sec, t, V + ' Seed: ' + DATA + '.' if n == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for n, (i, sec, t, d, sym) in enumerate(S)], ensure_ascii=False, indent=2))
md = ['# NexusERP-AI FB5700 t100: every unit of stock keeps its supplier (server)', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + DATA + '.',
      '- **Ids:** FB5700-FB5707, FB5710-FB5715, FB5720-FB5728, FB5730-FB5731, FB5740-FB5741, FB5750-FB5755 (%d steps, one grouped sheet, 6 sections); each section runs on its own fresh private server; within a section the steps run in order.' % len(S),
      '- **Runner:** scripts/fb5700/run.sh <app tree> <out dir> [A..E|U|all] (summary only; full detail in <out dir>/full-<section>.log). Expect %d of %d.' % (len(S), len(S)), '']
for n, (i, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (n + 1, i, sec, t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
wr('FB5700.md', '\n'.join(md)); print(len(S), 'steps')
