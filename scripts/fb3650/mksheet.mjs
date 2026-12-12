// writes test-sheets/FB3650.md and FB3650.json (one grouped sheet; one fix = section A, run and judged on its own)
import fs from 'node:fs';
import path from 'node:path';
const OUTD = process.argv[2] || 'test-sheets';
const title = 'NexusERP-AI FB3650 Round 1331 critical batch: Net VAT and input VAT only from bought parts (ERP-LEDGER-VAT-UNBOUGHT)';
const common = 'Version: v1.0001331 or later (fixes ERP-LEDGER-VAT-UNBOUGHT, user ruling 6: a part that was not bought, or was cancelled, is no cost and gives no input VAT). '
  + 'Private test copy only, made-up data (scripts/fb3650/seed.mjs), Turso, Dropbox and mail off, loopback only. Users: adm1 (admin), mgr1 (management), fin1 (finance), sales1 (sales). '
  + 'Suppliers Full Vat Supplies, Five Pct Supplies, Zero Vat Supplies; customers Alpha Co, Beta Ltd. Orders (all dated 2026-12-05, line tax 14 percent): '
  + 'ORD-V1 (INVOICED, INV-V1, line 1 x 10,000; parts ORDERED 2 x 1,000 at 14 percent on PO-V1-1 and RECEIVED 1 x 500 at 5 percent on PO-V1-2); '
  + 'ORD-V2 (Beta Ltd, WAITING_SUPPLIERS, line 1 x 10,000; parts AWARDED 1 x 6,000 at 14 and AWARDED 1 x 3,500 at 0, no supplier PO: the CX14 shape); '
  + 'ORD-V3 (line 1 x 5,000; part CANCELLED 1 x 400 at 14 on PO-V3-X, part ORDERED 1 x 600 at 14 on PO-V3-1); '
  + 'ORD-V4 (line 1 x 20,000; parts NEW 100, PENDING_OFFER 200, RFP_SENT 300, AWARDED 1,000, STOCK (source STOCK, status NEW) 500 and RECEIVED 700 on PO-V4-1, all 1 unit at 14 percent); '
  + 'ORD-V5 (INVOICED, INV-V5, USD at rate 50, line 1 x 100 USD; parts ORDERED 1 x 1,000 L.E. at 14 on PO-V5-1 and AWARDED 1 x 2,000 at 14); ORD-V6 (REJECTED). '
  + 'Ledger: one booked tax payment lg_tax1 (COST 100, category Tax Settlement, from Main Cash to "Tax Authority / مصلحة الضرائب", 2026-12-06). '
  + 'Hand figures: output VAT 1,400 (V1) + 700 (V5) = 2,100; input VAT V1 305 + V2 0 + V3 84 + V4 168 + V5 140 = 697 (before the fix 2,097); Net VAT 2,100 - 697 - 100 = 1,303 (before the fix -97). '
  + 'Each request is sent as the named user (x-user on the private copy; on a signed-in server, sign in as that user).';
