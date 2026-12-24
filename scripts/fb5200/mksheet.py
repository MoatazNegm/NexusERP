# FB5200 sheet (R50 inventory opening balance + admin switches of the opening tabs): writes FB5200.md and FB5200.json from the check
# names of api.mjs and ui.py (each name: '<step> <what is done>: <success symptom>'). usage: python3 -I mksheet.py <out dir>
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
V = ('Version: the build after v1.0001356 that carries R50 (inventory opening balance): Inventory & Hub > Opening Balance lets the '
     'inventory keeper (a role the Inventory screen is shown to, Settings roleMappings.inventory, group roles count only when the sign-in gate is off; with the gate on only the admin role comes from groups, older behaviour), management or an '
     'admin enter the parts held before starting, part by part: part number, description, supplier, cost, price, quantity (GET / POST '
     '/api/v1/inventory/opening-balance, PUT / DELETE /api/v1/inventory/opening-balance/<line id>). A new part number makes an Inventory '
     'row; an existing one (matched without case) gets the quantity added and keeps its own non-zero cost / price. The stock is free stock '
     'usable by the normal stock take; no ledger, bank, wallet, customer or supplier figure moves. A line is changed / removed only while '
     'its stock is untouched (409 after). Settings (admin only): "Show finance opening balance tab", "Show inventory opening balance tab" '
     '(shown when not stored; hidden = tab gone and writes refused 403, data kept) and "Close the inventory opening balance" (409 on '
     'writes). Private test copy only, made-up data (runner seed.mjs), Turso / Dropbox / mail off, no outside network; requests name a '
     'made-up user in the x-user header (adm1 admin, inv1 inventory, mgr1 management, fin1 finance, sales1 sales, crm1 crm, wh1 warehouse, '
     'plan1 planning, grp1 inventory through group Store team, grpadm admin through group Admins). "Stock take" = dispatch-action '
     'add-component {source STOCK, inventoryItemId, status RESERVED} by plan1 (Technical Review).'
     ' Since v1.0001365 (t100, stock per supplier) stock that comes in names its supplier: every opening line and the Add item call carries supplierId s1 (Sup Y).')
DATA = ('Inventory EX-100 existing bolt 5 on hand cost 10 no price; EX-200 existing nut 0 on hand cost 0; EX-300 reserved washer 4 on hand '
        '2 reserved cost 3; orders ORD-M1, ORD-M2, ORD-M3 (Alpha Trading, TECHNICAL_REVIEW, one manufacturing line each); no switch stored')
SEC = {'A': 'add a new part', 'B': 'add to an existing part', 'C': 'validation refusals', 'D': 'roles and group roles (sign-in gate off)',
       'E': 'edit / remove before use, lock after use', 'F': 'opening stock taken by an order', 'G': 'reports, no money effect',
       'H': 'close / reopen by the admin', 'V': 'opening tab switches', 'P': 'persistence after restart', 'U': 'screens'}
S = []
for f in ('api.mjs', 'ui.py'):
    for m in re.finditer(r"check\(\s*'?(?:FB)?(\d{4})'?,\s*'((?:[^'\\]|\\.)*)'", open(os.path.join(HERE, f), encoding='utf-8').read()):
        sid, name = 'FB' + m.group(1), m.group(2).replace("\\'", "'")
        code, rest = name.split(' ', 1)
        sec = 'U' if f == 'ui.py' else code[0]
        what, sym = (rest.split(': ', 1) + [''])[:2] if ': ' in rest else (rest, rest)
        S.append((sid, sec, code, what.strip(), sym.strip()))
order = 'ABCDEFGHVPU'
S.sort(key=lambda x: (order.index(x[1]), 0))
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s section %s (%s), %s] %s%s' % (sid, sec, SEC[sec], code, (V + ' Seed: ' + DATA + '. ') if i == 0 else '', what),
       'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, code, what, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB5200.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB5200 R50: inventory opening balance (part by part), lock after use, admin close and the opening tab switches', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + DATA + '.',
      '- **Ids:** FB5200-FB5205, FB5210-FB5214, FB5220-FB5225, FB5230-FB5235, FB5240-FB5246, FB5250-FB5254, FB5260-FB5264, FB5270-FB5274, FB5280-FB5286, FB5290-FB5294, FB5295-FB5299 and FB5275-FB5278 (%d steps, one grouped sheet, 11 sections); each section starts from the seed data on its own private copy; within a section the steps run in order.' % len(S),
      '- **Runner:** scripts/fb5200/run.sh <app tree> <out dir> [A..H,V,P,U|all] (summary only; full detail in <out dir>/full-<section>.log; section P restarts its private server twice; section U needs the built dist/ and the headless browser). Expect %d of %d.' % (len(S), len(S)), '']
for i, (sid, sec, code, what, sym) in enumerate(S):
    md += ['## Step %d (%s, section %s: %s, %s)' % (i + 1, sid, sec, SEC[sec], code), '', '**Description:** ' + what, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB5200.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
