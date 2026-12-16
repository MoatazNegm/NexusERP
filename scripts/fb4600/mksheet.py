# FB4600 sheet (ERP-CARD-SUPPAP-OUTSRC + ERP-CARD-SUPPAP-OWNSTOCK, critical money display): writes test-sheets/FB4600.md and FB4600.json. usage: python3 mksheet.py <test-sheets dir>
import json, sys, os
V = ('Version: the build after v1.0001347 that carries the fixes ERP-CARD-SUPPAP-OUTSRC (user ruling 2026-12-14: an outsourcing part with no supplier '
     'is a cost, never a supplier payable, in any supplier payables figure) and ERP-CARD-SUPPAP-OWNSTOCK (an own-stock part, no supplier and no PO, '
     'is a cost, never a supplier payable, as /api/v1/ap and the Ledger already treat it). Private test copy only, made-up data (runner seed.mjs variant s), '
     'Turso / Dropbox / mail off, no outside network, no sign-in (the screen user is the made-up fin1). Screen: Finance Operations > orders '
     '(order cards, orders summary) and Ledger. Seed orders: ORD-X1 outsourcing part x1 1 x 10,000 with no supplier (gross 11,400); ORD-X2 older '
     'outsourcing part x2 2,000 with no noRfpNeeded flag (gross 2,280); ORD-X4 outsourcing part x4a 5,000 (gross 5,700) + supplier part x4b of '
     'Beta Metals on PO-X4-1 (228); ORD-X5 PO-X5-1 with no supplier and no outsourcing mark (342); ORD-X6 PO-X6-1 of deleted supplier Zeta Old '
     '(228); ORD-X7 outsourcing line bought on an RFP from Gamma Tools (1,140); ORD-B1 bought plates (1,140); own-stock parts (source STOCK '
     'RESERVED, or used whole with no PO; no supplier, no PO number) on ORD-A1 (with a bought part), ORD-A9, B4, H1, H2, H3, J2, J4, M1, M2, R2, '
     'T1, T2, U2 (gross 1,584.60 in all).')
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
   'ORD-B1 Supp. AP 1,140 Balanced. Summary 0.00 Variance, every order OK. Committed Supplier AP 4,970 (4,970.40: 25,935 before the fixes less '
   '11,400 + 2,280 + 5,700 outsourcing and 1,584.60 own stock), formula "Σ (Gross Cost of Supplier Parts - Supplier Payments)". Ledger: Supplier AP 11,582.40 = /api/v1/ap total, Costs without a '
   'supplier payable 20,964.60, Equation Balanced (all as on v1.0001347). The filter lists ORD-X4, X5, X6, X7 and ORD-B1, not ORD-X1 / ORD-X2.')
st('FB4604', A, 'Arabic texts',
   'Switch Finance Operations to Arabic; read the ORD-X1 card and the "مستحقات الموردين (AP)" card with its description; compare with the '
   'English description.',
   'ORD-X1 card: "دائنو الموردين: 0", "تكلفة بلا مورد: 11,400", "متوازن". The AP card reads 4,970; its description speaks of materials and '
   'components bought from suppliers and says "أجزاء التعهيد بلا مورد تكلفة وليست دائنًا للموردين" (no "والخدمات المنفذة"). The English '
   'description no longer says "outsourced services" and says outsourcing parts with no supplier are a cost, not a supplier payable.')
C = 'section C (seed variant s on its own private copy; English and Arabic screen)'
st('FB4605', C, 'normal path: orders whose only parts are own stock',
   'Open Finance Operations in English. Read the order cards of ORD-A9, ORD-B4, ORD-J2 and ORD-H3 (Supp. AP, Cost w/o supplier, Balanced) and '
   'GET /api/v1/ap; expand ORD-B4 and read the PO Double-Entry box.',
   'ORD-A9 Supp. AP: 0, Cost w/o supplier: 114; ORD-B4 0 / 228; ORD-J2 0 / 205.2; ORD-H3 (own stock used whole, no PO) 0 / 114; all Balanced; '
   '/api/v1/ap has no row for any of them. The expanded ORD-B4 liabilities list "Costs without a supplier payable: 228" and the equation balances. '
   'Before the fix: Supp. AP 114 / 228 / 205.2 / 114.')
