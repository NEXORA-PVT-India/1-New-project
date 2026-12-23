
'use strict';
/* ================= BACKEND LAYER (API-style service; tenant-scoped; persisted in Supabase) ================= */
const BASE='1000 Cash in Hand|A|0;1010 Bank Account|A|0;1100 Trade Receivables|A|1;1200 Input CGST|A|1;1201 Input SGST|A|1;1202 Input IGST|A|1;1210 TDS Receivable|A|1;1500 Fixed Assets|A|0;1510 Accumulated Depreciation|A|0;2000 Trade Payables|L|1;2100 Output CGST|L|1;2101 Output SGST|L|1;2102 Output IGST|L|1;2110 GST Payable|L|1;2120 TDS Payable|L|1;2130 Professional Tax Payable|L|0;2200 Loans|L|0;3000 Share Capital|Q|0;3100 Reserves and Surplus|Q|0;3200 Retained Earnings|Q|1;4000 Sales|I|0;4100 Other Income|I|0;5000 Purchases|E|0;5100 Salaries|E|0;5200 Rent|E|0;5300 Professional Fees|E|0;5400 Depreciation|E|0;5900 Other Expenses|E|0';
const TPL={'General company':'','Trading and wholesale':'Sales Returns|E;Opening Stock|A;Closing Stock|A;Freight Inward|E;Discount Allowed|E;Discount Received|I','Retail':'Stock in Trade|A;POS Cash Clearing|A;Card and UPI Clearing|A;Payment Gateway Fees|E;Shrinkage|E;Store Rent|E','Manufacturing':'Raw Materials|A;Work in Progress|A;Finished Goods|A;Direct Labour|E;Factory Overheads|E;Power and Fuel|E;Job Work Charges|E;Scrap Sales|I','Textiles and garments':'Yarn|A;Fabric|A;Dyeing and Processing Job Work|E;Piece-rate Wages|E;Duty Drawback and Export Incentives|I','Construction and contracting':'Contract Revenue|I;Contract Work in Progress|A;Retention Money|A;Mobilisation Advances|L;Subcontractor Costs|E;Site Expenses|E;Bank Guarantees|A','Real estate and developers':'Land and Development Cost|A;Project Work in Progress|A;Customer Advances|L;Project Bank Account|A;Approvals and Statutory Charges|E','Services and consulting':'Professional Fees Income|I;Subcontractors|E;Travel|E;Software Subscriptions|E;Unbilled Revenue|A','IT and software':'Subscription Revenue|I;Project Revenue|I;Deferred Revenue|L;Cloud Hosting|E;Capitalised Software Development|A;Research and Development|E','Restaurants and hospitality':'Food and Beverage Sales|I;Raw Materials Consumed|E;Aggregator Commissions|E;Service Charge|I;Gas|E;Kitchen Staff|E','Healthcare':'Patient Fees|I;Pharmacy Sales|I;Consumables|E;Doctors Fees Payable|L;Medical Equipment|A;Insurance and TPA Receivables|A','Education and training':'Tuition Fees|I;Fees Received in Advance|L;Scholarships|E;Teachers Salaries|E;Hostel and Transport Income|I','Transport and logistics':'Freight Income|I;Fuel|E;Vehicle Repairs|E;Driver Wages|E;Tolls|E;Vehicle Insurance|E','Agriculture and agri-processing':'Produce Purchases|E;Advances to Farmers|A;Inventory|A;Subsidies Receivable|A;Market Fees|E;Processing Costs|E','Automobile dealership and workshop':'Vehicle Stock|A;Spares|A;Service Income|I;Manufacturer Incentives|I;Floor-plan Finance|L','Jewellery':'Gold and Silver Stock|A;Making Charges|I;Old Gold Exchange|E;Hallmarking|E;Gold Loans|L','E-commerce sellers':'Marketplace Sales|I;Marketplace Commissions and Fees|E;TCS Credit Receivable|A;Sales Returns|E;Payment Gateway Fees|E','Non-profit and trusts':'Corpus Fund|Q;Grants|I;Donations|I;Restricted Funds|Q'};
const STATES='33 Tamil Nadu,07 Delhi,09 Uttar Pradesh,19 West Bengal,24 Gujarat,27 Maharashtra,29 Karnataka,32 Kerala,36 Telangana,37 Andhra Pradesh'.split(',').map(s=>[s.slice(0,2),s.slice(3)]);
const VT={SALES:'Sales',PURCHASE:'Purchase',RECEIPT:'Receipt',PAYMENT:'Payment',CONTRA:'Contra',JOURNAL:'Journal',CREDIT_NOTE:'Credit note',DEBIT_NOTE:'Debit note'};
const LEGACY_TDS={"194C":["Contractors",1,3e6,1e7],"194J":["Professional fees",10,3e6,3e6],"194I":["Rent",10,24e6,24e6],"194H":["Commission",5,15e5,15e5]};
const isLegacyTds=(cfg,entries)=>{
  if(!cfg||typeof cfg!=='object')return false;
  if((entries||[]).some(e=>e&&e.meta&&e.meta.sec))return false;
  const ks=Object.keys(cfg).sort(),lks=Object.keys(LEGACY_TDS).sort();
  if(ks.length!==lks.length||ks.some((k,i)=>k!==lks[i]))return false;
  return lks.every(k=>{const a=cfg[k],b=LEGACY_TDS[k];return Array.isArray(a)&&a.length===4&&a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2]&&a[3]===b[3]});
};
const TY={A:'Asset',L:'Liability',Q:'Equity',I:'Income',E:'Expense'};
const ROLE_LABELS={OWNER:'Owner',ADMIN:'Business Admin',BOOKKEEPER:'Bookkeeper',ACCOUNTANT:'Accountant / CA',VIEWER:'Viewer'};
const GSTIN=/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/,PAN=/^[A-Z]{5}\d{4}[A-Z]$/;
const NEED={
  write:['OWNER','ADMIN','BOOKKEEPER','ACCOUNTANT'],
  users:['OWNER','ADMIN'],
  lock:['OWNER','ADMIN','ACCOUNTANT'],
  ownerOnly:['OWNER'],
  books:['OWNER','ADMIN','ACCOUNTANT'],
  reports:['OWNER','ADMIN','ACCOUNTANT','VIEWER'],
  audit:['OWNER','ADMIN']
};
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*6e4).toISOString().slice(0,10);

