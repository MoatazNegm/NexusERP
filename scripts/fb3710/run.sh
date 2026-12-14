#!/bin/bash
# FB3710 runner (round 1334 critical batch + rounds 1335 / 1336 / 1337 / 1338 / 1339 / 1340 / 1341 / 1342 / 1343, sheet FB3701-FB4099 and FB4300-FB4315): run.sh <app tree> <out dir> [A|B|C|D|E|F|G|H|I|J|K|L|M|N|O|P|Q|R|S|T|U|all]
# Section A (server, 13 checks, ERP-MFG-COMPLETE-UNBOUGHT-PARTS): parts never bought (NEW, PENDING_OFFER with no supplier, RFP_SENT,
#   AWARDED) and CANCELLED parts keep their status when production completes (register-manufacturing, finish-production, parts added
#   later, trading lines moving to the hub); no AP / supplier ledger / payment allocation / input VAT / report cost for them; log line.
# Section B (server, 11 checks, ERP-MFG-RELEASE-PO-AP-DROP): releasing the unused units of a bought PO lot to stock keeps the whole PO in
#   the AP, supplier ledger and statement and the supplier payment PO list; stock, consumption and order cost as before; shared functions.
# Section C (3 checks, older stored data): the read-only report /home/erp/runners/fb3700/report-stale-manufactured.mjs on a COPY of the
#   private data, its guards, and no data repair by the fix.
# Section D (round 2, 13 checks, ERP-MFG-RELEASE-PO-AP-DROP M1 + M2), two private servers: D1 (uiD.py, the real Finance screen in headless
#   Chromium: order card Supp. AP = the order's AP row, per-order and summary check balanced, Ledger 'Costs without a supplier payable'
#   not negative, paid lot, role variant) and D2 (apiD.mjs: a later quantity change of a released part on update-component, order save
#   and line edit keeps quantity + released units = the PO lot, a raise above it refused, lowering, server-owned field, roles, shared
#   functions). D1 needs PY (playwright venv) and CHROME (defaults below).
# Section E (round 3, 17 checks), two private servers: E1 (uiE.py, M3: the real client Profitability screen, Financial Audit and Customer
#   Performance tabs, in headless Chromium, bundled from scripts/fb3710/entryE.tsx: a released PO lot keeps its whole cost (quantity +
#   released units) = the server report, portfolio margin unchanged, paid lot, own-stock part unchanged, raise / lower, role variant) and
#   E2 (apiE.mjs, C-NEW: a part bought on a PO and consumed by production cannot leave the order by remove-component, line delete, order
#   save, line edit or set-production-type; payable unchanged; own-stock consumed, never-bought and cancelled-PO parts stay removable;
#   paid consumed PO part; roles; order cancel keeps the PO). E1 needs PY and CHROME like D1.
# Section F (round 4, 7 checks, ERP-CNEW2-CONSUMED-PO-EDIT, apiF.mjs): a consumed PO part keeps PO number, status, source, cost, quantity,
#   tax and supplier on update-component, order save, line edit, a switch of its line to TRADING and revert-po; harmless edits and moves
#   inside a released PO lot still pass; roles; own-stock, never-bought and issued-not-consumed parts keep their old rules.
# Section G (round 5, 12 checks, ERP-CNEW3-ALTERQTY-CONSUMED + ERP-CNEW4-REJECT-CONSUMED, apiG.mjs, seed variant g): alter-line-item-qty
#   refuses to lower a consumed PO part (released lots still move used -> released); reject-order keeps a consumed PO part that was still
#   RECEIVED / RESERVED / STOCKED with its PO, supplier and status, marked kept, nothing back to stock; reopen; roles; neighbours.
#   (v1.0001335: G4 / G5 / G10 and E6 follow ERP-P1-LINE-LOWER-STOCK: no line below its made units, no part below its used units.)
# Section H (round 1335, 9 checks, ERP-P1-LINE-LOWER-STOCK, apiH.mjs, seed variant h): a production line cannot go below the units already
#   manufactured and a part cannot go below the units production used (alter-line-item-qty, line edit, line delete, order save,
#   update-component; manufacturedQty / consumedQty server-owned); no used unit back to free stock; lowering down to the made units,
#   older data sent back unchanged, roles, neighbours.
# Section I (round 1336, 15 checks, ERP-1336-C1 + ERP-1336-C2, apiI.mjs, seed variant i): C1 (FB3790-FB3798) used stock-allocation units never
#   go back to the stock order (rollback, cancel + reopen, line delete, remove-component used in part, nothing used, order save / line
#   edit, two orders + repeated reads + server-owned record, roles, admin hard delete keeps used units used since v1.0001345 round 2); C2 (FB3800-FB3805) made / hub-received
#   line counts are server-owned on order create and on new lines of an order save.
# Section J (round 1337, 19 checks, ERP-1337-C4 + ERP-1337-C5, apiJ.mjs, seed variant j): C4 (FB3810-FB3819) a stock row reservation is
#   released once (rollback-to-logged, reject-order, revert-po, set-production-type TRADING, the trading move to the hub, a part used in part,
#   roles, neighbours incl. the admin hard delete, a stock order receipt reserving nothing); C5 (FB3820-FB3828) every line progress count
#   (made, hub-received, approved, dispatched, shipped, delivered) is server-owned on stored lines too (order save, line edit, id-less
#   stored line, create, odd values, roles); the cancel puts no phantom units into free stock and loses no made units.
# Section K (round 1337 round 2, 10 checks, ERP-1337-DUPLINE + ERP-1337-ADDLINE-LOCK, apiK.mjs, seed variant k): add-line, the order save and
#   the order create refuse a line id already on the order or twice in the request (400, English and Arabic); stored counts go to one sent
#   line / part only (older data holding one id twice keeps each line's own counts; cancel without phantom units); add-line obeys the order
#   lock for Order Management / Sales-only callers; normal adds and saves, roles, neighbours.
#   (v1.0001338: J FB3822 / FB3823 run their line edit count checks as fin1; the sales1 line edit there now meets the order lock.)
# Section L (round 1338, 20 checks, ERP-1338-OLDER + ERP-1338-LOCK + ERP-1338-MINOR, apiL.mjs, seed variant l): A+B (FB3840-FB3845) the cancel /
#   rollback of an own-stock trading line at the hub (with and without a delivery) makes no phantom 'line' stock row and lets the own-stock
#   reservation go; an older trading line without parts counts its delivered units; revert-po then cancel; neighbours, roles. C (FB3850-FB3855)
#   the line edit, the line delete and add-component / update-component / remove-component / alter-line-item-qty / set-production-type obey
#   the order lock (Order Management / Sales-only callers past Technical Review), other roles and editable statuses pass, the lock answers
#   first. D+E+F (FB3860-FB3867) no line edit rename to another line's id, no copy of an own-stock part with the same id (save, line edit,
#   add-line, create), the used-units refusal and the stored counts pair each stored line / part to its own sent entry on older data.
# Section M (round 1339, 11 checks, ERP-1339-O1, apiM.mjs, seed variant m): revert-po of a part received through the warehouse on a TRADING
#   line takes its units off the line's hub (and the dispatch clearance down to what is left), an all-trading order at the hub goes back to
#   WAITING_SUPPLIERS, a line whose units already left the hub (shipped / delivered) refuses the revert (400, English and Arabic, nothing
#   changed); partial receipt, own-stock + bought line, re-buy and delivery, mixed order, roles, neighbours, cancel after revert; M11 is a
#   neighbour guard for ERP-1339-O2 (stock order receipt reserves nothing, an allocation reserves what it takes).
# Section N (round 1340, 19 checks, apiN.mjs, seed variant n): ERP-1340-F1 (money) revert-po keeps the delivered part of the PO owed (kept PO
#   record in keptSupplierPos, paid money stays on it, AP / supplier ledger unchanged; refused for a delivered service and an allocated stock
#   purchase), ERP-1340-F2 (stored stock) convert-to-stock-order only for parts whose goods have not arrived (Cancel PO role gate),
#   ERP-1340-F3 (stored stock) a ready trading line's hub count follows the units that came (no phantom 'line' rows).
# Section O (round 1340 round 2, 12 checks, apiO.mjs, seed variant o, validator V1340-G1, money): revert-po of a part whose PO sibling was
#   already kept by an earlier revert puts the released money only up to each kept record's value LEFT (gross minus what payments already
#   allocate to it), first onto the record kept from the same part; siblings full / partial, both revert orders, partial / unpaid / overpaid
#   payment, a third revert, re-buy on the same PO number and revert again, the same PO number in two orders, reject + reopen, roles.
# Section P (round 1341 critical batch, 32 checks, apiP.mjs, seed variant p): ERP-INTRANSIT-AP-DOUBLE (FB3940-FB3946, money: units allocated
#   from a stock part still in transit owed once; a paid stock PO covers them), ERP-ALLOC-G1 (FB3950-FB3956, money: an entry taken from
#   received stock stays no PO row of its own after production used it up, older data too; used units kept off a stock part by a cancel or rollback stay in its PO), ERP-IT18-ZEROQTY (FB3960-FB3965, money: a line
#   altered to 0 units counts 0, older lines keep their reading), ERP-PAY-ABC (FB3970-FB3975, stored data: money amounts that are no number
#   are refused on the supplier payment, supplier refund, customer advance, customer refund and wallet transfer routes), ERP-R36-UPLOADS
#   (FB3980-FB3985, permissions: an identity without live access reads only its own sandbox files). Every money step checks that the AP,
#   supplier ledger, supplier statement and finance position agree.
# Section Q (round 1341 round 2, 34 checks, apiQ.mjs; Q1 = FB3990-FB4001 on seed variant qold = the stored data the base code v1.0001340
#   wrote (oldq-db.json, made by oldq-make.mjs), Q2 = FB4002-FB4023 on seed variant q): ERP-1341-F1 (money: older paid allocations count
#   where the new reading puts them, supplier money beyond what is owed is supplier general wallet, older money on a used entry stays on its
#   stock part through cancel / rollback / removal), ERP-1341-F2 (money: a cancel that keeps a delivered in-transit entry holds its units,
#   not both), ERP-1341-O1 (money: a stock part whose allocated units were all used stays DEPLETED after rollback or removal),
#   ERP-1341-PAYFORM (stored data: record-payment refuses '1e3' / '0x10'); base and fix read everything outside allocations identically.
# Section R (round 1341 round 3, 22 checks; R1 = apiR.mjs FB4030-FB4047 and FB4051 (a never-ordered part stays not owed), R2 = uiR.py FB4048-FB4050 (the real Finance screen in headless
#   Chromium), both on seed variant rold = the stored data the base code v1.0001340 wrote (oldr-db.json, made by oldr-make.mjs)): ERP-1341-R3 (money, older data): a stock part those versions left NEW / PENDING_OFFER with quantity 0 although
#   its used units are recorded on the order that used them reads as the delivered DEPLETED part it is (paid, partly paid, unpaid, paid
#   after use, NEW variant) in the AP, supplier ledger, statement, position, Account Status and the shared view of the Finance screen;
#   record payment, Allocate, overpay, refund, hard delete, reopen, cancel, units coming back and the stock order's own rollback / cancel
#   move money once; a part with no used units recorded and everything outside reads as v1.0001341 round 2 (8f7c735) read it.
# Section S (round 1342 critical batch, 31 checks; S1 = apiS.mjs FB4052-FB4074 on seed variant s, S2 = apiS.mjs FB4075-FB4079 on seed variant
#   sold = the stored data the base code v1.0001341 wrote (olds-db.json, made by olds-make.mjs), S3 = uiS.py FB4080-FB4082 (the real Finance
#   screen in headless Chromium, seed variant s)): ERP-AP-CARD-UNKNOWN (money display: an outsourcing part with no supplier and no PO number is
#   no supplier payable in /api/v1/ap, the Finance payables card and the supplier ledger 'All suppliers'; its cost stays a cost; real debts
#   keep counting) and ERP-STOCKCANCEL-KEPT (money: a cancel / reopen / revert-po puts paid money back on a kept PO up to its AP figure, kept
#   used units included; a hard delete of the order that used the units keeps them on the cancelled stock order's kept PO); older data read
#   as stored and repaired with Allocate.
# Section T (round 1343 critical batch, 17 checks; T1 = apiT.mjs FB4083-FB4096 on seed variant t, T2 = apiT.mjs FB4097-FB4099 on seed variant
#   told = the stored data the base code v1.0001342 wrote (oldt-db.json, made by oldt-make.mjs)): ERP-STOCKCANCEL-DELIVERED-ENTRY (money:
#   units of a stock PO allocated in transit to another order and delivered there stay owed with the money paid on them on every route that
#   releases allocations - stock order cancel, revert-po, holder cancel / rollback / hard delete / line delete / save / remove-component,
#   stock order hard delete - with the holder live or cancelled; paid, partly paid, unpaid, overpaid, used by production; money of units never
#   delivered goes back to the stock part up to the PO's worth or to the wallet); older data read as stored and repaired with Allocate.
# Section U (round 1343 round 2, 16 checks, apiU.mjs FB4300-FB4315 on seed variant t): ERP-STOCKCANCEL-DELIVERED-ENTRY round 2 (money): C1 a
#   stock part the AP does not count (AWARDED after revert-po) is no live part: delivered units of an entry that leaves its holder stay owed
#   as a kept record on the stock order with their money, undelivered money goes to the wallet (hard delete, rollback, remove-component,
#   line delete, the held route; neighbour: an ORDERED part takes them back as before); C2 / O1 a cancelled stock order with its own kept
#   delivered part counts the delivered units of an entry once after a holder cancel, hard delete, rollback or its own reopen (never 319.20
#   on a PO of 228.00; partly paid); C3 a stale order save / line edit that sends back an entry that already left stores nothing again;
#   neighbour: a normal save keeps a held entry and stores a new part.
# Section W (round 1345 critical batch, 22 checks; W1 = apiW.mjs FB4345-FB4358, W2 = apiW.mjs FB4359-FB4366, seed variant t): stock counts.
#   O1 the admin hard delete gives back every stock-row reservation the order holds (an in-transit entry delivered on it included);
#   O2 (round 2) on the hard delete units production used stay used (never stock again, never to be received again, still on the PO),
#   delivered units production did not use come back received; O3 an in-transit allocation takes only the units still due.
#   Every stock row reserves what the live orders hold; the money views agree.
# Section X (round 1345 round 2, 18 checks; X1 = apiX.mjs FB4367-FB4372, X2 = FB4373-FB4378, X3 = FB4379-FB4384, seed variant t):
#   X1 O2 round 2 (used units stay used on every hard-delete route), X2 N1 (what the stock part may still receive = base - units live
#   in-transit entries hold - received + used units it had received), X3 status (ORDERED while anything is due, STOCKED only when
#   nothing is due and with its stock row; a drained part's restore books nothing).
# Every section runs on its own fresh private server (made-up data seed.mjs, Turso / Dropbox / mail off, loopback only, secret folders
# hidden). Full detail goes to <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}; PY=${PY:-/home/qlean/pw/venv/bin/python}; export PY
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D1 D2 E1 E2 F G H I J K L M N O P Q1 Q2 R1 R2 S1 S2 S3 T1 T2 U V1 V2 W1 W2 X1 X2 X3";; *) LIST=$(echo "$SEC" | tr ',' ' ' | sed 's/\bD\b/D1 D2/; s/\bE\b/E1 E2/; s/\bQ\b/Q1 Q2/; s/\bR\b/R1 R2/; s/\bS\b/S1 S2 S3/; s/\bT\b/T1 T2/; s/\bV\b/V1 V2/; s/\bW\b/W1 W2/; s/\bX\b/X1 X2 X3/');; esac
P=$((9500 + RANDOM % 400))
: > "$OUT/summary.txt"
for S in $LIST; do
  V=""
  case "$S" in A) X=apiA.mjs;; B) X=apiB.mjs;; C) X=apiC.mjs; V=stale;; D1) X=uiD.py;; D2) X=apiD.mjs;; E1) X=uiE.py;; E2) X=apiE.mjs;; F) X=apiF.mjs;; G) X=apiG.mjs; V=g;; H) X=apiH.mjs; V=h;; I) X=apiI.mjs; V=i;; J) X=apiJ.mjs; V=j;; K) X=apiK.mjs; V=k;; L) X=apiL.mjs; V=l;; M) X=apiM.mjs; V=m;; N) X=apiN.mjs; V=n;; O) X=apiO.mjs; V=o;; P) X=apiP.mjs; V=p;; Q1) X=apiQ.mjs; V=qold;; Q2) X=apiQ.mjs; V=q;; R1) X=apiR.mjs; V=rold;; R2) X=uiR.py; V=rold;; S1) X=apiS.mjs; V=s;; S2) X=apiS.mjs; V=sold;; S3) X=uiS.py; V=s;; T1) X=apiT.mjs; V=t;; T2) X=apiT.mjs; V=told;; U) X=apiU.mjs; V=t;; V1|V2) X=apiV.mjs; V=t;; W1|W2) X=apiW.mjs; V=t;; X1|X2|X3) X=apiX.mjs; V=t;; *) echo "unknown section $S"; exit 2;; esac
  P=$((P + 1))
  SEED_VARIANT=$V bash "$HERE/launch.sh" "$TREE" $P "$HERE/$X" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB3710 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]
