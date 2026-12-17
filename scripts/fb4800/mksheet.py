# FB4800 sheet (critical C3: ERP-ORDERNAME-CASE-VARIANT): writes test-sheets/FB4800.md and FB4800.json. usage: python3 mksheet.py <test-sheets dir>
import json, sys, os
V = ('Version: the build after v1.0001351 that carries the critical fix ERP-ORDERNAME-CASE-VARIANT (an order, contract or call-off customer '
     'name that differs from ONE stored customer only in case and / or white space is stored with that customer\'s spelling, so the order is '
     'in that customer\'s AR, wallets, statement, Account Status and project wallets; old case twins from before CX16 are not merged; a new '
     'customer takes the spelling its existing case-variant orders use). Private test copy only, made-up data (runner seed.mjs), Turso / '
     'Dropbox / mail off, no outside network; requests name a made-up user in the x-user header (adm1 admin, fin1 finance, om1 '
     'order_management). Orders are created as om1 with POST /api/v1/orders (one TRADING line 2 x 100 = 200 unless said), payments as fin1 '
     'with dispatch-action record-payment (Bank A). Reads as fin1: GET /api/v1/ar (byCustomer), /api/v1/finance/position (accounts), '
     '/api/v1/finance/account-status, /api/v1/finance/statement?kind=customer, /api/v1/customers (walletBalance), /api/v1/project-wallets.')
DATA = ('customers c1 Alpha Trading, c2 Beta Co, old case twins c3 Acme and c4 ACME; ORD-OLD1 (oold1) stored as ALPHA TRADING (old split '
        'order, 200); blanket contract ORD-AB1 (Alpha Trading, 100 x 10); ORD-G1 / ORD-G2 GAMMA CO and ORD-G3 gamma co (100 each, no customer '
        'Gamma yet; no customers Delta or Epsilon); ORD-B9 (ob9) Beta Co 100')
LINKED = ('stored with the customer spelling; the AR row of that name carries the customer id; Finance Position and Account Status list '
          'PO:<order> under that customer; the customer statement lists the order')
S = []
def st(sid, sec, title, desc, sym): S.append((sid, sec, title, desc, sym))
st('FB4800', 'section A', 'case variant on create: stored spelling',
   'As om1 create order oa1 with customer name "ALPHA TRADING".', '201; the order is stored as "Alpha Trading". Before the fix: stored "ALPHA TRADING".')
st('FB4801', 'section A', 'case variant on create: AR',
   'After FB4800 read the AR byCustomer.', 'The order is in the Alpha Trading row (customerId c1); the "ALPHA TRADING" row holds only the old ORD-OLD1 (200). Before the fix: a separate row without customer id held 400.')
st('FB4802', 'section A', 'case variant on create: Finance Position and Account Status',
   'After FB4800 read Finance Position and Account Status.', 'PO:oa1 is listed under Alpha Trading (customerId c1) in both. Before the fix: no PO:oa1 account.')
st('FB4803', 'section A', 'case variant on create: statement', 'Read the customer statement of c1.', 'It lists order oa1. Before the fix: missing.')
st('FB4810', 'section B', 'case and spaces', 'Create ob1 with "  alpha   TRADING ".', '201 and linked to c1: ' + LINKED + '. Before the fix: stored "alpha TRADING", not linked.')
st('FB4811', 'section B', 'case and spaces, other customer', 'Create ob2 with "beta  CO".', '201 and linked to c2 (Beta Co): ' + LINKED + '.')
st('FB4812', 'section B', 'no stray AR rows', 'Read the AR byCustomer.', 'No row named with any typed spelling (alpha TRADING, beta CO ...).')
st('FB4820', 'section C', 'edit of an old split order relinks it',
   'As om1 PUT /api/v1/orders/oold1 {customerName: "alpha trading"}.', '200 and ORD-OLD1 is linked to c1: ' + LINKED + '. Before the fix: stored "alpha trading", not linked.')