st('FB4606', C, 'own stock and a supplier part on one order',
   'Same screen: read the ORD-A1 card (bought part a_buy 2 x 100 of Alpha Parts on PO-A1-1, own-stock part a_stk 1 x 100) and its /api/v1/ap row; '
   'expand ORD-A1.',
   'ORD-A1 Supp. AP: 228 = its /api/v1/ap row, Cost w/o supplier: 114, Balanced; the expanded box lists 114 and the equation balances. '
   'Before the fix: Supp. AP 342 against an AP row of 228.')
st('FB4607', C, 'edge: partly reserved stock rows and rows shared with a bought part',
   'Same screen: read the cards of ORD-H1, H2, M1, M2, T1, T2 (own stock taking part of a stock row) and of ORD-J3 / J4, R1 / R2, U1 / U2 (a bought '
   'part and an own-stock part on the same stock row) with their /api/v1/ap rows.',
   'ORD-H1 0 / 342, ORD-H2 0 / 228, ORD-M1 0 / 45.6, ORD-M2 0 / 22.8, ORD-T1 0 / 45.6, ORD-T2 0 / 45.6 (Supp. AP / Cost w/o supplier, no AP row); '
   'ORD-J3 68.4, ORD-R1 45.6, ORD-U1 34.2 = their AP rows, no Cost w/o supplier text; ORD-J4 0 / 34.2, ORD-R2 0 / 22.8, ORD-U2 0 / 22.8; all Balanced.')
st('FB4608', C, 'regression: every card against /api/v1/ap, KPI, filter, Ledger',
   'Same screen: read every order card (72) and GET /api/v1/ap; read the "Committed Supplier AP" card and the orders summary; click the card '
   '(filter); open Ledger and read "Supplier Accounts Payable (AP)", "Costs without a supplier payable" and the equation line. Also run '
   'section A again (FB4600, FB4602-FB4604 with the KPI 4,970).',
   'Every card Supp. AP equals its /api/v1/ap row (0 where there is none); the 72 cards sum 4,970.40 and Committed Supplier AP reads 4,970 '
   '(6,555 before this fix); the filter lists exactly the orders with Supp. AP above 0 and none of the 13 own-stock-only orders; summary 0.00 '
   'Variance, every order OK; Ledger Supplier AP 11,582.40 = /api/v1/ap total, Costs without a supplier payable 20,964.60 (= 1,584.60 own '
   'stock + 19,380 outsourcing), Equation Balanced, all unchanged.')
st('FB4609', C, 'Arabic and own-stock texts',
   'Switch Finance Operations to Arabic; read the ORD-A9 and ORD-A1 cards, the hint of the ORD-A9 "تكلفة بلا مورد" figure and the '
   '"مستحقات الموردين (AP)" card with its description; compare with the English hint and description.',
   'ORD-A9: "دائنو الموردين: 0", "تكلفة بلا مورد: 114", "متوازن", its hint names company stock (مخزون الشركة); ORD-A1 "دائنو الموردين: 228". '
   'The AP card reads 4,970 and its description says "أجزاء مخزون الشركة وأجزاء التعهيد بلا مورد تكلفة وليست دائنًا للموردين". The English hint '
   'reads "Parts from own stock or outsourcing parts with no supplier: a cost, not a supplier payable" and the description names parts from own stock.')
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s %s: %s] %s %s' % (sid, sec.split(' (')[0], t, V if i == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, t, d, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB4600.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB4600 Critical fixes ERP-CARD-SUPPAP-OUTSRC and ERP-CARD-SUPPAP-OWNSTOCK (order card and summary Supplier AP without outsourcing parts that have no supplier and without own-stock parts)', '',
      '- **Area / version / common data:** ' + V,
      '- **Ids:** FB4600-FB4609 (%d steps, one grouped sheet); section A (steps 1, 3, 4, 5), section B (step 2) and section C (steps 6-10) each start from the seed data on their own private copy and every step is judged on its own.' % len(S),
      '- **Runner:** scripts/fb4600/run.sh <app tree> <out dir> [A|B|C|all] (summary only; full detail in <out dir>/full-<section>.log).', '']
for i, (sid, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (i + 1, sid, sec.split(' (')[0], t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB4600.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
