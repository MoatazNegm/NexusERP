import re,glob,sys,os
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..')
bad=[];rows=[]
for f in sorted(glob.glob(os.path.join(ROOT,'components','*.tsx'))):
    s=open(f).read()
    ids=re.findall(r'data-testid=[{`"\']+([A-Za-z0-9_${}\-\.]*(?:print|excel)[A-Za-z0-9_${}\-\.]*)',s)
    prints=[i for i in ids if 'print' in i and 'preview' not in i]
    excels=[i for i in ids if 'excel' in i]
    for p in prints:
        want=p.replace('print','excel')
        ok=want in excels
        rows.append((f.split('/')[-1],p,want,ok))
        if not ok: bad.append((f,p))
    if 'printReport(' in s and 'exportReportExcel(' not in s: bad.append((f,'printReport without exportReportExcel'))
for r in rows: print(('OK  ' if r[3] else 'MISS'),r[0],r[1],'->',r[2])
print('prints',len(rows),'missing excel',len(bad))
sys.exit(1 if bad else 0)
