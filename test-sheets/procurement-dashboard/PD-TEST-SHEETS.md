# Procurement Dashboard: test sheets (v1.0001362)

- Area: Procurement > Dashboard tab (new first tab), and the filtered Trade / Outsourcing tabs it links to.
- Code under test: `components/ProcurementDashboard.tsx`, `shared/procurementDashboard.js`, the Procurement tab bar, filter and chip bar in `components/ProcurementModule.tsx`, `canViewDashboard` in `App.tsx`, the `procurement.dashboard.*` keys in `locales/translations.ts`.
- Files in this folder: `seed.cjs` (test data), `unit.test.mjs` (sheets PD-U01 to PD-U12), `ui.test.cjs` (sheets PD-E01 to PD-E28), `results/` (the last full round), this file.

## How to run one full round

```bash
npm ci && npm run build
npm i --no-save playwright-core                       # needs Microsoft Edge or Google Chrome installed
node --test test-sheets/procurement-dashboard/unit.test.mjs
node test-sheets/procurement-dashboard/seed.cjs /tmp/pd/db.json
PORT=5195 DB_PATH=/tmp/pd/db.json UPLOADS_PATH=/tmp/pd/uploads node server.js &      # a private copy, never the live db.json
BASE_URL=http://localhost:5195 node test-sheets/procurement-dashboard/ui.test.cjs     # writes results/ui-results.md and screenshots
```

## Try it by hand

```bash
PD_T0=$(node -e "console.log(new Date().toISOString())") node test-sheets/procurement-dashboard/seed.cjs /tmp/pd/db.json   # seeds relative to now
PORT=5195 DB_PATH=/tmp/pd/db.json UPLOADS_PATH=/tmp/pd/uploads node server.js
```

Open http://localhost:5195, sign in as `proc1` / `Test@1234` (Environment: Live), click Procurement in the left menu. Other users: `admin1`, `super1` (see the dashboard); `fin1`, `mgr1` (no Procurement menu); `src1` (Procurement opens, no dashboard tab). Colours are relative to the moment you seed, so seed again if they go stale.

## Common data (a private test copy, made-up data only)

- SLA limits: pending offer 2 h, RFP sent 24 h, awarded (issue PO) 1 h, ordered 72 h. A line is **at risk** when 25 % or less of its limit is left, **overdue** when the limit is passed. Contract and received statuses carry no SLA ("No SLA", grey).
- Reference time T0 = 2026-12-20 12:00 UTC (the browser clock is fixed at T0, so colours never drift).
- Users (password `Test@1234`): `proc1` (procurement), `admin1` (admin), `super1` (no role of its own, member of the Superusers group), `fin1` (finance), `mgr1` (management), `src1` (sourcing; Settings maps sourcing into the Procurement menu).
- Trade / Manufacture tab, 12 lines in 4 orders: INT-1001 (Alpha Co): A1 pending ok, A2 pending overdue, A3 pending at risk. INT-1002 (Beta Ltd): B1 RFP ok, B2 RFP overdue, B3 RFP at risk. INT-1003 (Alpha Co): C1 awarded ok, C2 awarded at risk (12 min left), C3 awarded overdue, all Supplier One (400, 100, 1000). INT-1004 (Gamma SA): D1 ordered ok (Supplier One 400), D2 ordered overdue (Supplier Two 1000), D3 received (no SLA).
- Outsourcing tab, 5 lines in 1 order INT-2001 (Delta Group): E1 pending ok, E2 RFP overdue (3 h), E3 running contract ending in about 15 days, E4 contract waiting to start, E5 running contract ending in 10 months.
- Never listed anywhere: a REJECTED order (INT-9001) and a LOGGED order (INT-9002), each with a pending line.

## Unit sheets (`unit.test.mjs`, pure logic)

| Sheet | Check | Expected |
|---|---|---|
| PD-U01 | SLA limit per status from the settings | Pending 2, RFP 24, Awarded 1, Ordered 72; contract, received, stocked, cancelled, no status: 0; missing or null settings: 0, no crash |
| PD-U02 | SLA state boundaries (pending offer 2 h, ordered 72 h) | 0 to 1.49 h ok; 1.5 h (exactly 25 % left) risk; exactly 2 h risk; 2.01 h overdue; ordered 54 h risk, 72.5 h overdue; received: no SLA |
| PD-U03 | SLA clock source | statusUpdatedAt wins over procurementStartedAt; neither: just started (ok); unreadable or future date: ok, no crash |
| PD-U04 | Contract end date and expiring window | Month and year durations; month roll-over like the Outsourcing tab; bad input: none; expiring from 30 days before to 30 days after the end; only live contract lines |
| PD-U05 | Filter rule | Status, SLA (ok, risk, overdue, attention), supplier (case and space blind), expiring: each alone and combined; empty filter matches everything; a line with no status never matches a status filter |
| PD-U06 | Trade summary | 12 lines; per stage counts as in the common data; SLA split ok 4, risk 3, overdue 4 (11 with an SLA); every line in exactly one stage |
| PD-U07 | Outsourcing summary | 5 lines; contract stages grey (no SLA); SLA split ok 1, overdue 1; 1 expiring contract |
| PD-U08 | Empty and malformed input | All zeros, no exception, malformed line counted |
| PD-U09 | Open commitments by supplier | Supplier One 1900 (4 lines), Supplier Two 1000; running contracts are not commitments; top 5 cap; no-name lines skipped |
| PD-U10 | Action queue order | Overdue longest first, then at risk, then expiring contracts; right action per stage; limit honoured |
| PD-U11 | Hours text | 12m, 1h 30m, 1d 6h, 0m |
| PD-U12 | Eligibility | Rejected and logged orders never counted |