st('FB4821', 'section C', 'edit to a case variant keeps the stored spelling',
   'Create oc1 "Alpha Trading", then PUT {customerName: "ALPHA TRADING"}.', '200; still "Alpha Trading" and linked to c1. Before the fix: renamed to "ALPHA TRADING" and dropped out of c1.')
st('FB4822', 'section C', 'edit moves an order to another customer by a case variant',
   'PUT /api/v1/orders/ob9 (Beta Co) {customerName: "ALPHA trading"}.', '200; stored "Alpha Trading", linked to c1 and no longer in the Beta Co statement.')
st('FB4830', 'section D', 'old case twins are not merged',
   'Create od1 "acme" (customers Acme and ACME both exist).', '201; stored "acme" as typed (neither twin takes it; same as before the fix).')
st('FB4831', 'section D', 'twins: white space and exact names',
   'Create od2 "ACME " and od3 "Acme".', 'od2 linked to c4 ACME and od3 linked to c3 Acme: ' + LINKED + '.')
st('FB4832', 'section D', 'twins: money stays apart',
   'Pay 10 on od2 and 20 on od3; read wallets, AR and the customer list.', 'ACME wallet +10, Acme wallet +20; AR rows Acme (c3, paid 20) and ACME (c4, paid 10) separate; both customers still listed.')
st('FB4840', 'section E', 'regression: exact name', 'Create oe1 "Alpha Trading".', '201 and linked to c1: ' + LINKED + '.')
st('FB4841', 'section E', 'regression: exact name with a payment', 'Create oe2 "Beta Co", pay 20.', 'Beta Co wallet +20 and AR paid +20; linked to c2.')
st('FB4842', 'section E', 'regression: name of no customer', 'Create oe3 "Zeta New".', 'Stored "Zeta New" as typed; its own AR row (200, no customer id).')
st('FB4853', 'section F', 'order typed before its customer exists takes the spelling most orders use',
   'Before any customer Gamma exists, as om1 create order of0 (2 x 100) with customer name "gamma CO".', '201; stored as "GAMMA CO" (the spelling of 2 of the 3 seed orders ORD-G1 / ORD-G2; ORD-G3 uses "gamma co"); no AR row "gamma CO". Before the fix: stored "gamma CO" (a split of its own).')
st('FB4850', 'section F', 'customer created after case-variant orders',
   'As adm1 POST /api/v1/customers {id: c5, name: "Gamma Co"}.', '201; the customer is stored as "GAMMA CO" (the spelling of 3 of the 4 orders). Before the fix: "Gamma Co", no order linked.')
st('FB4851', 'section F', 'those orders are now in the new customer',
   'Read AR, Finance Position and the statement of c5.', 'AR row GAMMA CO with customerId c5 and 400 (ORD-G1 100 + ORD-G2 100 + of0 200); PO:og1, PO:og2 and PO:of0 under c5; statement lists og1, og2 and of0.')
st('FB4852', 'section F', 'later orders follow the new customer', 'Create of1 "gamma CO".', '201; stored "GAMMA CO" and linked to c5.')
st('FB4854', 'section F', 'old split seed order ORD-G3: expected state and repair',
   'Read og3, AR and the c5 statement; then as om1 PUT /api/v1/orders/og3 {customerName: "Gamma Co"}.', 'Expected by design: ORD-G3 was stored as "gamma co" before the fix (old split data); stored names are not rewritten and reads are not case-folded, so before the edit og3 is still "gamma co" with its own AR row (100, no customer id) and is not in the c5 statement. After the PUT (200) it is stored "GAMMA CO" and linked to c5 (' + LINKED + '), and no "gamma co" AR row is left.')
