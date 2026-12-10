# Finance views and tabs: Print / Excel inventory (r52-xls, base v1.0001319 -> v1.0001321)

Shared helper (reused everywhere): `utils/reportExport.ts` (`printReport`, `exportReportExcel`, `fileStamp`; xlsx package, numbers stay numbers, RTL workbook for Arabic, `window.__nexusLastExcel` hook). Excel button look: emerald button, `fa-file-excel`, label "Excel" (same in English and Arabic), placed right after the Print button.

| # | View / tab | Component file:line | Print? | Excel? (before) | Action |
|---|---|---|---|---|---|
| 1 | Ledger (money movements) | FinanceModule.tsx:1386 / 1387, buttons 1814-1817 | yes (gl-print) | yes (gl-excel) | none |
| 2 | Operations log (tab "history") | FinanceModule.tsx:9125-9126, buttons 9160-9161 | yes | yes | none |
| 3 | Account Status list | FinanceBalances.tsx:734 / 735-740, buttons 854-860 | yes | yes | none |
| 4 | Account Status, one account statement | FinanceBalances.tsx:742 / 743, buttons 750-755 | yes | yes | none |
| 5 | CnP positions list | CnpPositionsView.tsx:151 / 152-155, buttons 248-249 | yes | yes | none |
| 6 | CnP positions, account entries drill-down | CnpPositionsView.tsx:157 / 158, buttons 177-178 | yes | yes | none |
| 7 | Customer / supplier statement (modal) | FinanceStatement.tsx:85 / 86 | yes | yes | none |
| 8 | Treasury & Bank list | TreasuryBankView.tsx:182 / 183, buttons 215-216 | yes (tb-print) | yes (tb-excel), file name had no .xlsx ending | file name now ends .xlsx |
| 9 | Treasury & Bank, one account row | TreasuryBankView.tsx:184 (print), new excelAccount, row button ~234 | yes (tb-print-<id>) | NO | ADDED tb-excel-<id> beside Print |
| 10 | Profitability screen: Financial Audit (2 lists) | ProfitabilityReport.tsx (page print via togglePrint, button "Export Report") | yes (page print) | NO | ADDED prof-excel, 2 sheets |
| 11 | Profitability: Customer Performance | ProfitabilityReport.tsx | yes (page print) | NO | ADDED (same button, tab-aware) |
| 12 | Profitability: Supplier Performance | ProfitabilityReport.tsx | yes (page print) | NO | ADDED (same button; Summary, Payment History, FIFO Allocations, Component Orders) |
| 13 | Orders / billing list (tab orders) | FinanceModule.tsx:7297 | no (receipt/invoice PDF per order only, documents not tables) | per order cost-sheet download (existing, a stored file) | none (no list Print) |
| 14 | Stock orders | FinanceModule.tsx:4799 / 9268 | no | no | none |
| 15 | Blacklist / hold | FinanceModule.tsx:7520 | no | no | none |
| 16 | Tax clearances | FinanceModule.tsx:7268 | no | no | none |
| 17 | Supplier reporting | FinanceModule.tsx:5715 | no | no | none |
| 18 | Contracts | FinanceModule.tsx:4825 | no | no | none |
| 19 | Blanket history | FinanceModule.tsx:4873 | no | no | none |
| 20 | Customer wallets | FinanceModule.tsx:4976 | no | no | none |
| 21 | Project wallets | FinanceModule.tsx:5496 | no | no | none |
| 22 | Initial balances | FinanceBalances.tsx:232 | no | no | none |
| 23 | Financial position | FinanceBalances.tsx:577 | no | no | none |
| 24 | Dashboard finance cards | FinanceBalances.tsx:982 | no | no | none |
| 25 | Gov-E invoices | GovEInvoiceModule.tsx | no (view invoice PDF only) | no | none |

Scanned: 25 views/tabs/sub-views. With Print of a table: 12 (rows 1-12). Already with Excel: 8 (rows 1-8). Excel added: 4 rows (9 per-account Treasury; 10-12 the three Profitability tabs through one tab-aware button). Left out: 13 rows (13-25): no Print of a table (the order receipt / invoice PDFs are single documents, not tables), so no Excel was added.

Reverse check (Excel but no Print): none among the table views; only the cost-sheet Excel download of an order (a stored uploaded file, not an export of rows).
Wallets stay out of the ledger view (rule in erp-rules.md): the Ledger Excel is unchanged and lists no wallet accounts.