const B=(()=>{
let db={tenants:{},users:{},members:[],data:{},session:null,platform:{admins:{},plans:[],templates:{...TPL},settings:{region:'Supabase PostgreSQL',currency:'INR',fyStartMonth:4,allowSignup:true,retention:'Confirm statutory retention rules (8+ years) with a Chartered Accountant.'},audit:[]}};
try{localStorage.removeItem('ledgernest_db_v1')}catch{}
const tplSpec=t=>(db.platform.templates&&db.platform.templates[t]!==undefined?db.platform.templates[t]:TPL[t])||'';
const mk=t=>{const o=[],c={A:1600,L:2300,Q:3300,I:4200,E:6000};BASE.split(';').forEach(s=>{const[x,ty,sy]=s.split('|'),i=x.indexOf(' ');o.push({code:x.slice(0,i),name:x.slice(i+1),type:ty,sys:sy==='1',on:true})});tplSpec(t).split(';').filter(Boolean).forEach(s=>{const[n,ty]=s.split('|');if(n&&TY[ty])o.push({code:String(c[ty]++),name:n,type:ty,sys:false,on:true})});return o};
const stripSensitive=(obj,keys=['h','salt','mfa','pend','pw','password','secret','sheetSecret'])=>{if(!obj||typeof obj!=='object')return obj;const out=Array.isArray(obj)?obj.map(x=>stripSensitive(x,keys)):{...obj};if(!Array.isArray(out))keys.forEach(k=>{delete out[k]});return out};

const save=()=>{if(db.session&&!db.session.platform&&db.data&&db.data[db.session.tid])db.data[db.session.tid].updatedAt=Date.now()};
const uid=()=>typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=(Math.random()*16)|0;return(c==='x'?r:(r&3)|8).toString(16)});
const hs=s=>{let h=5381;for(const c of s)h=(h*33^c.charCodeAt(0))>>>0;return h.toString(36)};
const S=()=>{if(!db.session)throw Error('Not signed in');return db.session};
const isPlatform=()=>!!(db.session&&db.session.platform);
const D=()=>{if(isPlatform())throw Error('Platform Admin cannot access tenant financial books');return db.data[S().tid]};
const SD=()=>{const api=window.__SUPABASE_DATA__;if(!api)throw Error('Supabase data client is not ready yet.');return api};
const ensureSchema=()=>{if(!D()||D().schemaReady===false)throw Error('Supabase tables are not created yet. Run database/supabase_schema.sql in your Supabase SQL Editor first.')};
const UNVERIFIED_MSG='A confirmed account session is required to continue.';
const isEmailVerifiedOk=()=>{
  const authSession=window.__SUPABASE_SESSION__;
  return !!(db.session && authSession && authSession.user);
};
const role=()=>{if(!db.session)return null;const m=db.members.find(m=>m.u===S().uid&&m.t===S().tid);return m?m.r:null};
const can=p=>!!db.session&&isEmailVerifiedOk()&&(NEED[p]||[]).includes(role());
const need=p=>{if(!db.session||!isEmailVerifiedOk())throw Error(UNVERIFIED_MSG);if(!can(p))throw Error('Your role ('+(ROLE_LABELS[role()]||role())+') cannot perform this action')};
let dueRunning=false,dueCheckedForSession=false;
const audit=(a,e,id,before,after)=>{
  const b=stripSensitive(before),af=stripSensitive(after);
  if(isPlatform()){db.platform.audit.push({at:Date.now(),by:db.platform.admins[S().uid].name,a,e,id,before:b,after:af});return}
  const actor=db.users[S().uid]?db.users[S().uid].name:'User';
  const entry={at:Date.now(),by:actor,a,e,id,before:b,after:af};
  D().audit.push(entry);
  if(D().schemaReady!==false&&window.__SUPABASE_DATA__&&window.__SUPABASE_DATA__.createAuditLog){
    window.__SUPABASE_DATA__.createAuditLog(S().uid,entry);
  }
};
const acct=c=>D().acc.find(a=>a.code==c),fy=d=>{const y=+d.slice(0,4),s=+d.slice(5,7)>=4?y:y-1;return s+'-'+String(s+1).slice(2)};
const isoD=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)?s:/^\d{2}-\d{2}-\d{4}$/.test(s)?s.split('-').reverse().join('-'):null;
const parseCSV=t=>t.trim().split(/\r?\n/).map(l=>{const r=[];let c='',q=0;for(const ch of l){if(ch=='"')q=!q;else if(ch==','&&!q){r.push(c);c=''}else c+=ch}r.push(c);return r.map(x=>x.trim())});
const P=x=>{const n=Number(String(x).replace(/,/g,''));if(!isFinite(n)||n<=0)throw Error('Enter a valid amount greater than zero');return Math.round(n*100)};
async function getSupabaseAccessToken(){
  const client=window.__SUPABASE_CLIENT__;
  if(!client||!client.auth||!client.auth.getSession)return '';
  const result=await client.auth.getSession();
  return result&&result.data&&result.data.session&&result.data.session.access_token
    ? result.data.session.access_token : '';
}
const B={
defaultAccounts:()=>mk('General company'),
tpls:()=>Object.keys(db.platform.templates||TPL),tplAccounts:t=>mk(t),
hasPlatformAdmin:()=>false,
pendingVerifyEmail:()=>'',hasPendingVerify:()=>false,hasUnverifiedSession:()=>false,
clearUnverifiedSession(){db.session=null;return null;},
async signup(){throw Error('Supabase authentication is not configured yet. Connect Supabase before creating an account.');},
async login(){throw Error('Supabase authentication is not configured yet. Connect Supabase before signing in.');},
async resendVerification(){throw Error('Email verification will be available after Supabase is configured.');},
async checkEmailVerified(){throw Error('Email verification will be available after Supabase is configured.');},
async resetPassword(){throw Error('Password recovery will be available after Supabase is configured.');},
async backToLogin(){db.session=null;save();render();},
clearSessionState(){db.session=null;db.users={};db.members=[];db.data={};db.tenants={};dueCheckedForSession=false;},
hydrateSupabaseSession(authSession,loaded){
  const user=authSession&&authSession.user;
  if(!user||!user.id){this.clearSessionState();return null}
  const uidVal=user.id;
  const email=typeof user.email==='string'?user.email.toLowerCase():'';
  const meta=user.user_metadata||{};
  const name=[meta.first_name,meta.last_name].filter(Boolean).join(' ').trim()||meta.full_name||(email?email.split('@')[0]:'User');
  const ws=(loaded&&loaded.workspace)||{};
  const tid=ws.id||('ws_'+uidVal.slice(0,12));
  const bizName=ws.name||meta.business_name||'ABLE Heat Engineering';

  db.tenants={[tid]:{id:tid,name:bizName}};
  db.users={};
  db.members=[];

  const team=Array.isArray(loaded&&loaded.team)?loaded.team:[];
  if(team.length){
    team.forEach(m=>{
      const isMe=m.isPrimaryOwner||(email&&(m.email||'').toLowerCase()===email);
      const memberUserId=isMe?uidVal:(m.id||uid());
      const rawR=String(m.r||'OWNER').toUpperCase();
      db.users[memberUserId]={id:memberUserId,memberId:m.id||memberUserId,name:m.name||name,email:m.email||email,isPrimaryOwner:!!m.isPrimaryOwner};
      db.members.push({u:memberUserId,t:tid,r:ROLE_LABELS[rawR]?rawR:'OWNER',memberId:m.id||memberUserId});
    });
  }
  if(!db.members.some(m=>m.u===uidVal&&m.t===tid)){
    db.users[uidVal]={id:uidVal,name,email,isPrimaryOwner:true};
    db.members.unshift({u:uidVal,t:tid,r:'OWNER'});
  }

  db.data[tid]={
    schemaReady:loaded?loaded.schemaReady!==false:false,
    acc:Array.isArray(loaded&&loaded.acc)?loaded.acc:mk('General company'),
    entries:Array.isArray(loaded&&loaded.entries)?loaded.entries:[],
    drafts:Array.isArray(loaded&&loaded.drafts)?loaded.drafts:[],
    privateTpls:Array.isArray(loaded&&loaded.privateTpls)?loaded.privateTpls:[],
    audit:Array.isArray(loaded&&loaded.audit)?loaded.audit:[],
    par:Array.isArray(loaded&&loaded.par)?loaded.par:[],
    bank:Array.isArray(loaded&&loaded.bank)?loaded.bank:[],
    rules:Array.isArray(loaded&&loaded.rules)?loaded.rules:[],
    rec:Array.isArray(loaded&&loaded.rec)?loaded.rec:[],
    imports:Array.isArray(loaded&&loaded.imports)?loaded.imports:[],
    g2b:Array.isArray(loaded&&loaded.g2b)?loaded.g2b:[],
    set:{
      name:bizName,
      tpl:ws.tpl||'General company',
      state:ws.state||'33',
      gstin:ws.gstin||'',
      pan:ws.pan||'',
      tan:ws.tan||'',
      basis:ws.basis||'Accrual',
      gstRates:Array.isArray(ws.gstRates)&&ws.gstRates.length?ws.gstRates:[0,5,18,40],
      gstins:Array.isArray(ws.gstins)?ws.gstins:[],
      tdsCfg:ws.tdsCfg&&typeof ws.tdsCfg==='object'?ws.tdsCfg:{},
      lock:ws.lock||'',
      sheetUrl:ws.sheetUrl||'',
      sheetAuto:!!ws.sheetAuto,
      sheetLastSync:ws.sheetLastSync,
      sheetLastError:ws.sheetLastError||'',
      sheetLastCounts:ws.sheetLastCounts,
      billing:ws.billing||{plan:'',cycle:'Monthly',status:'Active',provider:''},
      alerts:ws.alerts||{cashMin:0,overdueDays:30,weeklySummary:false}
    }
  };
  db.session={uid:uidVal,tid};
  dueCheckedForSession=false;
  save();
  return db.session;
},
logout(){
  this.clearSessionState();
  window.__SUPABASE_SESSION__=null;
  try{if(window.__SUPABASE_CLIENT__&&window.__SUPABASE_CLIENT__.auth)window.__SUPABASE_CLIENT__.auth.signOut().catch(()=>{})}catch{}
},
signedIn:()=>!!db.session&&isEmailVerifiedOk(),
hasUsers:()=>Object.keys(db.users).length>0,
role:()=>role(),can,
me:()=>({id:S().uid,name:db.users[S().uid].name,role:role(),biz:db.tenants[S().tid].name}),
d:()=>D(),set:()=>D().set,
users:()=>{need('users');return db.members.filter(m=>m.t===S().tid).map(m=>({...db.users[m.u],r:m.r}))},
auditLog:()=>{need('audit');return D().audit},
async invite(f){
  need('users');ensureSchema();
  const name=String(f&&f.name||'').trim(),email=String(f&&f.email||'').trim().toLowerCase(),r=String(f&&f.role||'').toUpperCase();
  if(!name||!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Enter a valid name and email address');
  if(!['ADMIN','BOOKKEEPER','ACCOUNTANT','VIEWER'].includes(r))throw Error('Select a valid role');
  const tid=S().tid;
  if(db.members.some(m=>m.t===tid&&db.users[m.u]&&(db.users[m.u].email||'').toLowerCase()===email))throw Error('This email already has a role in this workspace');
  const created=await SD().createTeamMember(S().uid,{name,email,role:r});
  db.users[created.id]={id:created.id,memberId:created.id,name:created.name,email:created.email};
  db.members.push({u:created.id,t:tid,r:created.r,memberId:created.id});
  audit('INVITE_USER','user',created.id,null,{name,email,role:r});
  save();
  return created;
},
async setUserRole(userId,newRole){
  need('users');ensureSchema();
  const m=db.members.find(x=>x.t===S().tid&&x.u===userId);
  if(!m)throw Error('User not found in this business');
  if(m.r==='OWNER'||newRole==='OWNER')throw Error('Owner role cannot be reassigned here');
  if(!['ADMIN','BOOKKEEPER','ACCOUNTANT','VIEWER'].includes(newRole))throw Error('Invalid role');
  const old=m.r;
  await SD().updateTeamMemberRole(S().uid,m.memberId||userId,newRole);
  m.r=newRole;
  audit('ROLE_CHANGE','user',userId,old,newRole);
  save();
},
async deleteUser(userId){
  need('users');ensureSchema();
  const tid=S().tid,idx=db.members.findIndex(x=>x.t===tid&&x.u===userId);
  if(idx<0)throw Error('User not found in this business');
  const m=db.members[idx];
  if(m.r==='OWNER')throw Error('The Owner account cannot be deleted');
  if(userId===S().uid)throw Error('You cannot delete your own active account');
  const target=db.users[userId]||{};
  await SD().deleteTeamMember(S().uid,m.memberId||userId);
  db.members.splice(idx,1);
  const stillMember=db.members.some(x=>x.u===userId);
  if(!stillMember&&db.users[userId])delete db.users[userId];
  audit('DELETE_USER','user',userId,{name:target.name||'',email:target.email||'',role:m.r},null);
  save();
},
async saveSettings(f){
  need('users');ensureSchema();
  const s=D().set;
  if(f.gstin&&!GSTIN.test(f.gstin))throw Error('GSTIN format is invalid');
  if(f.pan&&!PAN.test(f.pan))throw Error('PAN format is invalid');
  if(f.gstin&&f.state&&f.gstin.slice(0,2)!==f.state)throw Error('GSTIN state code does not match the selected state');
  if(f.tan&&!/^[A-Z]{4}\d{5}[A-Z]$/.test(f.tan))throw Error('TAN format is invalid (e.g. CHEA12345B)');
  if(f.gstins){f.gstins.forEach(g=>{if(g&&!GSTIN.test(g))throw Error('Additional GSTIN '+g+' format is invalid')})}
  const patch={};
  if(f.name!==undefined)patch.name=f.name;
  if(f.state!==undefined)patch.home_state=f.state;
  if(f.gstin!==undefined)patch.gstin=f.gstin;
  if(f.pan!==undefined)patch.pan=f.pan;
  if(f.tan!==undefined)patch.tan=f.tan;
  if(f.basis!==undefined)patch.basis=f.basis;
  if(f.gstins!==undefined)patch.extra_gstins=f.gstins;
  const b={...s};
  await SD().updateWorkspace(S().uid,patch);
  Object.assign(s,f);
  if(f.name)db.tenants[S().tid].name=f.name;
  audit('SETTINGS','tenant',S().tid,b,{...s});
  save();
},
async saveBilling(f){
  need('ownerOnly');ensureSchema();
  const s=D().set,b={...s.billing};
  const nextBilling={...s.billing,...f,updatedAt:Date.now()};
  await SD().updateWorkspace(S().uid,{billing:nextBilling});
  s.billing=nextBilling;
  audit('BILLING','tenant',S().tid,b,s.billing);
  save();
},
async saveAlerts(f){
  need('ownerOnly');ensureSchema();
  const s=D().set,b={...s.alerts};
  const nextAlerts={cashMin:Number(f.cashMin||0),overdueDays:Math.max(1,Number(f.overdueDays||30)),weeklySummary:!!f.weeklySummary};
  await SD().updateWorkspace(S().uid,{alerts:nextAlerts});
  s.alerts=nextAlerts;
  audit('ALERTS_CFG','tenant',S().tid,b,s.alerts);
  save();
},
async saveTaxRules(f){
  need('lock');ensureSchema();
  const s=D().set,b={gstRates:s.gstRates,tdsCfg:{...(s.tdsCfg||{})}};
  let nextRates=s.gstRates,nextTds={...(s.tdsCfg||{})};
  if(f.gstRates)nextRates=f.gstRates;
  if(f.tdsCfg)nextTds=f.tdsCfg;
  if(f.tdsAdd){
    const code=String(f.tdsAdd.sec||'').trim().toUpperCase(),desc=String(f.tdsAdd.desc||'').trim();
    const rate=Number(f.tdsAdd.rate),sLim=Number(f.tdsAdd.single||0),aLim=Number(f.tdsAdd.annual||0);
    if(!code||!desc)throw Error('Enter both TDS section code and description');
    if(!/^[A-Z0-9_-]{1,16}$/.test(code))throw Error('TDS section code may use letters, numbers, - or _ only');
    if(!isFinite(rate)||rate<0||rate>100)throw Error('Enter a valid TDS rate between 0 and 100');
    if(!isFinite(sLim)||sLim<0||!isFinite(aLim)||aLim<0)throw Error('Threshold limits must be zero or greater');
    nextTds={...nextTds,[code]:[desc,rate,Math.round(sLim*100),Math.round(aLim*100)]};
  }
  if(f.tdsRemove){
    const copy={...nextTds};
    delete copy[f.tdsRemove];
    nextTds=copy;
  }
  await SD().updateWorkspace(S().uid,{gst_rates:nextRates,tds_cfg:nextTds});
  s.gstRates=nextRates;
  s.tdsCfg=nextTds;
  audit('TAX_RULES','tenant',S().tid,b,{gstRates:s.gstRates,tdsCfg:s.tdsCfg});
  save();
},
async savePrivateTpl(name,spec){
  need('books');ensureSchema();
  if(!name)throw Error('Enter a template name');
  const d=D();d.privateTpls??=[];
  const tplContent=spec||d.acc.map(a=>a.name+'|'+a.type).join(';');
  const item=await SD().upsertCoaTemplate(S().uid,{name,spec:tplContent});
  const idx=d.privateTpls.findIndex(x=>x.name.toLowerCase()===name.toLowerCase());
  if(idx>=0)d.privateTpls[idx]=item;else d.privateTpls.push(item);
  audit('PRIVATE_TPL','coa',name,null,{count:item.spec.split(';').filter(Boolean).length});
  save();
},
async lock(d){
  need('lock');ensureSchema();
  const s=D().set,b=s.lock;
  await SD().updateWorkspace(S().uid,{lock_date:d||''});
  s.lock=d||'';
  audit('LOCK','period',d,b,d);
  save();
},
async addAcct(f){
  need('write');ensureSchema();
  if(!f.code||!f.name||!TY[f.type])throw Error('Enter a code, name and type');
  if(acct(f.code))throw Error('Account code already exists');
  const created=await SD().createAccount(S().uid,{code:f.code,name:f.name,type:f.type,sys:false,on:true});
  D().acc.push(created);
  audit('ADD','account',f.code,null,f);
  save();
},
async renameAcct(c,n){
  need('write');ensureSchema();
  const a=acct(c);if(!a)throw Error('Account not found');
  if(!String(n||'').trim())throw Error('Enter a valid account name');
  const b=a.name,nextName=String(n).trim();
  const updated=await SD().updateAccount(S().uid,c,{name:nextName,is_system:false});
  Object.assign(a,updated);
  audit('RENAME','account',c,b,a.name);
  save();
},
async toggleAcct(c){
  need('write');ensureSchema();
  const a=acct(c);if(!a)throw Error('Account not found');
  const updated=await SD().updateAccount(S().uid,c,{is_active:!a.on,is_system:false});
  Object.assign(a,updated);
  audit('ACTIVE','account',c,!a.on,a.on);
  save();
},
async deleteAcct(c){
  need('write');ensureSchema();
  const d=D(),idx=d.acc.findIndex(a=>a.code==c);
  if(idx<0)throw Error('Account not found');
  if((d.entries||[]).some(e=>(e.lines||[]).some(l=>l.c==c)))throw Error('This account has posted entries. Remove its entries first or deactivate it.');
  await SD().deleteAccount(S().uid,c);
  const[removed]=d.acc.splice(idx,1);
  audit('DELETE','account',c,removed,null);save();
},
async clearAccts(){
  need('write');ensureSchema();
  const d=D(),used=new Set();
  (d.entries||[]).forEach(e=>(e.lines||[]).forEach(l=>used.add(String(l.c))));
  const kept=d.acc.filter(a=>used.has(String(a.code)));
  const removed=d.acc.length-kept.length;
  await SD().deleteUnusedAccounts(S().uid,kept.map(a=>a.code));
  d.acc=kept;
  if(removed)audit('CLEAR_ACCTS','coa',S().tid,null,{removed,kept:kept.length});
  save();
  return{removed,kept:kept.length};
},
async post(e){
  need('write');ensureSchema();
  const d=D();
  if(!e.date||isNaN(Date.parse(e.date)))throw Error('Enter a valid date');
  if(d.set.lock&&e.date<=d.set.lock)throw Error('This date falls in a locked period (up to '+d.set.lock+')');
  if(!e.lines||e.lines.length<2)throw Error('A journal entry needs at least two lines');
  let dr=0,cr=0;
  e.lines.forEach(l=>{if(!Number.isInteger(l.dr)||!Number.isInteger(l.cr)||l.dr<0||l.cr<0||(l.dr&&l.cr))throw Error('Each line must carry a whole-paise debit or credit');const a=acct(l.c);if(!a||!a.on)throw Error('Unknown or inactive account '+l.c);dr+=l.dr;cr+=l.cr});
  if(dr!==cr||!dr)throw Error('Entry is unbalanced: debits '+dr/100+' and credits '+cr/100+' must match');
  const actor=db.users[S().uid]?db.users[S().uid].name:'User';
  const draftEntry={id:uid(),no:'JE-'+String(d.entries.length+1).padStart(4,'0'),status:'POSTED',by:actor,at:Date.now(),total:dr,...e};
  const created=await SD().createVoucher(S().uid,draftEntry,actor);
  d.entries.push(created);
  audit('POST','entry',created.id,null,{no:created.no,type:created.type,total:dr});
  save();queueSheetSync();
  return created;
},
pickAcct(codes,ty,label){const d=D();for(const c of[].concat(codes)){const a=d.acc.find(x=>x.code==c&&x.on);if(a)return a.code}const byType=d.acc.find(x=>x.on&&x.type===ty);if(byType)return byType.code;throw Error('Add an active '+TY[ty]+' account'+(label?' ('+label+')':'')+' in Chart of accounts first')},
async ensureParty(name,gstin,kind){
  if(!name||!kind)return;
  const d=D();
  if(!(d.par||[]).some(x=>x.name==name)){
    const saved=await SD().createParty(S().uid,{name,gstin:gstin||'',kind});
    (d.par??=[]).push(saved);
  }
},
async voucher(v){need('write');ensureSchema();const d=D(),t=v.type,line=(c,dr,cr)=>({c,dr,cr}),pk=(c,ty,lbl)=>B.pickAcct(c,ty,lbl);let L=[],meta={};
if(v.inv&&d.entries.some(e=>!e.revBy&&!e.revOf&&e.type===t&&e.party===(v.party||'')&&e.inv===v.inv))throw Error('Duplicate invoice/reference number "'+v.inv+'" for this party');
const tdsMap=d.set.tdsCfg||{};
let partyAccts=[];
if(['SALES','PURCHASE','CREDIT_NOTE','DEBIT_NOTE'].includes(t)){const tx=P(v.amt),tax=Math.round(tx*v.rate/100),tot=tx+tax;if(v.gstin&&!GSTIN.test(v.gstin))throw Error('Party GSTIN format is invalid');if(v.gstin&&v.gstin.slice(0,2)!==v.pos)throw Error('Party GSTIN state does not match place of supply');
const intra=v.pos===d.set.state,c=intra?Math.floor(tax/2):0,s=intra?tax-c:0,i=intra?0:tax;meta={tx,c,s,i,rate:v.rate,hsn:v.hsn||'',irn:v.irn||'',eway:v.eway||''};const out=t=='SALES'||t=='CREDIT_NOTE';
const tl=[[out?['2100','2110']:['1200'],c],[out?['2101','2110']:['1201'],s],[out?['2102','2110']:['1202'],i]].filter(x=>x[1]).map(x=>[pk(x[0],out?'L':'A',out?'GST Payable':'Input GST'),x[1]]);
let td=0;meta.inv=v.inv||'';if(t=='PURCHASE'&&v.tds&&tdsMap[v.tds]){const sc=tdsMap[v.tds],pr=d.entries.filter(e=>e.party==v.party&&e.meta&&e.meta.sec==v.tds&&fy(e.date)==fy(v.date)).reduce((a,e)=>a+e.meta.tx,0);if(tx>=sc[2]||pr+tx>=sc[3]){td=Math.round(tx*sc[1]/100);meta.tds=td;meta.sec=v.tds}}
if(t=='SALES'){const recA=pk(['1100','1010','1000'],'A','Receivables / Cash');partyAccts=[recA];L=[line(recA,tot,0),line(pk('4000','I','Sales'),0,tx),...tl.map(x=>line(x[0],0,x[1]))]}
if(t=='CREDIT_NOTE'){const recA=pk(['1100','1010','1000'],'A','Receivables');partyAccts=[recA];L=[line(pk('4000','I','Sales'),tx,0),...tl.map(x=>line(x[0],x[1],0)),line(recA,0,tot)]}
if(t=='PURCHASE'){const payL=pk('2000','L','Trade Payables');partyAccts=[payL];L=[line(pk('5000','E','Purchases'),tx,0),...tl.map(x=>line(x[0],x[1],0)),line(payL,0,tot-td),...(td?[line(pk('2120','L','TDS Payable'),0,td)]:[])]}
if(t=='DEBIT_NOTE'){const payL=pk('2000','L','Trade Payables');partyAccts=[payL];L=[line(payL,tot,0),line(pk('5000','E','Purchases'),0,tx),...tl.map(x=>line(x[0],0,x[1]))]}}
else if(t=='RECEIPT'){const recA=pk(['1100',v.acct],'A','Receivables');partyAccts=[recA];L=[line(v.acct||pk(['1010','1000'],'A','Cash / Bank'),P(v.amt),0),line(recA,0,P(v.amt))]}
else if(t=='PAYMENT'){const payL=pk('2000','L','Trade Payables');partyAccts=[payL];L=[line(payL,P(v.amt),0),line(v.acct||pk(['1010','1000'],'A','Cash / Bank'),0,P(v.amt))]}
else{if(!v.dr||!v.cr||v.dr===v.cr)throw Error('Choose two different active accounts in Chart of accounts');L=[line(v.dr,P(v.amt),0),line(v.cr,0,P(v.amt))]}
const k={SALES:'R+',CREDIT_NOTE:'R-',RECEIPT:'R-',PURCHASE:'P+',DEBIT_NOTE:'P-',PAYMENT:'P-'}[t];
await B.ensureParty(v.party,v.gstin,k&&k[0]=='R'?'C':'V');
const ka=partyAccts.length?L.filter(l=>partyAccts.includes(l.c)).reduce((a,l)=>a+l.dr+l.cr,0):0;
return await B.post({date:v.date,type:t,party:v.party,gstin:v.gstin,pos:v.pos,narr:v.narr,lines:L,meta,k,ka,due:v.due||'',inv:v.inv||'',autoRev:v.rev||'',att:v.att||''})},
async expense(f){need('write');ensureSchema();const d=D(),tx=P(f.amt),rate=Number(f.rate||0),tax=Math.round(tx*rate/100),tot=tx+tax;const ac=acct(f.cat);if(!ac||ac.type!=='E'||!ac.on)throw Error('Select a valid active Expense account (add one in Chart of accounts first)');
if(f.gstin&&!GSTIN.test(f.gstin))throw Error('Vendor GSTIN format is invalid');
if(f.gstin&&f.pos&&f.gstin.slice(0,2)!==f.pos)throw Error('Vendor GSTIN state does not match place of supply');
if(f.inv&&d.entries.some(e=>!e.revBy&&!e.revOf&&e.party===(f.party||'')&&e.inv===f.inv))throw Error('Duplicate bill/invoice number "'+f.inv+'" for this vendor');
const pos=f.pos||d.set.state,intra=pos===d.set.state,c=intra?Math.floor(tax/2):0,s=intra?tax-c:0,i=intra?0:tax;
const tl=[['1200',c],['1201',s],['1202',i]].filter(x=>x[1]).map(x=>[B.pickAcct(x[0],'A','Input GST'),x[1]]);
const crAcct=f.payAcct||B.pickAcct('2000','L','Trade Payables'),isBill=!f.payAcct;
const lines=[{c:f.cat,dr:tx,cr:0},...tl.map(x=>({c:x[0],dr:x[1],cr:0})),{c:crAcct,dr:0,cr:tot}];
await B.ensureParty(f.party,f.gstin,'V');
return await B.post({date:f.date,type:isBill?'PURCHASE':'PAYMENT',src:'expense',party:f.party||'',gstin:f.gstin||'',pos,narr:f.narr||(ac.name+(f.att?' ['+f.att+']':'')),lines,meta:{tx,c,s,i,rate,inv:f.inv||'',expCat:f.cat},k:isBill?'P+':undefined,ka:isBill?tot:0,due:f.due||'',inv:f.inv||'',att:f.att||''})},
async saveDraft(f){
  need('write');ensureSchema();
  const d=D();d.drafts??=[];
  const isUpdate=!!(f.id&&d.drafts.some(x=>x.id===f.id));
  const actor=db.users[S().uid]?db.users[S().uid].name:'User';
  const item=await SD().saveDraft(S().uid,{...f,by:actor},isUpdate);
  const ix=d.drafts.findIndex(x=>x.id===item.id);
  if(ix>=0)d.drafts[ix]=item;else d.drafts.unshift(item);
  audit('DRAFT_SAVE','draft',item.id,null,{kind:item.kind,type:item.type,amt:item.amt});
  save();return item;
},
async deleteDraft(id){
  need('write');ensureSchema();
  const d=D();
  await SD().deleteDraft(S().uid,id);
  d.drafts=(d.drafts||[]).filter(x=>x.id!==id);
  audit('DRAFT_DELETE','draft',id,null,null);
  save();
},
async postDraft(id){
  need('write');ensureSchema();
  const d=D(),dr=(d.drafts||[]).find(x=>x.id===id);
  if(!dr)throw Error('Draft not found');
  const res=dr.kind==='EXPENSE'?await B.expense(dr):await B.voucher(dr);
  await SD().deleteDraft(S().uid,id);
  d.drafts=(d.drafts||[]).filter(x=>x.id!==id);
  save();return res;
},
async reverse(id){
  need('write');ensureSchema();
  const o=D().entries.find(e=>e.id===id);
  if(!o)throw Error('Entry not found');
  if(o.revBy||o.revOf)throw Error('This entry is already reversed or is itself a reversal');
  const r=await B.post({date:today(),type:o.type,narr:'Reversal of '+o.no,revOf:o.id,lines:o.lines.map(l=>({c:l.c,dr:l.cr,cr:l.dr}))});
  await SD().updateVoucher(S().uid,o.id,{rev_by:r.id});
  o.revBy=r.id;
  audit('REVERSE','entry',o.id,null,{by:r.no});
  save();
},
bal(from,to){const m={};D().entries.forEach(e=>{if((from&&e.date<from)||(to&&e.date>to))return;e.lines.forEach(l=>{const x=m[l.c]??={dr:0,cr:0};x.dr+=l.dr;x.cr+=l.cr})});return m},
net(a,m){const x=m[a.code]||{dr:0,cr:0};return'AE'.includes(a.type)?x.dr-x.cr:x.cr-x.dr},
rep(from,to){need('reports');const m=B.bal(from,to),acc=D().acc,sum=t=>acc.filter(a=>a.type==t).reduce((s,a)=>s+B.net(a,m),0);const inc=sum('I'),exp=sum('E');return{m,inc,exp,profit:inc-exp,A:sum('A'),L:sum('L'),Q:sum('Q')}},
summary(f,t){need('reports');const r=B.rep(f,t),rb=B.rep(null,t),g=c=>rb.m[c]||{dr:0,cr:0},nd=c=>g(c).dr-g(c).cr,nc=c=>-nd(c);const out=nc('2100')+nc('2101')+nc('2102'),inp=nd('1200')+nd('1201')+nd('1202'),sales=nc('4000');
const bankUnrec=(D().bank||[]).filter(x=>!x.m).reduce((s,x)=>s+x.amt,0);
const currA=D().acc.filter(a=>a.type==='A'&&!['1500','1510'].includes(a.code)).reduce((s,a)=>s+B.net(a,rb.m),0);
const currL=D().acc.filter(a=>a.type==='L'&&a.code!=='2200').reduce((s,a)=>s+B.net(a,rb.m),0);
const cashCodes=D().acc.some(a=>a.code==='1000'||a.code==='1010')?['1000','1010']:D().acc.filter(a=>a.type==='A'&&/cash|bank|upi/i.test(a.name)).map(a=>a.code);
return{...r,cash:cashCodes.reduce((s,c)=>s+nd(c),0),bankUnrec,rec:nd('1100'),pay:nc('2000'),out,inp,gst:out-inp,gm:sales?(sales-nd('5000'))/sales:null,nm:r.inc?r.profit/r.inc:null,currRatio:currL>0?currA/currL:null}},
dailySummary(day){const dt=day||today(),d=D(),es=d.entries.filter(e=>e.date===dt&&!e.revOf&&!e.revBy);let sales=0,purchases=0,receipts=0,payments=0,expenses=0;
es.forEach(e=>{if(e.type==='SALES')sales+=e.total;else if(e.type==='PURCHASE')purchases+=e.total;else if(e.type==='RECEIPT')receipts+=e.total;else if(e.type==='PAYMENT')payments+=e.total;if(e.src==='expense'||e.type==='PURCHASE')expenses+=e.lines.filter(l=>{const a=acct(l.c);return a&&a.type==='E'}).reduce((s,l)=>s+l.dr,0)});
return{day:dt,todayCount:es.length,draftCount:(d.drafts||[]).length,postedCount:d.entries.filter(e=>!e.revOf&&!e.revBy).length,sales,purchases,receipts,payments,expenses}},
preview(text){need('write');const d=D(),rows=parseCSV(text),h=rows.shift().map(x=>x.toLowerCase()),ix=k=>h.indexOf(k);if(['ref','date','account','debit','credit'].some(k=>ix(k)<0))throw Error('Header row must be: ref,date,account,debit,credit,narration');const g={};
rows.forEach((r,n)=>{const k=r[ix('ref')];(g[k]??={ref:k,date:isoD(r[ix('date')]),narr:r[ix('narration')]||'',lines:[],errs:[]}).lines.push({n:n+2,a:r[ix('account')],dr:r[ix('debit')],cr:r[ix('credit')]})});
const gs=Object.values(g).map(x=>{let dr=0,cr=0;x.pl=x.lines.map(l=>{const a=d.acc.find(a=>a.code==l.a)||d.acc.find(a=>a.name.toLowerCase()==(l.a||'').toLowerCase());if(!a)x.errs.push('Row '+l.n+': account "'+l.a+'" not found');const p=Math.round(Number(l.dr||0)*100),q=Math.round(Number(l.cr||0)*100);if(isNaN(p)||isNaN(q))x.errs.push('Row '+l.n+': amount is not a number');dr+=p;cr+=q;return{c:a&&a.code,dr:p,cr:q}});
if(!x.date)x.errs.push('Date is invalid');else if(d.set.lock&&x.date<=d.set.lock)x.errs.push('Date is in a locked period');if(dr!==cr)x.errs.push('Entry does not balance ('+dr/100+' vs '+cr/100+')');return x});
return{groups:gs,dupe:d.imports.some(i=>i.h===hs(text)&&!i.undone)}},
async importConfirm(text){
  need('write');ensureSchema();
  const p=B.preview(text);
  if(p.dupe)throw Error('This file was already imported. Nothing was posted twice.');
  const ids=[];
  for(const x of p.groups.filter(g=>!g.errs.length)){
    const posted=await B.post({date:x.date,type:'JOURNAL',narr:x.narr||'Imported '+x.ref,ref:x.ref,src:'import',lines:x.pl});
    ids.push(posted.id);
  }
  const batch=await SD().createImportBatch(S().uid,{h:hs(text),ids,undone:false});
  D().imports.push(batch);
  audit('IMPORT','batch',batch.id,null,{posted:ids.length});
  save();return ids.length;
},
async importUndo(){
  need('write');ensureSchema();
  const b=[...D().imports].reverse().find(i=>!i.undone);
  if(!b)throw Error('No import to undo');
  for(const i of b.ids){
    const target=D().entries.find(e=>e.id===i);
    if(target&&!target.revBy&&!target.revOf)await B.reverse(i);
  }
  if(b.id)await SD().markImportBatchUndone(S().uid,b.id);
  b.undone=true;save();
}};
const A32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',b32e=b=>{let s='',x=0,n=0;for(const y of b){x=x<<8|y;n+=8;while(n>=5){s+=A32[x>>>n-5&31];n-=5}x&=(1<<n)-1}return s},b32d=s=>{let x=0,n=0;const o=[];for(const c of s){x=x<<5|A32.indexOf(c);n+=5;if(n>=8){o.push(x>>>n-8&255);n-=8;x&=(1<<n)-1}}return new Uint8Array(o)};
const totp=async(sec,t)=>{const k=await crypto.subtle.importKey('raw',b32d(sec),{name:'HMAC',hash:'SHA-1'},false,['sign']),c=new DataView(new ArrayBuffer(8));c.setUint32(4,Math.floor(t/3e4));const h=new Uint8Array(await crypto.subtle.sign('HMAC',k,c.buffer)),o=h[19]&15;return String(((h[o]&127)<<24|h[o+1]<<16|h[o+2]<<8|h[o+3])%1e6).padStart(6,'0')};
const okTotp=async(sec,code)=>{for(const d of[-1,0,1])if(await totp(sec,Date.now()+d*3e4)===code)return true;return false};
const curUserObj=()=>isPlatform()?db.platform.admins[S().uid]:db.users[S().uid];
Object.assign(B,{
mfaState:()=>!!curUserObj().mfa,mfaStart(){const s=b32e(crypto.getRandomValues(new Uint8Array(20)));curUserObj().pend=s;save();return s},
async mfaOn(code){const u=curUserObj();if(!u.pend||!await okTotp(u.pend,code))throw Error('That code is incorrect');u.mfa=u.pend;delete u.pend;audit('MFA','user',u.id,false,true);save()},
async addParty(f){
  need('write');ensureSchema();
  if(!f.name)throw Error('Enter a name');
  if(f.gstin&&!GSTIN.test(f.gstin))throw Error('GSTIN format is invalid');
  const saved=await SD().createParty(S().uid,f);
  const d=D();d.par??=[];
  const ix=d.par.findIndex(x=>x.name===saved.name);
  if(ix>=0)d.par[ix]=saved;else d.par.push(saved);
  audit('ADD_PARTY','party',saved.name,null,saved);
  save();
},
ageing(kind){const d=D(),o={};d.entries.filter(e=>e.k&&e.k[0]==kind&&e.party).forEach(e=>{const x=o[e.party]??={inv:[],cr:0};e.k[1]=='+'?x.inv.push({date:e.date,due:e.due||e.date,amt:e.ka}):x.cr+=e.ka});
return Object.entries(o).map(([name,x])=>{let c=x.cr;x.inv.sort((a,b)=>a.date<b.date?-1:1).forEach(i=>{const u=Math.min(c,i.amt);i.open=i.amt-u;c-=u});const b=[0,0,0,0,0];x.inv.forEach(i=>{if(!i.open)return;const dd=Math.floor((Date.parse(today())-Date.parse(i.due))/864e5);b[dd<=0?0:dd<=30?1:dd<=60?2:dd<=90?3:4]+=i.open});return{name,b,tot:b.reduce((a,c)=>a+c,0)-c}})},
async addRec(f){
  need('write');ensureSchema();
  P(f.amt);
  if(!f.name||!f.next||f.dr===f.cr)throw Error('Enter a name, a start date and two different accounts');
  const saved=await SD().createRecurringSchedule(S().uid,f);
  (D().rec??=[]).push(saved);
  save();
},
async runDue(){
  if(!can('write')||!D()||D().schemaReady===false||dueRunning)return 0;
  dueRunning=true;
  try{
    const d=D();let n=0;
    for(const r of(d.rec||[])){
      let g=0;
      while(r.next<=today()&&g++<24){
        await B.post({date:r.next,type:'JOURNAL',narr:r.name+' (recurring)',src:'recurring',lines:[{c:r.dr,dr:P(r.amt),cr:0},{c:r.cr,dr:0,cr:P(r.amt)}]});
        const t=new Date(r.next+'T00:00');
        t.setMonth(t.getMonth()+{M:1,Q:3,Y:12}[r.every]);
        r.next=new Date(t-t.getTimezoneOffset()*6e4).toISOString().slice(0,10);
        if(r.id)await SD().updateRecurringNextDate(S().uid,r.id,r.next);
        n++;
      }
    }
    const dueRev=d.entries.filter(e=>e.autoRev&&e.autoRev<=today()&&!e.revBy&&!e.revOf);
    for(const e of dueRev){
      await B.reverse(e.id);
      n++;
    }
    if(n){save();render();}
    return n;
  }finally{
    dueRunning=false;
  }
},
async bankImport(text,ac){
  need('write');ensureSchema();
  const b=D().bank??=[],rows=[];
  if(/<STMTTRN/i.test(text))(text.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi)||[]).forEach(x=>{const g=k=>(x.match(new RegExp('<'+k+'>([^<\\r\\n]*)','i'))||[])[1]||'',t=g('DTPOSTED');rows.push([t.slice(0,4)+'-'+t.slice(4,6)+'-'+t.slice(6,8),g('NAME')||g('MEMO'),Math.round(parseFloat(g('TRNAMT'))*100)])});
  else{const r=parseCSV(text),h=r.shift().map(x=>x.toLowerCase()),i=k=>h.findIndex(x=>x.includes(k)),dc=i('desc')>=0?i('desc'):i('narr');r.forEach(c=>rows.push([isoD(c[i('date')]),c[dc]||'',Math.round((i('amount')>=0?Number(c[i('amount')]):Number(c[i('credit')]||0)-Number(c[i('debit')]||0))*100)]))}
  const seen={};const toInsert=[];
  rows.forEach(([date,desc,amt])=>{const base=ac+date+desc+amt,o=seen[base]=(seen[base]||0)+1,k=hs(base+o);if(!date||isNaN(amt)||b.some(x=>x.k===k)||toInsert.some(x=>x.k===k))return;toInsert.push({k,ac,date,desc,amt,m:null})});
  const inserted=await SD().createBankTransactions(S().uid,toInsert);
  b.push(...inserted);
  audit('BANKIMPORT','bank',ac,null,{n:inserted.length});
  save();return inserted.length;
},
async bankMatch(ac){
  need('write');ensureSchema();
  const d=D(),used=new Set((d.bank||[]).map(x=>x.m).filter(Boolean));
  const updates=[];
  (d.bank||[]).filter(x=>x.ac==ac&&!x.m).forEach(x=>{const e=d.entries.find(e=>!used.has(e.id)&&Math.abs(Date.parse(e.date)-Date.parse(x.date))<=7*864e5&&e.lines.some(l=>l.c==ac&&l.dr-l.cr==x.amt));if(e){used.add(e.id);updates.push([x,e.id])}});
  await Promise.all(updates.map(([x,eid])=>SD().updateBankMatch(S().uid,x.k,eid)));
  updates.forEach(([x,eid])=>{x.m=eid});
  save();return updates.length;
},
async bankRule(f){
  need('write');ensureSchema();
  if(!f.k)throw Error('Enter the text to look for');
  const saved=await SD().createBankRule(S().uid,f);
  (D().rules??=[]).push(saved);
  save();
},
async bankPost(ac){
  need('write');ensureSchema();
  const d=D();let n=0;
  for(const x of(d.bank||[]).filter(x=>x.ac==ac&&!x.m)){
    const r=(d.rules||[]).find(r=>x.desc.toLowerCase().includes(r.k.toLowerCase()));
    if(!r)continue;
    const a=Math.abs(x.amt);
    const e=await B.post({date:x.date,type:'JOURNAL',narr:x.desc,src:'bank',lines:x.amt>0?[{c:ac,dr:a,cr:0},{c:r.c,dr:0,cr:a}]:[{c:r.c,dr:a,cr:0},{c:ac,dr:0,cr:a}]});
    await SD().updateBankMatch(S().uid,x.k,e.id);
    x.m=e.id;n++;
  }
  save();return n;
},
async tdsPay(f){need('write');ensureSchema();const a=P(f.amt);return f.rec?await B.post({date:f.date,type:'RECEIPT',party:f.party,narr:'TDS deducted by customer',k:'R-',ka:a,lines:[{c:B.pickAcct('1210','A','TDS Receivable'),dr:a,cr:0},{c:B.pickAcct('1100','A','Trade Receivables'),dr:0,cr:a}]}):await B.post({date:f.date,type:'PAYMENT',narr:'TDS challan '+(f.ch||''),lines:[{c:B.pickAcct('2120','L','TDS Payable'),dr:a,cr:0},{c:f.bank||B.pickAcct(['1010','1000'],'A','Cash / Bank'),dr:0,cr:a}]})},
async g2bImport(t){
  need('write');ensureSchema();
  const j=JSON.parse(t),o=[];
  ((j.data||j).docdata||j.data||{}).b2b?.forEach(s=>s.inv.forEach(i=>{const it=i.items||[i],sm=k=>it.reduce((a,x)=>a+Math.round((x[k]||0)*100),0);o.push({g:s.ctin,n:i.inum,tx:sm('txval'),tax:sm('igst')+sm('cgst')+sm('sgst')})}));
  if(!o.length)throw Error('No B2B invoices found in this GSTR-2B file');
  const saved=await SD().replaceGstr2bRecords(S().uid,o);
  D().g2b=saved;
  audit('GSTR2B','import',null,null,{n:saved.length});
  save();return saved.length;
},
g2bMatch(){const d=D(),pu=d.entries.filter(e=>e.type=='PURCHASE'&&e.meta),out=[],used=new Set();(d.g2b||[]).forEach(r=>{const e=pu.find(e=>e.gstin==r.g&&e.meta.inv==r.n);if(!e)return out.push([r.g,r.n,'Extra in GSTR-2B, not in books',Pp(r.tx),Pp(r.tax)]);used.add(e.id);const tx=e.meta.c+e.meta.s+e.meta.i;out.push([r.g,r.n,e.meta.tx==r.tx&&tx==r.tax?'Matched':'Mismatch: books '+inr(e.meta.tx)+' taxable, '+inr(tx)+' tax',Pp(r.tx),Pp(r.tax)])});pu.filter(e=>!used.has(e.id)).forEach(e=>out.push([e.gstin||'',e.meta.inv||e.no,'Missing in GSTR-2B: hold the credit',Pp(e.meta.tx),Pp(e.meta.c+e.meta.s+e.meta.i)]));return out},
async saveSheet(f){
  need('write');ensureSchema();
  const u=(f.url||'').trim();
  if(u&&!/^https:\/\/script\.google\.com\/macros\/s\//i.test(u))throw Error('Enter a valid Google Apps Script Web App URL (https://script.google.com/macros/s/...)');
  await SD().updateWorkspace(S().uid,{sheet_url:u,sheet_auto:!!f.auto,sheet_last_error:''});
  const s=D().set;s.sheetUrl=u;delete s.sheetSecret;
  if(f.secret!==undefined)ui.sheetSecret=(f.secret||'').trim();
  s.sheetAuto=!!f.auto;s.sheetLastError='';
  audit('SHEET_CFG','tenant',S().tid,null,{connected:!!u,auto:!!f.auto});save();
},
sheetPayload(){const d=D(),accMap=Object.fromEntries(d.acc.map(a=>[a.code,a.name])),stName=(STATES.find(x=>x[0]==d.set.state)||[])[1]||d.set.state;
const m=B.bal(),sum=t=>d.acc.filter(a=>a.type==t).reduce((s,a)=>s+B.net(a,m),0),inc=sum('I'),exp=sum('E'),g=c=>m[c]||{dr:0,cr:0},nd=c=>g(c).dr-g(c).cr,nc=c=>-nd(c),out=nc('2100')+nc('2101')+nc('2102'),inp=nd('1200')+nd('1201')+nd('1202');
const vouchers=d.entries.map(e=>[e.no,e.date,VT[e.type]||e.type,e.party||'',e.gstin||'',e.pos||'',e.inv||(e.meta&&e.meta.inv)||'',e.due||'',(e.meta&&e.meta.hsn)||'',(e.meta&&e.meta.irn)||'',(e.meta&&e.meta.eway)||'',e.meta&&e.meta.tx!=null?e.meta.tx/100:(e.total||0)/100,e.meta&&e.meta.c!=null?e.meta.c/100:0,e.meta&&e.meta.s!=null?e.meta.s/100:0,e.meta&&e.meta.i!=null?e.meta.i/100:0,(e.meta&&e.meta.sec)||'',e.meta&&e.meta.tds!=null?e.meta.tds/100:0,(e.total||0)/100,e.revBy?'Reversed':e.revOf?'Reversal':'Posted',e.narr||'',e.att||'']);
const entries=[];d.entries.forEach(e=>e.lines.forEach(l=>entries.push([e.no,e.date,VT[e.type]||e.type,e.party||'',e.gstin||'',e.pos||'',e.inv||(e.meta&&e.meta.inv)||'',e.due||'',l.c,accMap[l.c]||l.c,l.dr/100,l.cr/100,e.narr||'',e.revBy?'Reversed':e.revOf?'Reversal':'Posted'])));
const accounts=d.acc.map(a=>[a.code,a.name,TY[a.type],a.sys?'Yes':'No',a.on?'Active':'Inactive']);
const gstr1=d.entries.filter(e=>e.type=='SALES'&&e.meta).map(e=>[e.no,e.date,e.party||'',e.gstin||'',e.pos||'',e.meta.tx/100,e.meta.c/100,e.meta.s/100,e.meta.i/100]);
const tds=d.entries.filter(e=>e.meta&&e.meta.sec).map(e=>['Q'+(((+e.date.slice(5,7)+8)%12/3|0)+1),e.date,e.party||'',e.meta.sec,e.meta.tx/100,e.meta.tds/100]);
const parties=(d.par||[]).map(p=>[p.name,p.gstin||'',p.kind=='C'?'Customer':'Vendor']);
const summary=[['Business',d.set.name],['Home State',stName],['GSTIN',d.set.gstin||'—'],['PAN',d.set.pan||'—'],['Vouchers Posted',vouchers.length],['Ledger Entry Lines',entries.length],['Cash & Bank (INR)',(nd('1000')+nd('1010'))/100],['Income (INR)',inc/100],['Expenses (INR)',exp/100],['Net Profit (INR)',(inc-exp)/100],['Receivables (INR)',nd('1100')/100],['Payables (INR)',nc('2000')/100],['Output GST (INR)',out/100],['Input Tax Credit (INR)',inp/100],['Net GST Payable (INR)',(out-inp)/100],['Last Synced',new Date().toLocaleString('en-IN')]];
return{secret:ui.sheetSecret||'',business:d.set.name,summary,vouchers,entries,accounts,gstr1,tds,parties}},
async testSheet(urlOverride){need('write');const d=D(),url=(urlOverride!=null?urlOverride:(d.set.sheetUrl||'')).trim();
if(!url||!/^https:\/\/script\.google\.com\/macros\/s\//i.test(url))throw Error('Enter a valid Google Apps Script Web App URL (https://script.google.com/macros/s/...)');
const token=await getSupabaseAccessToken();
if(!token)throw Error('Sign in with a verified Supabase account to test Google Sheets sync.');
ui.sheetTesting=true;render();
let res,txt='',j={};
try{
  res=await fetch('/api/sheets/test',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({url})});
  txt=await res.text();try{j=JSON.parse(txt)}catch{}
}catch(err){ui.sheetTesting=false;const msg='Could not reach Google Sheets Web App proxy. Please verify the URL and server connection.';d.set.sheetLastError=msg;if(d.schemaReady!==false)SD().updateWorkspace(S().uid,{sheet_last_error:msg}).catch(()=>{});save();throw Error(msg)}
ui.sheetTesting=false;
if(!res.ok||j.ok!==true){const msg=j.error||'Apps Script Web App did not return a valid JSON status (HTTP '+res.status+'). Update the script with doGet() & doPost() and deploy a new version.';d.set.sheetLastError=msg;if(j.code==='MISSING_DOGET'||j.code==='MISSING_DOPOST')ui.showGsCode=true;if(d.schemaReady!==false)SD().updateWorkspace(S().uid,{sheet_last_error:msg}).catch(()=>{});save();throw Error(msg)}
d.set.sheetLastError='';if(d.schemaReady!==false)SD().updateWorkspace(S().uid,{sheet_last_error:''}).catch(()=>{});save();notify((j.service||'Google Sheets Web App')+' connected and verified',1);return j},
async syncSheet(silent=false){need('write');const d=D();if(!d.set.sheetUrl)throw Error('Paste your Google Apps Script Web App URL and click Save connection first');
const token=await getSupabaseAccessToken();
if(!token){if(!silent)throw Error('Sign in with a verified Supabase account to sync to Google Sheets.');return null}
const payload=B.sheetPayload();ui.sheetSyncing=true;if(!silent)render();
let res,txt='',j={};
try{
  res=await fetch('/api/sheets/sync',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({url:d.set.sheetUrl,payload})});
  txt=await res.text();try{j=JSON.parse(txt)}catch{}
}catch(err){ui.sheetSyncing=false;const msg='Could not reach Google Sheet proxy. Check your connection and deployment URL.';d.set.sheetLastError=msg;if(d.schemaReady!==false)SD().updateWorkspace(S().uid,{sheet_last_error:msg}).catch(()=>{});save();if(!silent)throw Error(msg);render();return null}
ui.sheetSyncing=false;
if(!res.ok||j.ok===false||(j.ok===undefined&&/^\s*</.test(txt))){const msg=j.error||'Google Sheet rejected the sync (HTTP '+res.status+'). Ensure the latest Apps Script is deployed with access set to Anyone.';d.set.sheetLastError=msg;if(j.code==='MISSING_DOGET'||j.code==='MISSING_DOPOST')ui.showGsCode=true;if(d.schemaReady!==false)SD().updateWorkspace(S().uid,{sheet_last_error:msg}).catch(()=>{});save();if(!silent)throw Error(msg);render();return null}
d.set.sheetLastSync=Date.now();d.set.sheetLastError='';d.set.sheetLastCounts={vouchers:payload.vouchers.length,entries:payload.entries.length,accounts:payload.accounts.length};
if(d.schemaReady!==false)SD().updateWorkspace(S().uid,{sheet_last_sync:d.set.sheetLastSync,sheet_last_error:'',sheet_last_counts:d.set.sheetLastCounts}).catch(()=>{});
audit('SHEET_SYNC','tenant',S().tid,null,d.set.sheetLastCounts);save();
if(!silent)notify('Synced '+payload.vouchers.length+' vouchers, '+payload.entries.length+' entry lines & '+payload.accounts.length+' accounts to Google Sheets',1);
else if(B.signedIn())render();
return j},
publicPlans:()=>db.platform.plans||[],
async clearRecords(){
  need('write');ensureSchema();
  await SD().clearTransactionRecords(S().uid);
  const d=D();d.entries=[];d.drafts=[];d.par=[];d.bank=[];d.rules=[];d.rec=[];d.imports=[];d.g2b=[];d.audit=[];d.updatedAt=Date.now();save();queueSheetSync();
},
async deleteEntry(id){
  need('write');ensureSchema();
  const d=D(),idx=(d.entries||[]).findIndex(e=>e.id===id);
  if(idx<0)throw Error('Entry not found');
  const target=d.entries[idx];
  if(d.set.lock&&target.date<=d.set.lock)throw Error('This entry falls in a locked period (up to '+d.set.lock+')');
  await SD().deleteVoucher(S().uid,id);
  const linkedRevs=[];
  d.entries.forEach(e=>{
    if(e.revBy===id){delete e.revBy;linkedRevs.push(SD().updateVoucher(S().uid,e.id,{rev_by:null}))}
    if(e.revOf===id){delete e.revOf;linkedRevs.push(SD().updateVoucher(S().uid,e.id,{rev_of:null}))}
  });
  await Promise.all([SD().clearBankMatchByEntry(S().uid,id),...linkedRevs]);
  d.entries.splice(idx,1);
  (d.bank||[]).forEach(b=>{if(b.m===id)b.m=null});
  audit('DELETE','entry',id,{no:target.no,type:target.type,total:target.total},null);
  save();queueSheetSync();
},
async clearAudit(){
  need('audit');ensureSchema();
  await SD().clearAuditLogs(S().uid);
  D().audit=[];save();
}
});
let sheetTimer=null;const queueSheetSync=()=>{if(!B.signedIn())return;const d=D();if(!(d.set.sheetUrl&&d.set.sheetAuto))return;clearTimeout(sheetTimer);sheetTimer=setTimeout(()=>B.syncSheet(true).catch(()=>{}),150)};
return B})();