const S = [
  ['FB3650', 'A', 'A1 server Net VAT', 'As fin1 GET /api/v1/finance/position. Read the account TAX_VAT (Net VAT liability), TAX_WHT and summary.taxes.', 'TAX_VAT balance 1,303 (output 2,100 - input 697 - tax paid 100); summary.taxes = TAX_VAT + TAX_WHT. Before the fix: -97 (input VAT 2,097 taken from every part).'],
  ['FB3651', 'A', 'A2 role variant', 'As mgr1 (management) and as adm1 (admin) GET /api/v1/finance/position; as sales1 (sales) the same request.', 'mgr1 and adm1: 200 with TAX_VAT 1,303 (the same figure as fin1). sales1: 403 "Refused: the financial position is for finance and management" (as before). Before the fix: mgr1 and adm1 read -97.'],
  ['FB3652', 'A', 'A3 neighbours unchanged (tax payment, Cash / Bank, AP)', 'As fin1 read GET /api/v1/ledger (entry lg_tax1), the position account BANK, GET /api/v1/ap (total) and position summary.payables.', 'lg_tax1 is stored as it was (COST 100, Tax Settlement); Cash / Bank -100; AP total 5,427 (issued POs gross: 2,280 + 525 + 684 + 798 + 1,140; AWARDED, not-bought, CANCELLED and STOCK parts are not in AP) and summary.payables 5,427. The same before and after the fix.'],
  ['FB3654', 'A', 'A4 Finance > Ledger Net Tax Liability', 'As fin1 open Finance Operations, tab Ledger. Read the line "Net Tax Liability (VAT 14%)" with its formula text, and compare with TAX_VAT of step 1.', 'Formula "Output VAT billed to customers (2,100) - Deductible Input VAT (697)", figure 1,303.00 L.E., equal to the server TAX_VAT. Before the fix: Deductible Input VAT (2,097) and -97.00 L.E.'],
  ['FB3655', 'A', 'A5 Ledger equation stays balanced', 'On the same Ledger tab read the balance badge at the top.', '"Equation Balanced (70,200.00 L.E.)" (the same total assets as v1.0001330 on the same data: the net cost of the parts is not moved by this fix), no "Variance:" line. The lower input VAT raises the Net Tax Liability and lowers "costs without payable" by the same 1,400.'],
  ['FB3656', 'A', 'A6 Tax Clearances: order with parts only AWARDED', 'Open the tab Tax Clearances and read the ORD-V2 row (Output VAT and Input VAT columns).', 'Output VAT +1,400.00, Input VAT -0.00 (both parts are only AWARDED, no supplier PO). Before the fix: Input VAT -840.00.'],
  ['FB3657', 'A', 'A7 Tax Clearances: cancelled part', 'Read the ORD-V3 row.', 'Output VAT +700.00, Input VAT -84.00 (only the ORDERED 600 part; the CANCELLED 400 part gives none). Before the fix: -140.00.'],
  ['FB3658', 'A', 'A8 Tax Clearances: partly bought order, every status', 'Read the ORD-V4 row.', 'Input VAT -168.00 = STOCK part 70 + RECEIVED part 98 (NEW, PENDING_OFFER, RFP_SENT and AWARDED parts give none; the STOCK part still counts). Before the fix: -392.00.'],
  ['FB3659', 'A', 'A9 bought-only and foreign-currency orders', 'Read the ORD-V1 and ORD-V5 rows.', 'ORD-V1 Output +1,400.00, Input -305.00 (unchanged: both parts bought; the 5 percent part gives 25). ORD-V5 (USD, rate 50) Output +700.00 (100 USD x 14 percent x 50), Input -140.00 (the ORDERED part only, in L.E., not converted). Before the fix: ORD-V5 Input -420.00.'],
  ['FB3660', 'A', 'A10 Tax Clearances detail lists only credited parts', 'Open the detail of the ORD-V4 row (button "View tax audit details") and read the block "Sourced Input VAT Credit".', 'It lists only part cv4s (-70.00, 14%) and part cv4r (-98.00, 14%); the NEW, PENDING_OFFER, RFP_SENT and AWARDED parts are not listed. Before the fix it listed the first five parts with their VAT (cv4n, cv4p, cv4f, cv4a, cv4s).'],
];
const steps = S;
let md = `# ${title}\n\n- **Area / version / common data:** ${common}\n- **Ids:** FB3650-FB3660 (${steps.length} steps; FB3653 not used); section A = ERP-LEDGER-VAT-UNBOUGHT FB3650-FB3660 (steps 1-${steps.length}). Steps 1-3 are server requests, steps 4-10 read the real Finance screens; each step is judged on its own.\n- **Runner:** \`/home/erp/runners/fb3650/run.sh <app tree> <out dir> [A|all]\` (in the repo: scripts/fb3650/run.sh; ${steps.length} checks, summary only; steps 4-10 in headless Chromium).\n`;
const json = steps.map((s, i) => {
  md += `\n## Step ${i + 1} (${s[0]}, section ${s[1]}: ${s[2]})\n\n**Description:** ${s[3]}\n\n**Success symptom:** ${s[4]}\n`;
  return { step_number: String(i + 1), description: `[${s[0]} section ${s[1]}: ${s[2]}] ${i === 0 ? common + ' ' : ''}${s[3]}`, success_symptom: s[4], points: 1, record: 'status' };
});
fs.writeFileSync(path.join(OUTD, 'FB3650.md'), md);
fs.writeFileSync(path.join(OUTD, 'FB3650.json'), JSON.stringify(json, null, 2) + '\n');
console.log('steps', steps.length);