st('FB4855', 'section F', 'two case spellings before the customer exists (probe P1)',
   'Create pd1 "Delta Ltd" (1 x 100), then pd2 "DELTA LTD" (1 x 100), with no customer Delta; then as adm1 POST /api/v1/customers {id: c6, name: "Delta Ltd"}.', 'pd2 is stored "Delta Ltd"; the customer is stored "Delta Ltd"; exactly one AR row of that name in any case: c6 with 200; pd1 and pd2 both linked to c6. Before the fix: rows "Delta Ltd" c6 100 and "DELTA LTD" (no customer) 100.')
st('FB4856', 'section F', 'the same in the reverse order of spellings',
   'Create pe1 "EPSILON LLC" (1 x 100), then pe2 "Epsilon Llc" (1 x 100), with no customer Epsilon; then POST /api/v1/customers {id: c7, name: "Epsilon Llc"}.', 'pe2 is stored "EPSILON LLC"; the customer is stored "EPSILON LLC" (the spelling its orders use); one AR row: c7 with 200; pe1 and pe2 both linked to c7. Before the fix: two AR rows, one without a customer.')
st('FB4860', 'section G', 'payment on a case-variant order: wallet',
   'Create og9 "ALPHA TRADING", pay 50; POST /api/v1/customers/c1/advance-payment 60.', 'Alpha Trading wallet +110 (50 + 60). Before the fix: +60 only.')
st('FB4861', 'section G', 'payment on a case-variant order: AR and position',
   'Read AR and Finance Position.', 'Alpha Trading AR row (c1) against its values before og9: committed +200, paid +50, receivable +150; PO:og9 balance 50 under c1; no stray row beyond ORD-OLD1.')
st('FB4862', 'section G', 'payment on a case-variant order: statement and project wallet',
   'Read the c1 statement and the project wallets.', 'The statement rows of og9 (the order row and its payment row, described "PO ... (REF-og9): payment ..."): debit exactly 200 and credit exactly 50, and the statement credit total rises by exactly 50 (the payment); (No Project) allocation of c1 is 50.')
st('FB4870', 'section H', 'contracts', 'As adm1 POST /api/v1/contracts {id: k1, customerName: "ALPHA TRADING"} and {id: k2, customerName: "acme"}.',
   'k1 stored "Alpha Trading"; k2 stored "acme" (twins not merged).')
st('FB4871', 'section H', 'blanket call-off', 'Create oh1 "alpha TRADING" (5 x 10) with blanketContractId ORD-AB1.',
   '201; a settling order of ORD-AB1, stored "Alpha Trading" and linked to c1. Before the fix: linked to the blanket but stored "alpha TRADING", out of c1\'s books.')
st('FB4872', 'section H', 'payment on the call-off', 'Pay 30 on oh1.', 'Alpha Trading wallet +30 and AR paid +30; no stray AR row.')
out = sys.argv[1]
js = [{'step_number': str(i + 1), 'description': '[%s %s: %s] %s %s' % (sid, sec, t, V + ' Seed: ' + DATA + '.' if i == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for i, (sid, sec, t, d, sym) in enumerate(S)]
json.dump(js, open(os.path.join(out, 'FB4800.json'), 'w'), ensure_ascii=False, indent=2)
md = ['# NexusERP-AI FB4800 Critical C3: order customer name in another case links to the stored customer', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + DATA + '.',
      '- **Ids:** FB4800-FB4803, FB4810-FB4812, FB4820-FB4822, FB4830-FB4832, FB4840-FB4842, FB4850-FB4856, FB4860-FB4862, FB4870-FB4872 (%d steps, one grouped sheet, 8 sections); each section starts from the seed data on its own private copy; within a section every step uses its own orders and payments (money read as before / after differences), so each step is judged on its own.' % len(S),
      '- **Runner:** scripts/fb4800/run.sh <app tree> <out dir> [A..H|all] (summary only; full detail in <out dir>/full-<section>.log). Expect 29 of 29.', '']
for i, (sid, sec, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s, %s: %s)' % (i + 1, sid, sec, t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
open(os.path.join(out, 'FB4800.md'), 'w').write('\n'.join(md))
print(len(S), 'steps')