/* ================= FRONTEND ================= */
const $=s=>document.querySelector(s),v=i=>($('#'+i)||{value:''}).value.trim(),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const inr=p=>{const n=p<0,a=Math.abs(p),r=String(Math.floor(a/100));let s=r.length>3?r.slice(0,-3).replace(/\B(?=(\d{2})+(?!\d))/g,',')+','+r.slice(-3):r;return(n?'-':'')+'₹'+s+'.'+String(a%100).padStart(2,'0')};
const fd=d=>d?d.split('-').reverse().join('-'):'',Pp=p=>({p}),pct=x=>x==null?'—':(x*100).toFixed(1)+'%';
const ui={page:'dash',arg:null,landingPage:'home',lpSection:'home',lpFeatCat:'All',lpFeatSel:'01',lpBusy:false,rep:'tb',from:'',to:'',imp:null,txt:'',msg:null,dlg:null,navOpen:false,heroAnimated:false,openGroups:{},sheetSecret:''};let EX=[];
const THEME_KEY='able_theme_v2';
function applyTheme(t){
  document.documentElement.setAttribute('data-theme',t);
  try{localStorage.setItem(THEME_KEY,t)}catch{}
}
applyTheme((()=>{try{return localStorage.getItem(THEME_KEY)||'dark'}catch{return 'dark'}})());
function toggleTheme(){
  const cur=document.documentElement.getAttribute('data-theme')||'dark';
  applyTheme(cur==='dark'?'light':'dark');
  render();
}

