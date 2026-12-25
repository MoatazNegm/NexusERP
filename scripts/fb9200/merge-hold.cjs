// Runs the real merge handler and the real hold rules cut out of server.js (no server, no network, made-up data).
const fs=require('fs'),vm=require('vm');
const ROOT=require('path').resolve(process.argv[2]||require('path').join(__dirname,'..','..'));
const lines=fs.readFileSync(ROOT+'/server.js','utf8').split(/\r?\n/);
const declOf=n=>{const re=new RegExp(`^(const|let|function|async function) ${n}\\b`);const a=lines.findIndex(l=>re.test(l));
 if(a<0){const imp=lines.find(l=>/^import /.test(l)&&new RegExp(`\\b${n}\\b`).test(l));throw new Error('no decl '+n+(imp?' '+imp:''));}
 for(let b=a+1;b<=lines.length;b++){const src=lines.slice(a,b).join('\n');try{new vm.Script(src);if(b===lines.length||!/^\s*[.?:&|+]/.test(lines[b]))return src}catch{}}};
const ctx=vm.createContext({console:{log(){},error(){},warn(){}}});
let handler;ctx.app={post:(p,f)=>{handler=f}};
const start=lines.findIndex(l=>l.startsWith("app.post('/api/v1/customers/merge'"));const end=lines.findIndex((l,i)=>i>start&&l==='});');
const loaded=new Set();
const load=n=>{if(loaded.has(n))throw new Error('loop '+n);loaded.add(n);vm.runInContext(declOf(n).replace(/^(const|let) /,'var '),ctx);};
const retry=f=>{for(;;){try{return f()}catch(e){const m=/^(\w+) is not defined/.exec(e.message);if(!m)throw e;load(m[1]);}}};
retry(()=>vm.runInContext(lines.slice(start,end+1).join('\n'),ctx));
async function imports(){for(const l of lines){const m=/^import\s*\{([^}]*)\}\s*from\s*'(\.[^']*)'/.exec(l);if(!m)continue;
 try{const mod=await import(require('path').join(ROOT,m[2]));for(const p of m[1].split(',')){const [a,b]=p.trim().split(/\s+as\s+/);if(a)ctx[b||a]=mod[a];}}catch(e){}}}
let store,writes;ctx.getDb=()=>store;ctx.getDbPath=()=>'mem';ctx.writeDb=()=>{writes++;return true};
const merge=(db,body,role='admin')=>{
 for(let i=0;i<60;i++){store=structuredClone(db);writes=0;let status=200,json;const res={status(c){status=c;return res},json(b){json=b}};
  handler({body,headers:{'x-user':'t'},roles:[role]},res);
  const m=json&&/(?:Server error: )?(\w+) is not defined/.exec(json.error||'');if(m){load(m[1]);continue}
  return {status,json,db:store,writes};}
 throw new Error('unresolved');};
ctx.finRolesOf=r=>r.roles;
const call=(n,...a)=>retry(()=>{if(!(n in ctx))load(n);return ctx[n](...a)});
const item=(p,c)=>[{quantity:1,pricePerUnit:p,components:[{quantity:1,unitCost:c}]}];
const order=(id,cust,x={})=>({id,customerName:cust,status:'LOGGED',items:item(110,100),payments:[],logs:[],...x});
const mk=(cust,orders)=>({settings:[{minimumMarginPct:15}],customers:cust,orders,contracts:[],ledger:[]});
const A=(x={})=>({id:'a',name:'A',minimumMarginPct:5,...x}),B={id:'b',name:'B'},body={primaryId:'a',secondaryIds:['b']};
let n=0,ok=0;const fail=[];const t=(name,f)=>{n++;try{f()?ok++:fail.push(name)}catch(e){fail.push(name+': '+e.message)}};
const refused=r=>r.status===400&&r.writes===0&&/margin hold/.test(r.json.error)&&/o1/.test(r.json.error)&&/[\u0600-\u06FF]/.test(r.json.errorAr||'');
const passed=r=>r.status===200&&r.writes===1;
imports().then(()=>{
if(!call('mhOrderHeldForMargin',mk([A(),B],[]),order('o1','B')))fail.push('preload: order not held');call('marginHoldExemptRefusal',{marginHoldOpen:true},{blanketOrder:true});
t('secondary order held, lower minimum primary: refused',()=>refused(merge(mk([A(),B],[order('o1','B')]),body)));
t('same, hold flag already noted: refused',()=>refused(merge(mk([A(),B],[order('o1','B',{marginHoldOpen:true})]),body)));
t('flag and merge into Internal Stock: older refusal',()=>{const r=merge(mk([{id:'a',name:'Internal Stock'},B],[order('o1','B',{marginHoldOpen:true})]),body);return r.status===400&&r.writes===0&&/o1/.test(r.json.error)});
t('unflagged held order into Internal Stock: refused',()=>refused(merge(mk([{id:'a',name:'Internal Stock'},B],[order('o1','B')]),body)));
t('margin met: merges',()=>passed(merge(mk([A(),B],[order('o1','B',{items:item(130,100)})]),body)));
t('still held after merge: merges',()=>{const r=merge(mk([A({minimumMarginPct:12}),B],[order('o1','B')]),body);return passed(r)&&r.db.orders[0].customerName==='A'&&call('mhOrderHeldForMargin',r.db,r.db.orders[0])});
t('released order: merges',()=>{const o=order('o1','B');o.marginReleasedSig=call('marginReleaseSig',o.items,15,1);return passed(merge(mk([A(),B],[o]),body))});
t('held order of another customer: merges',()=>passed(merge(mk([A(),B,{id:'c',name:'C'}],[order('o1','C')]),body)));
t('broken lines: merges',()=>passed(merge(mk([A(),B],[order('o1','B',{items:[null]})]),body)));
t('wrong role still 403',()=>merge(mk([A(),B],[order('o1','B')]),body,'warehouse').status===403);
console.log(`${ok} of ${n} steps passed`);fail.forEach(f=>console.log('FAIL '+f.slice(0,160)));
});
