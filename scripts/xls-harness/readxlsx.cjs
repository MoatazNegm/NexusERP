const XLSX=require('/home/erp/NexusERP/node_modules/xlsx');
const wb=XLSX.readFile(process.argv[2]);
const out={sheets:wb.SheetNames,rtl:!!(wb.Workbook&&wb.Workbook.Views&&wb.Workbook.Views[0]&&wb.Workbook.Views[0].RTL),data:{},types:{}};
for(const n of wb.SheetNames){const ws=wb.Sheets[n];out.data[n]=XLSX.utils.sheet_to_json(ws,{header:1,defval:'',raw:true});
 const ty=[];const ref=XLSX.utils.decode_range(ws['!ref']||'A1');for(let r=ref.s.r;r<=ref.e.r;r++){const row=[];for(let c=ref.s.c;c<=ref.e.c;c++){const cell=ws[XLSX.utils.encode_cell({r,c})];row.push(cell?cell.t:'');}ty.push(row);}out.types[n]=ty;}
console.log(JSON.stringify(out));