function toggleNav(open){
  ui.navOpen=open;
  const sb=$('#sidebar-host'),sc=$('#sidebar-scrim');
  if(sb)sb.classList.toggle('open',!!open);
  if(sc)sc.classList.toggle('open',!!open);
}

const TOAST_DURATION_MS=8000;
let toastTimer=null,toastTick=null,toastMsgRef=null,toastRenderedId=0,toastSeq=0;
const clearToastTimers=()=>{
  if(toastTimer){clearTimeout(toastTimer);toastTimer=null}
  if(toastTick){clearInterval(toastTick);toastTick=null}
};
const toastSecondsLeft=msg=>{
  if(!msg||!msg.expiresAt)return Math.ceil(TOAST_DURATION_MS/1000);
  return Math.max(1,Math.ceil((msg.expiresAt-Date.now())/1000));
};
const updateToastCountdown=()=>{
  const th=$('#toast-host');
  if(!th||th.hidden||!ui.msg)return;
  const cd=th.querySelector('.toast-countdown');
  if(cd)cd.textContent=toastSecondsLeft(ui.msg)+'s';
};
const dismissToast=()=>{clearToastTimers();toastMsgRef=null;toastRenderedId=0;ui.msg=null;renderToast()};
const scheduleToastDismiss=msg=>{
  if(!msg){clearToastTimers();toastMsgRef=null;return}
  if(toastMsgRef===msg&&toastTimer)return;
  clearToastTimers();
  toastMsgRef=msg;
  const remaining=Math.max(100,(msg.expiresAt||Date.now()+TOAST_DURATION_MS)-Date.now());
  toastTick=setInterval(updateToastCountdown,250);
  toastTimer=setTimeout(()=>{
    clearToastTimers();
    if(ui.msg===msg){toastMsgRef=null;toastRenderedId=0;ui.msg=null;renderToast()}
  },remaining);
};
const notify=(t,ok=0,durationMs=TOAST_DURATION_MS)=>{
  const ms=Math.max(1000,Number(durationMs)||TOAST_DURATION_MS);
  ui.msg={id:++toastSeq,t,ok,durationMs:ms,expiresAt:Date.now()+ms};
  scheduleToastDismiss(ui.msg);
  render();
};
const askConfirm=(t,fn)=>{ui.dlg={type:'confirm',t,fn};render()};
const askPrompt=(t,val,fn)=>{ui.dlg={type:'prompt',t,val:val||'',fn};render()};
const dlgDone=ok=>{const d=ui.dlg;ui.dlg=null;if(!d||!ok)return render();const val=d.type=='prompt'?v('dlg-in'):true;render();if(d.type=='prompt'&&!val)return;act(()=>d.fn(val))};

const msgBox=()=>ui.msg?`<div class="msg ${ui.msg.ok?'ok':''}"><span>${esc(ui.msg.t)}</span><button type="button" class="o s" onclick="dismissToast()">Dismiss</button></div>`:'';

function renderModal(){
  const mr=$('#modal-root');
  if(!ui.dlg){mr.hidden=true;mr.setAttribute('aria-hidden','true');mr.innerHTML='';return}
  mr.hidden=false;mr.setAttribute('aria-hidden','false');
  mr.innerHTML=`<div class="dlg" role="dialog" aria-modal="true"><h3>${esc(ui.dlg.t)}</h3>${ui.dlg.type=='prompt'?`<input id="dlg-in" value="${esc(ui.dlg.val)}" onkeydown="if(event.key==='Enter')dlgDone(1)">`:''}<div class="row" style="justify-content:flex-end;margin-top:16px"><button type="button" class="o" onclick="dlgDone(0)">Cancel</button><button type="button" onclick="dlgDone(1)">Confirm</button></div></div>`;
  const inp=$('#dlg-in');if(inp){inp.focus();inp.select()}
}

function renderToast(){
  const th=$('#toast-host');
  if(!B.signedIn()||!ui.msg){
    if(!ui.msg){clearToastTimers();toastMsgRef=null;toastRenderedId=0}
    th.hidden=true;th.innerHTML='';return;
  }
  scheduleToastDismiss(ui.msg);
  th.hidden=false;
  if(toastRenderedId===ui.msg.id&&th.firstElementChild){
    updateToastCountdown();
    return;
  }
  toastRenderedId=ui.msg.id;
  const durSec=((ui.msg.durationMs||TOAST_DURATION_MS)/1000).toFixed(2)+'s';
  th.innerHTML=`<div class="msg toast-card ${ui.msg.ok?'ok':''}" role="status" aria-live="polite"><div class="toast-body"><span class="toast-text">${esc(ui.msg.t)}</span><span class="toast-timing">Auto-closes in <strong class="toast-countdown mono">${toastSecondsLeft(ui.msg)}s</strong></span></div><button type="button" class="o s" onclick="dismissToast()">Dismiss</button><span class="toast-bar" style="animation-duration:${durSec}"></span></div>`;
}

const act=fn=>{try{const r=fn();if(r&&r.catch)r.catch(e=>notify(e.message))}catch(e){notify(e.message)}};
const ICO={
  ov:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  acc:'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  bk:'<path d="M3 10h18M5 10v7M9 10v7M15 10v7M19 10v7M2 20h20M12 3 2 8h20L12 3z"/>',
  tax:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
  adm:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 0 1 0 4h-.09c-.74 0-1.25.4-1.51 1z"/>'
};
const ROLE_HOME={OWNER:'dash',ADMIN:'dash',BOOKKEEPER:'bkdash',ACCOUNTANT:'cadash',VIEWER:'vdash'};
const NAV_BY_ROLE={
  OWNER:[
    {label:'Overview',ico:ICO.ov,items:[['dash','Owner Dashboard'],['audit','Audit Activity']]},
    {label:'Accounting',ico:ICO.acc,items:[['coa','Chart of accounts'],['vou','Vouchers & journals'],['exp','Expenses & bills'],['drafts','Drafts & pending'],['led','General ledger'],['daybook','Day Book']]},
    {label:'Banking & Parties',ico:ICO.bk,items:[['bank','Bank reconciliation'],['par','Customers & vendors']]},
    {label:'Tax & Reporting',ico:ICO.tax,items:[['gst','GST & compliance'],['tds','TDS & GSTR-2B'],['rep','Financial reports']]},
    {label:'Administration',ico:ICO.adm,items:[['io','Import & export'],['usr','Users & roles'],['set','Business settings'],['bill','Subscription & billing']]}
  ],
  ADMIN:[
    {label:'Overview',ico:ICO.ov,items:[['dash','Business Admin Dashboard'],['audit','Audit logs']]},
    {label:'Administration',ico:ICO.adm,items:[['usr','User management'],['set','Business settings']]},
    {label:'Accounting',ico:ICO.acc,items:[['coa','Chart of accounts'],['vou','Vouchers & journals'],['exp','Expenses & bills'],['drafts','Drafts & pending'],['led','General ledger'],['daybook','Day Book']]},
    {label:'Banking & Parties',ico:ICO.bk,items:[['bank','Bank reconciliation'],['par','Customers & vendors']]},
    {label:'Tax & Reporting',ico:ICO.tax,items:[['gst','GST & compliance'],['tds','TDS & GSTR-2B'],['rep','Reports'],['io','Import & export']]}
  ],
  BOOKKEEPER:[
    {label:'Daily Workspace',ico:ICO.ov,items:[['bkdash','Daily Dashboard'],['vou','New transaction / vouchers'],['exp','Expenses & vendor bills'],['drafts','Drafts & pending']]},
    {label:'Ledgers & Operations',ico:ICO.acc,items:[['led','General ledger'],['daybook','Day Book'],['coa','Chart of accounts'],['par','Customers & vendors'],['bank','Bank reconciliation']]},
    {label:'Data & History',ico:ICO.tax,items:[['io','Import data'],['hist','Transaction history']]}
  ],
  ACCOUNTANT:[
    {label:'Review Workspace',ico:ICO.ov,items:[['cadash','Books overview'],['coa','Chart of accounts'],['lock','Period lock & tax rules']]},
    {label:'Journals & Ledgers',ico:ICO.acc,items:[['vou','Vouchers & journals'],['exp','Expenses & bills'],['drafts','Drafts & pending'],['led','General ledger'],['daybook','Day Book']]},
    {label:'Statements & Ageing',ico:ICO.tax,items:[['tb','Trial Balance'],['pl','Profit & Loss'],['bs','Balance Sheet'],['cf','Cash Flow & Schedule III'],['par','Receivables & payables ageing']]},
    {label:'Tax & Reconciliation',ico:ICO.bk,items:[['gst','GST & working papers'],['tds','TDS & GSTR-2B'],['bank','Reconciliation review'],['io','Exports & imports']]}
  ],
  VIEWER:[
    {label:'Reports Overview',ico:ICO.ov,items:[['vdash','Reports Dashboard']]},
    {label:'Financial Statements',ico:ICO.tax,items:[['pl','Profit & Loss'],['bs','Balance Sheet'],['tb','Trial Balance'],['cf','Cash Flow']]},
    {label:'Ledgers & Tax',ico:ICO.acc,items:[['led','General ledger'],['daybook','Day Book'],['ar','Receivables ageing'],['ap','Payables ageing'],['taxrep','Tax report']]}
  ]
};
const navGroupsForRole=()=>{const r=B.role();return NAV_BY_ROLE[r]||[]};
const allowedPagesForRole=()=>{const r=B.role(),gs=NAV_BY_ROLE[r]||[],s=new Set(gs.flatMap(g=>g.items.map(x=>x[0])));if(r==='OWNER'||r==='ADMIN')s.add('lock');if(r==='ACCOUNTANT')s.add('rep');return s};
const openGroupForPage=p=>{const g=navGroupsForRole().find(x=>x.items.some(([k])=>k===p));if(g)ui.openGroups[g.label]=true};
const ensureActiveGroupOpen=()=>{const g=navGroupsForRole().find(x=>x.items.some(([k])=>k===ui.page));if(g&&ui.openGroups[g.label]===undefined)ui.openGroups[g.label]=true};
function toggleNavGroup(label){
  ui.openGroups[label]=!ui.openGroups[label];
  if(typeof renderSidebar==='function'&&$('#sidebar-host')&&B.signedIn())renderSidebar();
  else render();
}
let appNavTimer=null,lastShellView='';
const PAGE_LABELS={
  dash:'Loading Dashboard...',bkdash:'Loading Dashboard...',cadash:'Loading CA Dashboard...',vdash:'Loading Reports...',
  coa:'Loading Chart of Accounts...',vou:'Opening Vouchers...',exp:'Loading Expenses...',drafts:'Loading Drafts...',hist:'Loading Voucher History...',
  led:'Loading General Ledger...',daybook:'Loading Day Book...',
  rep:'Loading Reports...',tb:'Loading Trial Balance...',pl:'Loading Profit & Loss...',bs:'Loading Balance Sheet...',cf:'Loading Cash Flow...',
  bank:'Loading Banking...',par:'Loading Parties...',ar:'Loading Receivables...',ap:'Loading Payables...',
  tds:'Loading TDS & GSTR-2B...',gst:'Loading GST...',taxrep:'Loading Tax Reports...',io:'Opening Import & Sync...',
  usr:'Loading Users & Roles...',set:'Loading Settings...',bill:'Loading Billing...',lock:'Loading Tax Rules...',audit:'Loading Audit Log...'
};
const go=(p,a)=>{
  if(!B.signedIn()){window.location.assign('/auth.html#signin');return;}
  const r=B.role(),allowed=allowedPagesForRole();
  const target=allowed.has(p)?p:(ROLE_HOME[r]||'dash');
  if(target!==p)notify('Your role ('+(ROLE_LABELS[r]||r)+') does not have access to that view.');
  const nextArg=a||null;
  if(ui.page===target&&(ui.arg||null)===nextArg){
    if(ui.navOpen){ui.navOpen=false;if(typeof renderSidebar==='function'&&$('#sidebar-host'))renderSidebar();}
    return;
  }
  if(appNavTimer)clearTimeout(appNavTimer);
  lpShowLoader(PAGE_LABELS[target]||'Loading...');
  appNavTimer=setTimeout(()=>{
    appNavTimer=null;
    ui.page=target;ui.arg=nextArg;ui.navOpen=false;openGroupForPage(target);
    render();
    try{window.scrollTo({top:0,behavior:'auto'})}catch{}
    requestAnimationFrame(()=>setTimeout(lpHideLoader,70));
  },180);
};
let lpNavTimer=null,lpBarTimer=null,lpLastRenderedPage='';
function lpShowLoader(label='Loading...'){
  const bar=$('#lp-progress-bar'),ov=$('#lp-page-loader'),txt=$('#lp-loader-text');
  if(txt)txt.textContent=label;
  if(bar){bar.classList.remove('done');bar.classList.add('active');}
  if(ov){ov.classList.add('show');ov.setAttribute('aria-busy','true');}
}
function lpHideLoader(){
  const bar=$('#lp-progress-bar'),ov=$('#lp-page-loader');
  if(bar){bar.classList.remove('active');bar.classList.add('done');}
  if(ov){ov.classList.remove('show');ov.setAttribute('aria-busy','false');}
  setTimeout(()=>{if(bar)bar.classList.remove('done');},280);
}
function lpPulseBar(){
  const bar=$('#lp-progress-bar');
  if(!bar)return;
  if(lpBarTimer)clearTimeout(lpBarTimer);
  bar.classList.remove('done');
  bar.classList.add('active');
  lpBarTimer=setTimeout(()=>{
    bar.classList.remove('active');
    bar.classList.add('done');
    setTimeout(()=>bar.classList.remove('done'),260);
  },140);
}
const tbl=(name,head,rows,nc=[])=>{
  const keep=head.map((h,j)=>h==='Actions'?false:true);
  const exHead=head.filter((_,j)=>keep[j]);
  const exRows=rows.map(r=>r.filter((_,j)=>keep[j]).map(c=>c&&c.p!==undefined?c.p/100:c&&c.html?'':c));
  const pdfRows=rows.map(r=>r.filter((_,j)=>keep[j]).map(c=>c&&c.p!==undefined?inrPdf(c.p):c&&c.html?'':String(c??'')));
  const pdfNc=[];let nj=0;head.forEach((_,j)=>{if(keep[j]){if(nc.includes(j))pdfNc.push(nj);nj++}});
  const i=EX.push({name,head:exHead,rows:exRows,pdfRows,nc:pdfNc})-1;
  return`<div class="tbl-toolbar"><button type="button" class="o s" onclick="expCsv(${i})">Export to Excel</button><button type="button" class="o s" onclick="savePdf(${i})">Save as PDF</button></div><div class="wrap"><table><thead><tr>${head.map((h,j)=>`<th class="${nc.includes(j)?'n':''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((c,j)=>`<td class="${nc.includes(j)?'n':''}">${c&&c.p!==undefined?inr(c.p):c&&c.html?c.html:esc(c)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${head.length}" class="m">Nothing here yet.</td></tr>`}</tbody></table></div>`;
};

