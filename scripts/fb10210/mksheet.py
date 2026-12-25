# FB10210 sheet (critical t158: ERP-OUTSOURCING-NEEDS-OFFER): writes test-sheets/FB10210.md and FB10210.json. usage: python3 mksheet.py <test-sheets dir>
# The step titles are read from api.mjs (one source); the calls and the success symptoms are below.
import json, sys, os, re
HERE = os.path.dirname(os.path.abspath(__file__))
V = ('Version: v1.0001363 or later (critical fix ERP-OUTSOURCING-NEEDS-OFFER). Before, an outsourcing part whose "No RFP needed" was un-ticked stayed NEW '
     'after the technical review, so Procurement never listed it and it could not be bought. Private test copy only, made-up data (runner seed.mjs), Turso / Dropbox / '
     'mail off, no outside network, identity gate ON: every user signs in with POST /api/v1/login and sends only the session cookie. Stored values are read back '
     'from the copy\'s data file.')
SEED = ('made-up users pln1 planning, proc1 procurement, inv1 inventory, fac1 factory; LOGGED orders: om1, om2, om3 (an outsourcing contract line and a factory line '
        'from stock), oq1-oq4 (one outsourcing contract line), oq5 (an outsourcing line with a NEW, an RFP_SENT, a CANCELLED and a stock part, and a factory line with a contract part)')
ACT = 'POST /api/v1/orders/<id>/dispatch-action '
UNTICK = 'toggle-acceptance for every line, update-component {noRfpNeeded: false, status: "PENDING_OFFER"} on the outsourcing part, finalize-study as pln1'
D = {
 'FB10210': (ACT + 'on om1: ' + UNTICK + '.', 'TECHNICAL_REVIEW before the finish; 200; the outsourcing part is PENDING_OFFER with procurementStartedAt and no supplier; the stock part stays RESERVED; the order is WAITING_FACTORY. Before: the part stayed NEW.'),
 'FB10211': ('The same on om2, then award-tender-batch and issue-po-batch as proc1, receive-component (2) as inv1, start-production as fac1.', '200 each; receivedQty 2; WAITING_FACTORY after the receipt, then MANUFACTURING.'),
 'FB10212': (ACT + 'on oq1: ' + UNTICK + ', then award-tender-batch and issue-po-batch as proc1.', 'The part is PENDING_OFFER, the order RUNNING_OUTSOURCING_CONTRACT, also after the PO; 200 each.'),
 'FB10213': ('oq2: accept and finalize-study without a change; oq3: accept, un-tick, tick again, finalize-study.', 'Each part RUNNING_OUTSOURCING_CONTRACT, noRfpNeeded true, no procurementStartedAt; each order RUNNING_OUTSOURCING_CONTRACT.'),
 'FB10214': ('om3 (stored noRfpNeeded null) and oq4 (stored false with procurementStartedAt 2026-12-01): accept, finalize-study.', 'Both parts PENDING_OFFER; om3 is WAITING_FACTORY; oq4 keeps 2026-12-01.'),
 'FB10215': ('oq5: accept, finalize-study.', 'The NEW outsourcing part and the NEW contract part of the factory line are PENDING_OFFER; RFP_SENT, CANCELLED and the stock part do not change.'),
}
T = re.findall(r"check\('(FB102\d\d)', '((?:[^'\\]|\\.)*)'", open(os.path.join(HERE, 'api.mjs'), encoding='utf-8').read())
assert [i for i, _ in T] == sorted(D), 'the steps of api.mjs and of this sheet differ'
S = [(i, t.replace("\\'", "'"), D[i][0], D[i][1]) for i, t in T]
out = sys.argv[1]
wr = lambda n, s: open(os.path.join(out, n), 'w', encoding='utf-8', newline='\n').write(s)
wr('FB10210.json', json.dumps([{'step_number': str(n + 1), 'description': '[%s: %s] %s %s' % (i, t, V + ' Seed: ' + SEED + '.' if n == 0 else '', d), 'success_symptom': sym, 'points': 1, 'record': 'status'} for n, (i, t, d, sym) in enumerate(S)], ensure_ascii=False, indent=2))
md = ['# NexusERP-AI FB10210 Critical t158: an outsourcing part that needs an offer reaches Procurement after the technical review', '',
      '- **Area / version / common data:** ' + V, '- **Seed:** ' + SEED + '.',
      '- **Ids:** FB10210-FB10215 (%d steps).' % len(S),
      '- **Runner:** scripts/fb10210/run.sh <app tree> <out dir> (summary only; full detail in <out dir>/full.log). Expect %d of %d.' % (len(S), len(S)), '']
for n, (i, t, d, sym) in enumerate(S):
    md += ['## Step %d (%s: %s)' % (n + 1, i, t), '', '**Description:** ' + d, '', '**Success symptom:** ' + sym, '']
wr('FB10210.md', '\n'.join(md)); print(len(S), 'steps')
