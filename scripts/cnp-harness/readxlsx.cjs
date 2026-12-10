// prints the sheets of one .xlsx as JSON (values as stored, raw numbers); xlsx comes from the app's node_modules
const path = require('path');
const XLSX = require(path.resolve(__dirname, '..', '..', 'node_modules', 'xlsx'));
const wb = XLSX.readFile(process.argv[2]);
const out = { sheets: wb.SheetNames, rtl: !!(wb.Workbook && wb.Workbook.Views && wb.Workbook.Views[0] && wb.Workbook.Views[0].RTL), data: {} };
for (const n of wb.SheetNames) out.data[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: true });
console.log(JSON.stringify(out));
