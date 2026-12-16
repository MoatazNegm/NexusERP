# FB4600 sheet (ERP-CARD-SUPPAP-OUTSRC, critical money display): writes test-sheets/FB4600.md and FB4600.json. usage: python3 mksheet.py <test-sheets dir>
import json, sys, os
V = ('Version: the build after v1.0001347 that carries the fix ERP-CARD-SUPPAP-OUTSRC (user ruling 2026-12-14: an outsourcing part with no supplier '
     'is a cost, never a supplier payable, in any supplier payables figure). Private test copy only, made-up data (runner seed.mjs variant s), '
     'Turso / Dropbox / mail off, no outside network, no sign-in (the screen user is the made-up fin1). Screen: Finance Operations > orders '
     '(order cards, orders summary) and Ledger. Seed orders: ORD-X1 outsourcing part x1 1 x 10,000 with no supplier (gross 11,400); ORD-X2 older '
     'outsourcing part x2 2,000 with no noRfpNeeded flag (gross 2,280); ORD-X4 outsourcing part x4a 5,000 (gross 5,700) + supplier part x4b of '
     'Beta Metals on PO-X4-1 (228); ORD-X5 PO-X5-1 with no supplier and no outsourcing mark (342); ORD-X6 PO-X6-1 of deleted supplier Zeta Old '
     '(228); ORD-X7 outsourcing line bought on an RFP from Gamma Tools (1,140); ORD-B1 bought plates (1,140).')
S = []
def st(sid, sec, title, desc, sym): S.append((sid, sec, title, desc, sym))
A = 'section A (seed variant s on its own private copy; English and Arabic screen)'
B = 'section B (seed variant s plus made-up older data, on its own private copy)'
st('FB4600', A, 'normal path: outsourcing orders with no supplier',
   'Open Finance Operations in English. Read the order cards of ORD-X1 and ORD-X2 (Supp. AP, Cost w/o supplier, Balanced) and GET /api/v1/ap; '
   'expand ORD-X1 and read the PO Double-Entry box.',
   'ORD-X1: Supp. AP: 0, Cost w/o supplier: 11,400, Balanced. ORD-X2: Supp. AP: 0, Cost w/o supplier: 2,280, Balanced. /api/v1/ap has no row for '
   'either. The expanded ORD-X1 liabilities list "Costs without a supplier payable: 11,400" and the equation shows Assets = Liabilities + Profit '
   '(same two figures). Before the fix: Supp. AP 11,400 and 2,280.')
st('FB4601', B, 'edge: partly paid parts',
   'Data: an older stored Beta Metals payment of 4,000 allocated to ORD-X1 (its only part is the supplier-less x1). As fin1 POST '
   '/api/v1/supplierPayments 100 for Beta Metals on PO-X4-1 (Bank A). Open Finance Operations; read ORD-X1 and ORD-X4 cards, expand ORD-X1.',
   'Payment accepted. ORD-X1: Supp. AP: 0, Cost w/o supplier: 7,400 (11,400 - 4,000), Balanced, the expanded box lists 7,400 and the equation '
   'balances. ORD-X4: Supp. AP: 128 = its /api/v1/ap payable row, Cost w/o supplier: 5,700, Balanced. Orders summary 0.00 Variance, every order OK.')
st('FB4602', A, 'negative: real supplier debts stay payables',
   'Same screen as step 1: read the cards of ORD-X4, ORD-X5, ORD-X6, ORD-X7 and their /api/v1/ap rows.',
   'ORD-X5 Supp. AP 342, ORD-X6 228, ORD-X7 1,140, each equal to its /api/v1/ap row and with no "Cost w/o supplier" text; ORD-X4 Supp. AP 228 = '
   'its AP row (only the Beta Metals part) and Cost w/o supplier 5,700; all Balanced.')
st('FB4603', A, 'regression: Ledger, ORD-B1, orders summary, Committed Supplier AP card and filter',
   'Same screen: read the ORD-B1 card, the orders summary (Variance, n/n OK) and the "Committed Supplier AP" card; open Ledger and read '
   '"Supplier Accounts Payable (AP)", "Costs without a supplier payable" and the equation line; back on orders click the "Committed Supplier AP" '
   'card (filter).',
   'ORD-B1 Supp. AP 1,140 Balanced. Summary 0.00 Variance, every order OK. Committed Supplier AP 6,555 (25,935 before the fix less 11,400 + 2,280 '
   '+ 5,700), formula "Σ (Gross Cost of Supplier Parts - Supplier Payments)". Ledger: Supplier AP 11,582.40 = /api/v1/ap total, Costs without a '
   'supplier payable 20,964.60, Equation Balanced (all as on v1.0001347). The filter lists ORD-X4, X5, X6, X7 and ORD-B1, not ORD-X1 / ORD-X2.')
st('FB4604', A, 'Arabic texts',
   'Switch Finance Operations to Arabic; read the ORD-X1 card and the "مستحقات الموردين (AP)" card with its description; compare with the '
   'English description.',
   'ORD-X1 card: "دائنو الموردين: 0", "تكلفة بلا مورد: 11,400", "متوازن". The AP card reads 6,555; its description speaks of materials and '
   'components bought from suppliers and says "أجزاء التعهيد بلا مورد تكلفة وليست دائنًا للموردين" (no "والخدمات المنفذة"). The English '
   'description no longer says "outsourced services" and says outsourcing parts with no supplier are a cost, not a supplier payable.')
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s %s: %s] %s %s' % (sid, sec.split(' (')[0], t, V if i == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, t, d, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB4600.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB4600 Critical fix ERP-CARD-SUPPAP-OUTSRC (order card and summary Supplier AP without outsourcing parts that have no supplier)', '',
      '- **Area / version / common data:** ' + V,
      '- **Ids:** FB4600-FB4604 (%d steps, one grouped sheet); section A (steps 1, 3, 4, 5) and section B (step 2) each start from the seed data on their own private copy and every step is judged on its own.' % len(S),
      '- **Runner:** scripts/fb4600/run.sh <app tree> <out dir> [A|B|all] (summary only; full detail in <out dir>/full-<section>.log).', '']
for i, (sid, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (i + 1, sid, sec.split(' (')[0], t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB4600.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