function dlBin(name,data,type){
  const url=URL.createObjectURL(new Blob([data],{type}));
  const a=document.createElement('a');
  a.href=url;a.download=name;a.style.display='none';
  document.body.appendChild(a);a.click();
  setTimeout(()=>{a.remove();URL.revokeObjectURL(url)},1500);
}
function dl(name,text,type='text/csv'){dlBin(name,'\ufeff'+text,type)}
const csvSafe=c=>{if(typeof c==='number'||c===null||c===undefined)return c??'';const s=String(c);return/^[=+\-@\t\r]/.test(s)?"'"+s:s};
const csv=(h,r)=>[h,...r].map(x=>x.map(c=>{const s=String(csvSafe(c)??'');return/[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s}).join(',')).join('\n');
function expCsv(i){
  const t=EX[i];if(!t)return;
  const safeHead=t.head.map(csvSafe),safeRows=t.rows.map(r=>r.map(csvSafe));
  if(window.XLSX){
    try{
      const w=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([safeHead,...safeRows]),'Sheet1');
      const out=XLSX.write(w,{bookType:'xlsx',type:'array'});
      dlBin(t.name+'.xlsx',new Uint8Array(out),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      notify('Exported '+t.name+'.xlsx',1);
      return;
    }catch{}
  }
  dl(t.name+'.csv',csv(t.head,t.rows));
  notify('Exported '+t.name+'.csv',1);
}

const inrPdf=p=>{const n=p<0,a=Math.abs(p),r=String(Math.floor(a/100));let s=r.length>3?r.slice(0,-3).replace(/\B(?=(\d{2})+(?!\d))/g,',')+','+r.slice(-3):r;return(n?'-':'')+'Rs. '+s+'.'+String(a%100).padStart(2,'0')};
const pdfSafe=s=>String(s??'').replace(/₹/g,'Rs. ').replace(/[\u2013\u2014]/g,'-').replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/\u2192/g,'->').replace(/[^\x20-\x7e]/g,' ');
const pdfEsc=s=>pdfSafe(s).replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
const pdfW=(s,sz,bold)=>{let w=0;for(const ch of pdfSafe(s)){if('il.,:;|!\' '.includes(ch))w+=0.28;else if('fjtI-()[]/'.includes(ch))w+=0.34;else if('mwMW@%&QGOD'.includes(ch))w+=0.76;else if(ch>='A'&&ch<='Z')w+=0.66;else if(ch>='0'&&ch<='9')w+=0.56;else w+=0.52}return w*sz*(bold?1.05:1)};
function pdfWrap(str,maxW,sz,bold){
  const s=pdfSafe(str).trim();if(!s)return[''];
  if(pdfW(s,sz,bold)<=maxW)return[s];
  const out=[];let cur='';
  for(const word of s.split(/\s+/)){
    const next=cur?cur+' '+word:word;
    if(pdfW(next,sz,bold)<=maxW){cur=next;continue}
    if(cur){out.push(cur);cur=''}
    if(pdfW(word,sz,bold)<=maxW){cur=word}else{
      let part='';
      for(const ch of word){if(pdfW(part+ch,sz,bold)>maxW&&part){out.push(part);part=ch}else part+=ch}
      cur=part;
    }
  }
  if(cur)out.push(cur);
  return out.length?out:[''];
}
function buildTablePdf(title,biz,head,rows,nc){
  const land=head.length>5,W=land?842:595,H=land?595:842,ML=36,MR=36,MB=38,PW=W-ML-MR;
  const weights=head.map((h,j)=>{
    let mx=Math.max(pdfW(h,8.5,true)+14,42);
    for(let r=0;r<Math.min(rows.length,40);r++)mx=Math.max(mx,Math.min(pdfW(rows[r][j]??'',8,false)+14,190));
    return mx;
  });
  const totW=weights.reduce((a,b)=>a+b,0)||1;
  const colW=weights.map(w=>w/totW*PW);
  const colX=[];let cx=ML;colW.forEach(w=>{colX.push(cx);cx+=w});
  const hLines=head.map((h,j)=>pdfWrap(h,colW[j]-10,8.5,true));
  const hMax=Math.max(1,...hLines.map(l=>l.length));
  const headH=hMax*11+10;
  const pages=[];let ops=[],y=0;
  const stamp=new Date().toLocaleString('en-IN');
  const startPage=()=>{
    ops=[];
    ops.push('0.07 0.08 0.11 rg');
    ops.push(`BT /F2 12 Tf ${ML} ${H-32} Td (${pdfEsc('ABLE Heat Engineering')}) Tj ET`);
    const meta=biz+'  |  '+stamp;
    ops.push('0.38 0.42 0.48 rg');
    ops.push(`BT /F1 8.5 Tf ${(W-MR-pdfW(meta,8.5,false)).toFixed(2)} ${H-32} Td (${pdfEsc(meta)}) Tj ET`);
    ops.push('0.92 0.36 0.06 RG 1.4 w');
    ops.push(`${ML} ${H-39} m ${W-MR} ${H-39} l S`);
    ops.push('0.07 0.08 0.11 rg');
    ops.push(`BT /F2 13.5 Tf ${ML} ${H-57} Td (${pdfEsc(title)}) Tj ET`);
    y=H-72;
    ops.push('0.09 0.11 0.15 rg');
    ops.push(`${ML} ${(y-headH).toFixed(2)} ${PW.toFixed(2)} ${headH.toFixed(2)} re f`);
    ops.push('1 1 1 rg');
    head.forEach((_,j)=>{
      hLines[j].forEach((ln,li)=>{
        const lx=nc.includes(j)?colX[j]+colW[j]-5-pdfW(ln,8.5,true):colX[j]+5;
        ops.push(`BT /F2 8.5 Tf ${lx.toFixed(2)} ${(y-13-li*11).toFixed(2)} Td (${pdfEsc(ln)}) Tj ET`);
      });
    });
    y-=headH;
    pages.push(ops);
  };
  startPage();
  const bodyRows=rows.length?rows:[[...head.map((_,j)=>j===0?'Nothing here yet.':'')]];
  bodyRows.forEach((row,ri)=>{
    const cellLines=head.map((_,j)=>pdfWrap(row[j]??'',colW[j]-10,8,false));
    const maxL=Math.max(1,...cellLines.map(l=>l.length));
    const rowH=maxL*11+8;
    if(y-rowH<MB+16)startPage();
    if(ri%2===1){
      ops.push('0.965 0.968 0.975 rg');
      ops.push(`${ML} ${(y-rowH).toFixed(2)} ${PW.toFixed(2)} ${rowH.toFixed(2)} re f`);
    }
    ops.push('0.86 0.88 0.91 RG 0.5 w');
    ops.push(`${ML} ${(y-rowH).toFixed(2)} m ${W-MR} ${(y-rowH).toFixed(2)} l S`);
    ops.push('0.10 0.12 0.16 rg');
    cellLines.forEach((lines,j)=>{
      lines.forEach((ln,li)=>{
        if(!ln)return;
        const lx=nc.includes(j)?colX[j]+colW[j]-5-pdfW(ln,8,false):colX[j]+5;
        ops.push(`BT /F1 8 Tf ${lx.toFixed(2)} ${(y-12-li*11).toFixed(2)} Td (${pdfEsc(ln)}) Tj ET`);
      });
    });
    y-=rowH;
  });
  pages.forEach((pOps,pi)=>{
    const pgTxt=`Page ${pi+1} of ${pages.length}`;
    pOps.push('0.45 0.49 0.55 rg');
    pOps.push(`BT /F1 8 Tf ${ML} 20 Td (${pdfEsc('ABLE Heat Engineering - Financial Report')}) Tj ET`);
    pOps.push(`BT /F1 8 Tf ${(W-MR-pdfW(pgTxt,8,false)).toFixed(2)} 20 Td (${pdfEsc(pgTxt)}) Tj ET`);
  });
  const objs=[];
  objs[1]='<< /Type /Catalog /Pages 2 0 R >>';
  objs[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  objs[4]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';
  const pageIds=[];
  pages.forEach(pOps=>{
    const stream=pOps.join('\n');
    const cId=objs.length;objs[cId]=`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    const pId=objs.length;objs[pId]=`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cId} 0 R >>`;
    pageIds.push(pId);
  });
  objs[2]=`<< /Type /Pages /Kids [${pageIds.map(id=>id+' 0 R').join(' ')}] /Count ${pageIds.length} >>`;
  let out='%PDF-1.4\n';const off=[0];
  for(let id=1;id<objs.length;id++){off[id]=out.length;out+=`${id} 0 obj\n${objs[id]}\nendobj\n`}
  const xrefOff=out.length;
  out+=`xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for(let id=1;id<objs.length;id++)out+=String(off[id]).padStart(10,'0')+' 00000 n \n';
  out+=`trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xrefOff}\n%%EOF`;
  const bytes=new Uint8Array(out.length);
  for(let k=0;k<out.length;k++)bytes[k]=out.charCodeAt(k)&255;
  return bytes;
}
function savePdf(i){
  const t=EX[i];if(!t)return;
  const title=t.name.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
  const biz=(B.signedIn()&&B.me().biz)||'Workspace';
  const bytes=buildTablePdf(title,biz,t.head,t.pdfRows,t.nc);
  dlBin(t.name+'.pdf',bytes,'application/pdf');
  notify('Saved '+t.name+'.pdf',1);
}
const opts=(l,s)=>l.map(([k,t])=>`<option value="${esc(k)}"${k==s?' selected':''}>${esc(t)}</option>`).join('');
const accOpts=(s,f)=>opts(B.d().acc.filter(a=>a.on&&(!f||f(a))).map(a=>[a.code,a.code+' '+a.name]),s);

function render(){
  EX=[];
  const landing=$('#landing-host'),landingContent=$('#landing-content'),shell=$('#shell');
  if(!B.signedIn()){
    shell.hidden=true;
    landing.hidden=false;
    lastShellView='';
    landingContent.innerHTML=`
      <section class="workspace-access-gate">
        <div class="workspace-access-card">
          <p class="gate-eyebrow">WORKSPACE ACCESS</p>
          <h1>Authentication setup required</h1>
          <p>Connect Supabase Auth and map the signed-in user to a workspace membership before opening accounting modules.</p>
          <a class="gate-link" href="/auth.html#signin">Return to sign in <span aria-hidden="true">↗</span></a>
        </div>
      </section>`;
    renderModal();
    renderToast();
    return;
  }
  try{
    const rawToast=sessionStorage.getItem('able_auth_toast');
    if(rawToast){
      sessionStorage.removeItem('able_auth_toast');
      const parsed=JSON.parse(rawToast);
      if(parsed&&parsed.t){
        const dur=Math.max(1000,Number(parsed.durationMs)||TOAST_DURATION_MS);
        ui.msg={id:++toastSeq,t:parsed.t,ok:parsed.ok?1:0,durationMs:dur,expiresAt:Date.now()+dur};
        scheduleToastDismiss(ui.msg);
      }
    }
  }catch{}
  ui.heroAnimated=false;
  lpLastRenderedPage='';
  landing.hidden=true;
  shell.hidden=false;
  const r=B.role();
  if(!dueCheckedForSession){dueCheckedForSession=true;Promise.resolve(B.runDue()).catch(()=>{});}
  const allowed=allowedPagesForRole();
  if(!allowed.has(ui.page))ui.page=ROLE_HOME[r]||'dash';
  ensureActiveGroupOpen();
  const views={
    dash:pgDash,bkdash:pgBookkeeperDash,cadash:pgCaDash,vdash:pgViewerDash,
    coa:pgCoa,vou:pgVou,exp:pgExp,drafts:pgDrafts,hist:pgHist,
    led:pgLed,daybook:()=>pgLed(true),
    rep:pgRep,tb:()=>pgRep('tb'),pl:()=>pgRep('pl'),bs:()=>pgRep('bs'),cf:()=>pgRep('cf'),
    bank:pgBank,par:pgPar,ar:()=>pgAgeOnly('R'),ap:()=>pgAgeOnly('P'),
    tds:pgTds,gst:pgGst,taxrep:pgTaxRep,io:pgIo,
    usr:pgUsr,set:pgSet,bill:pgBill,lock:pgLock,audit:pgAudit
  };
  const pg=(views[ui.page]||views[ROLE_HOME[r]])();
  renderSidebar();

  const isDark=(document.documentElement.getAttribute('data-theme')||'dark')==='dark';
  $('#mobile-nav-host').innerHTML=`
    <button type="button" class="o s" onclick="toggleNav(true)">Menu</button>
    <span class="brand-wordmark" style="font-size:15px">ABLE Heat Engineering</span>
    <button type="button" class="o s" onclick="toggleTheme()">${isDark?'Light':'Dark'}</button>
  `;

  lastShellView=ui.page+':'+(ui.arg||'');

  const footerMeta='ABLE Heat Engineering · INR only · FY '+(B.d().set.state?'April–March':'');
  $('#main').innerHTML=`
    <div class="view-enter">
      ${pg}
      <footer class="workspace-footer">
        <span>${footerMeta}</span>
        <span>Synced with Supabase PostgreSQL · Row-level security enabled</span>
      </footer>
    </div>
  `;

  if(ui.page=='vou')vt();
  renderModal();
  renderToast();
}

function renderSidebar(){
  const me=B.me(),navGroups=navGroupsForRole(),isDark=(document.documentElement.getAttribute('data-theme')||'dark')==='dark';
  const sb=$('#sidebar-host');
  sb.classList.toggle('open',!!ui.navOpen);
  $('#sidebar-scrim').classList.toggle('open',!!ui.navOpen);
  sb.innerHTML=`
    <div class="sidebar-top">
      <div class="sidebar-brand">
        <div class="sidebar-brand-title">ABLE Heat Engineering</div>
        <div class="sidebar-brand-biz">${esc(me.biz)}</div>
      </div>
      <nav class="sidebar-nav" aria-label="Primary">
        ${navGroups.map(g=>{
          const hasActive=g.items.some(([k])=>k===ui.page);
          const isOpen=!!ui.openGroups[g.label];
          return`
            <div class="sidebar-group">
              <button type="button" class="sidebar-group-btn ${isOpen?'open':''} ${hasActive?'has-active':''}" aria-expanded="${isOpen?'true':'false'}" data-group="${esc(g.label)}" onclick="toggleNavGroup(this.dataset.group)">
                <span class="sidebar-group-head">
                  <svg class="sidebar-group-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${g.ico}</svg>
                  <span>${esc(g.label)}</span>
                </span>
                <svg class="sidebar-group-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
              </button>
              ${isOpen?`<div class="sidebar-group-items">${g.items.map(([k,t])=>`<button type="button" class="nav-link ${ui.page==k?'on':''}" onclick="go('${k}')">${esc(t)}</button>`).join('')}</div>`:''}
            </div>
          `;
        }).join('')}
      </nav>
    </div>
    <div class="sidebar-footer">
      <div class="sidebar-user">
        <strong>${esc(me.name)}</strong>
        <div class="sidebar-user-meta">${esc(ROLE_LABELS[me.role]||me.role)}</div>
      </div>
      <div class="sidebar-actions">
        <button type="button" class="o s" onclick="toggleTheme()">${isDark?'Light mode':'Dark mode'}</button>
        <button type="button" class="o s" onclick="lpShowLoader('Signing out...');setTimeout(()=>{dismissToast();B.logout();window.location.assign('/auth.html#signin');},140)">Sign out</button>
      </div>
    </div>
  `;
}

function pgDash(){
  const r=B.role(),isOwner=r==='OWNER',R_=prange(),s=B.summary(R_[0],R_[1]),d=B.d(),cfg=d.set.alerts||{cashMin:0,overdueDays:30,weeklySummary:false};
  const card=(t,x,c,sub)=>`<div class="card click" onclick="go('led','${c}')"><div class="t">${t}</div><div class="big">${typeof x=='number'?inr(x):x}</div>${sub?`<div class="m" style="font-size:12px;margin-top:6px">${sub}</div>`:''}</div>`;
  const debtors=B.ageing('R').filter(x=>x.tot>0).sort((a,b)=>b.tot-a.tot).slice(0,5);
  const creditors=B.ageing('P').filter(x=>x.tot>0).sort((a,b)=>b.tot-a.tot).slice(0,5);
  return`
    <div class="top">
      <div>
        <h1>${isOwner?'Owner Dashboard':'Business Admin Dashboard'}</h1>
        <div class="m">${isOwner?'Financial health, margins, compliance posture, and team activity.':'Operational oversight, team management, configuration, and books.'} Click any metric card to inspect its ledger.</div>
      </div>
      ${psel()}
    </div>
    <div class="grid">
      ${card('Cash &amp; bank',s.cash,'1010',s.bankUnrec?`Unreconciled bank: ${inr(s.bankUnrec)}`:'')}
      ${card('Income',s.inc,'4000')}
      ${card('Expenses',s.exp,'')}
      ${card('Net profit',s.profit,'')}
      ${card('Receivables',s.rec,'1100')}
      ${card('Payables',s.pay,'2000')}
      ${card('GST net payable',s.gst,'2110')}
      <div class="card"><div class="t">Margins &amp; current ratio</div><div class="big">${pct(s.gm)} / ${pct(s.nm)}</div><div class="m" style="font-size:12px;margin-top:6px">Current ratio: ${s.currRatio!=null?s.currRatio.toFixed(2)+'x':'—'}</div></div>
    </div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
      <div class="card">
        <h3>Top debtors</h3>
        ${tbl('top_debtors',['Customer','Outstanding'],debtors.map(x=>[x.name,Pp(x.tot)]),[1])}
      </div>
      <div class="card">
        <h3>Top creditors</h3>
        ${tbl('top_creditors',['Vendor','Outstanding'],creditors.map(x=>[x.name,Pp(x.tot)]),[1])}
      </div>
    </div>
    ${isOwner?`
    <div class="card">
      <h3>Owner alert thresholds &amp; weekly digest</h3>
      <div class="f">
        <label>Low cash alert below (₹)<input id="al-cash" type="number" min="0" value="${esc(cfg.cashMin??0)}"></label>
        <label>Overdue reminder threshold (days)<input id="al-days" type="number" min="1" value="${esc(cfg.overdueDays??30)}"></label>
        <label>Weekly owner summary<select id="al-wk">${opts([['1','Enabled'],['0','Disabled']],cfg.weeklySummary?'1':'0')}</select></label>
        <button type="button" onclick="act(async()=>{await B.saveAlerts({cashMin:v('al-cash'),overdueDays:v('al-days'),weeklySummary:v('al-wk')==='1'});notify('Alert preferences saved',1)})">Save alerts</button>
      </div>
    </div>`:''}
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">Recent activity</h3>
        ${B.can('write')&&d.entries.length?`<button type="button" class="o s" onclick="askConfirm('Clear all posted entries, drafts, parties, and bank lines for this business?',async()=>{await B.clearRecords();notify('All transaction history cleared',1)})">Clear history</button>`:''}
      </div>
      ${tbl('recent_activity',B.can('write')?['No.','Date','Type','Narration','Amount','Actions']:['No.','Date','Type','Narration','Amount'],d.entries.slice(-8).reverse().map(e=>{const base=[e.no,fd(e.date),VT[e.type]||e.type,e.narr||e.party||'',Pp(e.total)];return B.can('write')?[...base,{html:`<button type="button" class="o s" data-id="${esc(e.id)}" data-no="${esc(e.no)}" onclick="const id=this.dataset.id;askConfirm('Remove '+this.dataset.no+' from transaction history?',async()=>{await B.deleteEntry(id);notify('Entry removed',1)})">Remove</button>`}]:base}),[4])}
    </div>
  `;
}

function pgBookkeeperDash(){
  const d=B.d(),ds=B.dailySummary(today()),recent=d.entries.filter(e=>!e.revOf).slice(-10).reverse();
  const kpi=(t,val,pg,sub)=>`<div class="card ${pg?'click':''}" ${pg?`onclick="go('${pg}')"`:''}><div class="t">${t}</div><div class="big">${val}</div>${sub?`<div class="m" style="font-size:12px;margin-top:6px">${sub}</div>`:''}</div>`;
  return`
    <div class="top">
      <div>
        <h1>Bookkeeper Daily Workspace</h1>
        <div class="m">Daily transaction entry, drafts, expenses, bank matching, and ledger lookup for ${fd(ds.day)}.</div>
      </div>
    </div>
    <div class="grid">
      ${kpi("Today's Entries",ds.todayCount,'hist',`Sales: ${inr(ds.sales)}`)}
      ${kpi('Draft / Pending Entries',ds.draftCount,'drafts','Ready to review or post')}
      ${kpi('Expenses Recorded',inr(ds.expenses),'exp',`Purchases today: ${inr(ds.purchases)}`)}
      ${kpi('Completed / Posted Entries',ds.postedCount,'hist',`Receipts: ${inr(ds.receipts)} · Payments: ${inr(ds.payments)}`)}
    </div>
    <div class="card">
      <h3>Quick actions</h3>
      <div class="row">
        <button type="button" onclick="go('vou',{type:'SALES'})">New Sales Invoice</button>
        <button type="button" onclick="go('vou',{type:'PURCHASE'})">New Purchase Bill</button>
        <button type="button" class="o" onclick="go('vou',{type:'RECEIPT'})">Record Receipt</button>
        <button type="button" class="o" onclick="go('vou',{type:'PAYMENT'})">Record Payment</button>
        <button type="button" class="o" onclick="go('exp')">Record Expense</button>
        <button type="button" class="o" onclick="go('vou',{type:'CONTRA'})">Contra Entry</button>
        <button type="button" class="o" onclick="go('vou',{type:'JOURNAL'})">Journal Entry</button>
        <button type="button" class="o" onclick="go('vou',{type:'CREDIT_NOTE'})">Credit Note</button>
        <button type="button" class="o" onclick="go('vou',{type:'DEBIT_NOTE'})">Debit Note</button>
        <button type="button" class="o" onclick="go('bank')">Bank Reconciliation</button>
        <button type="button" class="o" onclick="go('io')">Import Data</button>
        <button type="button" class="o" onclick="go('par')">Customers &amp; Vendors</button>
        <button type="button" class="o" onclick="go('drafts')">View Drafts (${ds.draftCount})</button>
      </div>
    </div>
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">Latest posted entries</h3>
        ${B.can('write')&&d.entries.length?`<button type="button" class="o s" onclick="askConfirm('Clear all posted entries, drafts, parties, and bank lines for this business?',async()=>{await B.clearRecords();notify('All transaction history cleared',1)})">Clear history</button>`:''}
      </div>
      ${tbl('bookkeeper_entries',B.can('write')?['No.','Date','Type','Party','Narration','Amount','Status','Actions']:['No.','Date','Type','Party','Narration','Amount','Status'],recent.map(e=>{const base=[e.no,fd(e.date),VT[e.type]||e.type,e.party||'',e.narr||'',Pp(e.total),e.revBy?'Reversed':'Posted'];return B.can('write')?[...base,{html:`<button type="button" class="o s" data-id="${esc(e.id)}" data-no="${esc(e.no)}" onclick="const id=this.dataset.id;askConfirm('Remove '+this.dataset.no+' from posted entries?',async()=>{await B.deleteEntry(id);notify('Entry removed',1)})">Remove</button>`}]:base}),[5])}
    </div>
  `;
}

function pgCaDash(){
  const R_=prange(),s=B.summary(R_[0],R_[1]),d=B.d();
  const unrec=(d.bank||[]).filter(x=>!x.m).length,drafts=(d.drafts||[]).length;
  const card=(t,x,pg,arg)=>`<div class="card click" onclick="go('${pg}','${arg||''}')"><div class="t">${t}</div><div class="big">${typeof x=='number'?inr(x):x}</div></div>`;
  return`
    <div class="top">
      <div>
        <h1>Accounting Review Workspace</h1>
        <div class="m">Accountant &amp; CA books review, financial statements, GST/TDS working papers, reconciliation, and period locks.</div>
      </div>
      ${psel()}
    </div>
    <div class="grid">
      ${card('Cash &amp; bank',s.cash,'led','1010')}
      ${card('Net profit',s.profit,'pl')}
      ${card('Receivables',s.rec,'par')}
      ${card('Payables',s.pay,'par')}
      ${card('GST net payable',s.gst,'gst')}
      ${card('Pending drafts',String(drafts),'drafts')}
      ${card('Unreconciled bank lines',String(unrec),'bank')}
      <div class="card click" onclick="go('lock')"><div class="t">Period lock</div><div class="big">${d.set.lock?fd(d.set.lock):'Unlocked'}</div></div>
    </div>
    <div class="card">
      <h3>Review &amp; compliance shortcuts</h3>
      <div class="row">
        <button type="button" onclick="go('tb')">Trial Balance</button>
        <button type="button" class="o" onclick="go('pl')">Profit &amp; Loss</button>
        <button type="button" class="o" onclick="go('bs')">Balance Sheet</button>
        <button type="button" class="o" onclick="go('cf')">Cash Flow &amp; Schedule III</button>
        <button type="button" class="o" onclick="go('gst')">GST &amp; GSTR-1/3B</button>
        <button type="button" class="o" onclick="go('tds')">TDS &amp; GSTR-2B</button>
        <button type="button" class="o" onclick="go('lock')">Period lock &amp; tax rules</button>
        <button type="button" class="o" onclick="go('coa')">Chart of accounts</button>
        <button type="button" class="o" onclick="go('io')">Exports &amp; imports</button>
      </div>
    </div>
  `;
}

function pgViewerDash(){
  const R_=prange(),s=B.summary(R_[0],R_[1]),card=(t,x,pg,arg)=>`<div class="card click" onclick="go('${pg}','${arg||''}')"><div class="t">${t}</div><div class="big">${typeof x=='number'?inr(x):x}</div></div>`;
  return`
    <div class="top">
      <div>
        <h1>Reports Dashboard</h1>
        <div class="m">Read-only financial summary and statements. Select any card or statement below to view or export.</div>
      </div>
      ${psel()}
    </div>
    <div class="grid">
      ${card('Cash &amp; bank',s.cash,'led','1010')}
      ${card('Income',s.inc,'pl')}
      ${card('Expenses',s.exp,'pl')}
      ${card('Net profit',s.profit,'pl')}
      ${card('Receivables',s.rec,'ar')}
      ${card('Payables',s.pay,'ap')}
      ${card('GST net payable',s.gst,'taxrep')}
      <div class="card"><div class="t">Gross / net margin</div><div class="big">${pct(s.gm)} / ${pct(s.nm)}</div></div>
    </div>
    <div class="card">
      <h3>Read-only statements &amp; reports</h3>
      <div class="row">
        <button type="button" onclick="go('pl')">Profit &amp; Loss</button>
        <button type="button" class="o" onclick="go('bs')">Balance Sheet</button>
        <button type="button" class="o" onclick="go('tb')">Trial Balance</button>
        <button type="button" class="o" onclick="go('cf')">Cash Flow</button>
        <button type="button" class="o" onclick="go('led','1010')">General Ledger</button>
        <button type="button" class="o" onclick="go('daybook')">Day Book</button>
        <button type="button" class="o" onclick="go('ar')">Receivables Ageing</button>
        <button type="button" class="o" onclick="go('ap')">Payables Ageing</button>
        <button type="button" class="o" onclick="go('taxrep')">Tax Report</button>
      </div>
    </div>
  `;
}

function pgCoa(){
  const d=B.d(),w=B.can('write'),bk=B.can('books');
  return`
    <div class="top">
      <div>
        <h1>Chart of accounts</h1>
        <div class="m">Add only the accounts your business uses. Unused accounts can be renamed, deactivated, or removed at any time.</div>
      </div>
    </div>
    ${w?`<div class="card"><h3>Add account</h3><div class="f"><label>Code<input id="nc" placeholder="Account code"></label><label>Name<input id="nn" placeholder="Account name"></label><label>Type<select id="nt">${opts(Object.entries(TY))}</select></label><button type="button" onclick="act(async()=>{await B.addAcct({code:v('nc'),name:v('nn'),type:v('nt')});notify('Account added',1)})">Add account</button></div></div>`:''}
    ${bk?`<div class="card"><h3>Private COA templates</h3><div class="f"><label>Save current accounts as template<input id="ptn" placeholder="Template name"></label><button type="button" class="o" onclick="act(async()=>{await B.savePrivateTpl(v('ptn'));notify('Private template saved',1)})">Save private template</button></div>${(d.privateTpls||[]).length?`<div class="m" style="margin-top:8px">Saved: ${d.privateTpls.map(t=>esc(t.name)).join(', ')}</div>`:''}</div>`:''}
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">Accounts</h3>
        ${w&&d.acc.length?`<button type="button" class="o s" onclick="askConfirm('Remove all unused accounts from Chart of accounts?',async()=>{const r=await B.clearAccts();notify(r.kept?'Removed '+r.removed+' unused accounts ('+r.kept+' with posted entries kept)':'All accounts cleared',1)})">Clear all</button>`:''}
      </div>
      ${tbl('chart_of_accounts',['Code','Name','Type','Status','Actions'],d.acc.map(a=>[a.code,a.name,TY[a.type],a.on?'Active':'Inactive',{html:w?`<button type="button" class="o s" data-code="${esc(a.code)}" data-name="${esc(a.name)}" onclick="const c=this.dataset.code;askPrompt('New name',this.dataset.name,async n=>{await B.renameAcct(c,n);render()})">Rename</button> <button type="button" class="o s" data-code="${esc(a.code)}" onclick="act(async()=>{await B.toggleAcct(this.dataset.code);render()})">${a.on?'Deactivate':'Activate'}</button> <button type="button" class="o s" data-code="${esc(a.code)}" data-name="${esc(a.name)}" onclick="const c=this.dataset.code;askConfirm('Remove account '+c+' '+this.dataset.name+'?',async()=>{await B.deleteAcct(c);notify('Account removed',1)})">Remove</button>`:''}]))}
    </div>
  `;
}

const sheetActionHtml=w=>{
  const s=B.set();
  if(!w||!s.sheetUrl)return'';
  return`<div class="row"><button type="button" class="o" ${ui.sheetSyncing?'disabled':''} onclick="act(()=>B.syncSheet(false))">${ui.sheetSyncing?'Syncing to Google Sheets...':'Sync to Google Sheets'}</button></div>`;
};
const sheetNoticeHtml=w=>{
  const s=B.set();
  if(!w||!s.sheetUrl)return'';
  if(s.sheetLastError)return`<div class="msg" style="margin-bottom:16px"><span>Google Sheets sync note: ${esc(s.sheetLastError)}</span><button type="button" class="o s" onclick="ui.showGsCode=true;go('io')">Open sync setup</button></div>`;
  return s.sheetLastSync?`<div class="m" style="font-size:12px;margin:-8px 0 14px">Google Sheets synced: <span class="mono">${new Date(s.sheetLastSync).toLocaleString('en-IN')}</span>${s.sheetAuto?' · Auto-sync on':''}</div>`:'';
};

function pgVou(){
  const d=B.d(),w=B.can('write'),st=d.set.state,rates=(d.set.gstRates||[0,5,18,40]).map(r=>[r,r+'%']),tdsMap=d.set.tdsCfg||{};
  const arg=ui.arg&&typeof ui.arg==='object'?ui.arg:{};
  const dr=arg.draftId?(d.drafts||[]).find(x=>x.id===arg.draftId):null;
  const vtVal=(dr&&dr.type)||arg.type||'SALES';
  return`
    <div class="top">
      <div>
        <h1>Vouchers &amp; journals</h1>
        <div class="m">Each voucher posts a balanced entry. GST splits by place of supply: CGST + SGST inside ${esc((STATES.find(s=>s[0]==st)||[])[1]||st)}, IGST outside.</div>
      </div>
      ${sheetActionHtml(w)}
    </div>
    ${sheetNoticeHtml(w)}
    ${w?`<div class="card"><h3>${dr?'Edit draft voucher':'Record voucher'}</h3><div class="f">
      <label>Voucher type<select id="vt" onchange="vt()">${opts(Object.entries(VT),vtVal)}</select></label>
      <label>Date<input id="vd" type="date" value="${esc((dr&&dr.date)||today())}"></label>
      <label class="g1 g2">Party name<input id="vp" value="${esc(dr?.party||'')}"></label>
      <label class="g1">Party GSTIN<input id="vg" value="${esc(dr?.gstin||'')}" placeholder="15-character GSTIN"></label>
      <label class="g1">Place of supply<select id="vs">${opts(STATES.map(s=>[s[0],s[0]+' '+s[1]]),(dr&&dr.pos)||st)}</select></label>
      <label>Amount (₹, taxable value)<input id="va" inputmode="decimal" value="${esc(dr?.amt||'')}" oninput="$('#vw').textContent=Number(this.value)>0?words(Math.round(this.value*100)):''"><small id="vw" class="m">${dr&&Number(dr.amt)>0?words(Math.round(Number(dr.amt)*100)):''}</small></label>
      <label class="g1">GST rate<select id="vr">${opts(rates,dr?.rate??18)}</select></label>
      <label class="g2">Bank / cash account<select id="vb">${accOpts((dr&&dr.acct)||'',a=>a.type=='A')}</select></label>
      <label class="g3">Debit account<select id="vdr">${accOpts((dr&&dr.dr)||'')}</select></label>
      <label class="g3">Credit account<select id="vcr">${accOpts((dr&&dr.cr)||'')}</select></label>
      <label class="g1">Invoice no.<input id="vin" value="${esc(dr?.inv||'')}"></label>
      <label class="g1">Due date<input id="vdue" type="date" value="${esc(dr?.due||'')}"></label>
      <label class="g1">TDS section (purchase)<select id="vtd">${opts([['','None'],...Object.entries(tdsMap).map(([k,x])=>[k,k+' '+x[0]+' '+x[1]+'%'])],dr?.tds||'')}</select></label>
      <label class="g1">HSN / SAC (optional)<input id="vhsn" value="${esc(dr?.hsn||'')}"></label>
      <label class="g1">e-Invoice IRN (optional)<input id="virn" value="${esc(dr?.irn||'')}"></label>
      <label class="g1">e-Way Bill (optional)<input id="veway" value="${esc(dr?.eway||'')}"></label>
      <label class="g3">Auto-reverse on<input id="vrv" type="date" value="${esc(dr?.rev||'')}"></label>
      <label>Attachment / ref note<input id="vatt" value="${esc(dr?.att||'')}" placeholder="Document reference"></label>
      <label>Narration<input id="vn" value="${esc(dr?.narr||'')}"></label>
    </div>
    <div class="row" style="margin-top:14px">
      <button type="button" data-draft="${esc(dr?.id||'')}" onclick="const did=this.dataset.draft;act(async()=>{await B.voucher({type:v('vt'),date:v('vd'),party:v('vp'),gstin:v('vg').toUpperCase(),pos:v('vs'),amt:v('va'),rate:+v('vr'),acct:v('vb'),dr:v('vdr'),cr:v('vcr'),narr:v('vn'),rev:v('vrv'),due:v('vdue'),inv:v('vin'),tds:v('vtd'),hsn:v('vhsn'),irn:v('virn'),eway:v('veway'),att:v('vatt')});if(did)await B.deleteDraft(did);ui.arg=null;notify('Voucher posted',1)})">Post voucher</button>
      <button type="button" class="o" data-draft="${esc(dr?.id||'')}" onclick="const did=this.dataset.draft;act(async()=>{const p={kind:'VOUCHER',type:v('vt'),date:v('vd'),party:v('vp'),gstin:v('vg').toUpperCase(),pos:v('vs'),amt:v('va'),rate:+v('vr'),acct:v('vb'),dr:v('vdr'),cr:v('vcr'),narr:v('vn'),rev:v('vrv'),due:v('vdue'),inv:v('vin'),tds:v('vtd'),hsn:v('vhsn'),irn:v('virn'),eway:v('veway'),att:v('vatt')};if(did)p.id=did;await B.saveDraft(p);ui.arg=null;notify('Saved to drafts',1)})">Save as draft</button>
    </div></div>`:'<div class="card m">Your role has read-only access.</div>'}
    ${recCard()}
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">Posted vouchers</h3>
        ${w&&(d.entries.length||(d.drafts||[]).length)?`<button type="button" class="o s" onclick="askConfirm('Clear all posted entries, drafts, parties, and bank lines for this business?',async()=>{await B.clearRecords();notify('All transaction history cleared',1)})">Clear history</button>`:''}
      </div>
      ${tbl('vouchers',['No.','Date','Type','Party','Narration','Amount','Status','Actions'],[...d.entries].reverse().map(e=>[e.no,fd(e.date),VT[e.type]||e.type,e.party||'',e.narr||'',Pp(e.total),e.revBy?'Reversed':e.revOf?'Reversal':'Posted',{html:w?`${!e.revBy&&!e.revOf?`<button type="button" class="o s" data-id="${esc(e.id)}" data-no="${esc(e.no)}" onclick="const id=this.dataset.id;askConfirm('Reverse '+this.dataset.no+'?',async()=>{await B.reverse(id);render()})">Reverse</button> `:''}<button type="button" class="o s" data-id="${esc(e.id)}" data-no="${esc(e.no)}" onclick="const id=this.dataset.id;askConfirm('Remove '+this.dataset.no+'?',async()=>{await B.deleteEntry(id);notify('Entry removed',1)})">Remove</button>`:''}]),[5])}
    </div>
  `;
}

function vt(){const t=v('vt'),on={g1:['SALES','PURCHASE','CREDIT_NOTE','DEBIT_NOTE'].includes(t),g2:t=='RECEIPT'||t=='PAYMENT',g3:t=='CONTRA'||t=='JOURNAL'};document.querySelectorAll('label.g1,label.g2,label.g3').forEach(e=>e.classList.toggle('hide',![...e.classList].some(c=>on[c])))}

function pgExp(){
  const d=B.d(),w=B.can('write'),st=d.set.state,rates=(d.set.gstRates||[0,5,18,40]).map(r=>[r,r+'%']);
  const arg=ui.arg&&typeof ui.arg==='object'?ui.arg:{};
  const dr=arg.draftId?(d.drafts||[]).find(x=>x.id===arg.draftId):null;
  const exEntries=d.entries.filter(e=>e.src==='expense').reverse();
  const payOpts=[['','Vendor Bill (Credit / Trade Payables)'],...d.acc.filter(a=>a.on&&a.type==='A').map(a=>[a.code,'Paid now via '+a.code+' '+a.name])];
  return`
    <div class="top">
      <div>
        <h1>Expenses &amp; vendor bills</h1>
        <div class="m">Record direct cash/bank expenses or vendor bills with input GST credit split by place of supply.</div>
      </div>
      ${sheetActionHtml(w)}
    </div>
    ${sheetNoticeHtml(w)}
    ${w?`<div class="card"><h3>${dr?'Edit expense draft':'Record expense or vendor bill'}</h3><div class="f">
      <label>Date<input id="ed" type="date" value="${esc(dr?.date||today())}"></label>
      <label>Expense category<select id="ec">${accOpts(dr?.cat||'',a=>a.type==='E')}</select></label>
      <label>Settlement mode<select id="epay">${opts(payOpts,dr?.payAcct||'')}</select></label>
      <label>Vendor name<input id="ep" value="${esc(dr?.party||'')}"></label>
      <label>Vendor GSTIN<input id="eg" value="${esc(dr?.gstin||'')}" placeholder="15-character GSTIN"></label>
      <label>Place of supply<select id="es">${opts(STATES.map(s=>[s[0],s[0]+' '+s[1]]),dr?.pos||st)}</select></label>
      <label>Bill / Invoice no.<input id="einv" value="${esc(dr?.inv||'')}"></label>
      <label>Due date (for bills)<input id="edue" type="date" value="${esc(dr?.due||'')}"></label>
      <label>Taxable amount (₹)<input id="ea" inputmode="decimal" value="${esc(dr?.amt||'')}" oninput="$('#ew').textContent=Number(this.value)>0?words(Math.round(this.value*100)):''"><small id="ew" class="m">${dr&&Number(dr.amt)>0?words(Math.round(Number(dr.amt)*100)):''}</small></label>
      <label>GST rate<select id="er">${opts(rates,dr?.rate??18)}</select></label>
      <label>Receipt / bill attachment ref<input id="eatt" value="${esc(dr?.att||'')}" placeholder="Document reference"></label>
      <label>Narration<input id="en" value="${esc(dr?.narr||'')}"></label>
    </div>
    <div class="row" style="margin-top:14px">
      <button type="button" data-draft="${esc(dr?.id||'')}" onclick="const did=this.dataset.draft;act(async()=>{await B.expense({date:v('ed'),cat:v('ec'),payAcct:v('epay'),party:v('ep'),gstin:v('eg').toUpperCase(),pos:v('es'),inv:v('einv'),due:v('edue'),amt:v('ea'),rate:+v('er'),att:v('eatt'),narr:v('en')});if(did)await B.deleteDraft(did);ui.arg=null;notify('Expense posted',1)})">Post expense</button>
      <button type="button" class="o" data-draft="${esc(dr?.id||'')}" onclick="const did=this.dataset.draft;act(async()=>{const p={kind:'EXPENSE',date:v('ed'),cat:v('ec'),payAcct:v('epay'),party:v('ep'),gstin:v('eg').toUpperCase(),pos:v('es'),inv:v('einv'),due:v('edue'),amt:v('ea'),rate:+v('er'),att:v('eatt'),narr:v('en')};if(did)p.id=did;await B.saveDraft(p);ui.arg=null;notify('Expense saved to drafts',1)})">Save as draft</button>
    </div></div>`:''}
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">Posted expenses &amp; bills</h3>
        ${w&&d.entries.length?`<button type="button" class="o s" onclick="askConfirm('Clear all posted entries, drafts, parties, and bank lines for this business?',async()=>{await B.clearRecords();notify('All transaction history cleared',1)})">Clear history</button>`:''}
      </div>
      ${tbl('expenses',['No.','Date','Vendor','Category','Narration','Amount','Status','Actions'],exEntries.map(e=>[e.no,fd(e.date),e.party||'Direct',acctName((e.meta&&e.meta.expCat)||''),e.narr||'',Pp(e.total),e.revBy?'Reversed':'Posted',{html:w?`${!e.revBy&&!e.revOf?`<button type="button" class="o s" data-id="${esc(e.id)}" data-no="${esc(e.no)}" onclick="const id=this.dataset.id;askConfirm('Reverse '+this.dataset.no+'?',async()=>{await B.reverse(id);render()})">Reverse</button> `:''}<button type="button" class="o s" data-id="${esc(e.id)}" data-no="${esc(e.no)}" onclick="const id=this.dataset.id;askConfirm('Remove '+this.dataset.no+'?',async()=>{await B.deleteEntry(id);notify('Entry removed',1)})">Remove</button>`:''}]),[5])}
    </div>
  `;
}

function pgDrafts(){
  const d=B.d(),w=B.can('write'),dr=d.drafts||[];
  return`
    <div class="top">
      <div>
        <h1>Drafts &amp; pending entries</h1>
        <div class="m">Unposted drafts do not affect balances or reports until posted.</div>
      </div>
    </div>
    <div class="card">${tbl('drafts',['Kind','Type','Date','Party','Amount (₹)','Updated by','Actions'],dr.map(x=>[x.kind||'VOUCHER',x.kind==='EXPENSE'?acctName(x.cat):(VT[x.type]||x.type||''),fd(x.date||''),x.party||'',x.amt||'0',x.by||'',{html:w?`<button type="button" class="o s" data-pg="${x.kind==='EXPENSE'?'exp':'vou'}" data-id="${esc(x.id)}" onclick="go(this.dataset.pg,{draftId:this.dataset.id})">Edit</button> <button type="button" class="s" data-id="${esc(x.id)}" onclick="const id=this.dataset.id;act(async()=>{await B.postDraft(id);notify('Draft posted to ledger',1)})">Post</button> <button type="button" class="o s" data-id="${esc(x.id)}" onclick="const id=this.dataset.id;askConfirm('Delete this draft?',async()=>{await B.deleteDraft(id);render()})">Delete</button>`:''}]))}</div>
  `;
}

function pgHist(){
  const d=B.d(),w=B.can('write'),q=(ui.histQ||'').toLowerCase(),tf=ui.histT||'';
  const rows=[...d.entries].reverse().filter(e=>(!tf||e.type===tf)&&(!q||`${e.no} ${e.party||''} ${e.narr||''} ${e.inv||''}`.toLowerCase().includes(q)));
  return`
    <div class="top">
      <div>
        <h1>Transaction history</h1>
        <div class="m">Chronological register of posted vouchers and reversals.</div>
      </div>
      ${sheetActionHtml(w)}
    </div>
    ${sheetNoticeHtml(w)}
    <div class="card">
      <div class="f">
        <label>Search (no., party, narration)<input value="${esc(ui.histQ||'')}" oninput="ui.histQ=this.value;render()"></label>
        <label>Voucher type<select onchange="ui.histT=this.value;render()"><option value="">All types</option>${opts(Object.entries(VT),tf)}</select></label>
      </div>
    </div>
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">History entries</h3>
        ${w&&d.entries.length?`<button type="button" class="o s" onclick="askConfirm('Clear all transaction history, drafts, parties, and bank lines for this business?',async()=>{await B.clearRecords();notify('Transaction history cleared',1)})">Clear history</button>`:''}
      </div>
      ${tbl('transaction_history',['No.','Date','Type','Party','Invoice','Narration','Amount','Status','Actions'],rows.map(e=>[e.no,fd(e.date),VT[e.type]||e.type,e.party||'',e.inv||'',e.narr||'',Pp(e.total),e.revBy?'Reversed':e.revOf?'Reversal':'Posted',{html:w?`${!e.revBy&&!e.revOf?`<button type="button" class="o s" data-id="${esc(e.id)}" data-no="${esc(e.no)}" onclick="const id=this.dataset.id;askConfirm('Reverse '+this.dataset.no+'?',async()=>{await B.reverse(id);render()})">Reverse</button> `:''}<button type="button" class="o s" data-id="${esc(e.id)}" data-no="${esc(e.no)}" onclick="const id=this.dataset.id;askConfirm('Remove '+this.dataset.no+' from history?',async()=>{await B.deleteEntry(id);notify('Entry removed',1)})">Remove</button>`:''}]),[6])}
    </div>
  `;
}

function pgLed(forceDaybook){
  const d=B.d(),w=B.can('write'),c=forceDaybook?'':(typeof ui.arg==='string'?ui.arg:''),a=c&&d.acc.find(x=>x.code==c);let rows=[],run=0;
  if(a)d.entries.forEach(e=>e.lines.filter(l=>l.c==c).forEach(l=>{run+='AE'.includes(a.type)?l.dr-l.cr:l.cr-l.dr;rows.push([fd(e.date),e.no,e.narr||e.party||'',Pp(l.dr),Pp(l.cr),Pp(run)])}));
  else d.entries.forEach(e=>e.lines.forEach(l=>rows.push([fd(e.date),e.no,(acctName(l.c))+(e.narr?' — '+e.narr:''),Pp(l.dr),Pp(l.cr)])));
  return`
    <div class="top">
      <div>
        <h1>${a?esc(a.name):'Day Book'}</h1>
        <div class="m">${a?'Account ledger with running balance':'All postings in date order'}</div>
      </div>
      <label style="min-width:260px">View<select onchange="this.value?go('led',this.value):go('daybook')"><option value="">Day Book (all accounts)</option>${accOpts(c)}</select></label>
    </div>
    <div class="card">
      ${w&&d.entries.length?`<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px"><h3 style="margin:0">${a?'Account entries':'Day Book entries'}</h3><button type="button" class="o s" onclick="askConfirm('Clear all transaction history, drafts, parties, and bank lines for this business?',async()=>{await B.clearRecords();notify('Transaction history cleared',1)})">Clear history</button></div>`:''}
      ${tbl(a?'ledger_'+c:'day_book',a?['Date','Entry','Details','Debit','Credit','Balance']:['Date','Entry','Details','Debit','Credit'],rows,a?[3,4,5]:[3,4])}
    </div>
  `;
}

const acctName=c=>(B.d().acc.find(a=>a.code==c)||{}).name||c;

function pgRep(fixedType){
  const role=B.role(),canS3=role!=='VIEWER';
  const cur=fixedType||ui.rep||'tb';
  const r=B.rep(ui.from,ui.to),acc=B.d().acc,m=r.m;let body='';
  if(cur=='tb'){let td=0,tc=0;const rows=acc.map(a=>{const x=m[a.code]||{dr:0,cr:0},n=x.dr-x.cr;if(!n&&!x.dr)return null;td+=Math.max(n,0);tc+=Math.max(-n,0);return[a.code,a.name,Pp(Math.max(n,0)),Pp(Math.max(-n,0))]}).filter(Boolean);rows.push(['','Total',Pp(td),Pp(tc)]);body=tbl('trial_balance',['Code','Account','Debit','Credit'],rows,[2,3])}
  if(cur=='pl'){const g=t=>acc.filter(a=>a.type==t).map(a=>[a.name,Pp(B.net(a,m))]).filter(x=>x[1].p);body=tbl('profit_and_loss',['Line','Amount'],[['Income',''],...g('I'),['Total income',Pp(r.inc)],['Expenses',''],...g('E'),['Total expenses',Pp(r.exp)],['Net profit',Pp(r.profit)]],[1])}
  if(cur=='bs'){const g=t=>acc.filter(a=>a.type==t).map(a=>[a.name,Pp(B.net(a,m))]).filter(x=>x[1].p);body=tbl('balance_sheet',['Line','Amount'],[['Assets',''],...g('A'),['Total assets',Pp(r.A)],['Liabilities',''],...g('L'),['Equity',''],...g('Q'),['Current period profit',Pp(r.profit)],['Total liabilities and equity',Pp(r.L+r.Q+r.profit)]],[1])+(r.A==r.L+r.Q+r.profit?'<p class="ok" style="margin-top:12px">Balance sheet balances.</p>':'<p class="err" style="margin-top:12px">Does not balance.</p>')}
  if(cur=='cf')body=cfRep(r,m,acc)+(fixedType==='cf'&&canS3?`<div style="margin-top:24px"><h3>Schedule III statements</h3>${s3Rep(r,m,acc)}</div>`:'');
  if(cur=='s3')body=s3Rep(r,m,acc);
  const titleMap={tb:'Trial Balance',pl:'Profit & Loss',bs:'Balance Sheet',cf:canS3&&fixedType==='cf'?'Cash Flow & Schedule III':'Cash Flow',s3:'Schedule III Statements'};
  return`
    <div class="top">
      <div>
        <h1>${fixedType?(titleMap[fixedType]||'Reports'):'Reports'}</h1>
        <div class="m">Live financial statements from posted entries.${canS3?' Schedule III lines are mapped by account type and code; confirm mapping with your CA.':''}</div>
      </div>
    </div>
    <div class="card">
      <div class="f">
        ${fixedType?'':`<label>Report<select onchange="ui.rep=this.value;render()">${opts([['tb','Trial Balance'],['pl','Profit and Loss'],['bs','Balance Sheet'],['cf','Cash Flow'],...(canS3?[['s3','Schedule III statements']]:[])],cur)}</select></label>`}
        <label>From<input type="date" value="${ui.from}" onchange="ui.from=this.value;render()"></label>
        <label>To<input type="date" value="${ui.to}" onchange="ui.to=this.value;render()"></label>
      </div>
    </div>
    <div class="card">${body}</div>
  `;
}

function pgAgeOnly(kind){
  const ag=k=>B.ageing(k).sort((a,b)=>b.tot-a.tot).map(x=>[x.name,...x.b.map(Pp),Pp(x.tot)]),H=['Party','Not due','1-30 days','31-60 days','61-90 days','Over 90','Outstanding'],nc=[1,2,3,4,5,6];
  const title=kind==='R'?'Receivables ageing':'Payables ageing';
  return`
    <div class="top"><div><h1>${title}</h1><div class="m">Read-only FIFO ageing summary across open customer or vendor invoices.</div></div></div>
    <div class="card">${tbl(kind==='R'?'receivables_ageing':'payables_ageing',H,ag(kind),nc)}</div>
  `;
}

function pgTaxRep(){
  const d=B.d(),s=B.summary(),inv=d.entries.filter(e=>e.type=='SALES'&&e.meta),te=d.entries.filter(e=>e.meta&&e.meta.sec),t=B.bal()['2120']||{dr:0,cr:0};
  return`
    <div class="top"><div><h1>Tax report</h1><div class="m">Read-only GST and TDS summary generated from posted vouchers.</div></div></div>
    <div class="grid">
      <div class="card"><div class="t">Output GST</div><div class="big">${inr(s.out)}</div></div>
      <div class="card"><div class="t">Input tax credit</div><div class="big">${inr(s.inp)}</div></div>
      <div class="card"><div class="t">Net GST payable</div><div class="big">${inr(s.gst)}</div></div>
      <div class="card"><div class="t">TDS payable</div><div class="big">${inr(t.cr-t.dr)}</div></div>
    </div>
    <div class="card"><h3>GSTR-1 sales invoices</h3>${tbl('gstr1_summary',['Invoice','Date','Party','GSTIN','Place of supply','Taxable','CGST','SGST','IGST'],inv.map(e=>[e.no,fd(e.date),e.party||'',e.gstin||'',e.pos,Pp(e.meta.tx),Pp(e.meta.c),Pp(e.meta.s),Pp(e.meta.i)]),[5,6,7,8])}</div>
    <div class="card"><h3>TDS deductions</h3>${tbl('tds_summary',['Quarter','Date','Party','Section','Taxable','TDS'],te.map(e=>['Q'+(((+e.date.slice(5,7)+8)%12/3|0)+1),fd(e.date),e.party||'',e.meta.sec,Pp(e.meta.tx),Pp(e.meta.tds)]),[4,5])}</div>
  `;
}

function pgGst(){
  const d=B.d(),s=B.summary(),inv=d.entries.filter(e=>e.type=='SALES'&&e.meta);
  return`
    <div class="top">
      <div>
        <h1>GST &amp; compliance</h1>
        <div class="m">Working papers from the ledger. Filing on the government portal is out of scope.</div>
      </div>
    </div>
    <div class="grid">
      <div class="card"><div class="t">Output tax</div><div class="big">${inr(s.out)}</div></div>
      <div class="card"><div class="t">Input tax credit</div><div class="big">${inr(s.inp)}</div></div>
      <div class="card"><div class="t">Net payable (GSTR-3B view)</div><div class="big">${inr(s.gst)}</div></div>
    </div>
    <div class="card">
      <h3>GSTR-1 working paper: sales invoices</h3>
      ${tbl('gstr1_working_paper',['Invoice','Date','Party','GSTIN','Place of supply','Taxable','CGST','SGST','IGST'],inv.map(e=>[e.no,fd(e.date),e.party||'',e.gstin||'',e.pos,Pp(e.meta.tx),Pp(e.meta.c),Pp(e.meta.s),Pp(e.meta.i)]),[5,6,7,8])}
    </div>
    <div class="card">
      <h3>Compliance calendar</h3>
      ${due().map(x=>`<div class="list-item"><span>${esc(x[0])}</span><span class="mono m">${fd(x[1])}</span></div>`).join('')}
      <div class="m" style="margin-top:10px">Also: GSTR-9/9C by 31 December; TDS returns quarterly. Professional tax and Labour Welfare Fund dates must be confirmed with a Tamil Nadu CA.</div>
    </div>
  `;
}

const GS_SCRIPT=`const SPREADSHEET_ID = 'PASTE_YOUR_GOOGLE_SHEET_ID_HERE';
const SECRET_KEY = ''; // Optional shared secret

function doGet(e) {
  return jsonOut({
    ok: true,
    service: 'ABLE Heat Engineering — Google Sheets Connector',
    message: 'Web App is running. POST endpoint is available.',
    sheets: [
      'Summary', 'Vouchers', 'Entries',
      'Accounts', 'GSTR-1', 'TDS', 'Parties'
    ]
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();

  if (!lock.tryLock(15000)) {
    return jsonOut({
      ok: false,
      error: 'Spreadsheet is busy. Try again.'
    });
  }

  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('POST request body is missing.');
    }

    const data = JSON.parse(e.postData.contents);

    if (SECRET_KEY && data.secret !== SECRET_KEY) {
      throw new Error('Invalid sync secret.');
    }

    if (!SPREADSHEET_ID ||
        SPREADSHEET_ID === 'PASTE_YOUR_GOOGLE_SHEET_ID_HERE') {
      throw new Error('Configure your Spreadsheet ID first.');
    }

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);

    writeSheet_(ss, 'Summary',
      ['Metric', 'Value'], data.summary || []);

    writeSheet_(ss, 'Vouchers', [
      'Voucher No', 'Date', 'Voucher Type', 'Party', 'GSTIN',
      'Place of Supply', 'Invoice No', 'Due Date', 'HSN / SAC',
      'IRN', 'e-Way Bill', 'Taxable (INR)', 'CGST (INR)',
      'SGST (INR)', 'IGST (INR)', 'TDS Section', 'TDS (INR)',
      'Total (INR)', 'Status', 'Narration',
      'Reference / Attachment'
    ], data.vouchers || []);

    writeSheet_(ss, 'Entries', [
      'Entry No', 'Date', 'Type', 'Party', 'GSTIN',
      'Place of Supply', 'Invoice No', 'Due Date',
      'Account Code', 'Account Name', 'Debit (INR)',
      'Credit (INR)', 'Narration', 'Status'
    ], data.entries || []);

    writeSheet_(ss, 'Accounts',
      ['Code', 'Name', 'Type', 'System', 'Status'],
      data.accounts || []);

    writeSheet_(ss, 'GSTR-1', [
      'Invoice', 'Date', 'Party', 'GSTIN',
      'Place of Supply', 'Taxable (INR)',
      'CGST (INR)', 'SGST (INR)', 'IGST (INR)'
    ], data.gstr1 || []);

    writeSheet_(ss, 'TDS', [
      'Quarter', 'Date', 'Party', 'Section',
      'Taxable (INR)', 'TDS (INR)'
    ], data.tds || []);

    writeSheet_(ss, 'Parties',
      ['Name', 'GSTIN', 'Type'],
      data.parties || []);

    SpreadsheetApp.flush();

    return jsonOut({
      ok: true,
      message: 'Accounting data synchronized successfully.',
      vouchers: (data.vouchers || []).length,
      entries: (data.entries || []).length,
      accounts: (data.accounts || []).length,
      syncedAt: new Date().toISOString()
    });

  } catch (err) {
    return jsonOut({
      ok: false,
      error: String(err.message || err)
    });

  } finally {
    lock.releaseLock();
  }
}

function writeSheet_(ss, name, headers, rows) {
  let sh = ss.getSheetByName(name);

  if (!sh) {
    sh = ss.insertSheet(name);
  }

  if (!Array.isArray(rows)) {
    throw new Error(name + ': Data must be an array.');
  }

  const all = [headers];

  rows.forEach((row, index) => {
    if (!Array.isArray(row) || row.length !== headers.length) {
      throw new Error(
        name + ': Invalid row structure at row ' + (index + 1)
      );
    }
    all.push(row);
  });

  sh.clearContents();

  sh.getRange(1, 1, all.length, headers.length)
    .setValues(all);

  sh.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold');

  sh.setFrozenRows(1);
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}`;

function copyGsScript(){
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(GS_SCRIPT).then(()=>notify('Apps Script code copied. In Google Sheets open Extensions → Apps Script, paste, and deploy a new Web app version.',1)).catch(()=>{ui.showGsCode=true;render()});
  }else{ui.showGsCode=true;render()}
}

function pgIo(){
  const p=ui.imp,s=B.set(),w=B.can('write'),cnt=s.sheetLastCounts;
  return`
    <div class="top">
      <div>
        <h1>Import &amp; cloud sync</h1>
        <div class="m">CSV with columns ref,date,account,debit,credit,narration. Accepts CSV, Excel (.xlsx/.xls) and Tally XML exports (ledger entries and opening balances; ledgers must already exist in your chart). Rows sharing a ref form one entry and must balance; accounts match by code, then name; the same file never posts twice.</div>
      </div>
    </div>
    <div class="card">
      <h3>Import entries</h3>
      <div class="row">
        <input type="file" accept=".csv,.xlsx,.xls,.xml" id="fl" onchange="readF(this)" style="max-width:320px">
        <button type="button" class="o" onclick="dl('import_template.csv',csv(['ref','date','account','debit','credit','narration'],[['OB-1','01-04-2026','1010','100000','','Opening balance'],['OB-1','01-04-2026','3000','','100000','Opening balance']]))">Download template</button>
        <button type="button" class="o" onclick="act(async()=>{await B.importUndo();ui.imp=null;render()})">Undo last import</button>
      </div>
      ${p?`${p.dupe?'<p class="err">This file was already imported.</p>':''}${tbl('import_preview',['Ref','Date','Lines','Result'],p.groups.map(g=>[g.ref,fd(g.date||''),g.lines.length,g.errs.join('; ')||'Ready']))}<div class="row"><button type="button" onclick="act(async()=>{const n=await B.importConfirm(ui.txt);ui.imp=null;notify(n+' entries posted',1)})">Confirm import</button></div>`:''}
    </div>
    <div class="card">
      <h3>Google Sheets live sync (Apps Script)</h3>
      <div class="f" style="margin-bottom:14px">
        <label>Apps Script Web App URL<input id="gs-url" value="${esc(s.sheetUrl||'')}" placeholder="https://script.google.com/macros/s/.../exec"></label>
        <label>Auto-sync on new post<select id="gs-auto">${opts([['0','Off (manual sync only)'],['1','On (push after each post)']],s.sheetAuto?'1':'0')}</select></label>
      </div>
      <div class="row">
        <button type="button" class="o" ${w?'':'disabled'} onclick="act(async()=>{await B.saveSheet({url:v('gs-url'),auto:v('gs-auto')==='1'});notify('Google Sheet connection saved',1)})">Save connection</button>
        <button type="button" class="o" ${w&&!ui.sheetTesting?'':'disabled'} onclick="act(()=>B.testSheet(v('gs-url')))">${ui.sheetTesting?'Testing...':'Test connection'}</button>
        <button type="button" ${w&&!ui.sheetSyncing?'':'disabled'} onclick="act(async()=>{await B.saveSheet({url:v('gs-url'),auto:v('gs-auto')==='1'});await B.syncSheet(false)})">${ui.sheetSyncing?'Syncing...':'Sync to Google Sheet now'}</button>
        <button type="button" class="o" onclick="copyGsScript()">Copy Apps Script code</button>
        <button type="button" class="o" onclick="ui.showGsCode=!ui.showGsCode;render()">${ui.showGsCode?'Hide code':'View code'}</button>
      </div>
      ${s.sheetLastSync?`<div class="m" style="font-size:12px;margin-top:10px">Last synced: <span class="mono">${new Date(s.sheetLastSync).toLocaleString('en-IN')}</span>${cnt?` · ${cnt.vouchers} vouchers, ${cnt.entries} entry lines, ${cnt.accounts} accounts`:''}</div>`:''}
      ${s.sheetLastError?`<div class="err" style="font-size:12px;margin-top:8px">${esc(s.sheetLastError)}</div>`:''}
      ${ui.showGsCode?`<div class="m" style="font-size:12px;margin-top:14px;padding:12px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm)"><strong>How to update your Apps Script deployment (important):</strong><br>1. Open Apps Script, replace everything in <code>Code.gs</code> with the script below, replace <code>PASTE_YOUR_GOOGLE_SHEET_ID_HERE</code> with your Google Sheet ID (from <code>spreadsheets/d/<strong>&lt;SHEET_ID&gt;</strong>/edit</code>), and press <strong>Save</strong>.<br>2. Saving alone does not update the live <code>/exec</code> URL — click <strong>Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy</strong>.<br>3. If you clicked <strong>Deploy → New deployment</strong> instead, paste that new Web App URL above and click <strong>Save connection</strong>, then <strong>Test connection</strong>.</div><pre class="mono" style="margin-top:10px;padding:14px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);overflow:auto;font-size:12px;line-height:1.5">${esc(GS_SCRIPT)}</pre>`:''}
    </div>
  `;
}

const MAX_IMPORT_BYTES=10*1024*1024;
function readF(i){const f=i.files[0];if(!f)return;if(f.size>MAX_IMPORT_BYTES){notify('File exceeds the 10 MB limit. Split the file and try again.');return}const n=f.name.toLowerCase();(/\.xlsx?$/.test(n)&&window.XLSX?f.arrayBuffer().then(b=>{const w=XLSX.read(b,{cellDates:true});return XLSX.utils.sheet_to_csv(w.Sheets[w.SheetNames[0]],{dateNF:'yyyy-mm-dd'})}):f.text().then(t=>/^\s*</.test(t)?tally(t):t)).then(t=>{ui.txt=t;act(()=>{ui.imp=B.preview(t);render()})})}
function exAll(){const rows=[];B.d().entries.forEach(e=>e.lines.forEach(l=>rows.push([e.no,e.date,e.type,e.party||'',e.narr||'',l.c,acctName(l.c),l.dr/100,l.cr/100])));const safeRows=rows.map(r=>r.map(csvSafe)),safeAcc=B.d().acc.map(a=>[a.code,a.name,TY[a.type]].map(csvSafe));if(window.XLSX){try{const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([['Entry','Date','Type','Party','Narration','Code','Account','Debit','Credit'],...safeRows]),'Entries');XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([['Code','Name','Type'],...safeAcc]),'Accounts');const out=XLSX.write(w,{bookType:'xlsx',type:'array'});dlBin('books_export.xlsx',new Uint8Array(out),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');notify('Exported books_export.xlsx',1);return}catch{}}dl('books_export.csv',csv(['Entry','Date','Type','Party','Narration','Code','Account','Debit','Credit'],rows));notify('Exported books_export.csv',1)}
async function dlSiteZip(){notify('Source archive download is disabled for security.',0)}

function mfaCard(){
  return`<div class="card">
    <h3>Authenticator-app MFA</h3>
    ${B.mfaState()?'<span class="ok">MFA is on for your account.</span>':ui.sec?`<p>Add this key to an authenticator app (time-based, 6 digits): <strong class="mono">${ui.sec}</strong></p><div class="f"><label>Code<input id="mc" inputmode="numeric"></label><button type="button" onclick="act(async()=>{await B.mfaOn(v('mc'));ui.sec=null;render()})">Confirm and turn on</button></div>`:'<button type="button" onclick="act(()=>{ui.sec=B.mfaStart();render()})">Set up MFA</button>'}
  </div>`;
}

function pgUsr(){
  const u=B.users(),roles=['ADMIN','BOOKKEEPER','ACCOUNTANT','VIEWER'],myId=B.me().id;
  return`
    <div class="top"><div><h1>Users &amp; roles</h1><div class="m">Invite team members and scope each account strictly to its role permissions.</div></div></div>
    <div class="card">
      <h3>Add team member &amp; assign role</h3>
      <div class="f">
        <label>Name<input id="un"></label>
        <label>Email<input id="ue" type="email"></label>
        <label>Role<select id="ur">${opts(roles.map(x=>[x,ROLE_LABELS[x]]))}</select></label>
        <button type="button" onclick="act(async()=>{await B.invite({name:v('un'),email:v('ue'),role:v('ur')});notify('Team role assigned',1)})">Assign role</button>
      </div>
    </div>
    <div class="card">
      <h3>Team directory</h3>
      ${tbl('users',['Name','Email','Role','Actions'],u.map(x=>{
        const isSelf=x.id===myId;
        if(x.r==='OWNER')return[x.name,x.email,ROLE_LABELS[x.r]||x.r,{html:'<span class="m">Owner</span>'}];
        const delBtn=isSelf?'':` <button type="button" class="o s" data-uid="${esc(x.id)}" data-label="${esc(x.name||x.email)}" onclick="const id=this.dataset.uid,lb=this.dataset.label;askConfirm('Remove '+lb+' from the team directory?',async()=>{await B.deleteUser(id);notify('User removed from team directory',1)})">Delete</button>`;
        return[x.name,x.email,ROLE_LABELS[x.r]||x.r,{html:`<select id="rs-${esc(x.id)}" style="width:auto;min-width:150px">${opts(roles.map(rk=>[rk,ROLE_LABELS[rk]]),x.r)}</select> <button type="button" class="o s" data-uid="${esc(x.id)}" onclick="const id=this.dataset.uid;act(async()=>{await B.setUserRole(id,v('rs-'+id));notify('Role updated',1)})">Update</button>${delBtn}`}];
      }))}
    </div>
  `;
}

function pgSet(){
  const s=B.set(),a=B.can('users'),isOwner=B.role()==='OWNER';
  return`
    <div class="top"><div><h1>Business settings</h1><div class="m">Manage legal profile, GSTIN registrations, accounting basis, period locks, and MFA.</div></div></div>
    <div class="card">
      <h3>Business profile &amp; registrations</h3>
      <div class="f">
        <label>Business name<input id="sn" value="${esc(s.name)}"></label>
        <label>Home state<select id="ss">${opts(STATES.map(x=>[x[0],x[0]+' '+x[1]]),s.state)}</select></label>
        <label>Primary GSTIN<input id="sg" value="${esc(s.gstin)}"></label>
        <label>PAN<input id="sp" value="${esc(s.pan)}"></label>
        <label>TAN (TDS)<input id="stan" value="${esc(s.tan||'')}" placeholder="10-character TAN"></label>
        <label>Accounting basis<select id="sbasis">${opts([['Accrual','Accrual'],['Cash','Cash']],s.basis||'Accrual')}</select></label>
        <label>Additional GSTINs (comma-separated)<input id="sgstins" value="${esc((s.gstins||[]).join(', '))}" placeholder="Comma-separated GSTINs"></label>
        <button type="button" ${a?'':'disabled'} onclick="act(async()=>{await B.saveSettings({name:v('sn'),state:v('ss'),gstin:v('sg').toUpperCase(),pan:v('sp').toUpperCase(),tan:v('stan').toUpperCase(),basis:v('sbasis'),gstins:v('sgstins').split(',').map(x=>x.trim().toUpperCase()).filter(Boolean)});notify('Business settings saved',1)})">Save settings</button>
      </div>
    </div>
    <div class="card">
      <h3>Period lock</h3>
      <div class="f">
        <label>Lock all entries up to<input id="sl" type="date" value="${s.lock}"></label>
        <button type="button" ${B.can('lock')?'':'disabled'} onclick="act(async()=>{await B.lock(v('sl'));notify('Period lock saved',1)})">Save lock</button>
      </div>
    </div>
    ${mfaCard()}
    <div class="card">
      <h3>Related administration</h3>
      <div class="row">
        <button type="button" class="o" onclick="go('usr')">Users &amp; roles</button>
        <button type="button" class="o" onclick="go('audit')">Audit log</button>
        ${isOwner?'<button type="button" class="o" onclick="go(\'bill\')">Subscription &amp; billing</button>':''}
      </div>
    </div>
    ${B.can('write')?`<div class="card">
      <h3>Workspace data maintenance</h3>
      <p class="m" style="margin:0 0 12px">Remove all posted vouchers, expenses, drafts, parties, and bank lines to keep a clean ledger.</p>
      <div class="row">
        <button type="button" class="o" onclick="askConfirm('Delete all transactions, drafts, parties, and bank lines for this business? Your Chart of Accounts and users remain.',async()=>{await B.clearRecords();notify('All transaction history cleared',1)})">Clear all transactions &amp; history</button>
      </div>
    </div>`:''}
  `;
}

function pgLock(){
  const s=B.set(),tdsMap=s.tdsCfg||{},canLock=B.can('lock');
  return`
    <div class="top"><div><h1>Period lock &amp; tax rules</h1><div class="m">Lock closed accounting periods and configure active GST slabs and TDS thresholds.</div></div></div>
    <div class="card">
      <h3>Period lock</h3>
      <div class="f">
        <label>Lock all entries up to<input id="sl" type="date" value="${s.lock}"></label>
        <button type="button" onclick="act(async()=>{await B.lock(v('sl'));notify('Period lock updated',1)})">Save lock</button>
      </div>
    </div>
    <div class="card">
      <h3>GST slab rates</h3>
      <div class="f">
        <label>Allowed GST rates (%, comma-separated)<input id="grates" value="${esc((s.gstRates||[0,5,18,40]).join(', '))}"></label>
        <button type="button" onclick="act(async()=>{const rs=v('grates').split(',').map(x=>Number(x.trim())).filter(n=>!isNaN(n)&&n>=0&&n<=100);if(!rs.length)throw Error('Enter at least one GST rate');await B.saveTaxRules({gstRates:rs});notify('GST rates saved',1)})">Save GST rates</button>
      </div>
    </div>
    <div class="card">
      <h3>TDS section rates &amp; thresholds</h3>
      ${tbl('tds_rules',['Section','Description','Rate (%)','Single Limit (₹)','Annual Limit (₹)','Actions'],Object.entries(tdsMap).map(([k,x])=>[k,x[0],x[1],x[2]/100,x[3]/100,{html:canLock?`<button type="button" class="o s" data-sec="${esc(k)}" onclick="act(async()=>{const sec=this.dataset.sec;await B.saveTaxRules({tdsRemove:sec});notify('Removed TDS section '+sec,1)})">Remove</button>`:''}]),[2,3,4])}
      ${canLock?`<div class="f" style="margin-top:16px">
        <label>Section code<input id="tsec" placeholder="Section code"></label>
        <label>Description<input id="tdesc" placeholder="Nature of payment"></label>
        <label>Rate (%)<input id="trate" inputmode="decimal" placeholder="0"></label>
        <label>Single Limit (₹)<input id="tsing" inputmode="decimal" placeholder="0"></label>
        <label>Annual Limit (₹)<input id="tann" inputmode="decimal" placeholder="0"></label>
        <button type="button" onclick="act(async()=>{await B.saveTaxRules({tdsAdd:{sec:v('tsec'),desc:v('tdesc'),rate:v('trate'),single:v('tsing'),annual:v('tann')}});notify('TDS section saved',1)})">Add TDS section</button>
      </div>`:''}
    </div>
    ${mfaCard()}
  `;
}

function pgBill(){
  const b=B.set().billing||{plan:'',cycle:'Monthly',status:'Active',provider:''},plans=B.publicPlans();
  return`
    <div class="top"><div><h1>Subscription &amp; billing</h1><div class="m">Owner-only billing plan and renewal settings.</div></div></div>
    <div class="grid">
      <div class="card"><div class="t">Current plan</div><div class="big">${esc(b.plan||'Unassigned')}</div></div>
      <div class="card"><div class="t">Billing cycle</div><div class="big">${esc(b.cycle||'Monthly')}</div></div>
      <div class="card"><div class="t">Status</div><div class="big">${esc(b.status||'Active')}</div></div>
    </div>
    <div class="card">
      <h3>Manage plan</h3>
      <div class="f">
        ${plans.length?`<label>Plan<select id="bplan">${opts([['','Select plan'],...plans.map(p=>[p.name,`${p.name} (₹${p.priceInr}/mo)`])],b.plan)}</select></label>`:`<label>Plan name<input id="bplan" value="${esc(b.plan||'')}" placeholder="Enter plan name"></label>`}
        <label>Cycle<select id="bcyc">${opts([['Monthly','Monthly'],['Annual','Annual']],b.cycle||'Monthly')}</select></label>
        <label>Payment gateway<input id="bprov" value="${esc(b.provider||'')}" placeholder="Optional"></label>
        <button type="button" onclick="act(async()=>{await B.saveBilling({plan:v('bplan'),cycle:v('bcyc'),provider:v('bprov'),status:'Active'});notify('Subscription updated',1)})">Update plan</button>
      </div>
    </div>
  `;
}

function pgAudit(){
  const logs=[...B.auditLog()].reverse(),q=(ui.auditQ||'').toLowerCase();
  const rows=logs.filter(x=>!q||`${x.by} ${x.a} ${x.e}`.toLowerCase().includes(q));
  return`
    <div class="top"><div><h1>Audit log</h1><div class="m">History of accounting postings, role changes, period locks, and settings updates.</div></div></div>
    <div class="card"><div class="f"><label>Filter by user, action, or item<input value="${esc(ui.auditQ||'')}" oninput="ui.auditQ=this.value;render()"></label></div></div>
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">Activity &amp; audit history</h3>
        ${B.can('audit')&&logs.length?`<button type="button" class="o s" onclick="askConfirm('Clear all audit log entries for this business?',async()=>{await B.clearAudit();notify('Audit history cleared',1)})">Clear history</button>`:''}
      </div>
      ${tbl('audit_log',['When','Who','Action','Item','Before','After'],rows.slice(0,120).map(x=>[new Date(x.at).toLocaleString('en-IN'),x.by,x.a,x.e,JSON.stringify(x.before??''),JSON.stringify(x.after??'')]))}
    </div>
  `;
}


const W1='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '),W2='_ _ twenty thirty forty fifty sixty seventy eighty ninety'.split(' '),w99=n=>n<20?W1[n]:W2[n/10|0]+(n%10?' '+W1[n%10]:''),w999=n=>(n>99?W1[n/100|0]+' hundred'+(n%100?' ':''):'')+(n%100?w99(n%100):'');
function words(p){let r=Math.floor(p/100);const ps=p%100,o=[];for(const[d,t]of[[1e7,'crore'],[1e5,'lakh'],[1e3,'thousand']])if(r>=d){o.push(w999(Math.floor(r/d))+' '+t);r%=d}if(r||!o.length)o.push(r?w999(r):'zero');return'Rupees '+o.join(' ')+(ps?' and '+w99(ps)+' paise':'')+' only'}
function prange(){const n=new Date(),y=n.getFullYear(),m=n.getMonth(),z=x=>String(x).padStart(2,'0'),e=(a,b)=>new Date(a,b+1,0).getDate(),p=ui.dp||'fy';if(p=='m')return[y+'-'+z(m+1)+'-01',y+'-'+z(m+1)+'-'+e(y,m)];if(p=='q'){const q=m-m%3;return[y+'-'+z(q+1)+'-01',y+'-'+z(q+3)+'-'+e(y,q+2)]}if(p=='c')return[ui.cf||'',ui.ct||''];const s=m>=3?y:y-1;return[s+'-04-01',(s+1)+'-03-31']}
function psel(){return`<div class="f" style="min-width:260px"><label>Period<select onchange="ui.dp=this.value;render()">${opts([['m','This month'],['q','This quarter'],['fy','Financial year'],['c','Custom range']],ui.dp||'fy')}</select></label>${ui.dp=='c'?`<label>From<input type="date" value="${ui.cf||''}" onchange="ui.cf=this.value;render()"></label><label>To<input type="date" value="${ui.ct||''}" onchange="ui.ct=this.value;render()"></label>`:''}</div>`}
function cfRep(r,m,acc){const n=c=>B.net(acc.find(a=>a.code==c)||{code:c,type:'A'},m),oA=acc.filter(a=>a.type=='A'&&!['1000','1010','1500','1510'].includes(a.code)).reduce((s,a)=>s+B.net(a,m),0),oL=acc.filter(a=>a.type=='L'&&a.code!='2200').reduce((s,a)=>s+B.net(a,m),0),op=r.profit-n('1510')-oA+oL,inv=-n('1500'),fin=n('2200')+r.Q;return tbl('cash_flow',['Line','Amount'],[['Net profit',Pp(r.profit)],['Add back: depreciation and other non-cash',Pp(-n('1510'))],['Change in other current assets',Pp(-oA)],['Change in current liabilities',Pp(oL)],['Cash from operating activities',Pp(op)],['Purchase of fixed assets',Pp(inv)],['Cash from investing activities',Pp(inv)],['Loans and equity',Pp(fin)],['Cash from financing activities',Pp(fin)],['Net change in cash',Pp(op+inv+fin)],['Cash and bank at end',Pp(n('1000')+n('1010'))]],[1])}
const s3=a=>({A:{1000:'Cash and cash equivalents',1010:'Cash and cash equivalents',1100:'Trade receivables',1500:'Property, plant and equipment',1510:'Property, plant and equipment'}[a.code]||'Other current assets',L:{2200:'Long-term borrowings',2000:'Trade payables'}[a.code]||'Other current liabilities',Q:a.code=='3000'?'Share capital':'Other equity',I:a.code=='4100'?'Other income':'Revenue from operations',E:{5000:'Cost of materials and purchases',5100:'Employee benefit expense',5400:'Depreciation'}[a.code]||'Other expenses'}[a.type]);
function s3Rep(r,m,acc){const g=ty=>{const o={};acc.filter(a=>a.type==ty).forEach(a=>{const x=B.net(a,m);if(x)o[s3(a)]=(o[s3(a)]||0)+x});return Object.entries(o).map(([k,x])=>[k,Pp(x)])};return tbl('schedule_iii',['Schedule III line','Amount'],[['Balance sheet',''],['Equity and liabilities',''],...g('Q'),['Other equity: profit for the period',Pp(r.profit)],...g('L'),['Assets',''],...g('A'),['Statement of profit and loss',''],...g('I'),...g('E'),['Profit for the period',Pp(r.profit)]],[1])}
function recCard(){const d=B.d();return B.can('write')?`<div class="card"><h3>Recurring journals</h3><div class="f" style="margin-bottom:14px"><label>Name<input id="rn"></label><label>Repeats<select id="re">${opts([['M','Monthly'],['Q','Quarterly'],['Y','Yearly']])}</select></label><label>First date<input id="rd" type="date" value="${today()}"></label><label>Debit<select id="rdr">${accOpts('5200')}</select></label><label>Credit<select id="rcr">${accOpts('1010')}</select></label><label>Amount (₹)<input id="ra"></label><button type="button" onclick="act(async()=>{await B.addRec({name:v('rn'),every:v('re'),next:v('rd'),dr:v('rdr'),cr:v('rcr'),amt:v('ra')});render()})">Save schedule</button></div>${tbl('recurring',['Name','Repeats','Next date','Debit','Credit','Amount'],(d.rec||[]).map(r=>[r.name,r.every,fd(r.next),r.dr,r.cr,Pp(Math.round(Number(r.amt)*100))]),[5])}<div class="m" style="margin-top:10px">Due schedules post automatically when you open the app.</div></div>`:''}

function pgBank(){
  const d=B.d(),w=B.can('write'),ac=(typeof ui.arg==='string'&&ui.arg)||'1010',b=(d.bank||[]).filter(x=>x.ac==ac),un=b.filter(x=>!x.m).reduce((s,x)=>s+x.amt,0);
  return`
    <div class="top">
      <div>
        <h1>Bank reconciliation</h1>
        <div class="m">Import a CSV (date, description, amount or debit/credit) or OFX statement, match it to the ledger, and save rules for the rest.</div>
      </div>
      <label style="min-width:240px">Account<select onchange="go('bank',this.value)">${accOpts(ac,a=>a.type=='A')}</select></label>
    </div>
    <div class="card">
      ${w?`<div class="row">
        <input type="file" accept=".csv,.ofx,.qfx" data-ac="${esc(ac)}" onchange="readB(this,this.dataset.ac)" style="max-width:300px">
        <button type="button" class="o" data-ac="${esc(ac)}" onclick="const ac=this.dataset.ac;act(async()=>{notify((await B.bankMatch(ac))+' matched',1)})">Auto-match</button>
        <button type="button" class="o" data-ac="${esc(ac)}" onclick="const ac=this.dataset.ac;act(async()=>{notify((await B.bankPost(ac))+' entries posted from rules',1)})">Post unmatched using rules</button>
      </div>`:''}
      <div class="m">Unreconciled amount: <strong class="mono">${inr(un)}</strong></div>
    </div>
    ${w?`<div class="card">
      <h3>Saved rules</h3>
      <div class="f">
        <label>If description contains<input id="bk"></label>
        <label>Post to account<select id="bc">${accOpts('5900')}</select></label>
        <button type="button" onclick="act(async()=>{await B.bankRule({k:v('bk'),c:v('bc')});render()})">Save rule</button>
      </div>
      <div class="rule-list">${(d.rules||[]).map(r=>`<span class="rule-item">${esc(r.k)} → ${r.c}</span>`).join('')}</div>
    </div>`:''}
    <div class="card">${tbl('bank_statement',['Date','Description','Amount','Status'],b.map(x=>[fd(x.date),x.desc,Pp(x.amt),x.m?'Matched':'Unmatched']),[2])}</div>
  `;
}

function readB(i,ac){const f=i.files[0];if(!f)return;if(f.size>MAX_IMPORT_BYTES){notify('File exceeds the 10 MB limit.');return}f.text().then(t=>act(async()=>{notify((await B.bankImport(t,ac))+' new transactions imported',1)}))}

function pgPar(){
  const d=B.d(),w=B.can('write'),ag=k=>B.ageing(k).sort((a,b)=>b.tot-a.tot).map(x=>[x.name,...x.b.map(Pp),Pp(x.tot)]),H=['Party','Not due','1-30 days','31-60 days','61-90 days','Over 90','Outstanding'],s=typeof ui.arg==='string'?ui.arg:'',nc=[1,2,3,4,5,6];
  return`
    <div class="top">
      <div>
        <h1>Customers, vendors &amp; ageing</h1>
        <div class="m">Parties are added when you use their name on a voucher. Receipts and payments settle the oldest invoices first.</div>
      </div>
    </div>
    ${w?`<div class="card">
      <h3>Add party</h3>
      <div class="f">
        <label>Name<input id="pn"></label>
        <label>GSTIN<input id="pg"></label>
        <label>Type<select id="pk">${opts([['C','Customer'],['V','Vendor']])}</select></label>
        <button type="button" onclick="act(async()=>{await B.addParty({name:v('pn'),gstin:v('pg').toUpperCase(),kind:v('pk')});render()})">Add party</button>
      </div>
    </div>`:''}
    <div class="card"><h3>Receivables ageing</h3>${tbl('receivables_ageing',H,ag('R'),nc)}</div>
    <div class="card"><h3>Payables ageing</h3>${tbl('payables_ageing',H,ag('P'),nc)}</div>
    <div class="card">
      <h3>Party statement</h3>
      <label style="max-width:360px;margin-bottom:14px">Party<select onchange="go('par',this.value)"><option value="">Choose a party</option>${opts((d.par||[]).map(p=>[p.name,p.name+' ('+(p.kind=='C'?'customer':'vendor')+')']),s)}</select></label>
      ${s?tbl('statement',['Date','Entry','Type','Narration','Amount'],d.entries.filter(e=>e.party==s&&e.ka).map(e=>[fd(e.date),e.no,VT[e.type],e.narr||'',Pp(e.ka)]),[4]):''}
    </div>
  `;
}

function pgTds(){
  const d=B.d(),w=B.can('write'),te=d.entries.filter(e=>e.meta&&e.meta.sec),t=B.bal()['2120']||{dr:0,cr:0};
  return`
    <div class="top">
      <div>
        <h1>TDS &amp; GSTR-2B</h1>
        <div class="m">TDS sections, rates and thresholds sit in Period lock &amp; tax rules; confirm them with your CA. Purchase vouchers deduct TDS automatically once a threshold is crossed.</div>
      </div>
    </div>
    <div class="card">
      <h3>TDS working paper</h3>
      ${tbl('tds_working_paper',['Quarter','Date','Party','Section','Taxable','TDS'],te.map(e=>['Q'+(((+e.date.slice(5,7)+8)%12/3|0)+1),fd(e.date),e.party||'',e.meta.sec,Pp(e.meta.tx),Pp(e.meta.tds)]),[4,5])}
      <div class="m" style="margin-top:10px">TDS payable now: <strong class="mono">${inr(t.cr-t.dr)}</strong></div>
    </div>
    ${w?`<div class="card">
      <h3>Pay TDS (challan)</h3>
      <div class="f">
        <label>Amount (₹)<input id="tp"></label>
        <label>Challan no.<input id="tc"></label>
        <label>Date<input id="tdt" type="date" value="${today()}"></label>
        <label>Paid from<select id="tb">${accOpts('',a=>a.type==='A')}</select></label>
        <button type="button" onclick="act(async()=>{await B.tdsPay({amt:v('tp'),ch:v('tc'),date:v('tdt'),bank:v('tb')});render()})">Record challan</button>
      </div>
    </div>
    <div class="card">
      <h3>TDS deducted by a customer</h3>
      <div class="f">
        <label>Amount (₹)<input id="rp"></label>
        <label>Customer<input id="rpp"></label>
        <label>Date<input id="rdt" type="date" value="${today()}"></label>
        <button type="button" onclick="act(async()=>{await B.tdsPay({rec:1,amt:v('rp'),party:v('rpp'),date:v('rdt')});render()})">Record</button>
      </div>
    </div>`:''}
    <div class="card">
      <h3>GSTR-2B reconciliation</h3>
      ${w?`<div class="row">
        <input type="file" accept=".json" onchange="readG(this)" style="max-width:300px">
        <span class="m">Upload the JSON file from the GST portal. Purchase vouchers need the supplier GSTIN and invoice number to match.</span>
      </div>`:''}
      ${tbl('gstr2b_match',['GSTIN','Invoice','Status','Taxable','Tax'],B.g2bMatch(),[3,4])}
    </div>
  `;
}

function readG(i){const f=i.files[0];if(!f)return;if(f.size>MAX_IMPORT_BYTES){notify('File exceeds the 10 MB limit.');return}f.text().then(t=>act(async()=>{notify((await B.g2bImport(t))+' invoices imported',1)}))}

function tally(x){const dc=new DOMParser().parseFromString(x,'text/xml'),r=[],q=(e,t)=>(e.getElementsByTagName(t)[0]||{}).textContent||'',dt=s=>s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6,8);
[...dc.getElementsByTagName('VOUCHER')].forEach((v,i)=>{const d=dt(q(v,'DATE')),ref=(q(v,'VOUCHERNUMBER')||'V')+'-'+i;[...v.getElementsByTagName('ALLLEDGERENTRIES.LIST'),...v.getElementsByTagName('LEDGERENTRIES.LIST')].forEach(e=>{const a=parseFloat(q(e,'AMOUNT'));if(a)r.push([ref,d,q(e,'LEDGERNAME'),a<0?-a:'',a>0?a:'',q(v,'NARRATION')])})});
const y=+today().slice(0,4),fs=(+today().slice(5,7)>=4?y:y-1)+'-04-01';[...dc.getElementsByTagName('LEDGER')].forEach(l=>{const a=parseFloat(q(l,'OPENINGBALANCE'))||0;if(a)r.push(['TALLY-OB',fs,q(l,'NAME')||l.getAttribute('NAME'),a<0?-a:'',a>0?a:'','Opening balance'])});return csv(['ref','date','account','debit','credit','narration'],r)}

document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(ui.dlg){dlgDone(0)}
    else if(ui.navOpen){toggleNav(false)}
  }
});

window.__LEDGERNEST_BRIDGE__={B,render,lpShowLoader,lpHideLoader,notify};
if(window.__SUPABASE_BRIDGE_READY__){render()}
else{lpShowLoader('Connecting workspace...');setTimeout(()=>{if(!window.__SUPABASE_BRIDGE_READY__){lpHideLoader();render()}},2500)}