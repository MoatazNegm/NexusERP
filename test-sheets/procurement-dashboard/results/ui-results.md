# Procurement Dashboard: browser test results

Run at 2026-12-20T08:24:08.989Z against http://localhost:5195. Browser clock fixed at 2026-12-20T12:00:00.000Z.

**28 of 28 passed.**

| Test | Result | Title |
|---|---|---|
| PD-E01 | PASS | Procurement user: Dashboard is the first tab and the landing view; tab order Dashboard, Trade, Outsourcing, History |
| PD-E02 | PASS | Super user (admin role) sees the dashboard |
| PD-E03 | PASS | Super user (Superusers group (role comes from the group)) sees the dashboard |
| PD-E04 | PASS | Finance, management users: no Procurement menu item and so no dashboard |
| PD-E05 | PASS | Sourcing role (mapped into the Procurement menu by Settings): module opens, dashboard tab does not exist, lands on the Trade tab |
| PD-E06 | PASS | KPI tiles show the seeded counts, split by tab |
| PD-E07 | PASS | Alert banner: red with the overdue count and a Review button |
| PD-E08 | PASS | Stage charts: totals and SLA segments per stage match the seeded lines, in the SLA colours |
| PD-E09 | PASS | SLA donuts: slices and legend counts per tab (overdue/risk/within SLA) |
| PD-E10 | PASS | Supplier chart ranks open commitments (awarded + on order): Supplier One 1900, Supplier Two 1000 |
| PD-E11 | PASS | Action queue: most urgent first, 8 of 9 shown, each row says what to do and how late it is |
| PD-E12 | PASS | SLA limits panel shows the configured hours (2h / 24h / 1h / 72h) |
| PD-E13 | PASS | Click a bar segment (Trade, Awarded, Overdue): Trade tab, filter chips, only that order and that line |
| PD-E14 | PASS | Click a donut slice (Trade, Overdue): Trade tab filtered to the 4 orders with an overdue line |
| PD-E15 | PASS | Click a stage total (Trade, On order): Trade tab, status filter only, order INT-1004 with both ordered lines, not the received one |
| PD-E16 | PASS | Click a supplier bar (Supplier Two): Trade tab filtered to that supplier |
| PD-E17 | PASS | KPI tile sub-link (Expiring contracts, Outsourcing): Outsourcing tab filtered to the expiring contract only |
| PD-E18 | PASS | KPI tile sub-link (Awaiting RFP, Outsourcing) and the main number go to the tab with more lines |
| PD-E19 | PASS | Click a queue row: opens its tab with the order number in the search box and the status filter set |
| PD-E20 | PASS | Clear filter restores the full tab; Back to dashboard returns; a manual tab click drops a stale filter |
| PD-E21 | PASS | History link tile opens the History tab |
| PD-E22 | PASS | SLA colours follow the clock: 3 hours later the counts move (overdue 10, one at risk) without a reload |
| PD-E23 | PASS | Arabic: the dashboard is translated, right-to-left, and its links still filter |
| PD-E24 | PASS | Existing tabs are unchanged without a filter: Trade lists 4 orders, Outsourcing 1; search still works |
| PD-E25 | PASS | Real sign-in form: procurement user signs in and lands on the dashboard |
| PD-E27 | PASS | Empty system: green all-clear banner, zero tiles, empty panels, no errors |
| PD-E28 | PASS | Only at-risk lines: amber banner, Review goes to the Trade tab filtered to At risk |
| PD-E26 | PASS | No browser errors (console errors or uncaught exceptions) came from the Procurement screens in this round |