## Browser sheets (`ui.test.cjs`)

Each step starts from the common data, signed in as `proc1` unless it says otherwise. Colours: green within SLA, amber at risk, red overdue, grey no SLA; each also has its word.

### Access

- **PD-E01** Open Procurement as `proc1`. Expected: lands on the Dashboard tab (active); tabs in order Dashboard, Trade/Manufacture, Outsourcing, History.
- **PD-E02** Open Procurement as `admin1`. Expected: Dashboard tab present and shown.
- **PD-E03** Open Procurement as `super1` (role only through the Superusers group). Expected: Dashboard tab present and shown.
- **PD-E04** Sign in as `fin1`, then `mgr1`. Expected: no Procurement menu item, no dashboard anywhere.
- **PD-E05** Sign in as `src1` (the Procurement menu is open to sourcing through Settings). Expected: the module opens on the Trade tab; no Dashboard tab and no dashboard body.
- **PD-E25** Sign in through the real sign-in form as `proc1`. Expected: Procurement opens on the dashboard.

### Numbers and colours

- **PD-E06** KPI tiles. Expected (Trade / Outsourcing): Overdue 4 / 1 (5), At risk 3 / 0, Awaiting RFP or offer 3 / 1, Awarded PO due 3 / 0, On order 2 / 0, Contracts ending 0 / 1.
- **PD-E07** Alert banner. Expected: red "5 procurement lines are past their SLA"; Review now opens the Trade tab filtered to Overdue.
- **PD-E08** Stage columns. Expected: Trade 3 / 3 / 3 / 2 / 1 (pending, RFP sent, awarded, on order, received); Outsourcing 1 / 1 / 0 / 0 / 1 / 2 (adds contract not started, contract running); Awarded column has one red, one amber, one green segment in the exact colours; no empty segments; Received is grey.
- **PD-E09** SLA donuts. Expected: Trade overdue 4, at risk 3, within SLA 4; Outsourcing overdue 1, at risk 0, within SLA 1; a slice exists only for a non-zero count.
- **PD-E10** Supplier chart. Expected: Supplier One 1,900 above Supplier Two 1,000; no Outsourcing bars.
- **PD-E11** Action queue. Expected: "Most urgent 8 of 9"; rows in order: INT-1004 follow up delivery overdue 8h 0m, INT-1002 collect offers overdue 6h 0m, INT-2001 collect offers overdue 3h 0m, INT-1003 issue PO overdue, INT-1001 send RFP overdue, then INT-1003 12m left, INT-1001 18m left, INT-1002 5h 0m left.
- **PD-E12** SLA limits panel. Expected: 2h, 24h, 1h, 72h and the 25 % rule text.
- **PD-E22** Advance the browser clock by 3 hours and a minute without reloading. Expected: the Overdue tile moves from 5 to 10 and At risk from 3 to 1 by itself (the minute tick).

### Links (each lands on an existing tab, filtered)

- **PD-E13** Click the red Awarded segment of the Trade chart. Expected: Trade tab; chips "Awarded, PO due" and "Overdue"; only INT-1003 listed and, expanded, only line C3; subtitle "1 of 4".
- **PD-E14** Click the red slice of the Trade donut. Expected: Trade tab, chip Overdue, orders INT-1001 to INT-1004.
- **PD-E15** Click the total above the Trade On order column. Expected: chip "On order"; INT-1004 with D1 and D2; D3 (received) not shown.
- **PD-E16** Click the Supplier Two bar. Expected: chip "Supplier: Supplier Two"; INT-1004 only.
- **PD-E17** Click Outsourcing under the Contracts ending tile. Expected: Outsourcing tab, chip "Contracts ending", only E3.
- **PD-E18** Click Outsourcing under the Awaiting RFP tile, go back, then click the tile's big number. Expected: Outsourcing tab with INT-2001; then Trade tab (3 against 1) with INT-1001; "Back to dashboard" works.
- **PD-E19** Click the first queue row. Expected: Trade tab, search box "INT-1004", chip "On order", INT-1004 only.
- **PD-E20** Clear filter; manual tab click; Open tab button. Expected: Clear filter removes the chip bar and restores all 4 Trade orders (never the rejected or logged one); a manual tab click drops a stale filter; Open tab opens the tab unfiltered.
- **PD-E21** Click the history tile. Expected: History tab active, dashboard gone.

### Language, existing behaviour, errors, edge cases

- **PD-E23** Arabic. Expected: Arabic title and filter bar, right-to-left, no raw `procurement.dashboard.` keys on screen; a segment click still filters.
- **PD-E24** Existing tabs. Expected: Trade lists 4 orders, Outsourcing 1; search by customer still works.
- **PD-E26** Browser console across the whole round. Expected: no console errors and no uncaught exceptions (sign-in 401 noise before login excluded).
- **PD-E27** Empty system (the orders list answered empty). Expected: green all-clear banner, every tile 0, "no open lines" in both panels, empty queue text, no supplier bars, no errors.
- **PD-E28** Only one at-risk line exists. Expected: amber banner (no red banner); Review now opens Trade filtered to At risk with INT-1001.

## Other checks in the round

- `npx tsc --noEmit`: 69 errors, all already present before this change; none in the new or changed Procurement code (compared per file with the base commit).
- `npm run build`: succeeds.
- Not covered, by design: Finance and other modules (outside this change), the AI assistant, the cost-sheet editor and PO document flows (untouched code paths; the existing Trade and Outsourcing tabs are checked only for list and search behaviour, PD-E24).
