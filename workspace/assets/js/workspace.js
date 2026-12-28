
'use strict';
/* ================= BACKEND LAYER (API-style service; tenant-scoped; persisted in Supabase) ================= */
const BASE='1000 Cash in Hand|A|0;1010 Bank Account|A|0;1100 Trade Receivables|A|1;1200 Input CGST|A|1;1201 Input SGST|A|1;1202 Input IGST|A|1;1210 TDS Receivable|A|1;1500 Fixed Assets|A|0;1510 Accumulated Depreciation|A|0;2000 Trade Payables|L|1;2100 Output CGST|L|1;2101 Output SGST|L|1;2102 Output IGST|L|1;2110 GST Payable|L|1;2120 TDS Payable|L|1;2130 Professional Tax Payable|L|0;2200 Loans|L|0;3000 Share Capital|Q|0;3100 Reserves and Surplus|Q|0;3200 Retained Earnings|Q|1;4000 Sales|I|0;4100 Other Income|I|0;5000 Purchases|E|0;5100 Salaries|E|0;5200 Rent|E|0;5300 Professional Fees|E|0;5400 Depreciation|E|0;5900 Other Expenses|E|0';
const TPL={'General company':'','Trading and wholesale':'Sales Returns|E;Opening Stock|A;Closing Stock|A;Freight Inward|E;Discount Allowed|E;Discount Received|I','Retail':'Stock in Trade|A;POS Cash Clearing|A;Card and UPI Clearing|A;Payment Gateway Fees|E;Shrinkage|E;Store Rent|E','Manufacturing':'Raw Materials|A;Work in Progress|A;Finished Goods|A;Direct Labour|E;Factory Overheads|E;Power and Fuel|E;Job Work Charges|E;Scrap Sales|I','Textiles and garments':'Yarn|A;Fabric|A;Dyeing and Processing Job Work|E;Piece-rate Wages|E;Duty Drawback and Export Incentives|I','Construction and contracting':'Contract Revenue|I;Contract Work in Progress|A;Retention Money|A;Mobilisation Advances|L;Subcontractor Costs|E;Site Expenses|E;Bank Guarantees|A','Real estate and developers':'Land and Development Cost|A;Project Work in Progress|A;Customer Advances|L;Project Bank Account|A;Approvals and Statutory Charges|E','Services and consulting':'Professional Fees Income|I;Subcontractors|E;Travel|E;Software Subscriptions|E;Unbilled Revenue|A','IT and software':'Subscription Revenue|I;Project Revenue|I;Deferred Revenue|L;Cloud Hosting|E;Capitalised Software Development|A;Research and Development|E','Restaurants and hospitality':'Food and Beverage Sales|I;Raw Materials Consumed|E;Aggregator Commissions|E;Service Charge|I;Gas|E;Kitchen Staff|E','Healthcare':'Patient Fees|I;Pharmacy Sales|I;Consumables|E;Doctors Fees Payable|L;Medical Equipment|A;Insurance and TPA Receivables|A','Education and training':'Tuition Fees|I;Fees Received in Advance|L;Scholarships|E;Teachers Salaries|E;Hostel and Transport Income|I','Transport and logistics':'Freight Income|I;Fuel|E;Vehicle Repairs|E;Driver Wages|E;Tolls|E;Vehicle Insurance|E','Agriculture and agri-processing':'Produce Purchases|E;Advances to Farmers|A;Inventory|A;Subsidies Receivable|A;Market Fees|E;Processing Costs|E','Automobile dealership and workshop':'Vehicle Stock|A;Spares|A;Service Income|I;Manufacturer Incentives|I;Floor-plan Finance|L','Jewellery':'Gold and Silver Stock|A;Making Charges|I;Old Gold Exchange|E;Hallmarking|E;Gold Loans|L','E-commerce sellers':'Marketplace Sales|I;Marketplace Commissions and Fees|E;TCS Credit Receivable|A;Sales Returns|E;Payment Gateway Fees|E','Non-profit and trusts':'Corpus Fund|Q;Grants|I;Donations|I;Restricted Funds|Q'};
const STATES='01 Jammu and Kashmir,02 Himachal Pradesh,03 Punjab,04 Chandigarh,05 Uttarakhand,06 Haryana,07 Delhi,08 Rajasthan,09 Uttar Pradesh,10 Bihar,11 Sikkim,12 Arunachal Pradesh,13 Nagaland,14 Manipur,15 Mizoram,16 Tripura,17 Meghalaya,18 Assam,19 West Bengal,20 Jharkhand,21 Odisha,22 Chhattisgarh,23 Madhya Pradesh,24 Gujarat,26 Dadra and Nagar Haveli and Daman and Diu,27 Maharashtra,29 Karnataka,30 Goa,31 Lakshadweep,32 Kerala,33 Tamil Nadu,34 Puducherry,35 Andaman and Nicobar Islands,36 Telangana,37 Andhra Pradesh,38 Ladakh,97 Other Territory'.split(',').map(s=>[s.slice(0,2),s.slice(3)]);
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
const SD=()=>{const api=window.__SUPABASE_DATA__;if(!api)throw Error('Supabase data client is not ready yet.');return api};
const SS=()=>{const api=window.__SUPABASE_STORAGE__;if(!api)throw Error('Supabase storage client is not ready yet.');return api};
const isFilePath=(p)=>!!(p&&window.__SUPABASE_STORAGE__&&window.__SUPABASE_STORAGE__.isStoragePath(p));

const B=(()=>{
let db={tenants:{},users:{},members:[],data:{},session:null,platform:{admins:{},plans:[],templates:{...TPL},settings:{region:'Supabase PostgreSQL',currency:'INR',fyStartMonth:4,allowSignup:true,retention:'Confirm statutory retention rules (8+ years) with a Chartered Accountant.'},audit:[]}};
const tplSpec=t=>(db.platform.templates&&db.platform.templates[t]!==undefined?db.platform.templates[t]:TPL[t])||'';
const mk=t=>{const o=[],c={A:1600,L:2300,Q:3300,I:4200,E:6000};BASE.split(';').forEach(s=>{const[x,ty,sy]=s.split('|'),i=x.indexOf(' ');o.push({code:x.slice(0,i),name:x.slice(i+1),type:ty,sys:sy==='1',on:true})});tplSpec(t).split(';').filter(Boolean).forEach(s=>{const[n,ty]=s.split('|');if(n&&TY[ty])o.push({code:String(c[ty]++),name:n,type:ty,sys:false,on:true})});return o};
const stripSensitive=(obj,keys=['h','salt','mfa','pend','pw','password','secret','sheetSecret'])=>{if(!obj||typeof obj!=='object')return obj;const out=Array.isArray(obj)?obj.map(x=>stripSensitive(x,keys)):{...obj};if(!Array.isArray(out))keys.forEach(k=>{delete out[k]});return out};

const save=()=>{if(db.session&&!db.session.platform&&db.data&&db.data[db.session.tid])db.data[db.session.tid].updatedAt=Date.now()};
const uid=()=>typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=(Math.random()*16)|0;return(c==='x'?r:(r&3)|8).toString(16)});
const hs=s=>{let h=5381;for(const c of s)h=(h*33^c.charCodeAt(0))>>>0;return h.toString(36)};
const S=()=>{if(!db.session)throw Error('Not signed in');return db.session};
const ownerUid=()=>S().ownerId||S().uid;
const isPlatform=()=>!!(db.session&&db.session.platform);
const D=()=>{if(isPlatform())throw Error('Platform Admin cannot access tenant financial books');return db.data[S().tid]};
const ensureSchema=()=>{if(!D()||D().schemaReady===false)throw Error('Supabase tables are not created yet. Run database/01_schema.sql in your Supabase SQL Editor first.')};
const UNVERIFIED_MSG='Your email address is not verified. Please verify your email before continuing.';
const isEmailVerifiedOk=()=>{
  const authSession=window.__SUPABASE_SESSION__;
  return !!(db.session && authSession && authSession.user && authSession.user.email_confirmed_at);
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
    window.__SUPABASE_DATA__.createAuditLog(ownerUid(),entry);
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
defaultAccounts:()=>[],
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
  const email=typeof user.email==='string'?user.email.trim().toLowerCase():'';
  const meta=user.user_metadata||{};
  const name=[meta.first_name,meta.last_name].filter(Boolean).join(' ').trim()||meta.full_name||(email?email.split('@')[0]:'User');
  const ws=(loaded&&loaded.workspace)||{};
  const dataOwnerId=(loaded&&loaded.ownerId)||uidVal;
  const loadedRoleRaw=String((loaded&&loaded.currentRole)||'').trim().toUpperCase();
  const isInvited=dataOwnerId!==uidVal||(!!loadedRoleRaw&&loadedRoleRaw!=='OWNER'&&!!ROLE_LABELS[loadedRoleRaw]);
  const assignedRoleRaw=loadedRoleRaw||(isInvited?'VIEWER':'OWNER');
  const assignedRole=ROLE_LABELS[assignedRoleRaw]?(isInvited&&assignedRoleRaw==='OWNER'?'VIEWER':assignedRoleRaw):(isInvited?'VIEWER':'OWNER');
  const tid=ws.id||('ws_'+dataOwnerId.slice(0,12));
  const bizName=ws.name||meta.business_name||'ABLE Heat Engineering';

  db.tenants={[tid]:{id:tid,name:bizName}};
  db.users={};
  db.members=[];

  const team=Array.isArray(loaded&&loaded.team)?loaded.team:[];
  if(team.length){
    team.forEach(m=>{
      const mEmail=String(m.email||'').trim().toLowerCase();
      const matchesEmail=!!email&&mEmail===email;
      const isMe=isInvited?matchesEmail:(m.isPrimaryOwner||matchesEmail);
      const memberUserId=isMe?uidVal:(m.id||uid());
      const rawR=String(m.r||(isMe?assignedRole:'VIEWER')).trim().toUpperCase();
      const finalR=isInvited&&isMe?assignedRole:(ROLE_LABELS[rawR]?rawR:(isMe?assignedRole:'VIEWER'));
      db.users[memberUserId]={id:memberUserId,memberId:m.id||memberUserId,name:m.name||name,email:mEmail||email,isPrimaryOwner:!isInvited&&!!m.isPrimaryOwner};
      db.members.push({u:memberUserId,t:tid,r:finalR,memberId:m.id||memberUserId});
    });
  }
  if(!db.members.some(m=>m.u===uidVal&&m.t===tid)){
    db.users[uidVal]={id:uidVal,name,email,isPrimaryOwner:!isInvited};
    db.members.unshift({u:uidVal,t:tid,r:assignedRole});
  }
  if(typeof ui==='object'&&ui&&ROLE_HOME[assignedRole]){
    ui.page=ROLE_HOME[assignedRole];
  }

  db.data[tid]={
    schemaReady:loaded?loaded.schemaReady!==false:false,
    acc:Array.isArray(loaded&&loaded.acc)?loaded.acc:[],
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
  db.session={uid:uidVal,tid,ownerId:dataOwnerId};
  dueCheckedForSession=false;
  save();
  return db.session;
},
async logout(){
  this.clearSessionState();
  window.__SUPABASE_SESSION__=null;
  try{if(window.__SUPABASE_STORAGE__&&window.__SUPABASE_STORAGE__.clearCache)window.__SUPABASE_STORAGE__.clearCache()}catch{}
  try{if(window.__SUPABASE_CLIENT__&&window.__SUPABASE_CLIENT__.auth)await window.__SUPABASE_CLIENT__.auth.signOut()}catch{}
},
signedIn:()=>!!db.session&&isEmailVerifiedOk(),
hasUsers:()=>Object.keys(db.users).length>0,
role:()=>role(),can,
ownerId:()=>ownerUid(),
me:()=>({id:S().uid,name:db.users[S().uid].name,email:db.users[S().uid].email||'',role:role(),biz:db.tenants[S().tid].name}),
d:()=>D(),set:()=>D().set,
users:()=>{need('users');return db.members.filter(m=>m.t===S().tid).map(m=>({...db.users[m.u],r:m.r}))},
auditLog:()=>{need('audit');return D().audit},
async invite(f){
  need('users');
  const email=String(f&&f.email||'').trim().toLowerCase(),r=String(f&&f.role||'').trim().toUpperCase();
  if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Enter a valid email address');
  const name=String(f&&f.name||'').trim()||email.split('@')[0].replace(/[._+-]+/g,' ').trim().replace(/\b\w/g,c=>c.toUpperCase()).slice(0,80)||'Team Member';
  if(!['ADMIN','BOOKKEEPER','ACCOUNTANT','VIEWER'].includes(r))throw Error('Select a valid role');
  const tid=S().tid;
  if(db.members.some(m=>m.t===tid&&db.users[m.u]&&(db.users[m.u].email||'').toLowerCase()===email))throw Error('This email already has a role in this workspace');
  const created=await SD().createTeamMember(ownerUid(),{name,email,role:r});
  db.users[created.id]={id:created.id,memberId:created.id,name:created.name,email:created.email,isPrimaryOwner:false};
  db.members.push({u:created.id,t:tid,r:created.r,memberId:created.id});
  if(D())D().schemaReady=true;
  audit('INVITE_USER','user',created.id,null,{name,email,role:r});
  save();
  return created;
},
async setUserRole(userId,newRole){
  need('users');
  const cleanRole=String(newRole||'').trim().toUpperCase();
  const m=db.members.find(x=>x.t===S().tid&&x.u===userId);
  if(!m)throw Error('User not found in this business');
  if(m.r==='OWNER'||cleanRole==='OWNER')throw Error('Owner role cannot be reassigned here');
  if(!['ADMIN','BOOKKEEPER','ACCOUNTANT','VIEWER'].includes(cleanRole))throw Error('Invalid role');
  if(m.r===cleanRole)return m.r;
  const old=m.r;
  await SD().updateTeamMemberRole(ownerUid(),m.memberId||userId,cleanRole);
  m.r=cleanRole;
  if(D())D().schemaReady=true;
  audit('ROLE_CHANGE','user',userId,old,cleanRole);
  save();
  return cleanRole;
},
async deleteUser(userId){
  need('users');
  const tid=S().tid,idx=db.members.findIndex(x=>x.t===tid&&x.u===userId);
  if(idx<0)throw Error('User not found in this business');
  const m=db.members[idx];
  if(m.r==='OWNER')throw Error('The Owner account cannot be deleted');
  if(userId===S().uid)throw Error('You cannot delete your own active account');
  const target=db.users[userId]||{};
  await SD().deleteTeamMember(ownerUid(),m.memberId||userId);
  db.members.splice(idx,1);
  const stillMember=db.members.some(x=>x.u===userId);
  if(!stillMember&&db.users[userId])delete db.users[userId];
  if(D())D().schemaReady=true;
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
  await SD().updateWorkspace(ownerUid(),patch);
  Object.assign(s,f);
  if(f.name)db.tenants[S().tid].name=f.name;
  audit('SETTINGS','tenant',S().tid,b,{...s});
  save();
},
async saveBilling(f){
  need('ownerOnly');ensureSchema();
  const s=D().set,b={...s.billing};
  const nextBilling={...s.billing,...f,updatedAt:Date.now()};
  await SD().updateWorkspace(ownerUid(),{billing:nextBilling});
  s.billing=nextBilling;
  audit('BILLING','tenant',S().tid,b,s.billing);
  save();
},
async saveAlerts(f){
  need('ownerOnly');ensureSchema();
  const s=D().set,b={...s.alerts};
  const nextAlerts={cashMin:Number(f.cashMin||0),overdueDays:Math.max(1,Number(f.overdueDays||30)),weeklySummary:!!f.weeklySummary};
  await SD().updateWorkspace(ownerUid(),{alerts:nextAlerts});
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
  await SD().updateWorkspace(ownerUid(),{gst_rates:nextRates,tds_cfg:nextTds});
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
  const item=await SD().upsertCoaTemplate(ownerUid(),{name,spec:tplContent});
  const idx=d.privateTpls.findIndex(x=>x.name.toLowerCase()===name.toLowerCase());
  if(idx>=0)d.privateTpls[idx]=item;else d.privateTpls.push(item);
  audit('PRIVATE_TPL','coa',name,null,{count:item.spec.split(';').filter(Boolean).length});
  save();
},
async applyTpl(name){
  need('write');ensureSchema();
  const tplName=String(name||'').trim();
  const lib=db.platform.templates||TPL;
  if(!tplName||!(tplName in lib))throw Error('Select a valid industry template');
  const d=D();
  const rows=mk(tplName);
  const existingCodes=new Set(d.acc.map(a=>String(a.code)));
  const existingNames=new Set(d.acc.map(a=>String(a.name||'').trim().toLowerCase()));
  let added=0;
  for(const row of rows){
    const code=String(row.code);
    const nm=String(row.name||'').trim();
    if(!nm||!TY[row.type])continue;
    if(existingCodes.has(code)||existingNames.has(nm.toLowerCase()))continue;
    const created=await SD().createAccount(ownerUid(),{code,name:nm,type:row.type,sys:!!row.sys,on:true});
    d.acc.push(created);
    existingCodes.add(String(created.code));
    existingNames.add(String(created.name||'').trim().toLowerCase());
    added++;
  }
  d.set.tpl=tplName;
  audit('APPLY_TPL','coa',tplName,null,{added});
  save();
  return added;
},
async applyPrivateTpl(name){
  need('write');ensureSchema();
  const d=D(),nm=String(name||'').trim();
  const tpl=(d.privateTpls||[]).find(x=>String(x.name||'').trim().toLowerCase()===nm.toLowerCase());
  if(!tpl)throw Error('Private template not found');
  const rows=Array.isArray(tpl.accounts)&&tpl.accounts.length
    ?tpl.accounts.map(a=>({code:a.code?String(a.code):'',name:String(a.name||'').trim(),type:a.type,sys:!!a.sys}))
    :String(tpl.spec||'').split(';').filter(Boolean).map(raw=>{
      const p=raw.split('|');
      const left=(p[0]||'').trim();
      const m=left.match(/^(\d{3,6})\s+(.+)$/);
      return{code:m?m[1]:'',name:(m?m[2]:left).trim(),type:(p[1]||'E').trim(),sys:p[2]==='1'};
    });
  const baseCode={A:1600,L:2300,Q:3300,I:4200,E:5500};
  const existingCodes=new Set(d.acc.map(a=>String(a.code)));
  const existingNames=new Set(d.acc.map(a=>String(a.name||'').trim().toLowerCase()));
  const nextCodeFor=ty=>{let n=baseCode[ty]||6000;while(existingCodes.has(String(n)))n+=10;return String(n)};
  let added=0;
  for(const row of rows){
    if(!row.name||!TY[row.type])continue;
    if(existingNames.has(row.name.toLowerCase()))continue;
    const code=row.code&&!existingCodes.has(row.code)?row.code:nextCodeFor(row.type);
    const created=await SD().createAccount(ownerUid(),{code,name:row.name,type:row.type,sys:!!row.sys,on:true});
    d.acc.push(created);
    existingCodes.add(String(created.code));
    existingNames.add(String(created.name||'').trim().toLowerCase());
    added++;
  }
  audit('APPLY_PRIVATE_TPL','coa',tpl.name,null,{added});
  save();
  return added;
},
async lock(d){
  need('lock');ensureSchema();
  const s=D().set,b=s.lock;
  await SD().updateWorkspace(ownerUid(),{lock_date:d||''});
  s.lock=d||'';
  audit('LOCK','period',d,b,d);
  save();
},
async addAcct(f){
  need('write');ensureSchema();
  if(!f.code||!f.name||!TY[f.type])throw Error('Enter a code, name and type');
  if(acct(f.code))throw Error('Account code already exists');
  const created=await SD().createAccount(ownerUid(),{code:f.code,name:f.name,type:f.type,sys:false,on:true});
  D().acc.push(created);
  audit('ADD','account',f.code,null,f);
  save();
},
async renameAcct(c,n){
  need('write');ensureSchema();
  const a=acct(c);if(!a)throw Error('Account not found');
  if(a.sys)throw Error('System accounts are locked and cannot be renamed');
  if(!String(n||'').trim())throw Error('Enter a valid account name');
  const b=a.name,nextName=String(n).trim();
  const updated=await SD().updateAccount(ownerUid(),c,{name:nextName,is_system:!!a.sys});
  Object.assign(a,updated);
  audit('RENAME','account',c,b,a.name);
  save();
},
async toggleAcct(c){
  need('write');ensureSchema();
  const a=acct(c);if(!a)throw Error('Account not found');
  if(a.sys)throw Error('System accounts are locked and cannot be deactivated');
  const updated=await SD().updateAccount(ownerUid(),c,{is_active:!a.on,is_system:!!a.sys});
  Object.assign(a,updated);
  audit('ACTIVE','account',c,!a.on,a.on);
  save();
},
async deleteAcct(c){
  need('write');ensureSchema();
  const d=D(),idx=d.acc.findIndex(a=>a.code==c);
  if(idx<0)throw Error('Account not found');
  if(d.acc[idx].sys)throw Error('System accounts are locked and cannot be deleted');
  if((d.entries||[]).some(e=>(e.lines||[]).some(l=>l.c==c)))throw Error('This account has posted entries and cannot be deleted. Deactivate it instead.');
  await SD().deleteAccount(ownerUid(),c);
  const[removed]=d.acc.splice(idx,1);
  audit('DELETE','account',c,removed,null);save();
},
async clearAccts(){
  need('write');ensureSchema();
  const d=D(),used=new Set();
  (d.entries||[]).forEach(e=>(e.lines||[]).forEach(l=>used.add(String(l.c))));
  const kept=d.acc.filter(a=>used.has(String(a.code))||!!a.sys);
  const removed=d.acc.length-kept.length;
  await SD().deleteUnusedAccounts(ownerUid(),kept.map(a=>a.code));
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
  e.lines.forEach(l=>{l.c=String(l.c??'').trim();if(!Number.isInteger(l.dr)||!Number.isInteger(l.cr)||l.dr<0||l.cr<0||(l.dr&&l.cr))throw Error('Each line must carry a whole-paise debit or credit');const a=acct(l.c);if(!a||!a.on)throw Error('Unknown or inactive account '+l.c);dr+=l.dr;cr+=l.cr});
  if(dr!==cr||!dr)throw Error('Entry is unbalanced: debits '+dr/100+' and credits '+cr/100+' must match');
  const actor=db.users[S().uid]?db.users[S().uid].name:'User';
  const maxNo=(d.entries||[]).reduce((mx,x)=>{const m=/^JE-(\d+)$/i.exec(String(x&&x.no||'').trim());return m?Math.max(mx,parseInt(m[1],10)):mx},0);
  const nextNo='JE-'+String(maxNo+1).padStart(4,'0');
  const draftEntry={id:uid(),no:nextNo,status:'POSTED',by:actor,at:Date.now(),total:dr,...e};
  const created=await SD().createVoucher(ownerUid(),draftEntry,actor);
  d.entries.push(created);
  audit('POST','entry',created.id,null,{no:created.no,type:created.type,total:dr});
  save();queueSheetSync();
  return created;
},
pickAcct(codes,ty,label){
  const d=D();
  const active=(d.acc||[]).filter(x=>x.on);
  for(const c of[].concat(codes)){
    const a=active.find(x=>String(x.code||'').trim()===String(c).trim()&&(!ty||normAcctType(x.type)===ty));
    if(a)return a.code;
  }
  const sameType=active.filter(x=>normAcctType(x.type)===ty);
  const lbl=String(label||'').toLowerCase();
  const codeSet=new Set([].concat(codes).map(String));
  const matchRules=[
    [codeSet.has('4000')||lbl.includes('sales'),/\bsales\b|revenue|turnover/i],
    [codeSet.has('5000')||lbl.includes('purchase'),/\bpurchase|cost\s+of\s+(goods|materials)/i],
    [codeSet.has('1100')||lbl.includes('receivable'),/receivable|debtor/i],
    [codeSet.has('2000')||lbl.includes('payable')&&!lbl.includes('tds')&&!lbl.includes('gst'),/trade\s*payable|creditor|accounts?\s*payable/i],
    [codeSet.has('2120')||lbl.includes('tds'),/\btds\b/i],
    [codeSet.has('2100')||codeSet.has('2101')||codeSet.has('2102')||codeSet.has('2110')||lbl.includes('gst'),/output\s*(cgst|sgst|igst|gst)|\bgst\s*payable\b/i],
    [codeSet.has('1010')||codeSet.has('1000')||lbl.includes('bank')||lbl.includes('cash'),/\b(bank|cash|upi|petty|checking|current\s*account)\b/i]
  ];
  for(const [when,rx] of matchRules){
    if(!when)continue;
    const found=sameType.find(x=>rx.test(String(x.name||''))&&!((codeSet.has('1010')||codeSet.has('1000')||lbl.includes('bank')||lbl.includes('cash'))&&isReceivableAcct(x)));
    if(found)return found.code;
  }
  const strictRoles=['sales','purchase','receivable','payable','tds','gst','cash','bank'];
  const isStrict=strictRoles.some(k=>lbl.includes(k));
  if(isStrict){
    throw Error('Add an active '+TY[ty]+' account for '+(label||'this posting')+' in Chart of accounts first (to avoid posting to an unrelated account).');
  }
  if(sameType.length)return sameType[0].code;
  throw Error('Add an active '+TY[ty]+' account'+(label?' ('+label+')':'')+' in Chart of accounts first');
},
async ensureInputGstAcct(code){
  const map={'1200':'Input CGST','1201':'Input SGST','1202':'Input IGST'};
  const targetName=map[code]||'Input GST';
  const d=D();
  const exact=d.acc.find(x=>String(x.code)===String(code));
  if(exact){
    if(!exact.on)await B.toggleAcct(exact.code);
    return exact.code;
  }
  const byName=d.acc.find(x=>x.on&&String(x.type||'').trim().toUpperCase()==='A'&&String(x.name||'').toLowerCase()===targetName.toLowerCase())
    ||d.acc.find(x=>x.on&&String(x.type||'').trim().toUpperCase()==='A'&&/\binput\s+gst\b/i.test(String(x.name||'')));
  if(byName)return byName.code;
  await B.addAcct({code:String(code),name:targetName,type:'A'});
  return String(code);
},
async ensureCashBankAcct(){
  const d=D();
  const list=getCashBankAccts(d.acc||[]);
  const strict=list.filter(a=>isCashBankAcct(a));
  if(strict.length)return String(strict[0].code);
  for(const code of ['1010','1000']){
    const existing=(d.acc||[]).find(a=>String(a.code||'').trim()===code&&String(a.type||'').trim().toUpperCase()==='A');
    if(existing){
      if(!existing.on)await B.toggleAcct(existing.code);
      return String(existing.code);
    }
  }
  if(list.length)return String(list[0].code);
  const used=new Set((d.acc||[]).map(a=>String(a.code||'').trim()));
  const code=!used.has('1010')?'1010':(!used.has('1000')?'1000':'1020');
  await B.addAcct({code,name:code==='1000'?'Cash in Hand':'Bank Account',type:'A'});
  return code;
},
async ensureCoreAcct(codes,ty,defaultName,matchRx,excludeRx){
  const d=D();
  const list=d.acc||[];
  const codeList=[].concat(codes).map(c=>String(c||'').trim()).filter(Boolean);
  const typeU=String(ty||'').trim().toUpperCase();
  const active=list.filter(a=>a&&a.on);
  for(const c of codeList){
    const hit=active.find(a=>String(a.code||'').trim()===c&&String(a.type||'').trim().toUpperCase()===typeU);
    if(hit)return String(hit.code);
  }
  if(matchRx){
    const byName=active.find(a=>String(a.type||'').trim().toUpperCase()===typeU&&matchRx.test(String(a.name||''))&&!(excludeRx&&excludeRx.test(String(a.name||''))));
    if(byName)return String(byName.code);
  }
  for(const c of codeList){
    const inactive=list.find(a=>a&&!a.on&&String(a.code||'').trim()===c&&String(a.type||'').trim().toUpperCase()===typeU);
    if(inactive){
      await B.toggleAcct(inactive.code);
      return String(inactive.code);
    }
  }
  if(matchRx){
    const inactiveByName=list.find(a=>a&&!a.on&&String(a.type||'').trim().toUpperCase()===typeU&&matchRx.test(String(a.name||''))&&!(excludeRx&&excludeRx.test(String(a.name||''))));
    if(inactiveByName){
      await B.toggleAcct(inactiveByName.code);
      return String(inactiveByName.code);
    }
  }
  const used=new Set(list.map(a=>String(a.code||'').trim()));
  let code=codeList[0]||(typeU==='A'?'1100':typeU==='L'?'2000':typeU==='I'?'4000':'5000');
  if(used.has(code)){
    let n=parseInt(code,10);
    if(!Number.isFinite(n))n=typeU==='A'?1900:typeU==='L'?2900:typeU==='I'?4900:5900;
    while(used.has(String(n)))n++;
    code=String(n);
  }
  await B.addAcct({code,name:defaultName,type:typeU});
  return code;
},
async ensureTradePayablesAcct(){
  return await B.ensureCoreAcct('2000','L','Trade Payables',/trade\s*payable|creditor|accounts?\s*payable/i,/\b(gst|cgst|sgst|igst|tds|professional\s*tax)\b/i);
},
async ensureTradeReceivablesAcct(){
  return await B.ensureCoreAcct('1100','A','Trade Receivables',/\b(receivable|debtor)s?\b/i,/\btds\b/i);
},
async ensureParty(name,gstin,kind){
  if(!name||!kind)return;
  const d=D();
  if(!(d.par||[]).some(x=>x.name==name)){
    const saved=await SD().createParty(ownerUid(),{name,gstin:gstin||'',kind});
    (d.par??=[]).push(saved);
  }
},
async updateEntry(id,e){
  need('write');ensureSchema();
  const d=D();
  const idx=(d.entries||[]).findIndex(x=>x.id===id);
  if(idx<0)throw Error('Posted entry not found');
  const orig=d.entries[idx];
  if(orig.revBy||orig.revOf)throw Error('Reversed entries and reversals cannot be edited');
  if(!e.date||isNaN(Date.parse(e.date)))throw Error('Enter a valid date');
  if(d.set.lock&&orig.date<=d.set.lock)throw Error('Original entry falls in a locked period (up to '+d.set.lock+')');
  if(d.set.lock&&e.date<=d.set.lock)throw Error('New date falls in a locked period (up to '+d.set.lock+')');
  if(!e.lines||e.lines.length<2)throw Error('A journal entry needs at least two lines');
  let dr=0,cr=0;
  e.lines.forEach(l=>{l.c=String(l.c??'').trim();if(!Number.isInteger(l.dr)||!Number.isInteger(l.cr)||l.dr<0||l.cr<0||(l.dr&&l.cr))throw Error('Each line must carry a whole-paise debit or credit');const a=acct(l.c);if(!a||!a.on)throw Error('Unknown or inactive account '+l.c);dr+=l.dr;cr+=l.cr});
  if(dr!==cr||!dr)throw Error('Entry is unbalanced: debits '+dr/100+' and credits '+cr/100+' must match');
  const patch={
    entry_date:e.date,
    entry_type:e.type,
    party:e.party||'',
    gstin:e.gstin||'',
    pos:e.pos||'',
    narration:e.narr||'',
    lines:e.lines||[],
    meta:e.meta||{},
    party_kind:e.k||null,
    party_amount:Number(e.ka||0),
    due_date:e.due||'',
    invoice_no:e.inv||'',
    auto_reverse_date:e.autoRev||'',
    attachment_ref:e.att||'',
    total_paise:dr
  };
  const updated=await SD().updateVoucher(ownerUid(),orig.id,patch);
  const before={no:orig.no,date:orig.date,type:orig.type,party:orig.party||'',inv:orig.inv||'',total:orig.total,narr:orig.narr||''};
  d.entries[idx]=updated;
  audit('EDIT','entry',updated.id,before,{no:updated.no,date:updated.date,type:updated.type,party:updated.party||'',inv:updated.inv||'',total:dr,narr:updated.narr||''});
  save();queueSheetSync();
  return updated;
},
async voucher(v){need('write');ensureSchema();const d=D(),t=v.type,editId=v.editId||'',line=(c,dr,cr)=>({c,dr,cr}),pk=(c,ty,lbl)=>B.pickAcct(c,ty,lbl);let L=[],meta={};
if(!v.date)throw Error('Select a valid date');
if(v.inv&&d.entries.some(e=>e.id!==editId&&!e.revBy&&!e.revOf&&e.type===t&&e.party===(v.party||'')&&e.inv===v.inv))throw Error('Duplicate invoice/reference number "'+v.inv+'" for this party');
const tdsMap=d.set.tdsCfg||{};
let partyAccts=[];
if(['SALES','PURCHASE','CREDIT_NOTE','DEBIT_NOTE'].includes(t)){const tx=P(v.amt),rate=Number.isFinite(Number(v.rate))?Number(v.rate):0,tax=Math.round(tx*rate/100),tot=tx+tax;if(!v.pos)throw Error('Select a place of supply');if(v.gstin&&!GSTIN.test(v.gstin))throw Error('Party GSTIN format is invalid');if(v.gstin&&v.gstin.slice(0,2)!==v.pos)throw Error('Party GSTIN state does not match place of supply');
const intra=v.pos===d.set.state,c=intra?Math.floor(tax/2):0,s=intra?tax-c:0,i=intra?0:tax;meta={tx,c,s,i,rate,hsn:v.hsn||'',irn:v.irn||'',eway:v.eway||''};const out=t=='SALES'||t=='CREDIT_NOTE';
const tl=[];
const outGstMap={'2100':'Output CGST','2101':'Output SGST','2102':'Output IGST'};
for(const [codes,amt] of [[out?['2100','2110']:['1200'],c],[out?['2101','2110']:['1201'],s],[out?['2102','2110']:['1202'],i]]){
  if(!amt)continue;
  if(out){
    const gc=codes[0];
    const gname=outGstMap[gc]||'GST Payable';
    tl.push([await B.ensureCoreAcct(codes,'L',gname,/\boutput\s*(cgst|sgst|igst|gst)\b|\bgst\s*payable\b/i,/\binput\b/i),amt]);
  }else{
    tl.push([await B.ensureInputGstAcct(codes[0]),amt]);
  }
}
let td=0;meta.inv=v.inv||'';if(t=='PURCHASE'&&v.tds&&tdsMap[v.tds]){const sc=tdsMap[v.tds],pr=d.entries.filter(e=>e.id!==editId&&e.party==v.party&&e.meta&&e.meta.sec==v.tds&&fy(e.date)==fy(v.date)).reduce((a,e)=>a+e.meta.tx,0);if(tx>=sc[2]||pr+tx>=sc[3]){td=Math.round(tx*sc[1]/100);meta.tds=td;meta.sec=v.tds}}
if(t=='SALES'){const recA=await B.ensureTradeReceivablesAcct();const salesA=await B.ensureCoreAcct('4000','I','Sales',/\bsales\b|revenue|turnover/i);partyAccts=[recA];L=[line(recA,tot,0),line(salesA,0,tx),...tl.map(x=>line(x[0],0,x[1]))]}
if(t=='CREDIT_NOTE'){const recA=await B.ensureTradeReceivablesAcct();const salesA=await B.ensureCoreAcct('4000','I','Sales',/\bsales\b|revenue|turnover/i);partyAccts=[recA];L=[line(salesA,tx,0),...tl.map(x=>line(x[0],x[1],0)),line(recA,0,tot)]}
if(t=='PURCHASE'){const payL=await B.ensureTradePayablesAcct();const purA=await B.ensureCoreAcct('5000','E','Purchases',/\bpurchase|cost\s+of\s+(goods|materials)/i);partyAccts=[payL];L=[line(purA,tx,0),...tl.map(x=>line(x[0],x[1],0)),line(payL,0,tot-td),...(td?[line(await B.ensureCoreAcct('2120','L','TDS Payable',/\btds\b/i),0,td)]:[])]}
if(t=='DEBIT_NOTE'){const payL=await B.ensureTradePayablesAcct();const purA=await B.ensureCoreAcct('5000','E','Purchases',/\bpurchase|cost\s+of\s+(goods|materials)/i);partyAccts=[payL];L=[line(payL,tot,0),line(purA,0,tx),...tl.map(x=>line(x[0],0,x[1]))]}}
else if(t=='RECEIPT'){const recA=await B.ensureTradeReceivablesAcct();const chosenAcct=String(v.acct||'').trim();const bankA=chosenAcct||await B.ensureCashBankAcct();if(String(recA)===String(bankA))throw Error('Choose a Cash / Bank account (such as 1010 Bank Account or 1000 Cash in Hand) different from Trade Receivables');partyAccts=[recA];const amt=P(v.amt);L=[line(bankA,amt,0),line(recA,0,amt)]}
else if(t=='PAYMENT'){const payL=await B.ensureTradePayablesAcct();const chosenAcct=String(v.acct||'').trim();const bankA=chosenAcct||await B.ensureCashBankAcct();if(String(payL)===String(bankA))throw Error('Choose a Cash / Bank account different from Trade Payables');partyAccts=[payL];const amt=P(v.amt);L=[line(payL,amt,0),line(bankA,0,amt)]}
else{if(!v.dr||!v.cr||v.dr===v.cr)throw Error('Choose two different active accounts in Chart of accounts');L=[line(v.dr,P(v.amt),0),line(v.cr,0,P(v.amt))]}
const k={SALES:'R+',CREDIT_NOTE:'R-',RECEIPT:'R-',PURCHASE:'P+',DEBIT_NOTE:'P-',PAYMENT:'P-'}[t];
await B.ensureParty(v.party,v.gstin,k&&k[0]=='R'?'C':'V');
const ka=partyAccts.length?L.filter(l=>partyAccts.includes(l.c)).reduce((a,l)=>a+l.dr+l.cr,0):0;
const payload={date:v.date,type:t,party:v.party,gstin:v.gstin,pos:v.pos,narr:v.narr,lines:L,meta,k,ka,due:v.due||'',inv:v.inv||'',autoRev:v.rev||'',att:v.att||''};
return editId?await B.updateEntry(editId,payload):await B.post(payload)},
async ensureExpenseAcct(raw){
  const label=String(raw||'').trim().replace(/\s+/g,' ').slice(0,80);
  if(!label)throw Error('Enter an expense category (e.g. Rent).');
  const d=D(),low=label.toLowerCase();
  const match=(d.acc||[]).find(a=>String(a.type||'').trim().toUpperCase()==='E'&&(String(a.code).toLowerCase()===low||String(a.name||'').trim().toLowerCase()===low||(a.code+' '+a.name).toLowerCase()===low));
  if(match){
    if(!match.on)await B.toggleAcct(match.code);
    return{code:String(match.code),name:match.name};
  }
  const used=new Set((d.acc||[]).map(a=>String(a.code)));
  const canonical=[
    [/\bpurchase|cost\s+of\s+(goods|materials)\b/i,'5000'],
    [/\b(salar|wages|payroll|staff\s*cost)\b/i,'5100'],
    [/\brent\b/i,'5200'],
    [/\b(professional\s*fees?|audit\s*fees?|consultancy|legal\s*fees?)\b/i,'5300'],
    [/\bdepreciation\b/i,'5400'],
    [/\bother\s*expenses?\b/i,'5900']
  ];
  let code='';
  for(const [rx,pref] of canonical){
    if(rx.test(label)&&!used.has(pref)){code=pref;break}
  }
  if(!code){
    let n=5500;
    while(used.has(String(n)))n+=10;
    code=String(n);
  }
  await B.addAcct({code,name:label,type:'E'});
  return{code,name:label};
},
async expense(f){need('write');ensureSchema();const d=D(),editId=f.editId||'',tx=P(f.amt),rate=Number(f.rate||0),tax=Math.round(tx*rate/100),tot=tx+tax;
if(!String(f.cat||'').trim())throw Error('Enter an expense category (e.g. Rent).');
if(f.gstin&&!GSTIN.test(f.gstin))throw Error('Vendor GSTIN format is invalid');
if(f.gstin&&f.pos&&f.gstin.slice(0,2)!==f.pos)throw Error('Vendor GSTIN state does not match place of supply');
if(f.inv&&d.entries.some(e=>e.id!==editId&&!e.revBy&&!e.revOf&&e.party===(f.party||'')&&e.inv===f.inv))throw Error('Duplicate bill/invoice number "'+f.inv+'" for this vendor');
const pos=f.pos||d.set.state,intra=pos===d.set.state,c=intra?Math.floor(tax/2):0,s=intra?tax-c:0,i=intra?0:tax;
const crAcct=f.payAcct||await B.ensureTradePayablesAcct(),isBill=!f.payAcct;
const expInfo=await B.ensureExpenseAcct(f.cat);const catCode=expInfo.code,catLabel=expInfo.name;
const tl=[];
for(const [code,amt] of [['1200',c],['1201',s],['1202',i]]){
  if(!amt)continue;
  tl.push([await B.ensureInputGstAcct(code),amt]);
}
const lines=[{c:catCode,dr:tx,cr:0},...tl.map(x=>({c:x[0],dr:x[1],cr:0})),{c:crAcct,dr:0,cr:tot}];
await B.ensureParty(f.party,f.gstin,'V');
const payload={date:f.date,type:isBill?'PURCHASE':'PAYMENT',src:'expense',party:f.party||'',gstin:f.gstin||'',pos,narr:f.narr||(catLabel+(f.att?' ['+f.att+']':'')),lines,meta:{tx,c,s,i,rate,inv:f.inv||'',expCat:catCode,expCatLabel:catLabel},k:isBill?'P+':undefined,ka:isBill?tot:0,due:f.due||'',inv:f.inv||'',att:f.att||''};
return editId?await B.updateEntry(editId,payload):await B.post(payload)},
async saveDraft(f){
  need('write');ensureSchema();
  const d=D();d.drafts??=[];
  const isUpdate=!!(f.id&&d.drafts.some(x=>x.id===f.id));
  const actor=db.users[S().uid]?db.users[S().uid].name:'User';
  const item=await SD().saveDraft(ownerUid(),{...f,by:actor},isUpdate);
  const ix=d.drafts.findIndex(x=>x.id===item.id);
  if(ix>=0)d.drafts[ix]=item;else d.drafts.unshift(item);
  audit('DRAFT_SAVE','draft',item.id,null,{kind:item.kind,type:item.type,amt:item.amt});
  save();return item;
},
async deleteDraft(id){
  need('write');ensureSchema();
  const d=D(),target=(d.drafts||[]).find(x=>x.id===id);
  if(target&&isFilePath(target.att)){try{await SS().deleteFile(S().uid,target.att)}catch{}}
  await SD().deleteDraft(ownerUid(),id);
  d.drafts=(d.drafts||[]).filter(x=>x.id!==id);
  audit('DRAFT_DELETE','draft',id,null,null);
  save();
},
async removeDraftFile(id){
  need('write');ensureSchema();
  const d=D(),target=(d.drafts||[]).find(x=>x.id===id);
  if(!target||!isFilePath(target.att))return;
  await SS().deleteFile(S().uid,target.att);
  const updated={...target,att:''};
  const saved=await SD().saveDraft(ownerUid(),updated,true);
  const ix=d.drafts.findIndex(x=>x.id===id);
  if(ix>=0)d.drafts[ix]=saved;
  audit('FILE_DELETE','draft',id,null,{removed:true});
  save();
},
async removeEntryFile(id){
  need('write');ensureSchema();
  const d=D(),target=(d.entries||[]).find(e=>e.id===id);
  if(!target||!isFilePath(target.att))return;
  await SS().deleteFile(S().uid,target.att);
  await SD().clearVoucherAttachment(ownerUid(),id);
  target.att='';
  audit('FILE_DELETE','entry',id,null,{removed:true});
  save();
},
async removeImportFile(batchId){
  need('write');ensureSchema();
  const d=D(),batch=(d.imports||[]).find(b=>b.id===batchId);
  if(!batch||!isFilePath(batch.filePath))return;
  await SS().deleteFile(S().uid,batch.filePath);
  await SD().clearImportBatchFile(ownerUid(),batchId);
  batch.filePath='';batch.fileName='';
  audit('FILE_DELETE','import',batchId,null,{removed:true});
  save();
},
async removeBankFile(ac,filePath){
  need('write');ensureSchema();
  if(!isFilePath(filePath))return;
  await SS().deleteFile(S().uid,filePath);
  await SD().clearBankFilePath(ownerUid(),ac,filePath);
  (D().bank||[]).forEach(r=>{if(r.ac==ac&&r.filePath===filePath){r.filePath='';r.fileName=''}});
  audit('FILE_DELETE','bank',ac,null,{removed:true});
  save();
},
async removeGstr2bFile(filePath){
  need('write');ensureSchema();
  if(!isFilePath(filePath))return;
  await SS().deleteFile(S().uid,filePath);
  await SD().clearGstr2bFilePath(ownerUid(),filePath);
  (D().g2b||[]).forEach(r=>{if(r.filePath===filePath){r.filePath='';r.fileName=''}});
  audit('FILE_DELETE','gstr2b',null,null,{removed:true});
  save();
},
async postDraft(id){
  need('write');ensureSchema();
  const d=D(),dr=(d.drafts||[]).find(x=>x.id===id);
  if(!dr)throw Error('Draft not found');
  const res=dr.kind==='EXPENSE'?await B.expense(dr):await B.voucher(dr);
  await SD().deleteDraft(ownerUid(),id);
  d.drafts=(d.drafts||[]).filter(x=>x.id!==id);
  save();return res;
},
async reverse(id){
  need('write');ensureSchema();
  const o=D().entries.find(e=>e.id===id);
  if(!o)throw Error('Entry not found');
  if(o.revBy||o.revOf)throw Error('This entry is already reversed or is itself a reversal');
  const r=await B.post({date:today(),type:o.type,narr:'Reversal of '+o.no,revOf:o.id,lines:o.lines.map(l=>({c:l.c,dr:l.cr,cr:l.dr}))});
  await SD().updateVoucher(ownerUid(),o.id,{rev_by:r.id});
  o.revBy=r.id;
  audit('REVERSE','entry',o.id,null,{by:r.no});
  save();
},
bal(from,to){
  const m={};
  const f=normIsoDate(from),t=normIsoDate(to);
  (D().entries||[]).forEach(e=>{
    if(!isPostedEntry(e))return;
    const dt=normIsoDate(e.date);
    if((f&&dt<f)||(t&&dt>t))return;
    (e.lines||[]).forEach(l=>{
      const code=String(l&&l.c!=null?l.c:(l&&l.code!=null?l.code:'')).trim();
      if(!code)return;
      const dr=Number.isFinite(Number(l.dr))?Math.round(Number(l.dr)):0;
      const cr=Number.isFinite(Number(l.cr))?Math.round(Number(l.cr)):0;
      const x=m[code]??={dr:0,cr:0};
      x.dr+=dr;x.cr+=cr;
    });
  });
  return m;
},
net(a,m){const x=m[String(a.code||'').trim()]||{dr:0,cr:0};return'AE'.includes(effectiveAcctType(a))?x.dr-x.cr:x.cr-x.dr},
rep(from,to){
  need('reports');
  const m=B.bal(from,to),rawAcc=D().acc||[];
  const acc=buildAccountsByCode(rawAcc,m);
  const known=new Set(rawAcc.map(a=>String(a.code||'').trim()));
  const unmappedCodes=Object.keys(m).filter(c=>!known.has(c)&&(m[c].dr||m[c].cr));
  const sum=t=>acc.filter(a=>effectiveAcctType(a)===t).reduce((s,a)=>s+B.net(a,m),0);
  const inc=sum('I'),exp=sum('E');
  return{m,inc,exp,profit:inc-exp,A:sum('A'),L:sum('L'),Q:sum('Q'),unmappedCodes};
},
summary(f,t){
  need('reports');
  const d=D(),r=B.rep(f,t),rb=B.rep(null,t);
  const acc=buildAccountsByCode(d.acc||[],rb.m);
  const sumCodes=codes=>acc.filter(a=>codes.includes(String(a.code||'').trim())).reduce((s,a)=>s+B.net(a,rb.m),0);
  const sumMatch=(type,rx,fallbackCodes)=>acc.filter(a=>effectiveAcctType(a)===type&&(fallbackCodes.includes(String(a.code||'').trim())||rx.test(String(a.name||'')))).reduce((s,a)=>s+B.net(a,rb.m),0);
  const sumMatchPeriod=(type,rx,fallbackCodes)=>acc.filter(a=>effectiveAcctType(a)===type&&(fallbackCodes.includes(String(a.code||'').trim())||rx.test(String(a.name||'')))).reduce((s,a)=>s+B.net(a,r.m),0);
  const out=sumMatch('L',/output\s*(cgst|sgst|igst|gst)|\bgst\s*payable\b/i,['2100','2101','2102','2110']);
  const inp=sumMatch('A',/input\s*(cgst|sgst|igst|gst)/i,['1200','1201','1202']);
  const sales=sumMatchPeriod('I',/\bsales\b|revenue|turnover/i,['4000']);
  const bankUnrec=(d.bank||[]).filter(x=>!x.m).reduce((s,x)=>s+x.amt,0);
  const bankUnrecCount=(d.bank||[]).filter(x=>!x.m).length;
  const fixedCodes=new Set(acc.filter(a=>isFixedAssetAcct(a)).map(a=>String(a.code)));
  const loanCodes=new Set(acc.filter(a=>isLoanAcct(a)).map(a=>String(a.code)));
  const currA=acc.filter(a=>effectiveAcctType(a)==='A'&&!fixedCodes.has(String(a.code))).reduce((s,a)=>s+B.net(a,rb.m),0);
  const currL=acc.filter(a=>effectiveAcctType(a)==='L'&&!loanCodes.has(String(a.code))).reduce((s,a)=>s+B.net(a,rb.m),0);
  const cashCodes=acc.filter(a=>isCashBankAcct(a)).map(a=>String(a.code));
  const rec=sumMatch('A',/receivable|debtor/i,['1100']);
  const pay=sumMatch('L',/trade\s*payable|creditor|accounts?\s*payable/i,['2000']);
  const purch=sumMatchPeriod('E',/\bpurchase(?:s)?\b|cost\s+of\s+(goods|materials)/i,['5000']);
  const debtorDays=r.inc>0&&rec>0?Math.round((rec/r.inc)*365):null;
  const creditorDays=(purch||r.exp)>0&&pay>0?Math.round((pay/(purch||r.exp))*365):null;
  let prevProfit=null,prevInc=null;
  if(f&&t){const len=Math.max(1,Math.round((Date.parse(t)-Date.parse(f))/864e5)+1);const pTo=new Date(Date.parse(f)-864e5).toISOString().slice(0,10);const pFrom=new Date(Date.parse(pTo)-(len-1)*864e5).toISOString().slice(0,10);const pr=B.rep(pFrom,pTo);prevProfit=pr.profit;prevInc=pr.inc}
  const expBreak=acc.filter(a=>effectiveAcctType(a)==='E').map(a=>({code:a.code,name:a.name,amt:B.net(a,r.m)})).filter(x=>x.amt>0).sort((a,b)=>b.amt-a.amt);
  const tdsPayable=sumMatch('L',/\btds\b/i,['2120']);
  const draftsCount=(d.drafts||[]).length;
  const g2bMismatch=(d.g2b||[]).length?B.g2bMatch().filter(x=>x[2]!=='Matched').length:0;
  const overdueDays=Number((d.set.alerts&&d.set.alerts.overdueDays)||30);
  const overdueCount=B.ageing('R').filter(x=>x.tot>0&&((overdueDays<=30&&x.b[1]>0)||x.b[2]>0||x.b[3]>0||x.b[4]>0)).length;
  return{...r,cash:sumCodes(cashCodes),bankUnrec,bankUnrecCount,rec,pay,out,inp,gst:out-inp,tdsPayable,gm:sales?(sales-purch)/sales:null,nm:r.inc?r.profit/r.inc:null,currRatio:currL>0?currA/currL:null,debtorDays,creditorDays,prevProfit,prevInc,expBreak,bsA:rb.A,bsL:rb.L,bsQ:rb.Q+rb.profit,draftsCount,g2bMismatch,overdueCount};
},
dailySummary(day){const dt=day||today(),d=D(),es=(d.entries||[]).filter(e=>isPostedEntry(e)&&e.date===dt&&!e.revOf&&!e.revBy);let sales=0,purchases=0,receipts=0,payments=0,expenses=0;
es.forEach(e=>{if(e.type==='SALES')sales+=e.total;else if(e.type==='PURCHASE')purchases+=e.total;else if(e.type==='RECEIPT')receipts+=e.total;else if(e.type==='PAYMENT')payments+=e.total;if(e.src==='expense'||e.type==='PURCHASE')expenses+=e.lines.filter(l=>{const a=acct(l.c);return a&&a.type==='E'}).reduce((s,l)=>s+l.dr,0)});
return{day:dt,todayCount:es.length,draftCount:(d.drafts||[]).length,postedCount:(d.entries||[]).filter(e=>isPostedEntry(e)&&!e.revOf&&!e.revBy).length,sales,purchases,receipts,payments,expenses}},
preview(text){need('write');const d=D(),rows=parseCSV(text),h=rows.shift().map(x=>x.toLowerCase()),ix=k=>h.indexOf(k);if(['ref','date','account','debit','credit'].some(k=>ix(k)<0))throw Error('Header row must be: ref,date,account,debit,credit,narration');const g={};
rows.forEach((r,n)=>{const k=r[ix('ref')];(g[k]??={ref:k,date:isoD(r[ix('date')]),narr:r[ix('narration')]||'',lines:[],errs:[]}).lines.push({n:n+2,a:r[ix('account')],dr:r[ix('debit')],cr:r[ix('credit')]})});
const gs=Object.values(g).map(x=>{let dr=0,cr=0;x.pl=x.lines.map(l=>{const a=d.acc.find(a=>a.code==l.a)||d.acc.find(a=>a.name.toLowerCase()==(l.a||'').toLowerCase());if(!a)x.errs.push('Row '+l.n+': account "'+l.a+'" not found');const p=Math.round(Number(l.dr||0)*100),q=Math.round(Number(l.cr||0)*100);if(isNaN(p)||isNaN(q))x.errs.push('Row '+l.n+': amount is not a number');dr+=p;cr+=q;return{c:a&&a.code,dr:p,cr:q}});
if(!x.date)x.errs.push('Date is invalid');else if(d.set.lock&&x.date<=d.set.lock)x.errs.push('Date is in a locked period');if(dr!==cr)x.errs.push('Entry does not balance ('+dr/100+' vs '+cr/100+')');return x});
return{groups:gs,dupe:d.imports.some(i=>i.h===hs(text)&&!i.undone)}},
async importConfirm(text,fileObj){
  need('write');ensureSchema();
  const p=B.preview(text);
  if(p.dupe)throw Error('This file was already imported. Nothing was posted twice.');
  const batchId=uid();
  let uploaded=null;
  if(fileObj){
    uploaded=await SS().uploadFile({userId:S().uid,featureName:'imports',itemId:batchId,file:fileObj});
  }
  const ids=[];
  let batch;
  try{
    for(const x of p.groups.filter(g=>!g.errs.length)){
      const posted=await B.post({date:x.date,type:'JOURNAL',narr:x.narr||'Imported '+x.ref,ref:x.ref,src:'import',lines:x.pl});
      ids.push(posted.id);
    }
    batch=await SD().createImportBatch(ownerUid(),{id:batchId,h:hs(text),ids,undone:false,filePath:uploaded?uploaded.path:'',fileName:uploaded?uploaded.name:''});
  }catch(err){
    if(uploaded&&uploaded.path){try{await SS().deleteFile(S().uid,uploaded.path)}catch{}}
    throw err;
  }
  D().imports.push(batch);
  audit('IMPORT','batch',batch.id,null,{posted:ids.length,file:uploaded?uploaded.name:''});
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
  if(b.id)await SD().markImportBatchUndone(ownerUid(),b.id);
  b.undone=true;save();
}};
const A32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',b32e=b=>{let s='',x=0,n=0;for(const y of b){x=x<<8|y;n+=8;while(n>=5){s+=A32[x>>>n-5&31];n-=5}x&=(1<<n)-1}return s},b32d=s=>{let x=0,n=0;const o=[];for(const c of s){x=x<<5|A32.indexOf(c);n+=5;if(n>=8){o.push(x>>>n-8&255);n-=8;x&=(1<<n)-1}}return new Uint8Array(o)};
const totp=async(sec,t)=>{const k=await crypto.subtle.importKey('raw',b32d(sec),{name:'HMAC',hash:'SHA-1'},false,['sign']),c=new DataView(new ArrayBuffer(8));c.setUint32(4,Math.floor(t/3e4));const h=new Uint8Array(await crypto.subtle.sign('HMAC',k,c.buffer)),o=h[19]&15;return String(((h[o]&127)<<24|h[o+1]<<16|h[o+2]<<8|h[o+3])%1e6).padStart(6,'0')};
const okTotp=async(sec,code)=>{for(const d of[-1,0,1])if(await totp(sec,Date.now()+d*3e4)===code)return true;return false};
const curUserObj=()=>isPlatform()?db.platform.admins[S().uid]:db.users[S().uid];
Object.assign(B,{
setMyName(name){const u=curUserObj();if(u)u.name=String(name||'').trim();},
mfaState:()=>!!curUserObj().mfa,mfaStart(){const s=b32e(crypto.getRandomValues(new Uint8Array(20)));curUserObj().pend=s;save();return s},
async mfaOn(code){const u=curUserObj();if(!u.pend||!await okTotp(u.pend,code))throw Error('That code is incorrect');u.mfa=u.pend;delete u.pend;audit('MFA','user',u.id,false,true);save()},
async addParty(f){
  need('write');ensureSchema();
  if(!f.name)throw Error('Enter a name');
  if(f.gstin&&!GSTIN.test(f.gstin))throw Error('GSTIN format is invalid');
  const saved=await SD().createParty(ownerUid(),f);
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
  const saved=await SD().createRecurringSchedule(ownerUid(),f);
  (D().rec??=[]).push(saved);
  save();
},
runDueOnce(){if(dueCheckedForSession)return Promise.resolve(0);dueCheckedForSession=true;return this.runDue();},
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
        if(r.id)await SD().updateRecurringNextDate(ownerUid(),r.id,r.next);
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
async bankImport(text,ac,fileObj){
  need('write');ensureSchema();
  const b=D().bank??=[],rows=[];
  if(/<STMTTRN/i.test(text))(text.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi)||[]).forEach(x=>{const g=k=>(x.match(new RegExp('<'+k+'>([^<\\r\\n]*)','i'))||[])[1]||'',t=g('DTPOSTED');rows.push([t.slice(0,4)+'-'+t.slice(4,6)+'-'+t.slice(6,8),g('NAME')||g('MEMO'),Math.round(parseFloat(g('TRNAMT'))*100)])});
  else{const r=parseCSV(text),h=r.shift().map(x=>x.toLowerCase()),i=k=>h.findIndex(x=>x.includes(k)),dc=i('desc')>=0?i('desc'):i('narr');r.forEach(c=>rows.push([isoD(c[i('date')]),c[dc]||'',Math.round((i('amount')>=0?Number(c[i('amount')]):Number(c[i('credit')]||0)-Number(c[i('debit')]||0))*100)]))}
  const seen={};const toInsert=[];
  rows.forEach(([date,desc,amt])=>{const base=ac+date+desc+amt,o=seen[base]=(seen[base]||0)+1,k=hs(base+o);if(!date||isNaN(amt)||b.some(x=>x.k===k)||toInsert.some(x=>x.k===k))return;toInsert.push({k,ac,date,desc,amt,m:null})});
  let uploaded=null;
  if(fileObj&&toInsert.length){
    uploaded=await SS().uploadFile({userId:S().uid,featureName:'bank-statements',itemId:ac,file:fileObj});
    toInsert.forEach(row=>{row.filePath=uploaded.path;row.fileName=uploaded.name});
  }
  let inserted;
  try{
    inserted=await SD().createBankTransactions(ownerUid(),toInsert);
  }catch(err){
    if(uploaded&&uploaded.path){try{await SS().deleteFile(S().uid,uploaded.path)}catch{}}
    throw err;
  }
  b.push(...inserted);
  audit('BANKIMPORT','bank',ac,null,{n:inserted.length,file:uploaded?uploaded.name:''});
  save();return inserted.length;
},
async bankMatch(ac){
  need('write');ensureSchema();
  const d=D(),used=new Set((d.bank||[]).map(x=>x.m).filter(Boolean));
  const updates=[];
  (d.bank||[]).filter(x=>x.ac==ac&&!x.m).forEach(x=>{const e=d.entries.find(e=>!used.has(e.id)&&Math.abs(Date.parse(e.date)-Date.parse(x.date))<=7*864e5&&e.lines.some(l=>l.c==ac&&l.dr-l.cr==x.amt));if(e){used.add(e.id);updates.push([x,e.id])}});
  await Promise.all(updates.map(([x,eid])=>SD().updateBankMatch(ownerUid(),x.k,eid)));
  updates.forEach(([x,eid])=>{x.m=eid});
  save();return updates.length;
},
async bankRule(f){
  need('write');ensureSchema();
  if(!f.k)throw Error('Enter the text to look for');
  const saved=await SD().createBankRule(ownerUid(),f);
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
    await SD().updateBankMatch(ownerUid(),x.k,e.id);
    x.m=e.id;n++;
  }
  save();return n;
},
async tdsPay(f){need('write');ensureSchema();const a=P(f.amt);return f.rec?await B.post({date:f.date,type:'RECEIPT',party:f.party,narr:'TDS deducted by customer',k:'R-',ka:a,lines:[{c:await B.ensureCoreAcct('1210','A','TDS Receivable',/\btds\b/i),dr:a,cr:0},{c:await B.ensureTradeReceivablesAcct(),dr:0,cr:a}]}):await B.post({date:f.date,type:'PAYMENT',narr:'TDS challan '+(f.ch||''),lines:[{c:await B.ensureCoreAcct('2120','L','TDS Payable',/\btds\b/i),dr:a,cr:0},{c:f.bank||await B.ensureCashBankAcct(),dr:0,cr:a}]})},
async g2bImport(t,fileObj){
  need('write');ensureSchema();
  const j=JSON.parse(t),o=[];
  ((j.data||j).docdata||j.data||{}).b2b?.forEach(s=>s.inv.forEach(i=>{const it=i.items||[i],sm=k=>it.reduce((a,x)=>a+Math.round((x[k]||0)*100),0);o.push({g:s.ctin,n:i.inum,tx:sm('txval'),tax:sm('igst')+sm('cgst')+sm('sgst')})}));
  if(!o.length)throw Error('No B2B invoices found in this GSTR-2B file');
  const oldPaths=[...new Set((D().g2b||[]).map(r=>r.filePath).filter(p=>isFilePath(p)))];
  let uploaded=null;
  if(fileObj){
    uploaded=await SS().uploadFile({userId:S().uid,featureName:'gstr2b',itemId:uid(),file:fileObj});
  }
  let saved;
  try{
    saved=await SD().replaceGstr2bRecords(ownerUid(),o,uploaded);
  }catch(err){
    if(uploaded&&uploaded.path){try{await SS().deleteFile(S().uid,uploaded.path)}catch{}}
    throw err;
  }
  if(oldPaths.length){try{await SS().deleteFiles(S().uid,oldPaths)}catch{}}
  D().g2b=saved;
  audit('GSTR2B','import',null,null,{n:saved.length,file:uploaded?uploaded.name:''});
  save();return saved.length;
},
g2bMatch(){const d=D(),pu=d.entries.filter(e=>e.type=='PURCHASE'&&e.meta),out=[],used=new Set();(d.g2b||[]).forEach(r=>{const e=pu.find(e=>e.gstin==r.g&&e.meta.inv==r.n);if(!e)return out.push([r.g,r.n,'Extra in GSTR-2B, not in books',Pp(r.tx),Pp(r.tax)]);used.add(e.id);const tx=e.meta.c+e.meta.s+e.meta.i;out.push([r.g,r.n,e.meta.tx==r.tx&&tx==r.tax?'Matched':'Mismatch: books '+inr(e.meta.tx)+' taxable, '+inr(tx)+' tax',Pp(r.tx),Pp(r.tax)])});pu.filter(e=>!used.has(e.id)).forEach(e=>out.push([e.gstin||'',e.meta.inv||e.no,'Missing in GSTR-2B: hold the credit',Pp(e.meta.tx),Pp(e.meta.c+e.meta.s+e.meta.i)]));return out},
async saveSheet(f){
  need('write');ensureSchema();
  const u=(f.url||'').trim();
  if(u&&!/^https:\/\/script\.google\.com\/macros\/s\//i.test(u))throw Error('Enter a valid Google Apps Script Web App URL (https://script.google.com/macros/s/...)');
  await SD().updateWorkspace(ownerUid(),{sheet_url:u,sheet_auto:!!f.auto,sheet_last_error:''});
  const s=D().set;s.sheetUrl=u;delete s.sheetSecret;
  if(f.secret!==undefined)ui.sheetSecret=(f.secret||'').trim();
  s.sheetAuto=!!f.auto;s.sheetLastError='';
  audit('SHEET_CFG','tenant',S().tid,null,{connected:!!u,auto:!!f.auto});save();
},
sheetPayload(){const d=D(),accMap=Object.fromEntries(d.acc.map(a=>[a.code,a.name])),stName=(STATES.find(x=>x[0]==d.set.state)||[])[1]||d.set.state;
const num=v=>{const n=Number(v);return Number.isFinite(n)?Math.round(n*100)/100:0};
const fmtDt=s=>/^\d{4}-\d{2}-\d{2}$/.test(String(s||''))?String(s).split('-').reverse().join('-'):String(s||'');
const posLbl=code=>{if(!code)return'';const found=STATES.find(x=>x[0]===String(code));return found?found[0]+' - '+found[1]:String(code)};
const m=B.bal(),sum=t=>d.acc.filter(a=>a.type==t).reduce((s,a)=>s+B.net(a,m),0),inc=sum('I'),exp=sum('E'),g=c=>m[c]||{dr:0,cr:0},nd=c=>g(c).dr-g(c).cr,nc=c=>-nd(c),out=nc('2100')+nc('2101')+nc('2102'),inp=nd('1200')+nd('1201')+nd('1202');
const vouchers=d.entries.map(e=>{
  const meta=e.meta||{};
  const gstAmt=num((meta.c||0)+(meta.s||0)+(meta.i||0))/100;
  const taxable=meta.tx!=null?num(meta.tx)/100:num(e.total)/100;
  const tdsAmt=meta.tds!=null?num(meta.tds)/100:0;
  return[e.no,fmtDt(e.date),VT[e.type]||e.type,e.party||'',e.inv||meta.inv||'',num(taxable),num(gstAmt),num(tdsAmt),num(e.total)/100,e.revBy?'Reversed':e.revOf?'Reversal':'Posted',fmtDt(e.due||''),e.narr||''];
});
const entries=[];d.entries.forEach(e=>e.lines.forEach(l=>entries.push([e.no,fmtDt(e.date),String(l.c),accMap[l.c]||String(l.c),e.party||'',num(l.dr)/100,num(l.cr)/100,e.revBy?'Reversed':e.revOf?'Reversal':'Posted',e.narr||''])));
const accounts=d.acc.map(a=>[String(a.code),a.name,TY[a.type]||a.type,a.sys?'Yes':'No',a.on?'Active':'Inactive']);
const gstr1=d.entries.filter(e=>e.type=='SALES'&&e.meta).map(e=>{
  const meta=e.meta||{},tx=num(meta.tx)/100,c=num(meta.c)/100,s=num(meta.s)/100,i=num(meta.i)/100;
  return[e.inv||meta.inv||e.no,fmtDt(e.date),e.party||'',e.gstin||'',posLbl(e.pos),tx,c,s,i,num((tx+c+s+i)*100)/100];
});
const tds=d.entries.filter(e=>e.meta&&e.meta.sec).map(e=>['Q'+(((+String(e.date).slice(5,7)+8)%12/3|0)+1),fmtDt(e.date),e.party||'',e.meta.sec,num(e.meta.tx)/100,num(e.meta.tds)/100]);
const parties=(d.par||[]).map(p=>[p.name,p.kind=='C'?'Customer':'Vendor',p.gstin||'']);
const summary=[['Business Name',d.set.name||''],['Home State',d.set.state+' - '+stName],['GSTIN',d.set.gstin||'—'],['PAN',d.set.pan||'—'],['TAN',d.set.tan||'—'],['Accounting Basis',d.set.basis||'Accrual'],['Period Lock Date',d.set.lock?fmtDt(d.set.lock):'Unlocked'],['Total Vouchers',vouchers.length],['Total Ledger Lines',entries.length],['Total Accounts',accounts.length],['Cash & Bank (INR)',num((nd('1000')+nd('1010'))/100)],['Total Income (INR)',num(inc/100)],['Total Expenses (INR)',num(exp/100)],['Net Profit (INR)',num((inc-exp)/100)],['Receivables (INR)',num(nd('1100')/100)],['Payables (INR)',num(nc('2000')/100)],['Output GST (INR)',num(out/100)],['Input Tax Credit (INR)',num(inp/100)],['Net GST Payable (INR)',num((out-inp)/100)],['Last Synced',new Date().toLocaleString('en-IN')]];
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
}catch(err){ui.sheetTesting=false;const msg='Could not reach Google Sheets Web App proxy. Please verify the URL and server connection.';d.set.sheetLastError=msg;if(d.schemaReady!==false)SD().updateWorkspace(ownerUid(),{sheet_last_error:msg}).catch(()=>{});save();throw Error(msg)}
ui.sheetTesting=false;
if(!res.ok||j.ok!==true){const msg=j.error||'Apps Script Web App did not return a valid JSON status (HTTP '+res.status+'). Update the script with doGet() & doPost() and deploy a new version.';d.set.sheetLastError=msg;if(j.code==='MISSING_DOGET'||j.code==='MISSING_DOPOST')ui.showGsCode=true;if(d.schemaReady!==false)SD().updateWorkspace(ownerUid(),{sheet_last_error:msg}).catch(()=>{});save();throw Error(msg)}
d.set.sheetLastError='';if(d.schemaReady!==false)SD().updateWorkspace(ownerUid(),{sheet_last_error:''}).catch(()=>{});save();notify((j.service||'Google Sheets Web App')+' connected and verified',1);return j},
async syncSheet(silent=false){need('write');const d=D();if(!d.set.sheetUrl)throw Error('Paste your Google Apps Script Web App URL and click Save connection first');
const token=await getSupabaseAccessToken();
if(!token){if(!silent)throw Error('Sign in with a verified Supabase account to sync to Google Sheets.');return null}
const payload=B.sheetPayload();ui.sheetSyncing=true;if(!silent)render();
let res,txt='',j={};
try{
  res=await fetch('/api/sheets/sync',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({url:d.set.sheetUrl,payload})});
  txt=await res.text();try{j=JSON.parse(txt)}catch{}
}catch(err){ui.sheetSyncing=false;const msg='Could not reach Google Sheet proxy. Check your connection and deployment URL.';d.set.sheetLastError=msg;if(d.schemaReady!==false)SD().updateWorkspace(ownerUid(),{sheet_last_error:msg}).catch(()=>{});save();if(!silent)throw Error(msg);render();return null}
ui.sheetSyncing=false;
if(!res.ok||j.ok===false||(j.ok===undefined&&/^\s*</.test(txt))){const msg=j.error||'Google Sheet rejected the sync (HTTP '+res.status+'). Ensure the latest Apps Script is deployed with access set to Anyone.';d.set.sheetLastError=msg;if(j.code==='MISSING_DOGET'||j.code==='MISSING_DOPOST')ui.showGsCode=true;if(d.schemaReady!==false)SD().updateWorkspace(ownerUid(),{sheet_last_error:msg}).catch(()=>{});save();if(!silent)throw Error(msg);render();return null}
d.set.sheetLastSync=Date.now();d.set.sheetLastError='';d.set.sheetLastCounts={vouchers:payload.vouchers.length,entries:payload.entries.length,accounts:payload.accounts.length};
if(d.schemaReady!==false)SD().updateWorkspace(ownerUid(),{sheet_last_sync:d.set.sheetLastSync,sheet_last_error:'',sheet_last_counts:d.set.sheetLastCounts}).catch(()=>{});
audit('SHEET_SYNC','tenant',S().tid,null,d.set.sheetLastCounts);save();
if(!silent)notify('Synced '+payload.vouchers.length+' vouchers, '+payload.entries.length+' entry lines & '+payload.accounts.length+' accounts to Google Sheets',1);
else if(B.signedIn())render();
return j},
publicPlans:()=>db.platform.plans||[],
async clearRecords(){
  need('write');ensureSchema();
  const d=D();
  if((d.entries||[]).length){
    throw Error('Books with posted entries cannot be cleared while the workspace is active. Reverse entries instead to preserve the audit trail.');
  }
  const filePaths=[
    ...(d.drafts||[]).map(x=>x.att),
    ...(d.imports||[]).map(b=>b.filePath),
    ...(d.bank||[]).map(b=>b.filePath),
    ...(d.g2b||[]).map(g=>g.filePath)
  ].filter(p=>isFilePath(p));
  if(filePaths.length){try{await SS().deleteFiles(S().uid,filePaths)}catch{}}
  await SD().clearTransactionRecords(ownerUid());
  d.drafts=[];d.par=[];d.bank=[];d.rules=[];d.rec=[];d.imports=[];d.g2b=[];d.updatedAt=Date.now();save();queueSheetSync();
},
async deleteEntry(id){
  need('write');ensureSchema();
  throw Error('Posted entries cannot be deleted under audit trail rules. Use Reverse instead.');
},
async clearAudit(){
  need('audit');ensureSchema();
  await SD().clearAuditLogs(ownerUid());
  D().audit=[];save();
}
});
let sheetTimer=null;const queueSheetSync=()=>{if(!B.signedIn())return;const d=D();if(!(d.set.sheetUrl&&d.set.sheetAuto))return;clearTimeout(sheetTimer);sheetTimer=setTimeout(()=>B.syncSheet(true).catch(()=>{}),150)};
return B})();

/* ================= FRONTEND ================= */
const $=s=>document.querySelector(s),v=i=>($('#'+i)||{value:''}).value.trim(),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const inr=p=>{const n=p===''||p==null?0:Number(p);const safe=Number.isFinite(n)?Math.round(n):0;const neg=safe<0,a=Math.abs(safe),r=String(Math.floor(a/100));let s=r.length>3?r.slice(0,-3).replace(/\B(?=(\d{2})+(?!\d))/g,',')+','+r.slice(-3):r;return(neg?'-':'')+'₹'+s+'.'+String(a%100).padStart(2,'0')};
const fd=d=>d?d.split('-').reverse().join('-'):'',Pp=p=>({p}),pct=x=>x==null?'—':(x*100).toFixed(1)+'%';
const ui={page:'dash',arg:null,landingPage:'home',lpSection:'home',lpFeatCat:'All',lpFeatSel:'01',lpBusy:false,rep:'pl',from:'',to:'',imp:null,txt:'',msg:null,dlg:null,navOpen:false,heroAnimated:false,openGroups:{},sheetSecret:'',led:{from:'',to:'',acct:'',type:'',q:'',page:1,pageSize:25,loading:false,error:''},ledDraft:{from:'',to:'',acct:'',type:'',q:''},repState:{type:'pl',from:'',to:'',loading:false,error:''},repDraft:{type:'pl',from:'',to:''}};let EX=[];

/* ================= ACCOUNTING HELPERS (PURE, SHARED, READ-ONLY) ================= */
function normAcctType(raw){
  const s=String(raw||'').trim().toUpperCase();
  if(s==='A'||s==='L'||s==='Q'||s==='I'||s==='E')return s;
  if(s==='ASSET'||s==='ASSETS')return'A';
  if(s==='LIABILITY'||s==='LIABILITIES')return'L';
  if(s==='EQUITY'||s==='CAPITAL')return'Q';
  if(s==='INCOME'||s==='REVENUE')return'I';
  if(s==='EXPENSE'||s==='EXPENSES')return'E';
  return s||'U';
}
function normIsoDate(raw){
  const s=String(raw||'').trim();
  if(!s)return'';
  const iso=s.match(/^(\d{4}-\d{2}-\d{2})/);
  if(iso)return iso[1];
  const dmy=s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if(dmy)return`${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return'';
}
function isInputGstAcct(a){
  if(!a)return false;
  const c=String(a.code||'').trim(),n=String(a.name||'');
  return c==='1200'||c==='1201'||c==='1202'||/\binput\s*(cgst|sgst|igst|gst)\b/i.test(n);
}
function isPurchasesAcct(a){
  if(!a)return false;
  const c=String(a.code||'').trim(),n=String(a.name||'');
  if(c==='5000')return true;
  if(/\b(payable|receivable|order|advance|gst|cgst|sgst|igst|tds|inventory|stock|return)\b/i.test(n))return false;
  return/\bpurchase(?:s)?\b|cost\s+of\s+(goods|materials)/i.test(n);
}
const STD_ACCT_META={
  '1000':['Cash in Hand','A'],'1010':['Bank Account','A'],'1100':['Trade Receivables','A'],
  '1200':['Input CGST','A'],'1201':['Input SGST','A'],'1202':['Input IGST','A'],
  '1210':['TDS Receivable','A'],'1500':['Fixed Assets','A'],'1510':['Accumulated Depreciation','A'],
  '2000':['Trade Payables','L'],'2100':['Output CGST','L'],'2101':['Output SGST','L'],
  '2102':['Output IGST','L'],'2110':['GST Payable','L'],'2120':['TDS Payable','L'],
  '2200':['Loans','L'],'3000':['Share Capital','Q'],'3100':['Reserves and Surplus','Q'],
  '3200':['Retained Earnings','Q'],'4000':['Sales','I'],'4100':['Other Income','I'],
  '5000':['Purchases','E'],'5100':['Salaries','E'],'5200':['Rent','E'],
  '5300':['Professional Fees','E'],'5400':['Depreciation','E'],'5900':['Other Expenses','E']
};
function effectiveAcctType(a){
  if(!a)return'U';
  if(isInputGstAcct(a))return'A';
  const c=String(a.code||'').trim();
  const t=normAcctType(a.type);
  if(isPurchasesAcct(a)&&(t==='U'||t==='A'||!t))return'E';
  if((t==='U'||!t)&&STD_ACCT_META[c])return STD_ACCT_META[c][1];
  return t||'U';
}
function isPostedEntry(e){
  if(!e||typeof e!=='object')return false;
  const st=String(e.status||'POSTED').trim().toUpperCase();
  return st==='POSTED';
}
function isCashAcct(a){
  if(!a||String(a.type||'').toUpperCase()!=='A')return false;
  const c=String(a.code||''),n=String(a.name||'');
  if(c==='1000')return true;
  if(c==='1010'||c==='1100'||c==='1200'||c==='1201'||c==='1202'||c==='1210'||c==='1500'||c==='1510')return false;
  return/\b(cash|petty)\b/i.test(n)&&!/bank|clearing/i.test(n);
}
function isBankAcct(a){
  if(!a||String(a.type||'').toUpperCase()!=='A')return false;
  const c=String(a.code||''),n=String(a.name||'');
  if(c==='1010')return true;
  if(c==='1000'||c==='1100'||c==='1200'||c==='1201'||c==='1202'||c==='1210'||c==='1500'||c==='1510')return false;
  return/\b(bank|upi|checking|current\s*account)\b/i.test(n)&&!/receivable|charge|fee/i.test(n);
}
function isCashBankAcct(a){
  return isCashAcct(a)||isBankAcct(a);
}
function isReceivableAcct(a){
  if(!a||String(a.type||'').trim().toUpperCase()!=='A')return false;
  const c=String(a.code||'').trim(),n=String(a.name||'');
  if(c==='1100')return true;
  if(c==='1000'||c==='1010'||c==='1200'||c==='1201'||c==='1202'||c==='1210'||c==='1500'||c==='1510')return false;
  return/\b(receivable|debtor)s?\b/i.test(n)&&!/\btds\b/i.test(n);
}
function getCashBankAccts(acc){
  const active=(acc||[]).filter(a=>a&&a.on&&String(a.type||'').trim().toUpperCase()==='A');
  const isExcludedAsset=a=>{
    const c=String(a.code||'').trim(),n=String(a.name||'');
    if(isReceivableAcct(a))return true;
    if(['1200','1201','1202','1210','1500','1510'].includes(c))return true;
    if(/\b(input\s*(cgst|sgst|igst|gst)|tds\s*receiv|accumulated\s*dep|fixed\s*asset)\b/i.test(n))return true;
    return false;
  };
  const candidates=active.filter(a=>!isExcludedAsset(a));
  const rank=a=>{
    const c=String(a.code||'').trim();
    if(c==='1010')return 0;
    if(c==='1000')return 1;
    if(isCashBankAcct(a))return 2;
    return 3;
  };
  return candidates.sort((a,b)=>rank(a)-rank(b)||String(a.code||'').localeCompare(String(b.code||'')));
}
function isFixedAssetAcct(a){
  if(!a||String(a.type||'').toUpperCase()!=='A')return false;
  const c=String(a.code||''),n=String(a.name||'');
  return c==='1500'||c==='1510'||/\b(fixed\s*asset|accumulated\s*depreciation|machinery|equipment|building|land|vehicle|furniture|computer|plant)\b/i.test(n);
}
function isLoanAcct(a){
  if(!a||String(a.type||'').toUpperCase()!=='L')return false;
  const c=String(a.code||''),n=String(a.name||'');
  return c==='2200'||/\b(loan|borrow|overdraft|mortgage|finance|debenture)\b/i.test(n);
}
function acctBalanceLabel(type,signedBal){
  const t=String(type||'').toUpperCase();
  const drNormal='AE'.includes(t);
  if(signedBal===0)return{text:inr(0),side:'',cls:''};
  const isNatural=signedBal>0;
  const side=drNormal?(isNatural?'Dr':'Cr'):(isNatural?'Cr':'Dr');
  return{text:inr(Math.abs(signedBal)),side,cls:side==='Dr'?'is-dr':'is-cr'};
}
function registerExport(name,head,rows,pdfRows,nc){
  return EX.push({name,head,rows,pdfRows,nc})-1;
}
function sortEntriesChrono(entries){
  return[...(entries||[])].sort((a,b)=>{
    const da=String(a&&a.date||''),db=String(b&&b.date||'');
    if(da!==db)return da<db?-1:1;
    const aa=Number(a&&a.at)||0,ab=Number(b&&b.at)||0;
    if(aa!==ab)return aa-ab;
    return String(a&&a.no||'').localeCompare(String(b&&b.no||''));
  });
}
function computeLedgerIntegrity(entries,accounts){
  const posted=(entries||[]).filter(isPostedEntry);
  const accMap=new Map((accounts||[]).map(a=>[String(a.code),a]));
  const byNo={};
  const dupNos=[];
  const unbalanced=[];
  const unmapped=new Set();
  const revPairs=[];
  posted.forEach(e=>{
    const no=String(e.no||'').trim();
    if(no){byNo[no]=(byNo[no]||0)+1}
    let dr=0,cr=0;
    (e.lines||[]).forEach(l=>{
      const c=String(l&&l.c!=null?l.c:'').trim();
      if(c&&!accMap.has(c))unmapped.add(c);
      dr+=Number.isFinite(Number(l&&l.dr))?Math.round(Number(l.dr)):0;
      cr+=Number.isFinite(Number(l&&l.cr))?Math.round(Number(l.cr)):0;
    });
    if(dr!==cr)unbalanced.push(no||e.id);
    if(e.revBy)revPairs.push(no);
  });
  Object.entries(byNo).forEach(([no,cnt])=>{if(cnt>1)dupNos.push(`${no} (×${cnt})`)});
  return{dupNos,unbalanced,unmapped:[...unmapped],revCount:revPairs.length,hasIssues:dupNos.length>0||unbalanced.length>0||unmapped.size>0};
}
function buildAccountsByCode(accounts,m){
  const map=new Map();
  (accounts||[]).forEach(a=>{
    const code=String(a.code||'').trim();
    if(!code)return;
    const effType=effectiveAcctType(a);
    map.set(code,{...a,code,type:effType});
  });
  if(m){
    Object.keys(m).forEach(rawCode=>{
      const code=String(rawCode||'').trim();
      if(code&&!map.has(code)&&(m[rawCode].dr||m[rawCode].cr)){
        const std=STD_ACCT_META[code];
        map.set(code,{code,name:std?std[0]:'Unmapped ('+code+')',type:std?std[1]:'U',on:false,unmapped:!std});
      }
    });
  }
  return[...map.values()].sort((a,b)=>String(a.code).localeCompare(String(b.code),undefined,{numeric:true}));
}
function classifyPnLIncome(a){
  const c=String(a.code||'').trim(),n=String(a.name||'');
  if(c==='4000'||(/\bsales\b|revenue|turnover/i.test(n)&&!/other\s*income|return/i.test(n)))return'Sales';
  return'Other Income';
}
function classifyPnLExpense(a){
  const c=String(a.code||'').trim(),n=String(a.name||'');
  if(isPurchasesAcct(a))return'Purchases';
  if(c==='5200'||/\brent\b/i.test(n))return'Rent';
  if(c==='5100'||/\b(salar|wages|payroll|staff\s*cost|employee)\b/i.test(n))return'Salaries';
  if(c==='5300'||/\b(professional\s*fees?|audit\s*fees?|consultancy|legal\s*fees?)\b/i.test(n))return'Professional Fees';
  if(c==='5400'||/\bdepreciation\b/i.test(n))return'Depreciation';
  return'Other Expenses';
}
function buildProfitAndLoss(from,to){
  const m=B.bal(from,to);
  const acc=buildAccountsByCode(B.d().acc||[],m);
  const incBuckets={Sales:[], 'Other Income':[]};
  const expBuckets={Purchases:[],Rent:[],Salaries:[],'Professional Fees':[],Depreciation:[],'Other Expenses':[]};
  acc.forEach(a=>{
    const ty=effectiveAcctType(a);
    if(ty==='I'){
      const v=B.net(a,m);
      if(v!==0)incBuckets[classifyPnLIncome(a)].push({code:a.code,name:a.name,amt:v});
    }else if(ty==='E'){
      const v=B.net(a,m);
      if(v!==0)expBuckets[classifyPnLExpense(a)].push({code:a.code,name:a.name,amt:v});
    }
  });
  const mkRows=(keys,buckets)=>keys.map(k=>{
    const items=buckets[k]||[];
    const total=items.reduce((s,x)=>s+x.amt,0);
    return{label:k,total,items};
  });
  const incomeRows=mkRows(['Sales','Other Income'],incBuckets);
  const expenseRows=mkRows(['Purchases','Rent','Salaries','Professional Fees','Depreciation','Other Expenses'],expBuckets);
  const totalIncome=incomeRows.reduce((s,r)=>s+r.total,0);
  const totalExpenses=expenseRows.reduce((s,r)=>s+r.total,0);
  const netProfit=totalIncome-totalExpenses;
  return{incomeRows,expenseRows,totalIncome,totalExpenses,netProfit,from:from||'',to:to||''};
}
function dayBefore(iso){
  if(!iso)return'';
  const dt=new Date(iso+'T00:00:00Z');
  if(isNaN(dt.getTime()))return'';
  dt.setUTCDate(dt.getUTCDate()-1);
  return dt.toISOString().slice(0,10);
}
function classifyBSAsset(a){
  const c=String(a.code||''),n=String(a.name||'');
  if(isCashAcct(a))return'Cash';
  if(isBankAcct(a))return'Bank';
  if(c==='1100'||/receivable|debtor/i.test(n)&&!/tds/i.test(n))return'Trade Receivables';
  if(c==='1200'||c==='1201'||c==='1202'||/input\s*(cgst|sgst|igst|gst)/i.test(n))return'Input GST';
  if(isFixedAssetAcct(a))return'Fixed Assets';
  return'Other Assets';
}
function classifyBSLiab(a){
  const c=String(a.code||''),n=String(a.name||'');
  if(c==='2000'||/trade\s*payable|creditor|accounts?\s*payable/i.test(n))return'Trade Payables';
  if(c==='2100'||c==='2101'||c==='2102'||c==='2110'||/output\s*(cgst|sgst|igst|gst)|\bgst\s*payable\b/i.test(n))return'Output GST';
  if(c==='2120'||/\btds\b/i.test(n))return'TDS Payable';
  return'Other Liabilities';
}
function buildBalanceSheet(from,to){
  const mCum=B.bal(null,to);
  const acc=buildAccountsByCode(B.d().acc||[],mCum);
  const mCur=B.bal(from,to);
  const sumProfit=m=>acc.reduce((s,a)=>{const ty=effectiveAcctType(a);return ty==='I'?s+B.net(a,m):ty==='E'?s-B.net(a,m):s},0);
  const currentProfit=sumProfit(mCur);
  const priorEnd=from?dayBefore(normIsoDate(from)):'';
  const priorProfit=priorEnd?sumProfit(B.bal(null,priorEnd)):0;
  const assetBuckets={Cash:[],Bank:[],'Trade Receivables':[],'Input GST':[],'Fixed Assets':[],'Other Assets':[]};
  const liabBuckets={'Trade Payables':[],'Output GST':[],'TDS Payable':[],'Other Liabilities':[]};
  const shareCapItems=[];
  const retainedItems=[];
  acc.forEach(a=>{
    const v=B.net(a,mCum);
    if(v===0)return;
    const ty=effectiveAcctType(a);
    if(ty==='A'){
      assetBuckets[classifyBSAsset(a)].push({code:a.code,name:a.name,amt:v});
    }else if(ty==='L'){
      liabBuckets[classifyBSLiab(a)].push({code:a.code,name:a.name,amt:v});
    }else if(ty==='Q'){
      const isSC=String(a.code)==='3000'||/\bshare\s*capital|capital\b/i.test(String(a.name||''));
      if(isSC)shareCapItems.push({code:a.code,name:a.name,amt:v});
      else retainedItems.push({code:a.code,name:a.name,amt:v});
    }
  });
  if(priorProfit!==0){
    retainedItems.push({code:'',name:'Prior Period Profit / (Loss)',amt:priorProfit});
  }
  const mkRows=(keys,buckets)=>keys.map(k=>{
    const items=buckets[k]||[];
    return{label:k,total:items.reduce((s,x)=>s+x.amt,0),items};
  });
  const assetRows=mkRows(['Cash','Bank','Trade Receivables','Input GST','Fixed Assets','Other Assets'],assetBuckets);
  const liabRows=mkRows(['Trade Payables','Output GST','TDS Payable','Other Liabilities'],liabBuckets);
  const totalAssets=assetRows.reduce((s,r)=>s+r.total,0);
  const totalLiabilities=liabRows.reduce((s,r)=>s+r.total,0);
  const shareCapital=shareCapItems.reduce((s,x)=>s+x.amt,0);
  const retainedEarnings=retainedItems.reduce((s,x)=>s+x.amt,0);
  const equityRows=[
    {label:'Share Capital',total:shareCapital,items:shareCapItems},
    {label:'Retained Earnings',total:retainedEarnings,items:retainedItems},
    {label:'Current Period Profit',total:currentProfit,items:[]}
  ];
  const totalEquity=shareCapital+retainedEarnings+currentProfit;
  const totalLiabEq=totalLiabilities+totalEquity;
  const diff=totalAssets-totalLiabEq;
  return{assetRows,liabRows,equityRows,totalAssets,totalLiabilities,totalEquity,totalLiabEq,currentProfit,priorProfit,diff,balanced:diff===0,from:from||'',to:to||''};
}
function buildTrialBalance(from,to){
  const m=B.bal(null,to);
  const acc=buildAccountsByCode(B.d().acc||[],m);
  let totalDr=0,totalCr=0;
  const rows=[];
  acc.forEach(a=>{
    const x=m[String(a.code)]||{dr:0,cr:0};
    const net=x.dr-x.cr;
    if(net===0&&x.dr===0&&x.cr===0)return;
    const drBal=Math.max(net,0);
    const crBal=Math.max(-net,0);
    totalDr+=drBal;
    totalCr+=crBal;
    rows.push({code:a.code,name:a.name,type:TY[a.type]||'Unmapped',dr:drBal,cr:crBal,rawDr:x.dr,rawCr:x.cr});
  });
  const diff=totalDr-totalCr;
  return{rows,totalDr,totalCr,diff,balanced:diff===0,from:from||'',to:to||''};
}
function buildDirectCashFlow(from,to){
  const d=B.d(),acc=d.acc||[],accMap=new Map(acc.map(a=>[String(a.code),a]));
  const cashCodes=new Set(acc.filter(isCashBankAcct).map(a=>String(a.code)));
  const entries=sortEntriesChrono((d.entries||[]).filter(isPostedEntry));
  let opening=0,closingLedger=0;
  const operating=[],investing=[],financing=[];
  let totalInflow=0,totalOutflow=0;
  const pushAgg=(arr,key,label,amt)=>{
    if(!amt)return;
    const ex=arr.find(x=>x.key===key);
    if(ex)ex.amt+=amt;
    else arr.push({key,label,amt});
  };
  const classifyCounter=(acctObj,code)=>{
    if(!acctObj)return'operating';
    const ty=String(acctObj.type||'').toUpperCase();
    if(ty==='Q'||isLoanAcct(acctObj))return'financing';
    if(isFixedAssetAcct(acctObj))return'investing';
    return'operating';
  };
  const fIso=normIsoDate(from),tIso=normIsoDate(to);
  entries.forEach(e=>{
    const dt=normIsoDate(e.date);
    const lines=e.lines||[];
    let cashDelta=0;
    const nonCash=[];
    lines.forEach(l=>{
      const c=String(l&&l.c!=null?l.c:(l&&l.code!=null?l.code:'')).trim();
      const dr=Number.isFinite(Number(l.dr))?Math.round(Number(l.dr)):0;
      const cr=Number.isFinite(Number(l.cr))?Math.round(Number(l.cr)):0;
      if(cashCodes.has(c))cashDelta+=(dr-cr);
      else nonCash.push({c,dr,cr,signed:cr-dr});
    });
    if((!tIso||dt<=tIso))closingLedger+=cashDelta;
    if(fIso&&dt<fIso){opening+=cashDelta;return}
    if(tIso&&dt>tIso)return;
    if(cashDelta===0)return;
    if(cashDelta>0)totalInflow+=cashDelta;
    else totalOutflow+=Math.abs(cashDelta);
    const sumSigned=nonCash.reduce((s,x)=>s+x.signed,0);
    const totalWeight=nonCash.reduce((s,x)=>s+Math.abs(x.signed),0)||0;
    if(!nonCash.length||!totalWeight){
      pushAgg(operating,'misc','Other operating cash movement',cashDelta);
      return;
    }
    const exactMatch=sumSigned===cashDelta;
    let allocated=0;
    nonCash.forEach((nc,idx)=>{
      const acctObj=accMap.get(nc.c);
      const bucketName=classifyCounter(acctObj,nc.c);
      const bucket=bucketName==='financing'?financing:bucketName==='investing'?investing:operating;
      const isLast=idx===nonCash.length-1;
      const share=exactMatch?nc.signed:(isLast?(cashDelta-allocated):Math.round(cashDelta*(nc.signed/totalWeight)));
      allocated+=share;
      const labelBase=acctObj?acctObj.name:('Account '+nc.c);
      const dirLabel=share>=0?'Receipts / Inflow — '+labelBase:'Payments / Outflow — '+labelBase;
      pushAgg(bucket,nc.c+':'+(share>=0?'in':'out'),dirLabel,share);
    });
  });
  const opTotal=operating.reduce((s,x)=>s+x.amt,0);
  const invTotal=investing.reduce((s,x)=>s+x.amt,0);
  const finTotal=financing.reduce((s,x)=>s+x.amt,0);
  const netCashFlow=opTotal+invTotal+finTotal;
  const closing=opening+netCashFlow;
  return{opening,totalInflow,totalOutflow,operating,investing,financing,opTotal,invTotal,finTotal,netCashFlow,closing,closingLedger,matched:closing===closingLedger,cashCount:cashCodes.size,from:from||'',to:to||''};
}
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
const notifyToast=(t,ok=0,durationMs=TOAST_DURATION_MS)=>{
  const ms=Math.max(1000,Number(durationMs)||TOAST_DURATION_MS);
  ui.msg={id:++toastSeq,t,ok,durationMs:ms,expiresAt:Date.now()+ms};
  scheduleToastDismiss(ui.msg);
  renderToast();
};
const askConfirm=(t,fn)=>{ui.dlg={type:'confirm',t,fn};render()};
const askPrompt=(t,val,fn)=>{ui.dlg={type:'prompt',t,val:val||'',fn};render()};
const dlgDone=ok=>{const d=ui.dlg;ui.dlg=null;if(d&&d.type==='expcat'){renderModal();return}if(!d||!ok)return render();const val=d.type=='prompt'?v('dlg-in'):true;render();if(d.type=='prompt'&&!val)return;act(()=>d.fn(val))};

const msgBox=()=>ui.msg?`<div class="msg ${ui.msg.ok?'ok':''}"><span>${esc(ui.msg.t)}</span><button type="button" class="o s" onclick="dismissToast()">Dismiss</button></div>`:'';

function renderModal(){
  const mr=$('#modal-root');
  if(!ui.dlg){mr.hidden=true;mr.setAttribute('aria-hidden','true');mr.innerHTML='';mr.onclick=null;return}
  mr.hidden=false;mr.setAttribute('aria-hidden','false');
  mr.onclick=null;
  if(ui.dlg.type==='expcat'){
    mr.onclick=e=>{if(e.target===mr)closeExpCatPicker()};
    const initQ=String(ui.dlg.q||'');
    mr.innerHTML=`<div class="dlg expcat-modal" role="dialog" aria-modal="true" aria-label="Choose expense category">
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 12px">
        <h3 style="margin:0">Choose expense category</h3>
        <button type="button" class="o s" onclick="closeExpCatPicker()">Close</button>
      </div>
      <input id="expcat-search" type="text" value="${esc(initQ)}" placeholder="Search Chart of accounts..." autocomplete="off" oninput="filterExpCatPicker(this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();const first=document.querySelector('#expcat-list .expcat-item');if(first)first.click()}">
      <div id="expcat-list" class="expcat-list">${renderExpCatListHtml(initQ)}</div>
      <div class="row" style="justify-content:flex-end;margin:14px 0 0">
        <button type="button" class="o" onclick="closeExpCatPicker()">Cancel</button>
      </div>
    </div>`;
    const sinp=$('#expcat-search');if(sinp){sinp.focus();sinp.setSelectionRange(sinp.value.length,sinp.value.length)}
    return;
  }
  if(ui.dlg.type==='file'){
    const safeUrl=/^https?:\/\//i.test(ui.dlg.url||'')?ui.dlg.url:'';
    const preview=ui.dlg.isImage&&safeUrl?`<img src="${esc(safeUrl)}" alt="${esc(ui.dlg.name||'Attachment')}" referrerpolicy="no-referrer" style="max-width:100%;max-height:60vh;border-radius:10px;border:1px solid var(--border);margin:12px 0;display:block">`:`<p class="m" style="margin:12px 0">Private file signed link ready. It expires in 1 hour.</p>`;
    mr.innerHTML=`<div class="dlg" role="dialog" aria-modal="true"><h3>${esc(ui.dlg.t||'File attachment')}</h3><div class="m" style="font-size:12px;word-break:break-all">${esc(ui.dlg.name||'')}</div>${preview}<div class="row" style="justify-content:flex-end;margin-top:16px">${safeUrl?`<a class="btn o" href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer">Open / Download</a>`:''}<button type="button" onclick="dlgDone(0)">Close</button></div></div>`;
    return;
  }
  mr.innerHTML=`<div class="dlg" role="dialog" aria-modal="true"><h3>${esc(ui.dlg.t)}</h3>${ui.dlg.type=='prompt'?`<input id="dlg-in" value="${esc(ui.dlg.val)}" onkeydown="if(event.key==='Enter')dlgDone(1)">`:''}<div class="row" style="justify-content:flex-end;margin-top:16px"><button type="button" class="o" onclick="dlgDone(0)">Cancel</button><button type="button" onclick="dlgDone(1)">Confirm</button></div></div>`;
  const inp=$('#dlg-in');if(inp){inp.focus();inp.select()}
}

function uploadDraftAttachment(input,featureName,targetInputId,itemId){
  const f=input&&input.files&&input.files[0];
  if(!f)return;
  const metaBox=$('#att-meta-'+targetInputId);
  if(!f.size||f.size<=0){
    const msg='Selected file is empty. Please choose a file with content.';
    if(metaBox)metaBox.innerHTML=`<span class="err" style="font-size:12px">${esc(msg)}</span>`;
    notify(msg);
    input.value='';
    return;
  }
  if(f.size>MAX_IMPORT_BYTES){
    const msg='File exceeds the 10 MB limit.';
    if(metaBox)metaBox.innerHTML=`<span class="err" style="font-size:12px">${esc(msg)}</span>`;
    notify(msg);
    input.value='';
    return;
  }
  ui.uploadingFiles=(ui.uploadingFiles||0)+1;
  input.disabled=true;
  if(metaBox)metaBox.innerHTML=`<span class="m" style="font-size:12px">Uploading ${esc(f.name)}...</span>`;
  (async()=>{
    try{
      if(!B.signedIn())throw Error('Sign in with your Supabase account to upload files.');
      const uidVal=B.me().id;
      const prev=v(targetInputId);
      const res=await SS().uploadFile({userId:uidVal,featureName,itemId:itemId||undefined,file:f});
      ui.attNames=ui.attNames||{};
      ui.attNames[res.path]=res.name;
      const field=$('#'+targetInputId);
      if(field)field.value=res.path;
      if(prev&&isFilePath(prev)&&prev!==res.path){try{await SS().deleteFile(uidVal,prev)}catch{}}
      notify('Uploaded '+res.name,1);
      renderAttachmentHint(targetInputId,res.path,res.name);
    }catch(e){
      const msg=(e&&e.message)||'File upload failed.';
      if(metaBox)metaBox.innerHTML=`<span class="err" style="font-size:12px">${esc(msg)}</span>`;
      notify(msg);
    }finally{
      ui.uploadingFiles=Math.max(0,(ui.uploadingFiles||1)-1);
      if(input){input.disabled=false;input.value='';}
    }
  })();
}

function renderAttachmentHint(inputId,filePath,fileName){
  const box=$('#att-meta-'+inputId);
  if(!box)return;
  if(!isFilePath(filePath)){box.innerHTML='';return}
  const label=fileName||(ui.attNames&&ui.attNames[filePath])||SS().fileNameFromPath(filePath);
  const canDel=filePath.startsWith(B.me().id+'/');
  box.innerHTML=`<span class="vj-file-chip mono" title="${esc(label)}">${esc(label)}</span> <button type="button" class="o s" data-path="${esc(filePath)}" data-name="${esc(label)}" onclick="viewStoredFile(this.dataset.path,this.dataset.name)">View file</button>${canDel?` <button type="button" class="o s" data-input="${esc(inputId)}" data-path="${esc(filePath)}" onclick="clearFormAttachment(this.dataset.input,this.dataset.path)">Remove</button>`:''}`;
}

function viewStoredFile(filePath,fileName){
  act(async()=>{
    if(!B.signedIn())throw Error('Sign in with your Supabase account to view files.');
    const url=await SS().getSignedUrl(B.me().id,filePath,3600);
    const name=fileName||(ui.attNames&&ui.attNames[filePath])||SS().fileNameFromPath(filePath);
    ui.dlg={type:'file',t:name,name,url,isImage:SS().isImagePath(filePath)};
    renderModal();
  });
}

function clearFormAttachment(inputId,filePath){
  askConfirm('Remove this uploaded file from Storage?',async()=>{
    if(isFilePath(filePath)){await SS().deleteFile(B.me().id,filePath)}
    if(ui.attNames)delete ui.attNames[filePath];
    const field=$('#'+inputId);
    if(field)field.value='';
    renderAttachmentHint(inputId,'','');
    notify('File removed from Storage',1);
  });
}

function confirmDeleteStoredFile(btn){
  const kind=btn.dataset.kind||'',id=btn.dataset.id||'',ac=btn.dataset.ac||'',fp=btn.dataset.path||'',lbl=btn.dataset.label||'this file';
  askConfirm('Delete '+lbl+' from Storage?',async()=>{
    if(kind==='entry')await B.removeEntryFile(id);
    else if(kind==='draft')await B.removeDraftFile(id);
    else if(kind==='import')await B.removeImportFile(id);
    else if(kind==='bank')await B.removeBankFile(ac,fp);
    else if(kind==='g2b')await B.removeGstr2bFile(fp);
    notify('File removed from Storage',1);
  });
}

const storedFileActionBtn=(filePath,fileName,delMeta)=>isFilePath(filePath)?`<button type="button" class="o s" data-path="${esc(filePath)}" data-name="${esc(fileName||'')}" onclick="viewStoredFile(this.dataset.path,this.dataset.name)">View</button>${delMeta?` <button type="button" class="o s" data-kind="${esc(delMeta.kind||'')}" data-id="${esc(delMeta.id||'')}" data-ac="${esc(delMeta.ac||'')}" data-path="${esc(filePath)}" data-label="${esc(delMeta.label||'file')}" onclick="confirmDeleteStoredFile(this)">Remove file</button>`:''}`:'';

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
    {label:'Accounting',ico:ICO.acc,items:[['coa','Chart of accounts'],['vou','Vouchers & journals'],['exp','Expenses & bills'],['drafts','Drafts & pending'],['led','General ledger']]},
    {label:'Banking & Parties',ico:ICO.bk,items:[['bank','Bank reconciliation'],['par','Customers & vendors']]},
    {label:'Tax & Reporting',ico:ICO.tax,items:[['gst','GST & compliance'],['tds','TDS & GSTR-2B'],['rep','Financial reports']]},
    {label:'Administration',ico:ICO.adm,items:[['io','Import & export'],['set','Business settings'],['acctset','Settings'],['bill','Subscription & billing']]}
  ],
  ADMIN:[
    {label:'Overview',ico:ICO.ov,items:[['dash','Business Admin Dashboard'],['audit','Audit logs']]},
    {label:'Administration',ico:ICO.adm,items:[['set','Business settings'],['acctset','Settings']]},
    {label:'Accounting',ico:ICO.acc,items:[['coa','Chart of accounts'],['vou','Vouchers & journals'],['exp','Expenses & bills'],['drafts','Drafts & pending'],['led','General ledger']]},
    {label:'Banking & Parties',ico:ICO.bk,items:[['bank','Bank reconciliation'],['par','Customers & vendors']]},
    {label:'Tax & Reporting',ico:ICO.tax,items:[['gst','GST & compliance'],['tds','TDS & GSTR-2B'],['rep','Reports'],['io','Import & export']]}
  ],
  BOOKKEEPER:[
    {label:'Daily Workspace',ico:ICO.ov,items:[['bkdash','Daily Dashboard'],['vou','New transaction / vouchers'],['exp','Expenses & vendor bills'],['drafts','Drafts & pending']]},
    {label:'Ledgers & Operations',ico:ICO.acc,items:[['led','General ledger'],['coa','Chart of accounts'],['par','Customers & vendors'],['bank','Bank reconciliation']]},
    {label:'Data & History',ico:ICO.tax,items:[['io','Import data'],['hist','Transaction history']]},
    {label:'Preferences',ico:ICO.adm,items:[['acctset','Settings']]}
  ],
  ACCOUNTANT:[
    {label:'Review Workspace',ico:ICO.ov,items:[['cadash','Books overview'],['coa','Chart of accounts'],['lock','Period lock & tax rules']]},
    {label:'Journals & Ledgers',ico:ICO.acc,items:[['vou','Vouchers & journals'],['exp','Expenses & bills'],['drafts','Drafts & pending'],['led','General ledger']]},
    {label:'Statements & Ageing',ico:ICO.tax,items:[['tb','Trial Balance'],['pl','Profit & Loss'],['bs','Balance Sheet'],['cf','Cash Flow & Schedule III'],['par','Receivables & payables ageing']]},
    {label:'Tax & Reconciliation',ico:ICO.bk,items:[['gst','GST & working papers'],['tds','TDS & GSTR-2B'],['bank','Reconciliation review'],['io','Exports & imports']]},
    {label:'Preferences',ico:ICO.adm,items:[['acctset','Settings']]}
  ],
  VIEWER:[
    {label:'Reports Overview',ico:ICO.ov,items:[['vdash','Reports Dashboard']]},
    {label:'Financial Statements',ico:ICO.tax,items:[['pl','Profit & Loss'],['bs','Balance Sheet'],['tb','Trial Balance'],['cf','Cash Flow']]},
    {label:'Ledgers & Tax',ico:ICO.acc,items:[['led','General ledger'],['ar','Receivables ageing'],['ap','Payables ageing'],['taxrep','Tax report']]},
    {label:'Preferences',ico:ICO.adm,items:[['acctset','Settings']]}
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
  led:'Loading General Ledger...',
  rep:'Loading Reports...',tb:'Loading Trial Balance...',pl:'Loading Profit & Loss...',bs:'Loading Balance Sheet...',cf:'Loading Cash Flow...',
  bank:'Loading Banking...',par:'Loading Parties...',ar:'Loading Receivables...',ap:'Loading Payables...',
  tds:'Loading TDS & GSTR-2B...',gst:'Loading GST...',taxrep:'Loading Tax Reports...',io:'Opening Import & Sync...',
  usr:'Loading Users & Roles...',set:'Loading Business Settings...',acctset:'Loading Settings...',bill:'Loading Billing...',lock:'Loading Tax Rules...',audit:'Loading Audit Log...'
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
  if(appNavTimer){clearTimeout(appNavTimer);appNavTimer=null;}
  ui.page=target;ui.arg=nextArg;ui.navOpen=false;openGroupForPage(target);
  render();
  lpPulseBar();
  try{window.scrollTo({top:0,behavior:'auto'})}catch{}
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
    landing.hidden=true;
    landingContent.innerHTML='';
    lastShellView='';
    if(!window.__SUPABASE_BRIDGE_READY__){
      lpShowLoader('Restoring your session...');
      return;
    }
    const authErr=window.__SUPABASE_AUTH_ERROR__||'';
    if(authErr){
      try{sessionStorage.setItem('able_auth_error',authErr)}catch{}
    }
    try{sessionStorage.setItem('able_signin_bounce',String(Date.now()))}catch{}
    lpShowLoader('Opening sign in...');
    window.location.replace(authErr?'/auth.html?stay=1#signin':'/auth.html#signin');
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
  Promise.resolve(B.runDueOnce()).catch(()=>{});
  const allowed=allowedPagesForRole();
  if(!allowed.has(ui.page))ui.page=ROLE_HOME[r]||'dash';
  ensureActiveGroupOpen();
  const views={
    dash:pgDash,bkdash:pgBookkeeperDash,cadash:pgCaDash,vdash:pgViewerDash,
    coa:pgCoa,vou:pgVou,exp:pgExp,drafts:pgDrafts,hist:pgHist,
    led:pgLed,
    rep:pgRep,tb:()=>pgRep('tb'),pl:()=>pgRep('pl'),bs:()=>pgRep('bs'),cf:()=>pgRep('cf'),
    bank:pgBank,par:pgPar,ar:()=>pgAgeOnly('R'),ap:()=>pgAgeOnly('P'),
    tds:pgTds,gst:pgGst,taxrep:pgTaxRep,io:pgIo,
    usr:pgUsr,set:pgSet,acctset:pgAcctSet,bill:pgBill,lock:pgLock,audit:pgAudit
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

  $('#main').innerHTML=`
    <div class="view-enter">
      ${pg}
      <footer class="workspace-footer">
        <p class="footer-company">Able Heat Engineering</p>
        <p class="footer-address">No.2-C/160, Old No. 1/33, Mouleeswaran Nagar, Mangadu Road, Moulivakkam, Chennai - 600 116.</p>
        <p class="footer-contact">
          <a href="mailto:info@ableheatengineering.com">info@ableheatengineering.com</a>
          <span aria-hidden="true">·</span>
          <a href="mailto:sales@ableheatengineering.com">sales@ableheatengineering.com</a>
          <span aria-hidden="true">·</span>
          <a href="tel:+919344667741">+91 93446 67741</a>
        </p>
        <p class="footer-copy">© 2026 Able Heat Engineering. All rights reserved.</p>
      </footer>
    </div>
  `;

  if(ui.page=='vou'){vt();updateVouPreview();updateJrPreview();}
  if(ui.page=='acctset'&&B.can('users')){checkDirectRolePasswordReady();}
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
        <button type="button" class="o s" onclick="lpShowLoader('Signing out...');dismissToast();Promise.resolve(B.logout()).finally(()=>{window.location.assign('/auth.html#signin')})">Sign out</button>
      </div>
    </div>
  `;
}

function pgDash(){
  const r=B.role(),isOwner=r==='OWNER',R_=prange(),s=B.summary(R_[0],R_[1]),d=B.d(),cfg=d.set.alerts||{cashMin:0,overdueDays:30,weeklySummary:false};
  const card=(t,x,c,sub)=>`<div class="card click" onclick="go('led','${c}')"><div class="t">${t}</div><div class="big">${typeof x=='number'?inr(x):x}</div>${sub?`<div class="m" style="font-size:12px;margin-top:6px">${sub}</div>`:''}</div>`;
  const debtors=B.ageing('R').filter(x=>x.tot>0).sort((a,b)=>b.tot-a.tot).slice(0,10);
  const creditors=B.ageing('P').filter(x=>x.tot>0).sort((a,b)=>b.tot-a.tot).slice(0,10);
  const alerts=[];
  if(s.cash<(Number(cfg.cashMin)||0))alerts.push(['Low cash balance',inr(s.cash)+' is below your alert threshold of '+inr((Number(cfg.cashMin)||0)*100)]);
  if(s.cash<0)alerts.push(['Negative cash balance','Cash & bank balance is '+inr(s.cash)]);
  if(s.bankUnrecCount)alerts.push(['Unreconciled bank lines',s.bankUnrecCount+' statement line(s) unmatched ('+inr(s.bankUnrec)+')']);
  if(s.g2bMismatch)alerts.push(['GSTR-2B mismatches',s.g2bMismatch+' purchase invoice(s) need review before claiming credit']);
  if(s.draftsCount)alerts.push(['Pending drafts',s.draftsCount+' draft(s) waiting to be posted']);
  if(s.overdueCount)alerts.push(['Overdue receivables',s.overdueCount+' customer(s) have overdue balances']);
  if(!d.set.lock)alerts.push(['Periods unlocked','Set a period lock date once your previous month is reconciled']);
  const pDelta=s.prevProfit!=null?`Prev period: ${inr(s.prevProfit)}`:'';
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
      ${card('Income',s.inc,'4000',s.prevInc!=null?`Prev period: ${inr(s.prevInc)}`:'')}
      ${card('Expenses',s.exp,'')}
      ${card('Net profit',s.profit,'',pDelta)}
      ${card('Receivables',s.rec,'1100',s.debtorDays!=null?`Debtor days: ${s.debtorDays}d`:'')}
      ${card('Payables',s.pay,'2000',s.creditorDays!=null?`Creditor days: ${s.creditorDays}d`:'')}
      ${card('GST net payable',s.gst,'2110',s.tdsPayable?`TDS payable: ${inr(s.tdsPayable)}`:'')}
      <div class="card"><div class="t">Margins &amp; current ratio</div><div class="big">${pct(s.gm)} / ${pct(s.nm)}</div><div class="m" style="font-size:12px;margin-top:6px">Current ratio: ${s.currRatio!=null?s.currRatio.toFixed(2)+'x':'—'}</div></div>
    </div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
      <div class="card">
        <h3>Balance sheet snapshot</h3>
        ${tbl('bs_snapshot',['Line','Amount'],[['Total assets',Pp(s.bsA)],['Total liabilities',Pp(s.bsL)],['Equity (incl. profit)',Pp(s.bsQ)]],[1])}
      </div>
      <div class="card">
        <h3>Expense breakdown</h3>
        ${tbl('exp_breakdown',['Category','Amount'],s.expBreak.slice(0,10).map(x=>[x.code+' '+x.name,Pp(x.amt)]),[1])}
      </div>
    </div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
      <div class="card">
        <h3>Top 10 debtors</h3>
        ${tbl('top_debtors',['Customer','Outstanding'],debtors.map(x=>[x.name,Pp(x.tot)]),[1])}
      </div>
      <div class="card">
        <h3>Top 10 creditors</h3>
        ${tbl('top_creditors',['Vendor','Outstanding'],creditors.map(x=>[x.name,Pp(x.tot)]),[1])}
      </div>
    </div>
    ${alerts.length?`<div class="card"><h3>Compliance &amp; health alerts</h3>${alerts.map(x=>`<div class="list-item"><span><strong>${esc(x[0])}</strong></span><span class="m">${esc(x[1])}</span></div>`).join('')}</div>`:''}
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
      </div>
      ${tbl('recent_activity',['No.','Date','Type','Narration','Amount'],d.entries.slice(-8).reverse().map(e=>[e.no,fd(e.date),VT[e.type]||e.type,e.narr||e.party||'',Pp(e.total)]),[4])}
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
        <button type="button" class="o" onclick="go('ar')">Receivables Ageing</button>
        <button type="button" class="o" onclick="go('ap')">Payables Ageing</button>
        <button type="button" class="o" onclick="go('taxrep')">Tax Report</button>
      </div>
    </div>
  `;
}

function setPageTab(key,val){ui[key]=val;render();}
function pageTabsHtml(key,active,items){
  return`<div class="vj-tabs" role="tablist">${items.map(([id,label,count])=>`<button type="button" role="tab" aria-selected="${active===id}" class="vj-tab ${active===id?'active':''}" data-key="${esc(key)}" data-tab="${esc(id)}" onclick="setPageTab(this.dataset.key,this.dataset.tab)"><span>${esc(label)}</span>${count!==undefined?`<span class="vj-count">${esc(String(count))}</span>`:''}</button>`).join('')}</div>`;
}

function pgCoa(){
  const d=B.d(),w=B.can('write'),bk=B.can('books');
  const tab=bk&&ui.coaTab==='templates'?'templates':'accounts';
  const indTpls=B.tpls();
  const selTpl=indTpls.includes(ui.coaTpl)?ui.coaTpl:indTpls[0]||'General company';
  const previewRows=B.tplAccounts(selTpl);
  return`
    <div class="top">
      <div>
        <h1>Chart of accounts</h1>
        <div class="m">Choose an industry template or add your own accounts. Locked system accounts protect GST, receivables, payables, and retained earnings.</div>
      </div>
    </div>
    ${bk?pageTabsHtml('coaTab',tab,[['accounts','Accounts',d.acc.length],['templates','Templates',indTpls.length+(d.privateTpls||[]).length]]):''}
    ${tab==='templates'&&bk?`
      <div class="card">
        <h3>Industry templates (${indTpls.length} industries)</h3>
        <div class="m" style="margin-bottom:12px">Pick an industry to preview its accounts (Schedule III base plus industry-specific ledgers). Applying adds missing accounts only and never overwrites your existing data.</div>
        <div class="f" style="margin-bottom:14px">
          <label style="min-width:260px">Industry template<select id="ind-tpl" onchange="ui.coaTpl=this.value;render()">${opts(indTpls.map(t=>[t,t]),selTpl)}</select></label>
          <button type="button" ${w?'':'disabled'} onclick="act(async()=>{const n=await B.applyTpl(v('ind-tpl'));ui.coaTab='accounts';notify(n?('Added '+n+' accounts from '+v('ind-tpl')):'All accounts from '+v('ind-tpl')+' already exist',1)})">Apply template</button>
        </div>
        ${tbl('tpl_preview_'+selTpl.toLowerCase().replace(/[^a-z0-9]+/g,'_'),['Code','Account name','Type','System'],previewRows.map(a=>[a.code,a.name,TY[a.type],a.sys?'Locked':'Editable']))}
      </div>
      <div class="card">
        <h3>Save private COA template</h3>
        <div class="f">
          <label>Template name<input id="ptn" placeholder="Template name"></label>
          <button type="button" class="o" onclick="act(async()=>{await B.savePrivateTpl(v('ptn'));notify('Private template saved',1)})">Save private template</button>
        </div>
      </div>
      <div class="card">
        <h3>Saved private templates</h3>
        ${tbl('coa_templates',['Template name','Accounts','Actions'],(d.privateTpls||[]).map(t=>[t.name,Array.isArray(t.accounts)?t.accounts.length:(t.spec?t.spec.split(';').filter(Boolean).length:'—'),{html:w?`<button type="button" class="o s" data-name="${esc(t.name)}" onclick="const nm=this.dataset.name;act(async()=>{const n=await B.applyPrivateTpl(nm);ui.coaTab='accounts';notify(n?('Added '+n+' accounts from '+nm):'All accounts already exist',1)})">Apply</button>`:''}]))}
      </div>
    `:`
      ${w?`<div class="card"><h3>Add account</h3><div class="f"><label>Code<input id="nc" placeholder="Account code"></label><label>Name<input id="nn" placeholder="Account name"></label><label>Type<select id="nt">${opts(Object.entries(TY))}</select></label><button type="button" onclick="act(async()=>{await B.addAcct({code:v('nc'),name:v('nn'),type:v('nt')});notify('Account added',1)})">Add account</button></div></div>`:''}
      <div class="card">
        <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
          <h3 style="margin:0">Accounts</h3>
          ${w&&d.acc.length?`<button type="button" class="o s" onclick="askConfirm('Remove all unused non-system accounts from Chart of accounts?',async()=>{const r=await B.clearAccts();notify(r.kept?'Removed '+r.removed+' unused accounts ('+r.kept+' locked/posted kept)':'All removable accounts cleared',1)})">Clear unused</button>`:''}
        </div>
        ${tbl('chart_of_accounts',['Code','Name','Type','Lock','Status','Actions'],d.acc.map(a=>[a.code,a.name,TY[a.type],a.sys?'Locked':'Editable',a.on?'Active':'Inactive',{html:w?(a.sys?'<span class="m">System locked</span>':`<button type="button" class="o s" data-code="${esc(a.code)}" data-name="${esc(a.name)}" onclick="const c=this.dataset.code;askPrompt('New name',this.dataset.name,async n=>{await B.renameAcct(c,n);render()})">Rename</button> <button type="button" class="o s" data-code="${esc(a.code)}" onclick="act(async()=>{await B.toggleAcct(this.dataset.code);render()})">${a.on?'Deactivate':'Activate'}</button> <button type="button" class="o s" data-code="${esc(a.code)}" data-name="${esc(a.name)}" onclick="const c=this.dataset.code;askConfirm('Remove account '+c+' '+this.dataset.name+'?',async()=>{await B.deleteAcct(c);notify('Account removed',1)})">Remove</button>`):''}]))}
      </div>
    `}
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

function setVjTab(tab){
  ui.vouTab=tab==='journals'?'journals':'vouchers';
  ui.vjSelectedId='';
  if(ui.arg&&ui.arg.draftId){
    const dr=(B.d().drafts||[]).find(x=>x.id===ui.arg.draftId);
    if(dr&&((ui.vouTab==='journals'&&dr.type!=='JOURNAL')||(ui.vouTab==='vouchers'&&dr.type==='JOURNAL'))){
      ui.arg=null;
    }
  }
  render();
}

function selectVjEntry(id){
  ui.vjSelectedId=ui.vjSelectedId===id?'':id;
  render();
  if(ui.vjSelectedId){
    requestAnimationFrame(()=>{
      const el=document.getElementById('vj-detail-panel');
      if(el&&el.scrollIntoView)el.scrollIntoView({behavior:'smooth',block:'nearest'});
    });
  }
}

function updateJrPreview(){
  const box=document.getElementById('jr-live-preview');
  if(!box)return;
  const drEl=document.getElementById('vdr'),crEl=document.getElementById('vcr'),amtEl=document.getElementById('va');
  const drCode=drEl?drEl.value:'',crCode=crEl?crEl.value:'';
  const rawAmt=amtEl?Number(amtEl.value):0;
  const paise=Number.isFinite(rawAmt)&&rawAmt>0?Math.round(rawAmt*100):0;
  const same=drCode&&crCode&&drCode===crCode;
  const drLabel=drCode?`${drCode} · ${acctName(drCode)}`:'Select debit account';
  const crLabel=crCode?`${crCode} · ${acctName(crCode)}`:'Select credit account';
  const statusCls=same?'bad':(paise>0&&drCode&&crCode?'ok':'idle');
  const statusTxt=same?'Choose two different accounts':(paise>0&&drCode&&crCode?'Balanced':'Enter amount to preview');
  box.innerHTML=`
    <div class="vj-preview-head">
      <span class="vj-preview-title">Live double-entry preview</span>
      <span class="vj-pill ${statusCls}">${esc(statusTxt)}</span>
    </div>
    <div class="vj-preview-grid">
      <div class="vj-preview-leg dr">
        <span class="vj-leg-tag">Dr</span>
        <span class="vj-leg-acct">${esc(drLabel)}</span>
        <span class="vj-leg-amt mono">${paise>0?inr(paise):'₹0.00'}</span>
      </div>
      <div class="vj-preview-leg cr">
        <span class="vj-leg-tag">Cr</span>
        <span class="vj-leg-acct">${esc(crLabel)}</span>
        <span class="vj-leg-amt mono">${paise>0?inr(paise):'₹0.00'}</span>
      </div>
    </div>`;
}

function vjLinesSummary(e){
  const ls=e&&Array.isArray(e.lines)?e.lines:[];
  if(!ls.length)return'—';
  const drC=ls.filter(l=>l.dr>0).length;
  const crC=ls.filter(l=>l.cr>0).length;
  return`${ls.length} ${ls.length===1?'line':'lines'} (${drC} Dr / ${crC} Cr)`;
}

function vjDetailHtml(e,allEntries,isJournal){
  if(!e){
    return`<div class="card vj-detail-card vj-detail-empty" id="vj-detail-panel">
      <div class="m">No ${isJournal?'journal':'voucher'} entries posted yet. Post an entry above to inspect its balanced debit &amp; credit ledger lines here.</div>
    </div>`;
  }
  const ls=Array.isArray(e.lines)?e.lines:[];
  const totDr=ls.reduce((s,l)=>s+(Number(l.dr)||0),0);
  const totCr=ls.reduce((s,l)=>s+(Number(l.cr)||0),0);
  const diff=Math.abs(totDr-totCr);
  const balanced=diff===0&&ls.length>=2;
  const status=e.revBy?'Reversed':e.revOf?'Reversal':'Posted';
  const statusCls=e.revBy?'warn':e.revOf?'idle':'ok';
  const linkedId=e.revBy||e.revOf||'';
  const linkedEntry=linkedId?(allEntries||[]).find(x=>x.id===linkedId):null;
  const m=e.meta||{};
  const taxChips=[];
  if(m.tx>0)taxChips.push(['Taxable',inr(m.tx)]);
  if(m.rate!=null&&['SALES','PURCHASE','CREDIT_NOTE','DEBIT_NOTE'].includes(e.type))taxChips.push(['GST Rate',m.rate+'%']);
  if(m.c>0)taxChips.push(['CGST',inr(m.c)]);
  if(m.s>0)taxChips.push(['SGST',inr(m.s)]);
  if(m.i>0)taxChips.push(['IGST',inr(m.i)]);
  if(m.tds>0)taxChips.push([m.sec?'TDS '+m.sec:'TDS',inr(m.tds)]);
  const infoChips=[];
  if(e.party)infoChips.push(['Party',e.party]);
  if(e.gstin)infoChips.push(['GSTIN',e.gstin]);
  if(e.pos&&!isJournal)infoChips.push(['Place of supply',e.pos]);
  if(e.inv||m.inv)infoChips.push(['Invoice no.',e.inv||m.inv]);
  if(e.due)infoChips.push(['Due date',fd(e.due)]);
  if(m.hsn)infoChips.push(['HSN / SAC',m.hsn]);
  if(m.irn)infoChips.push(['IRN',m.irn]);
  if(m.eway)infoChips.push(['e-Way Bill',m.eway]);
  if(e.autoRev)infoChips.push(['Auto-reverse',fd(e.autoRev)]);
  return`<div class="card vj-detail-card" id="vj-detail-panel">
    <div class="vj-detail-head">
      <div>
        <div class="vj-detail-kicker">Double-entry details</div>
        <h3 class="vj-detail-title">${esc(e.no)} <span class="vj-type-chip">${esc(VT[e.type]||e.type)}</span></h3>
        <div class="m">${fd(e.date)}${e.narr?' · '+esc(e.narr):''}</div>
      </div>
      <div class="vj-detail-badges">
        <span class="vj-pill ${statusCls}">${esc(status)}</span>
        <span class="vj-pill ${balanced?'ok':'bad'}">${balanced?'Balanced (Dr = Cr)':'Unbalanced ('+inr(diff)+')'}</span>
        ${linkedEntry?`<button type="button" class="o s" data-id="${esc(linkedEntry.id)}" onclick="selectVjEntry(this.dataset.id)">View ${esc(e.revBy?'reversal':'original')} (${esc(linkedEntry.no)})</button>`:''}
      </div>
    </div>
    ${infoChips.length?`<div class="vj-meta-grid">${infoChips.map(([k,val])=>`<div class="vj-meta-item"><span class="m">${esc(k)}</span><span class="vj-meta-val">${esc(val)}</span></div>`).join('')}</div>`:''}
    ${taxChips.length?`<div class="vj-tax-strip">${taxChips.map(([k,val])=>`<div class="vj-tax-chip"><span>${esc(k)}</span><strong class="mono">${val}</strong></div>`).join('')}</div>`:''}
    <div class="tw vj-lines-wrap">
      <table class="vj-lines-table">
        <thead>
          <tr>
            <th>Code</th>
            <th>Account</th>
            <th>Group</th>
            <th class="n">Debit (₹)</th>
            <th class="n">Credit (₹)</th>
          </tr>
        </thead>
        <tbody>
          ${ls.map(l=>{
            const acc=B.d().acc.find(a=>a.code==l.c);
            const grp=acc&&TY[acc.type]?TY[acc.type]:'—';
            const cls=l.dr>0?'is-dr':(l.cr>0?'is-cr':'');
            return`<tr class="${cls}">
              <td class="mono">${esc(l.c)}</td>
              <td>${esc(acctName(l.c))}</td>
              <td class="m">${esc(grp)}</td>
              <td class="n mono">${l.dr>0?inr(l.dr):'—'}</td>
              <td class="n mono">${l.cr>0?inr(l.cr):'—'}</td>
            </tr>`;
          }).join('')}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="3"><strong>Total</strong></td>
            <td class="n mono"><strong>${inr(totDr)}</strong></td>
            <td class="n mono"><strong>${inr(totCr)}</strong></td>
          </tr>
        </tfoot>
      </table>
    </div>
  </div>`;
}

function updateAmtWords(input,outId){
  const el=document.getElementById(outId);
  if(!el)return;
  const n=Number(String((input&&input.value)||'').replace(/,/g,''));
  el.textContent=Number.isFinite(n)&&n>0?words(Math.round(n*100)):'';
}

function syncGstinState(input){
  if(!input)return;
  const up=String(input.value||'').toUpperCase().replace(/[^0-9A-Z]/g,'').slice(0,15);
  if(input.value!==up)input.value=up;
  const vsEl=document.getElementById('vs');
  if(vsEl&&up.length>=2){
    const code=up.slice(0,2);
    if(STATES.some(s=>s[0]===code))vsEl.value=code;
  }
  updateVouPreview();
}

function updateVouPreview(){
  const box=document.getElementById('vou-live-preview');
  if(!box)return;
  const vtEl=document.getElementById('vt');
  if(!vtEl){box.innerHTML='';box.hidden=true;return;}
  const t=vtEl.value;
  const isGst=['SALES','PURCHASE','CREDIT_NOTE','DEBIT_NOTE'].includes(t);
  if(!isGst){box.innerHTML='';box.hidden=true;return;}
  box.hidden=false;
  const rawAmt=Number(String(v('va')||'').replace(/,/g,''));
  const tx=Number.isFinite(rawAmt)&&rawAmt>0?Math.round(rawAmt*100):0;
  const rate=Number(v('vr')||0);
  const pos=v('vs')||B.d().set.state;
  const intra=pos===B.d().set.state;
  const tax=Math.round(tx*rate/100);
  const c=intra?Math.floor(tax/2):0,s=intra?tax-c:0,i=intra?0:tax;
  const tot=tx+tax;
  const tdsCode=t==='PURCHASE'?v('vtd'):'';
  const tdsCfg=(B.d().set.tdsCfg||{})[tdsCode];
  const tdsAmt=tdsCfg&&tx>0?Math.round(tx*tdsCfg[1]/100):0;
  box.innerHTML=`
    <div class="vj-preview-head">
      <span class="vj-preview-title">Live ${esc(VT[t]||t)} summary (${intra?'Intra-state':'Inter-state'})</span>
      <span class="vj-pill ${tx>0?'ok':'idle'}">${tx>0?'Total '+inr(tot):'Enter taxable amount'}</span>
    </div>
    <div class="vj-tax-strip" style="margin-bottom:0">
      <div class="vj-tax-chip"><span>Taxable</span><strong class="mono">${inr(tx)}</strong></div>
      ${intra?`<div class="vj-tax-chip"><span>CGST (${rate/2}%)</span><strong class="mono">${inr(c)}</strong></div><div class="vj-tax-chip"><span>SGST (${rate/2}%)</span><strong class="mono">${inr(s)}</strong></div>`:`<div class="vj-tax-chip"><span>IGST (${rate}%)</span><strong class="mono">${inr(i)}</strong></div>`}
      <div class="vj-tax-chip"><span>Invoice total</span><strong class="mono">${inr(tot)}</strong></div>
      ${tdsAmt>0?`<div class="vj-tax-chip"><span>Est. TDS (${esc(tdsCode)})</span><strong class="mono">−${inr(tdsAmt)}</strong></div>`:''}
    </div>`;
}

function attUploadFieldHtml(drItem,featureName,inputId){
  const hasPath=drItem&&isFilePath(drItem.att);
  const canDel=hasPath&&drItem.att.startsWith(B.me().id+'/');
  const label=hasPath?((ui.attNames&&ui.attNames[drItem.att])||SS().fileNameFromPath(drItem.att)):'';
  return`<div class="vj-att-field">
    <div class="vj-att-row">
      <input id="${esc(inputId)}" value="${esc(drItem?.att||'')}" placeholder="Document reference or upload a file →">
      <label class="vj-file-btn o">
        <span>Upload file</span>
        <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx,.xls,.xml,.txt" data-item="${esc(drItem?.id||'')}" onchange="uploadDraftAttachment(this,'${esc(featureName)}','${esc(inputId)}',this.dataset.item)">
      </label>
    </div>
    <div id="att-meta-${esc(inputId)}" class="vj-att-meta">${hasPath?`<span class="vj-file-chip mono" title="${esc(label)}">${esc(label)}</span> <button type="button" class="o s" data-path="${esc(drItem.att)}" data-name="${esc(label)}" onclick="viewStoredFile(this.dataset.path,this.dataset.name)">View file</button>${canDel?` <button type="button" class="o s" data-input="${esc(inputId)}" data-path="${esc(drItem.att)}" onclick="clearFormAttachment(this.dataset.input,this.dataset.path)">Remove</button>`:''}`:''}</div>
  </div>`;
}

function entryToFormData(e){
  if(!e)return null;
  const meta=e.meta&&typeof e.meta==='object'?e.meta:{};
  const lines=Array.isArray(e.lines)?e.lines:[];
  const isGst=['SALES','PURCHASE','CREDIT_NOTE','DEBIT_NOTE'].includes(e.type);
  const rawPaise=(isGst||e.src==='expense')&&Number.isFinite(Number(meta.tx))&&Number(meta.tx)>0?Number(meta.tx):Number(e.total||0);
  const drL=lines.find(l=>Number(l.dr)>0)||null;
  const crL=lines.find(l=>Number(l.cr)>0)||null;
  const rawBankLine=e.type==='RECEIPT'?drL:e.type==='PAYMENT'?crL:null;
  const bankLine=rawBankLine&&!(e.type==='RECEIPT'&&isReceivableAcct(acctObj(rawBankLine.c)))?rawBankLine:null;
  function acctObj(c){return(B.d().acc||[]).find(a=>String(a.code||'').trim()===String(c||'').trim())||null;}
  const expAcctCode=meta.expCat||(drL&&drL.c)||'';
  const expCatLabel=meta.expCatLabel||acctName(expAcctCode)||'';
  const isBill=e.src==='expense'&&(e.type==='PURCHASE'||e.k==='P+');
  return{
    editId:e.id,
    no:e.no||'',
    type:e.type||'SALES',
    date:e.date||today(),
    amt:rawPaise>0?(rawPaise/100).toFixed(2):'',
    party:e.party||'',
    gstin:e.gstin||'',
    pos:e.pos||B.d().set.state||'33',
    rate:meta.rate!==undefined?meta.rate:0,
    inv:e.inv||meta.inv||'',
    due:e.due||'',
    tds:meta.sec||'',
    hsn:meta.hsn||'',
    irn:meta.irn||'',
    eway:meta.eway||'',
    acct:bankLine?String(bankLine.c):'',
    dr:drL?String(drL.c):'',
    cr:crL?String(crL.c):'',
    rev:e.autoRev||'',
    att:e.att||'',
    narr:e.narr||'',
    cat:expCatLabel,
    payAcct:e.src==='expense'?(isBill?'':(crL?String(crL.c):'')):''
  };
}
function editEntryGo(id){
  const e=(B.d().entries||[]).find(x=>x.id===id);
  if(!e){notify('Entry not found');return}
  if(e.revBy||e.revOf){notify('Reversed entries and reversals cannot be edited');return}
  if(e.src==='expense'){
    go('exp',{editId:e.id});
  }else if(e.type==='JOURNAL'){
    ui.vouTab='journals';
    ui.vjSelectedId=e.id;
    go('vou',{editId:e.id,type:'JOURNAL'});
  }else{
    ui.vouTab='vouchers';
    ui.vjSelectedId=e.id;
    go('vou',{editId:e.id,type:e.type});
  }
  try{window.scrollTo({top:0,behavior:'smooth'})}catch{}
}

function pgVou(){
  const d=B.d(),w=B.can('write'),st=d.set.state,rates=(d.set.gstRates||[0,5,18,40]).map(r=>[r,r+'%']),tdsMap=d.set.tdsCfg||{};
  const arg=ui.arg&&typeof ui.arg==='object'?ui.arg:{};
  const dr=arg.draftId?(d.drafts||[]).find(x=>x.id===arg.draftId):null;
  const editEntry=arg.editId?(d.entries||[]).find(x=>x.id===arg.editId&&!x.revBy&&!x.revOf):null;
  const editForm=editEntry?entryToFormData(editEntry):null;
  if(editEntry){
    ui.vouTab=editEntry.type==='JOURNAL'?'journals':'vouchers';
  }else if(dr){
    ui.vouTab=dr.type==='JOURNAL'?'journals':'vouchers';
  }else if(arg.type==='JOURNAL'){
    ui.vouTab='journals';
  }else if(arg.type&&arg.type!=='JOURNAL'){
    ui.vouTab='vouchers';
  }
  const tab=ui.vouTab==='journals'?'journals':'vouchers';
  const voucherTypes=Object.entries(VT).filter(([k])=>k!=='JOURNAL');
  const rawVt=(editForm&&editForm.type)||(dr&&dr.type)||arg.type||'SALES';
  const vtVal=rawVt==='JOURNAL'?'SALES':rawVt;
  const allEntries=d.entries||[];
  const voucherEntries=[...allEntries].filter(e=>e.type!=='JOURNAL').reverse();
  const journalEntries=[...allEntries].filter(e=>e.type==='JOURNAL').reverse();
  const voucherDrafts=(d.drafts||[]).filter(x=>(x.kind||'VOUCHER')!=='EXPENSE'&&x.type!=='JOURNAL');
  const journalDrafts=(d.drafts||[]).filter(x=>(x.kind||'VOUCHER')!=='EXPENSE'&&x.type==='JOURNAL');
  const activeVouchers=voucherEntries.filter(e=>!e.revBy&&!e.revOf);
  const activeJournals=journalEntries.filter(e=>!e.revBy&&!e.revOf);
  const entryPaise=e=>{
    if(!e||typeof e!=='object')return 0;
    const raw=e.total!=null&&e.total!==''?Number(e.total):NaN;
    if(Number.isFinite(raw))return raw;
    if(Array.isArray(e.lines)){
      const dr=e.lines.reduce((acc,l)=>acc+(Number.isFinite(Number(l&&l.dr))?Number(l.dr):0),0);
      const cr=e.lines.reduce((acc,l)=>acc+(Number.isFinite(Number(l&&l.cr))?Number(l.cr):0),0);
      return dr||cr||0;
    }
    return 0;
  };
  const voucherTotal=activeVouchers.reduce((s,e)=>s+entryPaise(e),0);
  const voucherLegs=voucherEntries.reduce((s,e)=>s+((e.lines||[]).length),0);
  const journalTotal=activeJournals.reduce((s,e)=>s+entryPaise(e),0);
  const autoRevCount=journalEntries.filter(e=>e.autoRev&&!e.revBy&&!e.revOf).length;
  const currentList=tab==='journals'?journalEntries:voucherEntries;
  const selectedEntry=currentList.find(e=>e.id===ui.vjSelectedId)||currentList[0]||null;
  const drForm=dr&&((tab==='journals'&&dr.type==='JOURNAL')||(tab==='vouchers'&&dr.type!=='JOURNAL'))?dr:null;
  const activeEdit=editForm&&((tab==='journals'&&editForm.type==='JOURNAL')||(tab==='vouchers'&&editForm.type!=='JOURNAL'))?editForm:null;
  const formObj=activeEdit||drForm;
  const isEditing=!!activeEdit;
  const amtNum=formObj?Number(String(formObj.amt||'').replace(/,/g,'')):0;
  const bankAccts=getCashBankAccts(d.acc);
  const rawBankSel=String((formObj&&formObj.acct)||'').trim();
  const bankSel=bankAccts.some(a=>String(a.code||'').trim()===rawBankSel)?rawBankSel:(bankAccts[0]?String(bankAccts[0].code):'');
  const bankOpts=bankAccts.length?opts(bankAccts.map(a=>[a.code,a.code+' '+a.name]),bankSel):`<option value="">Default Bank Account (1010)</option>`;

  const tabsHtml=`<div class="vj-tabs" role="tablist" aria-label="Vouchers and journals sections">
    <button type="button" role="tab" aria-selected="${tab==='vouchers'}" class="vj-tab ${tab==='vouchers'?'active':''}" onclick="setVjTab('vouchers')">
      <span>Vouchers</span>
      <span class="vj-count">${voucherEntries.length}</span>
    </button>
    <button type="button" role="tab" aria-selected="${tab==='journals'}" class="vj-tab ${tab==='journals'?'active':''}" onclick="setVjTab('journals')">
      <span>Journals</span>
      <span class="vj-count">${journalEntries.length}</span>
    </button>
  </div>`;

  const voucherSummary=`<div class="vj-summary">
    <div class="card vj-stat"><span class="m">Posted vouchers</span><strong>${voucherEntries.length}</strong><small class="m">${activeVouchers.length} active</small></div>
    <div class="card vj-stat"><span class="m">Active voucher value</span><strong class="mono">${inr(voucherTotal)}</strong><small class="m">Excludes reversals</small></div>
    <div class="card vj-stat"><span class="m">Double-entry lines</span><strong>${voucherLegs}</strong><small class="m">Balanced Dr / Cr postings</small></div>
    <div class="card vj-stat"><span class="m">Voucher drafts</span><strong>${voucherDrafts.length}</strong><small class="m">${voucherDrafts.length?'Ready to edit or post':'No pending drafts'}</small></div>
  </div>`;

  const journalSummary=`<div class="vj-summary">
    <div class="card vj-stat"><span class="m">Posted journals</span><strong>${journalEntries.length}</strong><small class="m">${activeJournals.length} active</small></div>
    <div class="card vj-stat"><span class="m">Active journal value</span><strong class="mono">${inr(journalTotal)}</strong><small class="m">Total Dr = Total Cr</small></div>
    <div class="card vj-stat"><span class="m">Auto-reversals</span><strong>${autoRevCount}</strong><small class="m">Scheduled journal reversals</small></div>
    <div class="card vj-stat"><span class="m">Journal drafts</span><strong>${journalDrafts.length}</strong><small class="m">${journalDrafts.length?'Ready to edit or post':'No pending drafts'}</small></div>
  </div>`;

  const actionButtons=(e,isSel)=>`${`<button type="button" class="${isSel?'s':'o s'}" data-id="${esc(e.id)}" onclick="selectVjEntry(this.dataset.id)">${isSel?'Viewing D/C':'D/C details'}</button>`} ${storedFileActionBtn(e.att,e.no+' attachment',w?{kind:'entry',id:e.id,label:'attachment from '+e.no}:null)} ${w&&!e.revBy&&!e.revOf?`<button type="button" class="o s" data-id="${esc(e.id)}" onclick="editEntryGo(this.dataset.id)">Edit</button> <button type="button" class="o s" data-id="${esc(e.id)}" data-no="${esc(e.no)}" onclick="const id=this.dataset.id;askConfirm('Reverse '+this.dataset.no+'?',async()=>{await B.reverse(id);render()})">Reverse</button>`:''}`;

  const vouchersPanel=`
    ${voucherSummary}
    ${w?`<div class="card"><div class="row" style="justify-content:space-between;align-items:center;margin:0 0 12px"><h3 style="margin:0">${isEditing?'Edit posted voucher '+esc(activeEdit.no):(drForm?'Edit draft voucher':'Record voucher')}</h3>${isEditing?'<span class="acct-badge acct-badge-info">Editing '+esc(activeEdit.no)+'</span>':''}</div><div class="vj-form-grid">
      <label><span>Voucher type</span><select id="vt" onchange="vt();updateVouPreview()">${opts(voucherTypes,vtVal)}</select></label>
      <label><span>Date</span><input id="vd" type="date" value="${esc((formObj&&formObj.date)||today())}"></label>
      <label><span id="va-lbl">Amount (₹, taxable value)</span><input id="va" inputmode="decimal" placeholder="0.00" value="${esc(formObj?.amt||'')}" oninput="updateAmtWords(this,'vw');updateVouPreview()"><small id="vw" class="vj-hint m">${amtNum>0?words(Math.round(amtNum*100)):''}</small></label>

      <label class="g1 g2"><span>Party name</span><input id="vp" value="${esc(formObj?.party||'')}" placeholder="Customer or vendor name"></label>
      <label class="g1"><span>Party GSTIN</span><input id="vg" maxlength="15" value="${esc(formObj?.gstin||'')}" placeholder="15-character GSTIN" oninput="syncGstinState(this)"></label>
      <label class="g1"><span>Place of supply</span><select id="vs" onchange="updateVouPreview()">${opts(STATES.map(s=>[s[0],s[0]+' '+s[1]]),(formObj&&formObj.pos)||st)}</select></label>

      <label class="g1"><span>GST rate</span><select id="vr" onchange="updateVouPreview()">${opts(rates,formObj?.rate??18)}</select></label>
      <label class="g1"><span>Invoice no.</span><input id="vin" value="${esc(formObj?.inv||'')}" placeholder="Invoice / bill reference"></label>
      <label class="g1"><span>Due date</span><input id="vdue" type="date" value="${esc(formObj?.due||'')}"></label>

      <label class="g1 g-pur"><span>TDS section (purchase)</span><select id="vtd" onchange="updateVouPreview()">${opts([['','None'],...Object.entries(tdsMap).map(([k,x])=>[k,k+' '+x[0]+' '+x[1]+'%'])],formObj?.tds||'')}</select></label>
      <label class="g1"><span>HSN / SAC (optional)</span><input id="vhsn" value="${esc(formObj?.hsn||'')}" placeholder="e.g. 8419"></label>
      <label class="g1"><span>e-Invoice IRN (optional)</span><input id="virn" value="${esc(formObj?.irn||'')}" placeholder="IRN reference"></label>
      <label class="g1"><span>e-Way Bill (optional)</span><input id="veway" value="${esc(formObj?.eway||'')}" placeholder="e-Way bill no."></label>

      <label class="g2"><span>Bank / cash account</span><select id="vb">${bankOpts}</select></label>
      <label class="g3"><span>Debit account</span><select id="vdr">${accOpts((formObj&&formObj.dr)||'')}</select></label>
      <label class="g3"><span>Credit account</span><select id="vcr">${accOpts((formObj&&formObj.cr)||'')}</select></label>

      <div class="vj-field span-2"><span>Attachment / ref note</span>${attUploadFieldHtml(formObj,'vouchers','vatt')}</div>
      <label class="span-3"><span>Narration</span><input id="vn" value="${esc(formObj?.narr||'')}" placeholder="Brief description of this voucher"></label>
    </div>
    <div id="vou-live-preview" class="vj-preview" hidden></div>
    <div class="row" style="margin-top:16px">
      ${isEditing
        ?`<button type="button" data-edit="${esc(activeEdit.editId)}" data-no="${esc(activeEdit.no)}" onclick="const eid=this.dataset.edit,eno=this.dataset.no;if(ui.uploadingFiles>0){notify('Please wait for the file upload to finish.');return}act(async()=>{const updated=await B.voucher({editId:eid,type:v('vt'),date:v('vd'),party:v('vp'),gstin:v('vg').toUpperCase(),pos:v('vs'),amt:v('va'),rate:+v('vr'),acct:v('vb'),dr:v('vdr'),cr:v('vcr'),narr:v('vn'),due:v('vdue'),inv:v('vin'),tds:v('vt')==='PURCHASE'?v('vtd'):'',hsn:v('vhsn'),irn:v('virn'),eway:v('veway'),att:v('vatt')});ui.arg=null;ui.vjSelectedId=updated&&updated.id||eid;notify('Updated '+eno,1)})">Update voucher</button>
          <button type="button" class="o" onclick="ui.arg=null;render()">Cancel edit</button>`
        :`<button type="button" data-draft="${esc(drForm?.id||'')}" onclick="const did=this.dataset.draft;if(ui.uploadingFiles>0){notify('Please wait for the file upload to finish.');return}act(async()=>{const created=await B.voucher({type:v('vt'),date:v('vd'),party:v('vp'),gstin:v('vg').toUpperCase(),pos:v('vs'),amt:v('va'),rate:+v('vr'),acct:v('vb'),dr:v('vdr'),cr:v('vcr'),narr:v('vn'),due:v('vdue'),inv:v('vin'),tds:v('vt')==='PURCHASE'?v('vtd'):'',hsn:v('vhsn'),irn:v('virn'),eway:v('veway'),att:v('vatt')});if(did)await SD().deleteDraft(B.ownerId(),did).catch(()=>{});D_removeDraftLocal(did);ui.arg=null;ui.vjSelectedId=created&&created.id||'';notify('Voucher posted',1)})">Post voucher</button>
          <button type="button" class="o" data-draft="${esc(drForm?.id||'')}" onclick="const did=this.dataset.draft;if(ui.uploadingFiles>0){notify('Please wait for the file upload to finish.');return}act(async()=>{const p={kind:'VOUCHER',type:v('vt'),date:v('vd'),party:v('vp'),gstin:v('vg').toUpperCase(),pos:v('vs'),amt:v('va'),rate:+v('vr'),acct:v('vb'),dr:v('vdr'),cr:v('vcr'),narr:v('vn'),due:v('vdue'),inv:v('vin'),tds:v('vt')==='PURCHASE'?v('vtd'):'',hsn:v('vhsn'),irn:v('virn'),eway:v('veway'),att:v('vatt')};if(did)p.id=did;await B.saveDraft(p);ui.arg=null;notify('Saved to drafts',1)})">Save as draft</button>`}
    </div></div>`:'<div class="card m">Your role has read-only access.</div>'}
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">Posted vouchers</h3>
      </div>
      ${tbl('vouchers',['No.','Date','Type','Party','Double-entry','Narration','Amount','Status','Actions'],voucherEntries.map(e=>[e.no,fd(e.date),VT[e.type]||e.type,e.party||'',vjLinesSummary(e),e.narr||'',Pp(e.total),e.revBy?'Reversed':e.revOf?'Reversal':'Posted',{html:actionButtons(e,selectedEntry&&selectedEntry.id===e.id)}]),[6])}
    </div>
    ${vjDetailHtml(selectedEntry,allEntries,false)}`;

  const journalsPanel=`
    ${journalSummary}
    ${w?`<div class="card"><div class="row" style="justify-content:space-between;align-items:center;margin:0 0 12px"><h3 style="margin:0">${isEditing?'Edit posted journal '+esc(activeEdit.no):(drForm?'Edit draft journal':'Record journal entry')}</h3>${isEditing?'<span class="acct-badge acct-badge-info">Editing '+esc(activeEdit.no)+'</span>':''}</div><div class="vj-form-grid">
      <label><span>Date</span><input id="vd" type="date" value="${esc((formObj&&formObj.date)||today())}"></label>
      <label><span>Debit account</span><select id="vdr" onchange="updateJrPreview()">${accOpts((formObj&&formObj.dr)||'')}</select></label>
      <label><span>Credit account</span><select id="vcr" onchange="updateJrPreview()">${accOpts((formObj&&formObj.cr)||'')}</select></label>
      <label><span>Amount (₹)</span><input id="va" inputmode="decimal" placeholder="0.00" value="${esc(formObj?.amt||'')}" oninput="updateAmtWords(this,'vw');updateJrPreview()"><small id="vw" class="vj-hint m">${amtNum>0?words(Math.round(amtNum*100)):''}</small></label>
      <label><span>Auto-reverse on (optional)</span><input id="vrv" type="date" value="${esc(formObj?.rev||'')}"></label>
      <div class="vj-field"><span>Attachment / ref note</span>${attUploadFieldHtml(formObj,'vouchers','vatt')}</div>
      <label class="span-3"><span>Narration</span><input id="vn" value="${esc(formObj?.narr||'')}" placeholder="Adjustment, accrual, or transfer note"></label>
    </div>
    <div id="jr-live-preview" class="vj-preview"></div>
    <div class="row" style="margin-top:16px">
      ${isEditing
        ?`<button type="button" data-edit="${esc(activeEdit.editId)}" data-no="${esc(activeEdit.no)}" onclick="const eid=this.dataset.edit,eno=this.dataset.no;if(ui.uploadingFiles>0){notify('Please wait for the file upload to finish.');return}act(async()=>{const updated=await B.voucher({editId:eid,type:'JOURNAL',date:v('vd'),dr:v('vdr'),cr:v('vcr'),amt:v('va'),narr:v('vn'),rev:v('vrv'),att:v('vatt')});ui.arg=null;ui.vouTab='journals';ui.vjSelectedId=updated&&updated.id||eid;notify('Updated '+eno,1)})">Update journal</button>
          <button type="button" class="o" onclick="ui.arg=null;render()">Cancel edit</button>`
        :`<button type="button" data-draft="${esc(drForm?.id||'')}" onclick="const did=this.dataset.draft;if(ui.uploadingFiles>0){notify('Please wait for the file upload to finish.');return}act(async()=>{const created=await B.voucher({type:'JOURNAL',date:v('vd'),dr:v('vdr'),cr:v('vcr'),amt:v('va'),narr:v('vn'),rev:v('vrv'),att:v('vatt')});if(did)await SD().deleteDraft(B.ownerId(),did).catch(()=>{});D_removeDraftLocal(did);ui.arg=null;ui.vouTab='journals';ui.vjSelectedId=created&&created.id||'';notify('Journal posted',1)})">Post journal</button>
          <button type="button" class="o" data-draft="${esc(drForm?.id||'')}" onclick="const did=this.dataset.draft;if(ui.uploadingFiles>0){notify('Please wait for the file upload to finish.');return}act(async()=>{const p={kind:'VOUCHER',type:'JOURNAL',date:v('vd'),dr:v('vdr'),cr:v('vcr'),amt:v('va'),narr:v('vn'),rev:v('vrv'),att:v('vatt')};if(did)p.id=did;await B.saveDraft(p);ui.arg=null;ui.vouTab='journals';notify('Saved to drafts',1)})">Save as draft</button>`}
    </div></div>`:'<div class="card m">Your role has read-only access.</div>'}
    ${recCard()}
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">Posted journals</h3>
      </div>
      ${tbl('journals',['No.','Date','Debit account','Credit account','Narration','Auto-reverse','Amount','Status','Actions'],journalEntries.map(e=>{
        const drL=(e.lines||[]).find(l=>l.dr>0);
        const crL=(e.lines||[]).find(l=>l.cr>0);
        return[e.no,fd(e.date),drL?`${drL.c} ${acctName(drL.c)}`:'—',crL?`${crL.c} ${acctName(crL.c)}`:'—',e.narr||'',e.autoRev?fd(e.autoRev):'—',Pp(e.total),e.revBy?'Reversed':e.revOf?'Reversal':'Posted',{html:actionButtons(e,selectedEntry&&selectedEntry.id===e.id)}];
      }),[6])}
    </div>
    ${vjDetailHtml(selectedEntry,allEntries,true)}`;

  return`
    <div class="top">
      <div>
        <h1>Vouchers &amp; journals</h1>
        <div class="m">Each entry posts balanced debit and credit lines. GST splits by place of supply: CGST + SGST inside ${esc((STATES.find(s=>s[0]==st)||[])[1]||st)}, IGST outside.</div>
      </div>
      ${sheetActionHtml(w)}
    </div>
    ${tabsHtml}
    ${tab==='journals'?journalsPanel:vouchersPanel}
  `;
}

function vt(){
  const el=document.getElementById('vt');
  if(!el)return;
  const t=el.value;
  const isGst=['SALES','PURCHASE','CREDIT_NOTE','DEBIT_NOTE'].includes(t);
  const on={g1:isGst,g2:t=='RECEIPT'||t=='PAYMENT',g3:t=='CONTRA'||t=='JOURNAL'};
  document.querySelectorAll('label.g1,label.g2,label.g3').forEach(e=>{
    const visible=[...e.classList].some(c=>on[c])&&(!e.classList.contains('g-pur')||t==='PURCHASE');
    e.classList.toggle('hide',!visible);
  });
  const lbl=document.getElementById('va-lbl');
  if(lbl)lbl.textContent=isGst?'Amount (₹, taxable value)':'Amount (₹)';
}

function getActiveExpAccts(){
  return (B.d().acc||[]).filter(a=>a.on&&String(a.type||'').trim().toUpperCase()==='E');
}
function openExpCatPicker(){
  if(!B.can('write'))return;
  const typed=String(v('ec-label')||'').trim();
  const curCode=String(v('ec')||'').trim();
  const curAcct=curCode?getActiveExpAccts().find(a=>String(a.code)===curCode):null;
  const isCurrentLabel=curAcct&&typed===curAcct.code+' '+curAcct.name;
  ui.dlg={type:'expcat',t:'Choose expense category',q:isCurrentLabel?'':typed};
  renderModal();
}
function closeExpCatPicker(){
  ui.dlg=null;
  renderModal();
}
function selectExpCat(code,name){
  const codeEl=document.getElementById('ec');
  const lblEl=document.getElementById('ec-label');
  if(codeEl)codeEl.value=String(code||'');
  if(lblEl)lblEl.value=code&&name?(code+' '+name):(name||'');
  closeExpCatPicker();
}
function syncExpCatInput(raw){
  const val=String(raw||'').trim();
  const codeEl=document.getElementById('ec');
  if(!codeEl)return;
  const low=val.toLowerCase();
  const match=getActiveExpAccts().find(a=>String(a.code).toLowerCase()===low||String(a.name).toLowerCase()===low||(a.code+' '+a.name).toLowerCase()===low);
  codeEl.value=match?String(match.code):'';
}
function renderExpCatListHtml(query){
  const q=String(query||'').trim();
  const low=q.toLowerCase();
  const all=getActiveExpAccts();
  const curCode=String(v('ec')||'').trim();
  const filtered=q?all.filter(a=>String(a.code).toLowerCase().includes(low)||String(a.name).toLowerCase().includes(low)):all;
  const itemsHtml=filtered.map(a=>{
    const sel=curCode&&String(a.code)===curCode;
    return`<button type="button" class="expcat-item${sel?' is-selected':''}" data-code="${esc(a.code)}" data-name="${esc(a.name)}" onclick="selectExpCat(this.dataset.code,this.dataset.name)"><span class="expcat-code mono">${esc(a.code)}</span><span class="expcat-name">${esc(a.name)}</span>${sel?'<span class="expcat-check">Selected</span>':''}</button>`;
  }).join('');
  if(!all.length){
    const otherCount=(B.d().acc||[]).filter(a=>a.on&&String(a.type||'').trim().toUpperCase()!=='E').length;
    const hint=otherCount?`<div class="m" style="margin-top:6px;font-size:12px">Add an account with Type set to <strong>Expense</strong> in Chart of accounts to list it here.</div>`:'';
    return`<div class="expcat-empty"><div class="m">No active Expense accounts in Chart of accounts yet.</div>${hint}<div class="row" style="justify-content:center;margin-top:10px"><button type="button" class="o s" onclick="closeExpCatPicker();go('coa')">Open Chart of accounts</button></div></div>`;
  }
  if(!filtered.length){
    return`<div class="expcat-empty m">No matching Expense account found in Chart of accounts.</div>`;
  }
  return itemsHtml;
}
function filterExpCatPicker(q){
  if(ui.dlg&&ui.dlg.type==='expcat')ui.dlg.q=String(q||'');
  const box=document.getElementById('expcat-list');
  if(box)box.innerHTML=renderExpCatListHtml(q);
}
async function resolveExpCat(){
  const code=String(v('ec')||'').trim();
  const expAccts=getActiveExpAccts();
  if(code&&expAccts.some(a=>String(a.code)===code))return code;
  const typed=String(v('ec-label')||'').trim();
  if(!typed)throw Error('Click and choose an Expense account from Chart of accounts.');
  const low=typed.toLowerCase();
  const match=expAccts.find(a=>String(a.code).toLowerCase()===low||String(a.name).toLowerCase()===low||(a.code+' '+a.name).toLowerCase()===low);
  if(match){
    const codeEl=document.getElementById('ec');
    if(codeEl)codeEl.value=match.code;
    return match.code;
  }
  throw Error('Choose an active Expense account from Chart of accounts.');
}

function renderEcDropdownHtml(query){
  const q=String(query||'').trim().toLowerCase();
  const cur=String(v('ec-label')||'').trim().toLowerCase();
  const all=getActiveExpAccts();
  const list=q?all.filter(a=>String(a.code).toLowerCase().includes(q)||String(a.name||'').toLowerCase().includes(q)):all;
  if(!all.length){
    return`<div class="ec-dd-empty m">No active Expense accounts in Chart of accounts yet. Type a category name above to add one automatically when posting.</div>`;
  }
  if(!list.length){
    return`<div class="ec-dd-empty m">No matching account in Chart of accounts. Keep typing to create &ldquo;${esc(query)}&rdquo; on post.</div>`;
  }
  return list.map(a=>{
    const sel=cur&&(cur===String(a.name||'').trim().toLowerCase()||cur===String(a.code).toLowerCase());
    return`<button type="button" class="ec-dd-item${sel?' is-selected':''}" data-name="${esc(a.name)}" onmousedown="event.preventDefault();pickEcOption(this.dataset.name)"><span class="ec-dd-code mono">${esc(a.code)}</span><span class="ec-dd-name">${esc(a.name)}</span></button>`;
  }).join('');
}
function showEcDropdown(){
  const box=document.getElementById('ec-dropdown');
  if(!box)return;
  box.innerHTML=renderEcDropdownHtml('');
  box.hidden=false;
}
function filterEcDropdown(q){
  const box=document.getElementById('ec-dropdown');
  if(!box)return;
  box.innerHTML=renderEcDropdownHtml(q);
  box.hidden=false;
}
function hideEcDropdownSoon(){
  setTimeout(()=>{const box=document.getElementById('ec-dropdown');if(box)box.hidden=true;},120);
}
function pickEcOption(name){
  const inp=document.getElementById('ec-label');
  const box=document.getElementById('ec-dropdown');
  if(inp)inp.value=String(name||'');
  if(box)box.hidden=true;
}

function pgExp(){
  const d=B.d(),w=B.can('write'),st=d.set.state,rates=(d.set.gstRates||[0,5,18,40]).map(r=>[r,r+'%']);
  const arg=ui.arg&&typeof ui.arg==='object'?ui.arg:{};
  const dr=arg.draftId?(d.drafts||[]).find(x=>x.id===arg.draftId):null;
  const editEntry=arg.editId?(d.entries||[]).find(x=>x.id===arg.editId&&x.src==='expense'&&!x.revBy&&!x.revOf):null;
  const formObj=editEntry?entryToFormData(editEntry):dr;
  const isEditing=!!editEntry;
  const exEntries=d.entries.filter(e=>e.src==='expense').reverse();
  const expAccts=getActiveExpAccts();
  const drAcct=formObj?.cat?expAccts.find(a=>String(a.code)===String(formObj.cat)||String(a.name||'').trim().toLowerCase()===String(formObj.cat).trim().toLowerCase()):null;
  const selExpLabel=drAcct?drAcct.name:(formObj?.cat||'');
  const payOpts=[['','Vendor Bill (Credit / Trade Payables)'],...d.acc.filter(a=>a.on&&a.type==='A').map(a=>[a.code,'Paid now via '+a.code+' '+a.name])];
  return`
    <div class="top">
      <div>
        <h1>Expenses &amp; vendor bills</h1>
        <div class="m">Record direct cash/bank expenses or vendor bills with input GST credit split by place of supply.</div>
      </div>
      ${sheetActionHtml(w)}
    </div>
    ${w?`<div class="card"><div class="row" style="justify-content:space-between;align-items:center;margin:0 0 12px"><h3 style="margin:0">${isEditing?'Edit posted expense '+esc(formObj.no):(dr?'Edit expense draft':'Record expense or vendor bill')}</h3>${isEditing?'<span class="acct-badge acct-badge-info">Editing '+esc(formObj.no)+'</span>':''}</div><div class="vj-form-grid">
      <label class="vj-field"><span>Date</span><input id="ed" type="date" value="${esc(formObj?.date||today())}"></label>
      <label class="vj-field ec-combo"><span>Expense category</span><input id="ec-label" type="text" value="${esc(selExpLabel)}" placeholder="Select or type (e.g. Rent)" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="ec-dropdown" onfocus="showEcDropdown()" onclick="showEcDropdown()" oninput="filterEcDropdown(this.value)" onblur="hideEcDropdownSoon()" onkeydown="if(event.key==='Escape'){const b=document.getElementById('ec-dropdown');if(b)b.hidden=true;}"><div id="ec-dropdown" class="ec-dropdown" role="listbox" hidden></div></label>
      <label class="vj-field"><span>Settlement mode</span><select id="epay">${opts(payOpts,formObj?.payAcct||'')}</select></label>
      <label class="vj-field"><span>Vendor name</span><input id="ep" value="${esc(formObj?.party||'')}"></label>
      <label class="vj-field"><span>Vendor GSTIN</span><input id="eg" value="${esc(formObj?.gstin||'')}" maxlength="15" placeholder="15-character GSTIN" oninput="const up=this.value.toUpperCase().replace(/[^0-9A-Z]/g,'').slice(0,15);if(this.value!==up)this.value=up;const es=document.getElementById('es');if(es&&up.length>=2&&STATES.some(s=>s[0]===up.slice(0,2)))es.value=up.slice(0,2)"></label>
      <label class="vj-field"><span>Place of supply</span><select id="es">${opts(STATES.map(s=>[s[0],s[0]+' '+s[1]]),formObj?.pos||st)}</select></label>
      <label class="vj-field"><span>Bill / Invoice no.</span><input id="einv" value="${esc(formObj?.inv||'')}"></label>
      <label class="vj-field"><span>Due date (for bills)</span><input id="edue" type="date" value="${esc(formObj?.due||'')}"></label>
      <label class="vj-field"><span>Taxable amount (₹)</span><input id="ea" inputmode="decimal" value="${esc(formObj?.amt||'')}" placeholder="0.00" oninput="updateAmtWords(this,'ew')"><small id="ew" class="vj-hint m">${formObj&&Number(String(formObj.amt||'').replace(/,/g,''))>0?words(Math.round(Number(String(formObj.amt||'').replace(/,/g,''))*100)):''}</small></label>
      <label class="vj-field"><span>GST rate</span><select id="er">${opts(rates,formObj?.rate??18)}</select></label>
      <div class="vj-field span-2"><span>Receipt / bill attachment</span>${attUploadFieldHtml(formObj,'expenses','eatt')}</div>
      <label class="vj-field span-3"><span>Narration</span><input id="en" value="${esc(formObj?.narr||'')}" placeholder="Optional expense notes"></label>
    </div>
    <div class="row" style="margin-top:14px">
      ${isEditing
        ?`<button type="button" data-edit="${esc(formObj.editId)}" data-no="${esc(formObj.no)}" onclick="if(ui.uploadingFiles>0){notify('Please wait for the file upload to finish.');return}const eid=this.dataset.edit,eno=this.dataset.no;act(async()=>{const cat=String(v('ec-label')||'').trim();if(!cat)throw Error('Enter an expense category (e.g. Rent).');await B.expense({editId:eid,date:v('ed'),cat,payAcct:v('epay'),party:v('ep'),gstin:v('eg').toUpperCase(),pos:v('es'),inv:v('einv'),due:v('edue'),amt:v('ea'),rate:+v('er'),att:v('eatt'),narr:v('en')});ui.arg=null;notify('Updated '+eno,1)})">Update expense</button>
          <button type="button" class="o" onclick="ui.arg=null;render()">Cancel edit</button>`
        :`<button type="button" data-draft="${esc(dr?.id||'')}" onclick="if(ui.uploadingFiles>0){notify('Please wait for the file upload to finish.');return}const did=this.dataset.draft;act(async()=>{const cat=String(v('ec-label')||'').trim();if(!cat)throw Error('Enter an expense category (e.g. Rent).');await B.expense({date:v('ed'),cat,payAcct:v('epay'),party:v('ep'),gstin:v('eg').toUpperCase(),pos:v('es'),inv:v('einv'),due:v('edue'),amt:v('ea'),rate:+v('er'),att:v('eatt'),narr:v('en')});if(did)await SD().deleteDraft(B.ownerId(),did).catch(()=>{});D_removeDraftLocal(did);ui.arg=null;notify('Expense posted',1)})">Post expense</button>
          <button type="button" class="o" data-draft="${esc(dr?.id||'')}" onclick="if(ui.uploadingFiles>0){notify('Please wait for the file upload to finish.');return}const did=this.dataset.draft;act(async()=>{const cat=String(v('ec-label')||'').trim();if(!cat)throw Error('Enter an expense category (e.g. Rent).');const p={kind:'EXPENSE',date:v('ed'),cat,payAcct:v('epay'),party:v('ep'),gstin:v('eg').toUpperCase(),pos:v('es'),inv:v('einv'),due:v('edue'),amt:v('ea'),rate:+v('er'),att:v('eatt'),narr:v('en')};if(did)p.id=did;await B.saveDraft(p);ui.arg=null;notify('Expense saved to drafts',1)})">Save as draft</button>`}
    </div></div>`:''}
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">Posted expenses &amp; bills</h3>
      </div>
      ${tbl('expenses',['No.','Date','Vendor','Category','Narration','Amount','Status','Actions'],exEntries.map(e=>[e.no,fd(e.date),e.party||'Direct',(e.meta&&e.meta.expCatLabel)||acctName((e.meta&&e.meta.expCat)||''),e.narr||'',Pp(e.total),e.revBy?'Reversed':'Posted',{html:`${storedFileActionBtn(e.att,e.no+' receipt',w?{kind:'entry',id:e.id,label:'receipt from '+e.no}:null)} ${w&&!e.revBy&&!e.revOf?`<button type="button" class="o s" data-id="${esc(e.id)}" onclick="editEntryGo(this.dataset.id)">Edit</button> <button type="button" class="o s" data-id="${esc(e.id)}" data-no="${esc(e.no)}" onclick="const id=this.dataset.id;askConfirm('Reverse '+this.dataset.no+'?',async()=>{await B.reverse(id);render()})">Reverse</button>`:''}`}]),[5])}
    </div>
  `;
}

function D_removeDraftLocal(did){
  if(!did)return;
  const d=B.d();
  d.drafts=(d.drafts||[]).filter(x=>x.id!==did);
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
    <div class="card">${tbl('drafts',['Kind','Type','Date','Party','Amount (₹)','Updated by','Actions'],dr.map(x=>[x.kind||'VOUCHER',x.kind==='EXPENSE'?acctName(x.cat):(VT[x.type]||x.type||''),fd(x.date||''),x.party||'',x.amt||'0',x.by||'',{html:`${storedFileActionBtn(x.att,'Draft attachment',w?{kind:'draft',id:x.id,label:'draft attachment'}:null)} ${w?`<button type="button" class="o s" data-pg="${x.kind==='EXPENSE'?'exp':'vou'}" data-id="${esc(x.id)}" onclick="go(this.dataset.pg,{draftId:this.dataset.id})">Edit</button> <button type="button" class="s" data-id="${esc(x.id)}" onclick="const id=this.dataset.id;act(async()=>{await B.postDraft(id);notify('Draft posted to ledger',1)})">Post</button> <button type="button" class="o s" data-id="${esc(x.id)}" onclick="const id=this.dataset.id;askConfirm('Delete this draft?',async()=>{await B.deleteDraft(id);render()})">Delete</button>`:''}`}]))}</div>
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
    <div class="card">
      <div class="f">
        <label>Search (no., party, narration)<input value="${esc(ui.histQ||'')}" oninput="ui.histQ=this.value;render()"></label>
        <label>Voucher type<select onchange="ui.histT=this.value;render()"><option value="">All types</option>${opts(Object.entries(VT),tf)}</select></label>
      </div>
    </div>
    <div class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3 style="margin:0">History entries</h3>
      </div>
      ${tbl('transaction_history',['No.','Date','Type','Party','Invoice','Narration','Amount','Status','Actions'],rows.map(e=>[e.no,fd(e.date),VT[e.type]||e.type,e.party||'',e.inv||'',e.narr||'',Pp(e.total),e.revBy?'Reversed':e.revOf?'Reversal':'Posted',{html:`${storedFileActionBtn(e.att,e.no+' attachment',w?{kind:'entry',id:e.id,label:'attachment from '+e.no}:null)} ${w&&!e.revBy&&!e.revOf?`<button type="button" class="o s" data-id="${esc(e.id)}" onclick="editEntryGo(this.dataset.id)">Edit</button> <button type="button" class="o s" data-id="${esc(e.id)}" data-no="${esc(e.no)}" onclick="const id=this.dataset.id;askConfirm('Reverse '+this.dataset.no+'?',async()=>{await B.reverse(id);render()})">Reverse</button>`:''}`}]),[6])}
    </div>
  `;
}

/* ================= MODULE 1: GENERAL LEDGER (Accounting → General Ledger) ================= */
function glSyncDraftFromDom(){
  const g=id=>{const el=document.getElementById(id);return el?String(el.value||'').trim():''};
  ui.ledDraft={
    from:g('gl-from'),
    to:g('gl-to'),
    acct:g('gl-acct'),
    type:g('gl-type'),
    q:g('gl-q')
  };
}
function glApplyFilters(){
  glSyncDraftFromDom();
  ui.led={...ui.led,...ui.ledDraft,page:1,error:''};
  ui.arg=ui.led.acct||null;
  render();
}
function glResetFilters(){
  ui.led={from:'',to:'',acct:'',type:'',q:'',page:1,pageSize:ui.led.pageSize||25,loading:false,error:''};
  ui.ledDraft={from:'',to:'',acct:'',type:'',q:''};
  ui.arg=null;
  render();
}
function glGoPage(p){
  ui.led.page=Math.max(1,Number(p)||1);
  render();
}
function glSetPageSize(sz){
  ui.led.pageSize=sz==='all'?'all':Math.max(10,Number(sz)||25);
  ui.led.page=1;
  render();
}
function pgLed(){
  const d=B.d();
  if(!d){
    return`<div class="top"><div><h1>General Ledger</h1><div class="m">All posted accounting transactions</div></div></div><div class="card"><div class="acct-state-box"><div class="acct-spinner"></div><strong>Loading ledger entries...</strong></div></div>`;
  }
  const argAcct=typeof ui.arg==='string'?ui.arg.trim():'';
  if(argAcct&&argAcct!==ui.led.acct){
    ui.led.acct=argAcct;
    ui.ledDraft.acct=argAcct;
    ui.led.page=1;
  }
  const st=ui.led;
  const drf=ui.ledDraft;
  const allEntries=sortEntriesChrono((d.entries||[]).filter(isPostedEntry));
  const integrity=computeLedgerIntegrity(d.entries||[],d.acc||[]);
  const mAll=B.bal(null,null);
  const accList=buildAccountsByCode(d.acc||[],mAll);
  const selAcct=st.acct?accList.find(a=>String(a.code)===String(st.acct)):null;
  const singleMode=!!selAcct;
  const qLow=String(st.q||'').trim().toLowerCase();

  let openingBal=0;
  let running=0;
  if(singleMode&&st.from){
    allEntries.forEach(e=>{
      if(String(e.date||'')>=st.from)return;
      (e.lines||[]).forEach(l=>{
        if(String(l.c||'')!==String(selAcct.code))return;
        const dr=Number.isFinite(Number(l.dr))?Math.round(Number(l.dr)):0;
        const cr=Number.isFinite(Number(l.cr))?Math.round(Number(l.cr)):0;
        openingBal+='AE'.includes(String(selAcct.type||'').toUpperCase())?(dr-cr):(cr-dr);
      });
    });
    running=openingBal;
  }

  const lines=[];
  const matchedVouchers=new Set();
  let totalDr=0,totalCr=0;
  allEntries.forEach(e=>{
    const dt=normIsoDate(e.date);
    const stF=normIsoDate(st.from),stT=normIsoDate(st.to);
    if(stF&&dt<stF)return;
    if(stT&&dt>stT)return;
    if(st.type&&String(e.type||'').toUpperCase()!==st.type)return;
    const vTypeLabel=VT[e.type]||e.type||'Journal';
    const eNarr=String(e.narr||e.party||'').trim();
    const eSearch=[e.no,vTypeLabel,e.party,e.inv,eNarr].join(' ').toLowerCase();
    (e.lines||[]).forEach(l=>{
      const code=String(l&&l.c!=null?l.c:'').trim();
      if(singleMode&&code!==String(selAcct.code))return;
      const aObj=accList.find(x=>String(x.code)===code);
      const aLabel=aObj?`${aObj.code} ${aObj.name}`:code;
      if(qLow&&!eSearch.includes(qLow)&&!aLabel.toLowerCase().includes(qLow))return;
      const dr=Number.isFinite(Number(l.dr))?Math.round(Number(l.dr)):0;
      const cr=Number.isFinite(Number(l.cr))?Math.round(Number(l.cr)):0;
      totalDr+=dr;totalCr+=cr;
      matchedVouchers.add(e.id||e.no);
      let balVal=0;
      if(singleMode){
        running+='AE'.includes(String(selAcct.type||'').toUpperCase())?(dr-cr):(cr-dr);
        balVal=running;
      }
      lines.push({
        date:dt,
        no:e.no||'',
        type:vTypeLabel,
        account:aLabel,
        desc:eNarr||'—',
        dr,cr,bal:balVal,
        revBy:!!e.revBy,
        revOf:!!e.revOf
      });
    });
  });

  const head=singleMode
    ?['Date','Voucher Number','Voucher Type','Account Name','Description / Narration','Debit (₹)','Credit (₹)','Running Balance']
    :['Date','Voucher Number','Voucher Type','Account Name','Description / Narration','Debit (₹)','Credit (₹)'];
  const nc=singleMode?[5,6,7]:[5,6];

  const exRows=[];
  const pdfRows=[];
  if(singleMode&&st.from&&openingBal!==0){
    const ob=acctBalanceLabel(selAcct.type,openingBal);
    exRows.push([fd(st.from),'','Opening',''+selAcct.code+' '+selAcct.name,'Opening balance before '+fd(st.from),'','', (openingBal/100)]);
    pdfRows.push([fd(st.from),'','Opening',selAcct.code+' '+selAcct.name,'Opening balance before '+fd(st.from),'','',ob.text.replace('₹','Rs. ')+(ob.side?' '+ob.side:'')]);
  }
  lines.forEach(r=>{
    const balFmt=singleMode?acctBalanceLabel(selAcct.type,r.bal):null;
    const vNoText=r.no+(r.revBy?' (Reversed)':r.revOf?' (Reversal)':'');
    exRows.push(singleMode
      ?[fd(r.date),vNoText,r.type,r.account,r.desc,r.dr/100,r.cr/100,(r.bal/100)]
      :[fd(r.date),vNoText,r.type,r.account,r.desc,r.dr/100,r.cr/100]);
    pdfRows.push(singleMode
      ?[fd(r.date),vNoText,r.type,r.account,r.desc,r.dr?inrPdf(r.dr):'-',r.cr?inrPdf(r.cr):'-',inrPdf(Math.abs(r.bal))+(balFmt&&balFmt.side?' '+balFmt.side:'')]
      :[fd(r.date),vNoText,r.type,r.account,r.desc,r.dr?inrPdf(r.dr):'-',r.cr?inrPdf(r.cr):'-']);
  });
  exRows.push(singleMode
    ?['','','','','Total',totalDr/100,totalCr/100,running/100]
    :['','','','','Total',totalDr/100,totalCr/100]);
  const endBalFmt=singleMode?acctBalanceLabel(selAcct.type,running):null;
  pdfRows.push(singleMode
    ?['','','','','Total',inrPdf(totalDr),inrPdf(totalCr),inrPdf(Math.abs(running))+(endBalFmt&&endBalFmt.side?' '+endBalFmt.side:'')]
    :['','','','','Total',inrPdf(totalDr),inrPdf(totalCr)]);

  const exIdx=registerExport(singleMode?'general_ledger_'+selAcct.code:'general_ledger',head,exRows,pdfRows,nc);

  const pageSize=st.pageSize==='all'?Math.max(1,lines.length):Math.max(10,Number(st.pageSize)||25);
  const totalPages=Math.max(1,Math.ceil(lines.length/pageSize));
  const curPage=Math.min(Math.max(1,Number(st.page)||1),totalPages);
  ui.led.page=curPage;
  const startIdx=(curPage-1)*pageSize;
  const pageLines=st.pageSize==='all'?lines:lines.slice(startIdx,startIdx+pageSize);

  const diff=totalDr-totalCr;
  const selRule=selAcct?('AE'.includes(String(selAcct.type||'').toUpperCase())?'Debit − Credit':'Credit − Debit'):'';
  const balCard=singleMode
    ?`<div class="acct-kpi-card is-accent">
        <div class="acct-kpi-label">Selected Account Balance</div>
        <div class="acct-kpi-value">${endBalFmt.text}${endBalFmt.side?`<span class="acct-drcr ${endBalFmt.cls}">${endBalFmt.side}</span>`:''}</div>
        <div class="acct-kpi-sub">${esc(selAcct.code+' '+selAcct.name)} · ${selRule}</div>
      </div>`
    :`<div class="acct-kpi-card ${diff===0?'is-ok':'is-err'}">
        <div class="acct-kpi-label">Debit / Credit Check</div>
        <div class="acct-kpi-value ${diff===0?'is-ok':'is-err'}">${diff===0?'Balanced':inr(Math.abs(diff))}</div>
        <div class="acct-kpi-sub">${diff===0?'Total Debit equals Total Credit':'Net difference across filtered lines'}</div>
      </div>`;

  const integrityIssues=[];
  if(integrity.dupNos.length)integrityIssues.push(`Duplicate voucher numbers detected: ${esc(integrity.dupNos.join(', '))}`);
  if(integrity.unbalanced.length)integrityIssues.push(`Unbalanced entries detected: ${esc(integrity.unbalanced.join(', '))}`);
  if(integrity.unmapped.length)integrityIssues.push(`Unmapped account codes found: ${esc(integrity.unmapped.join(', '))}`);
  const integrityHtml=integrityIssues.length
    ?`<div class="acct-banner is-warn"><div><strong>Data integrity check:</strong> ${integrityIssues.join(' · ')}. Historical records are preserved; use <em>Reverse</em> to correct posted entries.</div></div>`
    :'';

  const acctOptsHtml=`<option value="">All accounts</option>`+accList.map(a=>`<option value="${esc(a.code)}"${String(drf.acct)===String(a.code)?' selected':''}>${esc(a.code+' — '+a.name+(a.unmapped?' (Unmapped)':''))}</option>`).join('');
  const typeOptsHtml=`<option value="">All voucher types</option>`+Object.entries(VT).map(([k,v])=>`<option value="${esc(k)}"${drf.type===k?' selected':''}>${esc(v)}</option>`).join('');

  const openingRowHtml=singleMode&&st.from
    ?(()=>{const ob=acctBalanceLabel(selAcct.type,openingBal);return`<tr class="acct-opening-row"><td class="acct-date">${esc(fd(st.from))}</td><td>—</td><td><span class="acct-badge">Opening</span></td><td>${esc(selAcct.code+' '+selAcct.name)}</td><td class="acct-desc">Opening balance prior to ${esc(fd(st.from))}</td><td class="n acct-zero">—</td><td class="n acct-zero">—</td><td class="n">${ob.text}${ob.side?`<span class="acct-drcr ${ob.cls}">${ob.side}</span>`:''}</td></tr>`})()
    :'';

  const bodyRowsHtml=pageLines.map(r=>{
    const balFmt=singleMode?acctBalanceLabel(selAcct.type,r.bal):null;
    const statusBadge=r.revBy?' <span class="acct-badge acct-badge-warn">Reversed</span>':r.revOf?' <span class="acct-badge acct-badge-info">Reversal</span>':'';
    return`<tr>
      <td class="acct-date">${esc(fd(r.date))}</td>
      <td class="acct-vno">${esc(r.no)}${statusBadge}</td>
      <td><span class="acct-badge">${esc(r.type)}</span></td>
      <td>${esc(r.account)}</td>
      <td class="acct-desc">${esc(r.desc)}</td>
      <td class="n${r.dr?'':' acct-zero'}">${r.dr?inr(r.dr):'—'}</td>
      <td class="n${r.cr?'':' acct-zero'}">${r.cr?inr(r.cr):'—'}</td>
      ${singleMode?`<td class="n">${balFmt.text}${balFmt.side?`<span class="acct-drcr ${balFmt.cls}">${balFmt.side}</span>`:''}</td>`:''}
    </tr>`;
  }).join('');

  const tableHtml=st.loading
    ?`<div class="acct-state-box"><div class="acct-spinner"></div><strong>Loading ledger transactions...</strong><span>Please wait while posted vouchers are fetched.</span></div>`
    :st.error
      ?`<div class="acct-state-box"><strong class="err">Could not load General Ledger</strong><span>${esc(st.error)}</span><button type="button" class="o s" onclick="glResetFilters()">Reset filters</button></div>`
      :!lines.length
        ?`<div class="acct-state-box"><strong>No matching ledger entries</strong><span>${allEntries.length?'Try adjusting or resetting your date range, account, voucher type, or search query.':'Post a voucher, expense, or journal entry to see double-entry ledger postings here.'}</span>${(st.from||st.to||st.acct||st.type||st.q)?`<button type="button" class="o s" onclick="glResetFilters()">Reset filters</button>`:''}</div>`
        :`<div class="acct-table-wrap">
            <table class="acct-table">
              <thead><tr>${head.map((h,j)=>`<th class="${nc.includes(j)?'n':''}">${esc(h)}</th>`).join('')}</tr></thead>
              <tbody>${openingRowHtml}${bodyRowsHtml}</tbody>
              <tfoot>
                <tr>
                  <td colspan="5">Total (${lines.length} line${lines.length===1?'':'s'} across ${matchedVouchers.size} voucher${matchedVouchers.size===1?'':'s'})</td>
                  <td class="n">${inr(totalDr)}</td>
                  <td class="n">${inr(totalCr)}</td>
                  ${singleMode?`<td class="n">${endBalFmt.text}${endBalFmt.side?`<span class="acct-drcr ${endBalFmt.cls}">${endBalFmt.side}</span>`:''}</td>`:''}
                </tr>
              </tfoot>
            </table>
          </div>`;

  const rangeStart=lines.length?startIdx+1:0;
  const rangeEnd=st.pageSize==='all'?lines.length:Math.min(startIdx+pageSize,lines.length);
  const paginationHtml=lines.length?`
    <div class="acct-pagination">
      <span>Showing <strong>${rangeStart}–${rangeEnd}</strong> of <strong>${lines.length}</strong> ledger lines</span>
      <div class="acct-page-btns">
        <label style="display:inline-flex;align-items:center;gap:6px;font-weight:500;color:var(--muted)">Rows
          <select aria-label="Rows per page" onchange="glSetPageSize(this.value)">
            <option value="25"${st.pageSize===25?' selected':''}>25</option>
            <option value="50"${st.pageSize===50?' selected':''}>50</option>
            <option value="100"${st.pageSize===100?' selected':''}>100</option>
            <option value="all"${st.pageSize==='all'?' selected':''}>All</option>
          </select>
        </label>
        <button type="button" class="o s" ${curPage<=1?'disabled':''} onclick="glGoPage(${curPage-1})">Prev</button>
        <span style="padding:0 6px;color:var(--ink-2)">Page ${curPage} / ${totalPages}</span>
        <button type="button" class="o s" ${curPage>=totalPages?'disabled':''} onclick="glGoPage(${curPage+1})">Next</button>
      </div>
    </div>`:'';

  return`
    <div class="top">
      <div>
        <h1>General Ledger</h1>
        <div class="m">All posted accounting transactions${singleMode?' · Viewing '+esc(selAcct.code+' '+selAcct.name):''}</div>
      </div>
      <div class="row" style="margin:0">
        <button type="button" class="o s" ${lines.length?'':'disabled'} onclick="expCsv(${exIdx})">Export to Excel</button>
        <button type="button" class="o s" ${lines.length?'':'disabled'} onclick="savePdf(${exIdx})">Save as PDF</button>
      </div>
    </div>

    <div class="card acct-filter-card">
      <div class="acct-filter-grid">
        <label><span>From Date</span><input id="gl-from" type="date" value="${esc(drf.from)}"></label>
        <label><span>To Date</span><input id="gl-to" type="date" value="${esc(drf.to)}"></label>
        <label><span>Account</span><select id="gl-acct">${acctOptsHtml}</select></label>
        <label><span>Voucher Type</span><select id="gl-type">${typeOptsHtml}</select></label>
        <label class="acct-span-2"><span>Search</span><input id="gl-q" type="search" value="${esc(drf.q)}" placeholder="Voucher no., account, narration, party, invoice..." onkeydown="if(event.key==='Enter'){event.preventDefault();glApplyFilters()}"></label>
      </div>
      <div class="acct-filter-actions">
        <button type="button" onclick="glApplyFilters()">Apply Filters</button>
        <button type="button" class="o" onclick="glResetFilters()">Reset Filters</button>
        <div class="acct-filter-actions-right">
          <span class="m" style="font-size:12px">Audit trail active — reverse posted entries to correct</span>
        </div>
      </div>
    </div>

    ${integrityHtml}

    <div class="acct-kpi-grid">
      <div class="acct-kpi-card">
        <div class="acct-kpi-label">Total Debit</div>
        <div class="acct-kpi-value">${inr(totalDr)}</div>
        <div class="acct-kpi-sub">${st.from||st.to?'Filtered date range':'All posted periods'}</div>
      </div>
      <div class="acct-kpi-card">
        <div class="acct-kpi-label">Total Credit</div>
        <div class="acct-kpi-value">${inr(totalCr)}</div>
        <div class="acct-kpi-sub">${st.from||st.to?'Filtered date range':'All posted periods'}</div>
      </div>
      <div class="acct-kpi-card">
        <div class="acct-kpi-label">Number of Entries</div>
        <div class="acct-kpi-value">${matchedVouchers.size}</div>
        <div class="acct-kpi-sub">${lines.length} debit / credit line${lines.length===1?'':'s'}</div>
      </div>
      ${balCard}
    </div>

    <div class="card">
      <div class="acct-table-head-bar">
        <h3 style="margin:0">${singleMode?esc(selAcct.name)+' Ledger':'Posted Ledger Entries'}</h3>
        <span class="m" style="font-size:12px">${st.from?('From '+fd(st.from)):'From start'} ${st.to?('to '+fd(st.to)):'to latest'}</span>
      </div>
      ${tableHtml}
      ${paginationHtml}
    </div>
  `;
}

const acctName=c=>(B.d().acc.find(a=>String(a.code)==String(c))||{}).name||c;

/* ================= MODULE 2: FINANCIAL REPORTS (Tax & Reporting → Financial Reports) ================= */
function repSyncDraftFromDom(fixedType){
  const g=id=>{const el=document.getElementById(id);return el?String(el.value||'').trim():''};
  ui.repDraft={
    type:fixedType||g('rep-type')||ui.repState.type||'pl',
    from:g('rep-from'),
    to:g('rep-to')
  };
}
function repGenerate(fixedType){
  repSyncDraftFromDom(fixedType);
  const rawFrom=String(ui.repDraft.from||'').trim();
  const rawTo=String(ui.repDraft.to||'').trim();
  const from=rawFrom?normIsoDate(rawFrom):'';
  const to=rawTo?normIsoDate(rawTo):'';
  if(rawFrom&&!from){
    ui.repState={...ui.repState,type:ui.repDraft.type,error:'Enter a valid From Date (YYYY-MM-DD or DD-MM-YYYY).',loading:false};
    render();return;
  }
  if(rawTo&&!to){
    ui.repState={...ui.repState,type:ui.repDraft.type,error:'Enter a valid To Date (YYYY-MM-DD or DD-MM-YYYY).',loading:false};
    render();return;
  }
  if(from&&to&&from>to){
    ui.repState={...ui.repState,type:ui.repDraft.type,error:'From Date cannot be after To Date.',loading:false};
    render();return;
  }
  ui.repDraft={type:ui.repDraft.type,from,to};
  ui.repState={type:ui.repDraft.type,from,to,loading:false,error:''};
  ui.rep=ui.repState.type;
  ui.from=ui.repState.from;
  ui.to=ui.repState.to;
  render();
}
function repPeriodLabel(from,to,mode){
  if(mode==='asof')return to?('As of '+fd(to)):'As of latest posted date';
  if(from&&to)return fd(from)+' to '+fd(to);
  if(from)return'From '+fd(from);
  if(to)return'Up to '+fd(to);
  return'All posted entries';
}
function pgRep(fixedType){
  const role=B.role(),canS3=role!=='VIEWER';
  if(!fixedType&&ui.repState){
    if(ui.rep&&!ui.repState.type)ui.repState.type=ui.rep;
  }
  const cur=fixedType||ui.repState.type||'pl';
  const from=ui.repState.from||'';
  const to=ui.repState.to||'';
  const drfType=fixedType||ui.repDraft.type||cur;
  const drfFrom=ui.repDraft.from||'';
  const drfTo=ui.repDraft.to||'';
  const biz=(B.signedIn()&&B.me().biz)||'ABLE Heat Engineering';

  const titleMap={
    pl:'Profit & Loss',
    bs:'Balance Sheet',
    tb:'Trial Balance',
    cf:canS3&&fixedType==='cf'?'Cash Flow & Schedule III':'Cash Flow Statement'
  };

  let bodyHtml='';
  let exportIdx=-1;
  let errorMsg=ui.repState.error||'';

  try{
    if(cur==='pl'){
      const pl=buildProfitAndLoss(from,to);
      const exRows=[],pdfRows=[];
      const buildStmtRows=(title,rows,totalLabel,totalAmt)=>{
        let h=`<tr class="acct-section-row"><td colspan="2">${esc(title)}</td></tr>`;
        exRows.push([title,'']);pdfRows.push([title,'']);
        rows.forEach(r=>{
          h+=`<tr class="acct-indent"><td>${esc(r.label)}</td><td class="n${r.total?'':' acct-zero'}">${inr(r.total)}</td></tr>`;
          exRows.push(['  '+r.label,r.total/100]);
          pdfRows.push(['  '+r.label,inrPdf(r.total)]);
          const showDetail=r.items.length>1||(r.items.length===1&&r.items[0].name.toLowerCase()!==r.label.toLowerCase());
          if(showDetail){
            r.items.forEach(it=>{
              h+=`<tr class="acct-sub-detail"><td>${esc(it.code?it.code+' '+it.name:it.name)}</td><td class="n">${inr(it.amt)}</td></tr>`;
              exRows.push(['    '+(it.code?it.code+' ':'')+it.name,it.amt/100]);
              pdfRows.push(['    '+(it.code?it.code+' ':'')+it.name,inrPdf(it.amt)]);
            });
          }
        });
        h+=`<tr class="acct-subtotal-row"><td>${esc(totalLabel)}</td><td class="n">${inr(totalAmt)}</td></tr>`;
        exRows.push([totalLabel,totalAmt/100]);pdfRows.push([totalLabel,inrPdf(totalAmt)]);
        return h;
      };
      const isProfit=pl.netProfit>=0;
      const finalLabel=isProfit?'Net Profit':'Net Loss';
      const rowsHtml=buildStmtRows('Income',pl.incomeRows,'Total Income',pl.totalIncome)
        +buildStmtRows('Expenses',pl.expenseRows,'Total Expenses',pl.totalExpenses)
        +`<tr class="${isProfit?'acct-profit-row':'acct-loss-row'}"><td>${finalLabel}</td><td class="n">${inr(pl.netProfit)}</td></tr>`;
      exRows.push([finalLabel,pl.netProfit/100]);
      pdfRows.push([finalLabel,inrPdf(pl.netProfit)]);
      exportIdx=registerExport('profit_and_loss',['Particulars','Amount (₹)'],exRows,pdfRows,[1]);
      const margin=pl.totalIncome>0?((pl.netProfit/pl.totalIncome)*100).toFixed(1)+'%':'—';
      bodyHtml=`
        <div class="acct-kpi-grid">
          <div class="acct-kpi-card"><div class="acct-kpi-label">Total Income</div><div class="acct-kpi-value">${inr(pl.totalIncome)}</div><div class="acct-kpi-sub">Sales + Other Income</div></div>
          <div class="acct-kpi-card"><div class="acct-kpi-label">Total Expenses</div><div class="acct-kpi-value">${inr(pl.totalExpenses)}</div><div class="acct-kpi-sub">Purchases + Operating costs</div></div>
          <div class="acct-kpi-card ${isProfit?'is-ok':'is-err'}"><div class="acct-kpi-label">${finalLabel}</div><div class="acct-kpi-value ${isProfit?'is-ok':'is-err'}">${inr(pl.netProfit)}</div><div class="acct-kpi-sub">Total Income − Total Expenses</div></div>
          <div class="acct-kpi-card"><div class="acct-kpi-label">Net Margin</div><div class="acct-kpi-value">${margin}</div><div class="acct-kpi-sub">${esc(repPeriodLabel(from,to,'period'))}</div></div>
        </div>
        <div class="card">
          <div class="acct-stmt-header">
            <div>
              <h2>PROFIT &amp; LOSS STATEMENT</h2>
              <div class="m">${esc(biz)} · ${esc(repPeriodLabel(from,to,'period'))}</div>
            </div>
            <span class="acct-badge ${isProfit?'acct-badge-ok':'acct-badge-err'}">${finalLabel}: ${inr(pl.netProfit)}</span>
          </div>
          <div class="acct-table-wrap is-report">
            <table class="acct-table">
              <thead><tr><th>Particulars</th><th class="n">Amount (₹)</th></tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>`;
    }else if(cur==='bs'){
      const bs=buildBalanceSheet(from,to);
      const exRows=[],pdfRows=[];
      const renderSideRows=(rows,isExport)=>{
        let h='';
        rows.forEach(r=>{
          if(r.label==='Other Liabilities'&&r.total===0&&!r.items.length)return;
          h+=`<tr class="acct-indent"><td>${esc(r.label)}</td><td class="n${r.total?'':' acct-zero'}">${inr(r.total)}</td></tr>`;
          if(isExport){exRows.push(['  '+r.label,r.total/100]);pdfRows.push(['  '+r.label,inrPdf(r.total)]);}
          const showDetail=r.items.length>1||(r.items.length===1&&r.items[0].name.toLowerCase()!==r.label.toLowerCase()&&r.items[0].name!==r.label);
          if(showDetail){
            r.items.forEach(it=>{
              h+=`<tr class="acct-sub-detail"><td>${esc(it.code?it.code+' '+it.name:it.name)}</td><td class="n">${inr(it.amt)}</td></tr>`;
              if(isExport){exRows.push(['    '+(it.code?it.code+' ':'')+it.name,it.amt/100]);pdfRows.push(['    '+(it.code?it.code+' ':'')+it.name,inrPdf(it.amt)]);}
            });
          }
        });
        return h;
      };
      exRows.push(['ASSETS','']);pdfRows.push(['ASSETS','']);
      const assetsBody=renderSideRows(bs.assetRows,true);
      exRows.push(['Total Assets',bs.totalAssets/100]);pdfRows.push(['Total Assets',inrPdf(bs.totalAssets)]);
      exRows.push(['','']);pdfRows.push(['','']);
      exRows.push(['LIABILITIES','']);pdfRows.push(['LIABILITIES','']);
      const liabBody=renderSideRows(bs.liabRows,true);
      exRows.push(['EQUITY','']);pdfRows.push(['EQUITY','']);
      const eqBody=renderSideRows(bs.equityRows,true);
      exRows.push(['Total Liabilities and Equity',bs.totalLiabEq/100]);pdfRows.push(['Total Liabilities and Equity',inrPdf(bs.totalLiabEq)]);
      exportIdx=registerExport('balance_sheet',['Particulars','Amount (₹)'],exRows,pdfRows,[1]);
      bodyHtml=`
        <div class="acct-banner ${bs.balanced?'is-ok':'is-err'}">
          <div>
            <strong>${bs.balanced?'Balance Sheet is balanced':'Balance Sheet difference detected'}:</strong>
            Total Assets (${inr(bs.totalAssets)}) ${bs.balanced?'=':'≠'} Total Liabilities &amp; Equity (${inr(bs.totalLiabEq)})
            ${bs.balanced?'':` · Difference: ${inr(Math.abs(bs.diff))}`}
          </div>
          <span class="acct-badge ${bs.balanced?'acct-badge-ok':'acct-badge-err'}">${bs.balanced?'BALANCED':'UNBALANCED'}</span>
        </div>
        <div class="acct-kpi-grid">
          <div class="acct-kpi-card"><div class="acct-kpi-label">Total Assets</div><div class="acct-kpi-value">${inr(bs.totalAssets)}</div><div class="acct-kpi-sub">${esc(repPeriodLabel(from,to,'asof'))}</div></div>
          <div class="acct-kpi-card"><div class="acct-kpi-label">Total Liabilities</div><div class="acct-kpi-value">${inr(bs.totalLiabilities)}</div><div class="acct-kpi-sub">Payables, GST, TDS &amp; Loans</div></div>
          <div class="acct-kpi-card"><div class="acct-kpi-label">Total Equity</div><div class="acct-kpi-value">${inr(bs.totalEquity)}</div><div class="acct-kpi-sub">Includes Current Period Profit</div></div>
          <div class="acct-kpi-card ${bs.balanced?'is-ok':'is-err'}"><div class="acct-kpi-label">Current Period Profit</div><div class="acct-kpi-value ${bs.currentProfit>=0?'is-ok':'is-err'}">${inr(bs.currentProfit)}</div><div class="acct-kpi-sub">${from?'Prior profit rolled to Retained Earnings':'Included once in Equity'}</div></div>
        </div>
        <div class="acct-bs-grid">
          <div class="acct-bs-panel">
            <div class="acct-bs-panel-head"><h3>Assets</h3><span class="m">${esc(repPeriodLabel(from,to,'asof'))}</span></div>
            <table class="acct-table">
              <thead><tr><th>Particulars</th><th class="n">Amount (₹)</th></tr></thead>
              <tbody>
                ${assetsBody}
                <tr class="acct-grand-row"><td>Total Assets</td><td class="n">${inr(bs.totalAssets)}</td></tr>
              </tbody>
            </table>
          </div>
          <div class="acct-bs-panel">
            <div class="acct-bs-panel-head"><h3>Liabilities and Equity</h3><span class="m">${esc(repPeriodLabel(from,to,'asof'))}</span></div>
            <table class="acct-table">
              <thead><tr><th>Particulars</th><th class="n">Amount (₹)</th></tr></thead>
              <tbody>
                <tr class="acct-section-row"><td colspan="2">Liabilities</td></tr>
                ${liabBody}
                <tr class="acct-section-row"><td colspan="2">Equity</td></tr>
                ${eqBody}
                <tr class="acct-grand-row"><td>Total Liabilities and Equity</td><td class="n">${inr(bs.totalLiabEq)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>`;
    }else if(cur==='tb'){
      const tb=buildTrialBalance(from,to);
      const exRows=tb.rows.map(r=>[r.code,r.name,r.type,r.dr/100,r.cr/100]);
      exRows.push(['','Total','',tb.totalDr/100,tb.totalCr/100]);
      exRows.push(['','Difference','',Math.abs(tb.diff)/100,0]);
      const pdfRows=tb.rows.map(r=>[r.code,r.name,r.type,r.dr?inrPdf(r.dr):'-',r.cr?inrPdf(r.cr):'-']);
      pdfRows.push(['','Total','',inrPdf(tb.totalDr),inrPdf(tb.totalCr)]);
      pdfRows.push(['','Difference','',inrPdf(Math.abs(tb.diff)),tb.balanced?'Balanced':'Unbalanced']);
      exportIdx=registerExport('trial_balance',['Account Code','Account Name','Account Type','Debit Balance (₹)','Credit Balance (₹)'],exRows,pdfRows,[3,4]);
      const tbRowsHtml=tb.rows.length
        ?tb.rows.map(r=>`<tr>
            <td class="mono">${esc(r.code)}</td>
            <td>${esc(r.name)}</td>
            <td><span class="acct-badge">${esc(r.type)}</span></td>
            <td class="n${r.dr?'':' acct-zero'}">${r.dr?inr(r.dr):'—'}</td>
            <td class="n${r.cr?'':' acct-zero'}">${r.cr?inr(r.cr):'—'}</td>
          </tr>`).join('')
        :`<tr><td colspan="5"><div class="acct-state-box"><strong>No posted account balances</strong><span>Post transactions to generate a Trial Balance.</span></div></td></tr>`;
      bodyHtml=`
        <div class="acct-banner ${tb.balanced?'is-ok':'is-err'}">
          <div>
            <strong>${tb.balanced?'Trial Balance is balanced':'Trial Balance is out of balance'}:</strong>
            Total Debit (${inr(tb.totalDr)}) ${tb.balanced?'=':'≠'} Total Credit (${inr(tb.totalCr)})
            ${tb.balanced?'':` · Difference: ${inr(Math.abs(tb.diff))}`}
          </div>
          <span class="acct-badge ${tb.balanced?'acct-badge-ok':'acct-badge-err'}">${tb.balanced?'BALANCED':'UNBALANCED'}</span>
        </div>
        <div class="acct-kpi-grid">
          <div class="acct-kpi-card"><div class="acct-kpi-label">Total Debit</div><div class="acct-kpi-value">${inr(tb.totalDr)}</div><div class="acct-kpi-sub">${tb.rows.length} accounts shown</div></div>
          <div class="acct-kpi-card"><div class="acct-kpi-label">Total Credit</div><div class="acct-kpi-value">${inr(tb.totalCr)}</div><div class="acct-kpi-sub">${esc(repPeriodLabel(from,to,'asof'))}</div></div>
          <div class="acct-kpi-card ${tb.balanced?'is-ok':'is-err'}"><div class="acct-kpi-label">Difference</div><div class="acct-kpi-value ${tb.balanced?'is-ok':'is-err'}">${inr(Math.abs(tb.diff))}</div><div class="acct-kpi-sub">${tb.balanced?'Zero difference':'Check unmapped or unbalanced entries'}</div></div>
        </div>
        <div class="card">
          <div class="acct-stmt-header">
            <div>
              <h2>TRIAL BALANCE</h2>
              <div class="m">${esc(biz)} · ${esc(repPeriodLabel(from,to,'asof'))}</div>
            </div>
            <span class="acct-badge ${tb.balanced?'acct-badge-ok':'acct-badge-err'}">${tb.balanced?'BALANCED':'UNBALANCED'}</span>
          </div>
          <div class="acct-table-wrap is-report">
            <table class="acct-table">
              <thead><tr><th>Account Code</th><th>Account Name</th><th>Account Type</th><th class="n">Debit Balance (₹)</th><th class="n">Credit Balance (₹)</th></tr></thead>
              <tbody>${tbRowsHtml}</tbody>
              <tfoot>
                <tr>
                  <td colspan="3">Total</td>
                  <td class="n">${inr(tb.totalDr)}</td>
                  <td class="n">${inr(tb.totalCr)}</td>
                </tr>
                <tr>
                  <td colspan="3">Difference (${tb.balanced?'Balanced':'Unbalanced'})</td>
                  <td colspan="2" class="n ${tb.balanced?'ok':'err'}">${inr(Math.abs(tb.diff))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>`;
    }else if(cur==='cf'){
      const cf=buildDirectCashFlow(from,to);
      const exRows=[],pdfRows=[];
      const renderCfGroup=(title,items,subtotalLabel,subtotal)=>{
        let h=`<tr class="acct-section-row"><td colspan="2">${esc(title)}</td></tr>`;
        exRows.push([title,'']);pdfRows.push([title,'']);
        if(!items.length){
          h+=`<tr class="acct-indent"><td class="m">No cash or bank movements in this section</td><td class="n acct-zero">${inr(0)}</td></tr>`;
          exRows.push(['  No cash or bank movements',0]);pdfRows.push(['  No cash or bank movements',inrPdf(0)]);
        }else{
          items.forEach(it=>{
            h+=`<tr class="acct-indent"><td>${esc(it.label)}</td><td class="n ${it.amt>=0?'':'err'}">${inr(it.amt)}</td></tr>`;
            exRows.push(['  '+it.label,it.amt/100]);pdfRows.push(['  '+it.label,inrPdf(it.amt)]);
          });
        }
        h+=`<tr class="acct-subtotal-row"><td>${esc(subtotalLabel)}</td><td class="n ${subtotal>=0?'ok':'err'}">${inr(subtotal)}</td></tr>`;
        exRows.push([subtotalLabel,subtotal/100]);pdfRows.push([subtotalLabel,inrPdf(subtotal)]);
        return h;
      };
      exRows.push(['Opening Cash and Bank Balance',cf.opening/100]);
      pdfRows.push(['Opening Cash and Bank Balance',inrPdf(cf.opening)]);
      const groupsHtml=renderCfGroup('Operating Activities',cf.operating,'Net Cash from Operating Activities',cf.opTotal)
        +renderCfGroup('Investing Activities',cf.investing,'Net Cash from Investing Activities',cf.invTotal)
        +renderCfGroup('Financing Activities',cf.financing,'Net Cash from Financing Activities',cf.finTotal);
      exRows.push(['Total Cash Inflow',cf.totalInflow/100]);pdfRows.push(['Total Cash Inflow',inrPdf(cf.totalInflow)]);
      exRows.push(['Total Cash Outflow',cf.totalOutflow/100]);pdfRows.push(['Total Cash Outflow',inrPdf(cf.totalOutflow)]);
      exRows.push(['Net Cash Flow',cf.netCashFlow/100]);pdfRows.push(['Net Cash Flow',inrPdf(cf.netCashFlow)]);
      exRows.push(['Closing Cash and Bank Balance',cf.closing/100]);pdfRows.push(['Closing Cash and Bank Balance',inrPdf(cf.closing)]);
      exportIdx=registerExport('cash_flow_statement',['Particulars','Amount (₹)'],exRows,pdfRows,[1]);
      bodyHtml=`
        <div class="acct-kpi-grid">
          <div class="acct-kpi-card"><div class="acct-kpi-label">Opening Cash &amp; Bank</div><div class="acct-kpi-value">${inr(cf.opening)}</div><div class="acct-kpi-sub">${from?'Before '+fd(from):'Start of books'}</div></div>
          <div class="acct-kpi-card is-ok"><div class="acct-kpi-label">Total Cash Inflow</div><div class="acct-kpi-value is-ok">${inr(cf.totalInflow)}</div><div class="acct-kpi-sub">Actual Cash &amp; Bank debits</div></div>
          <div class="acct-kpi-card is-err"><div class="acct-kpi-label">Total Cash Outflow</div><div class="acct-kpi-value is-err">${inr(cf.totalOutflow)}</div><div class="acct-kpi-sub">Actual Cash &amp; Bank credits</div></div>
          <div class="acct-kpi-card is-accent"><div class="acct-kpi-label">Net Cash Flow</div><div class="acct-kpi-value ${cf.netCashFlow>=0?'is-ok':'is-err'}">${inr(cf.netCashFlow)}</div><div class="acct-kpi-sub">Inflow − Outflow</div></div>
          <div class="acct-kpi-card"><div class="acct-kpi-label">Closing Cash &amp; Bank</div><div class="acct-kpi-value">${inr(cf.closing)}</div><div class="acct-kpi-sub">${cf.matched?'Matches ledger Cash & Bank':'Differs from ledger: '+inr(cf.closingLedger)}</div></div>
        </div>
        <div class="card">
          <div class="acct-stmt-header">
            <div>
              <h2>CASH FLOW STATEMENT</h2>
              <div class="m">${esc(biz)} · Direct method from actual cash &amp; bank movements · ${esc(repPeriodLabel(from,to,'period'))}</div>
            </div>
            <span class="acct-badge acct-badge-info">Direct Method</span>
          </div>
          <div class="acct-table-wrap is-report">
            <table class="acct-table">
              <thead><tr><th>Particulars</th><th class="n">Amount (₹)</th></tr></thead>
              <tbody>
                <tr class="acct-opening-row"><td>Opening Cash and Bank Balance</td><td class="n">${inr(cf.opening)}</td></tr>
                ${groupsHtml}
                <tr class="acct-section-row"><td colspan="2">Summary Reconciliation</td></tr>
                <tr class="acct-indent"><td>Total Cash Inflow</td><td class="n ok">${inr(cf.totalInflow)}</td></tr>
                <tr class="acct-indent"><td>Total Cash Outflow</td><td class="n err">${inr(cf.totalOutflow)}</td></tr>
                <tr class="acct-subtotal-row"><td>Net Cash Flow (Inflow − Outflow)</td><td class="n ${cf.netCashFlow>=0?'ok':'err'}">${inr(cf.netCashFlow)}</td></tr>
                <tr class="acct-grand-row"><td>Closing Cash and Bank Balance</td><td class="n">${inr(cf.closing)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>`;
      if(fixedType==='cf'&&canS3){
        const r=B.rep(from,to);
        bodyHtml+=`<div class="card" style="margin-top:18px"><h3>Schedule III Statements</h3>${s3Rep(r,r.m,B.d().acc||[])}</div>`;
      }
    }
  }catch(err){
    errorMsg=err&&err.message?err.message:'Unable to generate report.';
  }

  if(errorMsg){
    bodyHtml=`<div class="card"><div class="acct-state-box"><strong class="err">Report error</strong><span>${esc(errorMsg)}</span></div></div>`;
  }

  return`
    <div class="top">
      <div>
        <h1>${fixedType?(titleMap[fixedType]||'Financial Reports'):'Financial Reports'}</h1>
        <div class="m">Live financial statements generated strictly from actual posted accounting transactions.</div>
      </div>
    </div>

    <div class="card acct-filter-card">
      <div class="acct-filter-grid">
        ${fixedType?'':`<label><span>Report</span><select id="rep-type" onchange="repGenerate()">${opts([['pl','Profit & Loss'],['bs','Balance Sheet'],['tb','Trial Balance'],['cf','Cash Flow Statement']],drfType)}</select></label>`}
        <label><span>From Date</span><input id="rep-from" type="date" value="${esc(drfFrom)}"></label>
        <label><span>To Date</span><input id="rep-to" type="date" value="${esc(drfTo)}"></label>
      </div>
      <div class="acct-filter-actions">
        <button type="button" onclick="repGenerate('${fixedType||''}')">Generate Report</button>
        <div class="acct-filter-actions-right">
          <button type="button" class="o" ${exportIdx>=0?'':'disabled'} onclick="expCsv(${exportIdx})">Export to Excel</button>
          <button type="button" class="o" ${exportIdx>=0?'':'disabled'} onclick="savePdf(${exportIdx})">Save as PDF</button>
        </div>
      </div>
    </div>

    ${bodyHtml}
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
  const tab=ui.taxRepTab==='tds'?'tds':'gstr1';
  return`
    <div class="top"><div><h1>Tax report</h1><div class="m">Read-only GST and TDS summary generated from posted vouchers.</div></div></div>
    <div class="grid">
      <div class="card"><div class="t">Output GST</div><div class="big">${inr(s.out)}</div></div>
      <div class="card"><div class="t">Input tax credit</div><div class="big">${inr(s.inp)}</div></div>
      <div class="card"><div class="t">Net GST payable</div><div class="big">${inr(s.gst)}</div></div>
      <div class="card"><div class="t">TDS payable</div><div class="big">${inr(t.cr-t.dr)}</div></div>
    </div>
    ${pageTabsHtml('taxRepTab',tab,[['gstr1','GSTR-1 sales',inv.length],['tds','TDS deductions',te.length]])}
    ${tab==='tds'
      ?`<div class="card"><h3>TDS deductions</h3>${tbl('tds_summary',['Quarter','Date','Party','Section','Taxable','TDS'],te.map(e=>['Q'+(((+e.date.slice(5,7)+8)%12/3|0)+1),fd(e.date),e.party||'',e.meta.sec,Pp(e.meta.tx),Pp(e.meta.tds)]),[4,5])}</div>`
      :`<div class="card"><h3>GSTR-1 sales invoices</h3>${tbl('gstr1_summary',['Invoice','Date','Party','GSTIN','Place of supply','Taxable','CGST','SGST','IGST'],inv.map(e=>[e.no,fd(e.date),e.party||'',e.gstin||'',e.pos,Pp(e.meta.tx),Pp(e.meta.c),Pp(e.meta.s),Pp(e.meta.i)]),[5,6,7,8])}</div>`}
  `;
}

function due(){
  const now=new Date(),y=now.getFullYear(),m=now.getMonth()+1;
  const ny=m===12?y+1:y,nm=m===12?1:m+1;
  const dt=d=>`${ny}-${String(nm).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  return[
    ['TDS deposit (previous month)',dt(7)],
    ['GSTR-1 filing (monthly)',dt(11)],
    ['GSTR-3B filing & payment',dt(20)],
    ['GSTR-9 / 9C annual return (confirm with CA)',`${y}-12-31`],
    ['Tamil Nadu Professional Tax (half-yearly, confirm with CA)',''],
    ['Tamil Nadu Labour Welfare Fund (annual, confirm with CA)','']
  ];
}

function downloadGstr1Json(){
  const d=B.d(),s=B.set(),inv=d.entries.filter(e=>e.type==='SALES'&&e.meta&&!e.revBy&&!e.revOf);
  const payload={
    gstin:s.gstin||'',
    fp:today().slice(5,7)+today().slice(0,4),
    b2b:inv.filter(e=>e.gstin).map(e=>({
      ctin:e.gstin,
      inv:[{inum:e.inv||e.no,idt:fd(e.date),val:(e.total||0)/100,pos:e.pos||s.state,itms:[{num:1,itm_det:{rt:e.meta.rate||0,txval:(e.meta.tx||0)/100,camt:(e.meta.c||0)/100,samt:(e.meta.s||0)/100,iamt:(e.meta.i||0)/100}}]}]
    })),
    b2cs:inv.filter(e=>!e.gstin).map(e=>({pos:e.pos||s.state,rt:e.meta.rate||0,txval:(e.meta.tx||0)/100,camt:(e.meta.c||0)/100,samt:(e.meta.s||0)/100,iamt:(e.meta.i||0)/100}))
  };
  dlBin('gstr1_working_paper.json',new TextEncoder().encode(JSON.stringify(payload,null,2)),'application/json');
  notify('Exported gstr1_working_paper.json',1);
}

function pgGst(){
  const d=B.d(),s=B.summary(),inv=d.entries.filter(e=>e.type=='SALES'&&e.meta),cal=due();
  const tab=ui.gstTab==='calendar'?'calendar':'gstr1';
  return`
    <div class="top">
      <div>
        <h1>GST &amp; compliance</h1>
        <div class="m">Working papers from the ledger. Filing on the government portal is out of scope.</div>
      </div>
      <div class="row"><button type="button" class="o" onclick="downloadGstr1Json()">Export GSTR-1 JSON</button></div>
    </div>
    <div class="grid">
      <div class="card"><div class="t">Output tax</div><div class="big">${inr(s.out)}</div></div>
      <div class="card"><div class="t">Input tax credit</div><div class="big">${inr(s.inp)}</div></div>
      <div class="card"><div class="t">Net payable (GSTR-3B view)</div><div class="big">${inr(s.gst)}</div></div>
    </div>
    ${pageTabsHtml('gstTab',tab,[['gstr1','GSTR-1 working paper',inv.length],['calendar','Compliance calendar',cal.length]])}
    ${tab==='calendar'
      ?`<div class="card">
        <h3>Compliance calendar</h3>
        ${cal.map(x=>`<div class="list-item"><span>${esc(x[0])}</span><span class="mono m">${x[1]?fd(x[1]):'Verify due date'}</span></div>`).join('')}
        <div class="m" style="margin-top:10px">TDS returns are filed quarterly. Confirm all statutory dates, rates, and Tamil Nadu state levies with your Chartered Accountant.</div>
      </div>`
      :`<div class="card">
        <h3>GSTR-1 working paper: sales invoices</h3>
        ${tbl('gstr1_working_paper',['Invoice','Date','Party','GSTIN','Place of supply','Taxable','CGST','SGST','IGST'],inv.map(e=>[e.no,fd(e.date),e.party||'',e.gstin||'',e.pos,Pp(e.meta.tx),Pp(e.meta.c),Pp(e.meta.s),Pp(e.meta.i)]),[5,6,7,8])}
      </div>`}
  `;
}

const GS_SCRIPT=`/**
 * ABLE Heat Engineering — Clean Google Sheets Accounting Connector
 *
 * Setup (takes 1 minute):
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Delete all code in Code.gs, paste this entire file, and press Save.
 * 3. Click Deploy -> New deployment -> Web app:
 *      - Execute as: Me
 *      - Who has access: Anyone
 * 4. Copy the Web app URL (ending in /exec) into the website's
 *    Import & export -> Google Sheets sync tab, save, and click Test connection.
 *
 * Tabs created automatically (clean, readable layout):
 *   Overview | Chart of Accounts | Vouchers | Ledger Entries
 *   GSTR-1 Sales | TDS Register | Parties
 */

// Leave blank when pasted inside your target Google Sheet (recommended).
// Only fill this in if deploying as a standalone script outside the sheet.
const SPREADSHEET_ID = '';

// Optional shared secret matching GOOGLE_SHEETS_SECRET in your server env.
const SECRET_KEY = '';

const SHEET_DEFS = [
  {
    name: 'Overview',
    key: 'summary',
    headers: ['Item', 'Value'],
    moneyCols: [],
    dateCols: [],
    totals: null
  },
  {
    name: 'Chart of Accounts',
    key: 'accounts',
    headers: ['Code', 'Account Name', 'Type', 'System Locked', 'Status'],
    moneyCols: [],
    dateCols: [],
    totals: null
  },
  {
    name: 'Vouchers',
    key: 'vouchers',
    headers: ['Voucher No', 'Date', 'Type', 'Party', 'Invoice No', 'Taxable', 'GST', 'TDS', 'Total', 'Status', 'Due Date', 'Notes'],
    moneyCols: [6, 7, 8, 9],
    dateCols: [2, 11],
    totals: { labelCol: 1, label: 'TOTAL', cols: [6, 7, 8, 9] }
  },
  {
    name: 'Ledger Entries',
    key: 'entries',
    headers: ['Entry No', 'Date', 'Account Code', 'Account Name', 'Party', 'Debit', 'Credit', 'Status', 'Notes'],
    moneyCols: [6, 7],
    dateCols: [2],
    totals: { labelCol: 1, label: 'TOTAL', cols: [6, 7] }
  },
  {
    name: 'GSTR-1 Sales',
    key: 'gstr1',
    headers: ['Invoice No', 'Date', 'Customer', 'GSTIN', 'Place of Supply', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total'],
    moneyCols: [6, 7, 8, 9, 10],
    dateCols: [2],
    totals: { labelCol: 1, label: 'TOTAL', cols: [6, 7, 8, 9, 10] }
  },
  {
    name: 'TDS Register',
    key: 'tds',
    headers: ['Quarter', 'Date', 'Vendor', 'Section', 'Taxable', 'TDS Deducted'],
    moneyCols: [5, 6],
    dateCols: [2],
    totals: { labelCol: 1, label: 'TOTAL', cols: [5, 6] }
  },
  {
    name: 'Parties',
    key: 'parties',
    headers: ['Name', 'Type', 'GSTIN'],
    moneyCols: [],
    dateCols: [],
    totals: null
  }
];

function doGet() {
  try {
    const ss = getSpreadsheet_();
    return jsonResponse_({
      ok: true,
      service: 'ABLE Heat Engineering — Google Sheets Connector',
      message: 'Connected successfully.',
      spreadsheet: ss.getName(),
      sheets: SHEET_DEFS.map(function(d) { return d.name; })
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) {
    return jsonResponse_({ ok: false, code: 'SPREADSHEET_BUSY', error: 'Spreadsheet is busy. Please try again in a few seconds.' });
  }
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('Request body is empty.');
    }
    const data = JSON.parse(e.postData.contents);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('Invalid accounting payload format.');
    }
    if (SECRET_KEY && data.secret !== SECRET_KEY) {
      throw new Error('Invalid synchronization secret.');
    }

    const ss = getSpreadsheet_();
    const counts = {};

    SHEET_DEFS.forEach(function(def) {
      const rawRows = Array.isArray(data[def.key]) ? data[def.key] : [];
      const rows = rawRows.slice(0, 50000).map(function(row) {
        const out = [];
        for (let c = 0; c < def.headers.length; c++) {
          const val = Array.isArray(row) ? row[c] : '';
          out.push(cleanCell_(val, def.moneyCols.indexOf(c + 1) >= 0));
        }
        return out;
      });
      writeTable_(ss, def, rows);
      counts[def.name] = rows.length;
    });

    SpreadsheetApp.flush();

    return jsonResponse_({
      ok: true,
      service: 'ABLE Heat Engineering — Google Sheets Connector',
      message: 'Accounting data synchronized cleanly.',
      spreadsheet: ss.getName(),
      business: String(data.business || ''),
      counts: counts,
      vouchers: counts['Vouchers'] || 0,
      entries: counts['Ledger Entries'] || 0,
      accounts: counts['Chart of Accounts'] || 0,
      gstr1: counts['GSTR-1 Sales'] || 0,
      tds: counts['TDS Register'] || 0,
      parties: counts['Parties'] || 0,
      syncedAt: new Date().toISOString()
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      code: 'SYNC_FAILED',
      error: err && err.message ? err.message : String(err)
    });
  } finally {
    lock.releaseLock();
  }
}

function getSpreadsheet_() {
  const id = String(SPREADSHEET_ID || '').trim();
  if (id) return SpreadsheetApp.openById(id);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error('No active spreadsheet found. Open this script from inside your Google Sheet (Extensions -> Apps Script), or set SPREADSHEET_ID.');
  }
  return active;
}

function cleanCell_(value, isMoney) {
  if (isMoney) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  }
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const s = String(value);
  return /^[=+\\-@]/.test(s) ? "'" + s : s;
}

function writeTable_(ss, def, rows) {
  let sheet = ss.getSheetByName(def.name);
  if (!sheet) sheet = ss.insertSheet(def.name);

  const cols = def.headers.length;
  const allRows = [def.headers].concat(rows);
  let hasTotalRow = false;

  if (def.totals && rows.length > 0) {
    const tRow = new Array(cols).fill('');
    tRow[def.totals.labelCol - 1] = def.totals.label;
    def.totals.cols.forEach(function(colIdx) {
      let sum = 0;
      rows.forEach(function(r) { sum += Number(r[colIdx - 1]) || 0; });
      tRow[colIdx - 1] = Math.round(sum * 100) / 100;
    });
    allRows.push(tRow);
    hasTotalRow = true;
  }

  const totalRows = allRows.length;
  const prevFilter = sheet.getFilter();
  if (prevFilter) prevFilter.remove();
  sheet.getBandings().forEach(function(b) { b.remove(); });

  if (sheet.getMaxRows() < totalRows) {
    sheet.insertRowsAfter(sheet.getMaxRows(), totalRows - sheet.getMaxRows());
  }
  if (sheet.getMaxColumns() < cols) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), cols - sheet.getMaxColumns());
  }

  const clearR = Math.max(sheet.getLastRow(), totalRows);
  const clearC = Math.max(sheet.getLastColumn(), cols);
  sheet.getRange(1, 1, clearR, clearC).clearContent().clearFormat();

  sheet.getRange(1, 1, totalRows, cols).setValues(allRows);

  // Header styling
  sheet.getRange(1, 1, 1, cols)
    .setBackground('#17365D')
    .setFontColor('#FFFFFF')
    .setFontFamily('Arial')
    .setFontSize(10)
    .setFontWeight('bold')
    .setVerticalAlignment('middle')
    .setHorizontalAlignment('left')
    .setWrap(true);
  sheet.setRowHeight(1, 34);
  sheet.setFrozenRows(1);

  const dataRowCount = rows.length;
  if (dataRowCount > 0) {
    const body = sheet.getRange(2, 1, dataRowCount, cols);
    body.setFontFamily('Arial').setFontSize(10).setVerticalAlignment('middle');
    body.applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY);

    def.moneyCols.forEach(function(c) {
      sheet.getRange(2, c, dataRowCount, 1)
        .setNumberFormat('₹#,##0.00;[Red]-₹#,##0.00;"–"')
        .setHorizontalAlignment('right');
    });
    def.dateCols.forEach(function(c) {
      sheet.getRange(2, c, dataRowCount, 1).setNumberFormat('@').setHorizontalAlignment('center');
    });

    sheet.getRange(1, 1, dataRowCount + 1, cols).createFilter();
  }

  if (hasTotalRow) {
    const tr = sheet.getRange(totalRows, 1, 1, cols);
    tr.setBackground('#EEF3F8')
      .setFontFamily('Arial')
      .setFontSize(10)
      .setFontWeight('bold')
      .setVerticalAlignment('middle');
    def.totals.cols.forEach(function(c) {
      sheet.getRange(totalRows, c, 1, 1)
        .setNumberFormat('₹#,##0.00;[Red]-₹#,##0.00;"–"')
        .setHorizontalAlignment('right');
    });
    sheet.setRowHeight(totalRows, 28);
  }

  if (def.name === 'Overview' && dataRowCount > 0) {
    sheet.getRange(2, 1, dataRowCount, 1).setFontWeight('bold');
    sheet.setColumnWidth(1, 220);
    sheet.setColumnWidth(2, 260);
  } else {
    const sample = allRows.slice(0, 60);
    for (let c = 0; c < cols; c++) {
      let maxLen = def.headers[c].length;
      sample.forEach(function(r) {
        const len = String(r[c] === undefined || r[c] === null ? '' : r[c]).length;
        if (len > maxLen) maxLen = len;
      });
      sheet.setColumnWidth(c + 1, Math.min(280, Math.max(95, maxLen * 8 + 24)));
    }
  }

  sheet.setTabColor('#17365D');
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}`;

function copyGsScript(){
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(GS_SCRIPT).then(()=>notify('Apps Script code copied. In Google Sheets open Extensions → Apps Script, paste, save, and deploy as Web app (Anyone).',1)).catch(()=>{ui.showGsCode=true;render()});
  }else{ui.showGsCode=true;render()}
}

function impTemplateDl(kind){
  if(kind==='coa')dl('coa_import_template.csv',csv(['code','name','type'],[['6100','Office Internet','E'],['1610','Petty Cash','A']]));
  else if(kind==='parties')dl('parties_import_template.csv',csv(['name','gstin','type'],[['Sample Customer','','C'],['Sample Vendor','','V']]));
  else if(kind==='opening')dl('opening_balances_template.csv',csv(['ref','date','account','debit','credit','narration'],[['OB-1',today(),'1010','100000','','Opening balance'],['OB-1',today(),'3000','','100000','Opening balance']]));
  else dl('import_template.csv',csv(['ref','date','account','debit','credit','narration'],[['JV-1',today(),'1010','100000','','Sample entry'],['JV-1',today(),'3000','','100000','Sample entry']]));
}

async function runSimpleImport(kind,text){
  const rows=parseCSV(text);
  const head=(rows.shift()||[]).map(x=>x.toLowerCase().trim());
  const ix=k=>head.indexOf(k);
  if(kind==='coa'){
    if(ix('code')<0||ix('name')<0||ix('type')<0)throw Error('CSV header must be: code,name,type (A, L, Q, I, or E)');
    let n=0;
    for(const r of rows){
      const code=String(r[ix('code')]||'').trim(),name=String(r[ix('name')]||'').trim(),type=String(r[ix('type')]||'').trim().toUpperCase();
      if(!code||!name||!TY[type])continue;
      if(B.d().acc.some(a=>String(a.code)===code))continue;
      await B.addAcct({code,name,type});
      n++;
    }
    notify('Imported '+n+' new account(s) into Chart of accounts',1);
    return;
  }
  if(kind==='parties'){
    if(ix('name')<0||ix('type')<0)throw Error('CSV header must be: name,gstin,type (C or V)');
    let n=0;
    for(const r of rows){
      const name=String(r[ix('name')]||'').trim(),gstin=String(ix('gstin')>=0?r[ix('gstin')]:'').trim().toUpperCase(),kindRaw=String(r[ix('type')]||'C').trim().toUpperCase();
      if(!name)continue;
      const pk=kindRaw.startsWith('V')?'V':'C';
      await B.addParty({name,gstin,kind:pk});
      n++;
    }
    notify('Imported '+n+' customer/vendor record(s)',1);
    return;
  }
  ui.txt=text;
  ui.imp=B.preview(text);
  render();
}

function pgIo(){
  const p=ui.imp,s=B.set(),w=B.can('write'),cnt=s.sheetLastCounts;
  if(ui.showGsCode)ui.ioTab='sheets';
  const tab=ui.ioTab==='sheets'?'sheets':'import';
  const impType=ui.impType||'entries';
  const stored=(B.d().imports||[]).filter(b=>isFilePath(b.filePath));
  const hintMap={
    entries:'Columns: <code>ref,date,account,debit,credit,narration</code>. Rows sharing a ref form one balanced entry; accounts match by code then name.',
    opening:'Columns: <code>ref,date,account,debit,credit,narration</code>. Use one ref (e.g. OB-1) whose debits equal credits.',
    coa:'Columns: <code>code,name,type</code> where type is <code>A</code> (Asset), <code>L</code> (Liability), <code>Q</code> (Equity), <code>I</code> (Income), or <code>E</code> (Expense).',
    parties:'Columns: <code>name,gstin,type</code> where type is <code>C</code> (Customer) or <code>V</code> (Vendor).'
  };
  return`
    <div class="top">
      <div>
        <h1>Import &amp; cloud sync</h1>
        <div class="m">Import CSV, Excel (.xlsx/.xls), or Tally XML accounting data, export books, or sync live to Google Sheets.</div>
      </div>
    </div>
    ${pageTabsHtml('ioTab',tab,[['import','Import & export',stored.length],['sheets','Google Sheets sync']])}
    ${tab==='sheets'?`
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
        ${ui.showGsCode?`<div class="m" style="font-size:12px;margin-top:14px;padding:12px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm)"><strong>How to connect your Google Sheet (clean 7-tab layout):</strong><br>1. Open your Google Sheet → <strong>Extensions → Apps Script</strong>, replace everything in <code>Code.gs</code> with the script below, and click <strong>Save</strong>.<br>2. Click <strong>Deploy → New deployment → Web app</strong> (or <strong>Manage deployments → Edit → Version: New version</strong>), set <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong>, then deploy.<br>3. Paste the URL ending in <code>/exec</code> above, click <strong>Save connection</strong>, then <strong>Test connection</strong> and <strong>Sync to Google Sheet now</strong>.<br>Tabs created: <code>Overview</code>, <code>Chart of Accounts</code>, <code>Vouchers</code>, <code>Ledger Entries</code>, <code>GSTR-1 Sales</code>, <code>TDS Register</code>, <code>Parties</code>.</div><pre class="mono" style="margin-top:10px;padding:14px;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);overflow:auto;font-size:12px;line-height:1.5">${esc(GS_SCRIPT)}</pre>`:''}
      </div>
    `:`
      <div class="card">
        <h3>Import data</h3>
        <div class="f" style="margin-bottom:12px">
          <label>Data type<select id="imp-type" onchange="ui.impType=this.value;ui.imp=null;render()">${opts([['entries','Journal entries / Tally XML'],['opening','Opening balances'],['coa','Chart of accounts'],['parties','Customers & vendors']],impType)}</select></label>
        </div>
        <div class="m" style="margin-bottom:12px">${hintMap[impType]||hintMap.entries}</div>
        <div class="row">
          <input type="file" accept=".csv,.xlsx,.xls,.xml" id="fl" onchange="readF(this)" style="max-width:320px">
          <button type="button" class="o" onclick="impTemplateDl(ui.impType||'entries')">Download template</button>
          <button type="button" class="o" onclick="exAll()">Export books</button>
          <button type="button" class="o" onclick="act(async()=>{await B.importUndo();ui.imp=null;render()})">Undo last import</button>
        </div>
        ${p?`${p.dupe?'<p class="err">This file was already imported.</p>':''}${tbl('import_preview',['Ref','Date','Lines','Result'],p.groups.map(g=>[g.ref,fd(g.date||''),g.lines.length,g.errs.join('; ')||'Ready']))}<div class="row"><button type="button" onclick="act(async()=>{const n=await B.importConfirm(ui.txt,ui.impFile);ui.imp=null;ui.impFile=null;notify(n+' entries posted and file saved to app-files',1)})">Confirm import</button></div>`:''}
        ${stored.length?`<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border)"><div class="m" style="font-size:12px;margin-bottom:8px">Uploaded import files (private Storage)</div>${stored.map(b=>`<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px"><span class="mono" style="font-size:12px">${esc(b.fileName||SS().fileNameFromPath(b.filePath))}</span><span class="row" style="gap:6px">${storedFileActionBtn(b.filePath,b.fileName,w?{kind:'import',id:b.id,label:b.fileName||'import file'}:null)}</span></div>`).join('')}</div>`:''}
      </div>
    `}
  `;
}

const MAX_IMPORT_BYTES=10*1024*1024;
function readF(i){
  const f=i&&i.files&&i.files[0];
  if(!f)return;
  if(!f.size||f.size<=0){notify('Selected file is empty.');i.value='';return;}
  if(f.size>MAX_IMPORT_BYTES){notify('File exceeds the 10 MB limit. Split the file and try again.');i.value='';return;}
  ui.impFile=f;
  const n=f.name.toLowerCase();
  const reader=/\.xlsx?$/.test(n)
    ?(window.XLSX?f.arrayBuffer().then(b=>{const w=XLSX.read(b,{cellDates:true});return XLSX.utils.sheet_to_csv(w.Sheets[w.SheetNames[0]],{dateNF:'yyyy-mm-dd'})}):Promise.reject(Error('Excel parser is not loaded. Save the sheet as CSV and try again.')))
    :f.text().then(t=>/^\s*</.test(t)?tally(t):t);
  reader.then(t=>act(()=>runSimpleImport(ui.impType||'entries',t)))
    .catch(e=>{ui.impFile=null;notify((e&&e.message)||'Could not read the selected file.');})
    .finally(()=>{if(i)i.value='';});
}
function exAll(){const rows=[];B.d().entries.forEach(e=>e.lines.forEach(l=>rows.push([e.no,e.date,e.type,e.party||'',e.narr||'',l.c,acctName(l.c),l.dr/100,l.cr/100])));const safeRows=rows.map(r=>r.map(csvSafe)),safeAcc=B.d().acc.map(a=>[a.code,a.name,TY[a.type]].map(csvSafe));if(window.XLSX){try{const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([['Entry','Date','Type','Party','Narration','Code','Account','Debit','Credit'],...safeRows]),'Entries');XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet([['Code','Name','Type'],...safeAcc]),'Accounts');const out=XLSX.write(w,{bookType:'xlsx',type:'array'});dlBin('books_export.xlsx',new Uint8Array(out),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');notify('Exported books_export.xlsx',1);return}catch{}}dl('books_export.csv',csv(['Entry','Date','Type','Party','Narration','Code','Account','Debit','Credit'],rows));notify('Exported books_export.csv',1)}

function mfaCard(){
  return`<div class="card">
    <h3>Authenticator-app MFA</h3>
    ${B.mfaState()?'<span class="ok">MFA is on for your account.</span>':ui.sec?`<p>Add this key to an authenticator app (time-based, 6 digits): <strong class="mono">${ui.sec}</strong></p><div class="f"><label>Code<input id="mc" inputmode="numeric"></label><button type="button" onclick="act(async()=>{await B.mfaOn(v('mc'));ui.sec=null;render()})">Confirm and turn on</button></div>`:'<button type="button" onclick="act(()=>{ui.sec=B.mfaStart();render()})">Set up MFA</button>'}
  </div>`;
}

async function submitTeamInvite(form){
  const btn=form?form.querySelector('button[type="submit"]'):null;
  const errEl=$('#usr-form-err');
  if(errEl)errEl.textContent='';
  const els=form&&form.elements?form.elements:null;
  const rawName=els&&els.name?els.name.value:(($('#un')||{}).value||'');
  const rawEmail=els&&els.email?els.email.value:(($('#ue')||{}).value||'');
  const rawRole=els&&els.role?els.role.value:(($('#ur')||{}).value||'BOOKKEEPER');
  const rawPw=els&&els.password?els.password.value:(($('#up')||{}).value||'');
  const name=String(rawName||'').trim();
  const email=String(rawEmail||'').trim().toLowerCase();
  const role=String(rawRole||'BOOKKEEPER').trim().toUpperCase();
  const password=String(rawPw||'');
  if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
    const msg='Enter a valid email address.';
    if(errEl)errEl.textContent=msg;
    notifyToast(msg);
    const emEl=els&&els.email?els.email:$('#ue');
    if(emEl&&emEl.focus)emEl.focus();
    return false;
  }
  if(password&&password.length<8){
    const msg='Login password must be at least 8 characters.';
    if(errEl)errEl.textContent=msg;
    notifyToast(msg);
    const pwEl=els&&els.password?els.password:$('#up');
    if(pwEl&&pwEl.focus)pwEl.focus();
    return false;
  }
  const finalName=name||email.split('@')[0].replace(/[._+-]+/g,' ').trim().replace(/\b\w/g,c=>c.toUpperCase()).slice(0,80)||'Team Member';
  if(btn){btn.disabled=true;btn.textContent='Assigning...';}
  try{
    await B.invite({name:finalName,email,role});
    let authMsg='Team member added and role assigned. They can create their login using this exact email.';
    if(password){
      if(typeof window.__CREATE_ISOLATED_AUTH_CLIENT__==='function'){
        const tempClient=window.__CREATE_ISOLATED_AUTH_CLIENT__();
        const nameParts=finalName.split(/\s+/);
        const {error:signUpErr}=await tempClient.auth.signUp({
          email,
          password,
          options:{
            data:{
              first_name:nameParts[0]||finalName,
              last_name:nameParts.slice(1).join(' '),
              business_name:(B.me()&&B.me().biz)||'ABLE Heat Engineering'
            }
          }
        });
        if(signUpErr){
          if(/already registered|already exists/i.test(signUpErr.message||'')){
            authMsg='Role assigned. This email already has an account — they can sign in with their existing password.';
          }else{
            authMsg='Role assigned, but login creation returned: '+(signUpErr.message||'error');
          }
        }else{
          authMsg='Team member account and role created. They can sign in now with this email and password.';
        }
      }
    }
    notify(authMsg,1);
  }catch(e){
    const msg=(e&&e.message)||'Unable to add team member.';
    if(errEl)errEl.textContent=msg;
    notifyToast(msg);
  }finally{
    if(btn){btn.disabled=false;btn.textContent='Assign role';}
  }
  return false;
}

async function submitRoleUpdate(btn){
  const id=btn&&btn.dataset?btn.dataset.uid:'';
  if(!id)return;
  const nextRole=v('rs-'+id);
  btn.disabled=true;btn.textContent='Saving...';
  try{
    await B.setUserRole(id,nextRole);
    notify('Role updated',1);
  }catch(e){
    notifyToast((e&&e.message)||'Unable to update role.');
  }finally{
    btn.disabled=false;btn.textContent='Update';
  }
}

function pgUsr(){
  const u=B.users(),roles=['ADMIN','BOOKKEEPER','ACCOUNTANT','VIEWER'],myId=B.me().id;
  return`
    <div class="top"><div><h1>Users &amp; roles</h1><div class="m">Add team members, set a login password (optional), and assign workspace roles.</div></div></div>
    <div class="card">
      <h3>Add team member &amp; assign role</h3>
      <form class="f" onsubmit="event.preventDefault();submitTeamInvite(this)" novalidate>
        <label>Name (optional)<input id="un" name="name" placeholder="Full name or auto from email"></label>
        <label>Email<input id="ue" name="email" type="email" placeholder="member@company.com" required></label>
        <label>Password (optional, min 8)<input id="up" name="password" type="password" minlength="8" autocomplete="new-password" placeholder="Set login password"></label>
        <label>Role<select id="ur" name="role">${opts(roles.map(x=>[x,ROLE_LABELS[x]]),'BOOKKEEPER')}</select></label>
        <button type="submit">Assign role</button>
      </form>
      <div class="m" style="margin-top:8px">If you leave Password blank, the team member should click <strong>Create account</strong> on the Sign In page using this exact email.</div>
      <div id="usr-form-err" class="m" role="alert" aria-live="polite" style="color:#ff8a8a;margin-top:8px"></div>
    </div>
    <div class="card">
      <h3>Team directory</h3>
      ${tbl('users',['Name','Email','Role','Actions'],u.map(x=>{
        const isSelf=x.id===myId;
        if(x.r==='OWNER')return[x.name,x.email,ROLE_LABELS[x.r]||x.r,{html:'<span class="m">Owner</span>'}];
        const delBtn=isSelf?'':` <button type="button" class="o s" data-uid="${esc(x.id)}" data-label="${esc(x.name||x.email)}" onclick="const id=this.dataset.uid,lb=this.dataset.label;askConfirm('Remove '+lb+' from the team directory?',async()=>{await B.deleteUser(id);notify('User removed from team directory',1)})">Delete</button>`;
        return[x.name,x.email,ROLE_LABELS[x.r]||x.r,{html:`<select id="rs-${esc(x.id)}" style="width:auto;min-width:150px">${opts(roles.map(rk=>[rk,ROLE_LABELS[rk]]),x.r)}</select> <button type="button" class="o s" data-uid="${esc(x.id)}" onclick="submitRoleUpdate(this)">Update</button>${delBtn}`}];
      }))}
    </div>
  `;
}

async function checkDirectRolePasswordReady(){
  if(ui.directRolePwChecked)return !!ui.directRolePwReady;
  ui.directRolePwChecked=true;
  try{
    const tok=await getSupabaseAccessToken();
    if(!tok)return false;
    const res=await fetch('/api/admin/status',{headers:{Authorization:'Bearer '+tok}});
    if(res.ok){
      const j=await res.json();
      const ready=!!(j&&j.directPasswordResetReady);
      const changed=ready!==!!ui.directRolePwReady;
      ui.directRolePwReady=ready;
      if(changed&&ui.page==='acctset'&&(ui.acctSetTab||'profile')==='roles'){render();}
    }
  }catch{}
  return !!ui.directRolePwReady;
}

async function submitAccountName(){
  const nextName=String(v('ac-name')||'').trim();
  if(!nextName||nextName.length<2)throw Error('Enter a valid name (at least 2 characters).');
  const client=window.__SUPABASE_CLIENT__;
  if(!client||!client.auth)throw Error('Authentication client is not ready.');
  const parts=nextName.split(/\s+/);
  const {data,error}=await client.auth.updateUser({
    data:{first_name:parts[0]||nextName,last_name:parts.slice(1).join(' '),full_name:nextName}
  });
  if(error)throw Error(error.message||'Unable to update name.');
  if(data&&data.user){
    const cur=window.__SUPABASE_SESSION__;
    if(cur)window.__SUPABASE_SESSION__={...cur,user:data.user};
  }
  const me=B.me();
  if(SD().updateTeamMemberName&&me.email){
    await SD().updateTeamMemberName(B.ownerId(),me.email,nextName).catch(()=>{});
  }
  if(B.setMyName)B.setMyName(nextName);
  notify('Your name has been updated',1);
  render();
}

async function submitAccountEmail(){
  const newEmail=String(v('ac-email')||'').trim().toLowerCase();
  if(!newEmail||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail))throw Error('Enter a valid email address.');
  const me=B.me();
  if(newEmail===(me.email||'').toLowerCase())throw Error('Enter a different email address from your current one.');
  const client=window.__SUPABASE_CLIENT__;
  if(!client||!client.auth)throw Error('Authentication client is not ready.');
  const {error}=await client.auth.updateUser({email:newEmail});
  if(error)throw Error(error.message||'Unable to request email change.');
  notify('Verification link sent to '+newEmail+'. Confirm it to complete the email change.',1,8000);
}

async function submitAccountPassword(){
  const curPw=String(v('ac-cur-pw')||'');
  const newPw=String(v('ac-new-pw')||'');
  const confPw=String(v('ac-conf-pw')||'');
  if(!curPw)throw Error('Enter your current password to verify your identity.');
  if(newPw.length<8)throw Error('New password must be at least 8 characters.');
  if(newPw!==confPw)throw Error('New password and confirmation do not match.');
  const me=B.me();
  if(!me.email)throw Error('No email address found for your account.');
  if(typeof window.__CREATE_ISOLATED_AUTH_CLIENT__==='function'){
    const verifyClient=window.__CREATE_ISOLATED_AUTH_CLIENT__();
    const {error:vErr}=await verifyClient.auth.signInWithPassword({email:me.email,password:curPw});
    if(vErr)throw Error('Current password is incorrect.');
    await verifyClient.auth.signOut().catch(()=>{});
  }
  const client=window.__SUPABASE_CLIENT__;
  if(!client||!client.auth)throw Error('Authentication client is not ready.');
  const {error}=await client.auth.updateUser({password:newPw});
  if(error)throw Error(error.message||'Unable to update password.');
  ['ac-cur-pw','ac-new-pw','ac-conf-pw'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  notify('Your password has been updated',1);
}

async function submitMemberRolePassword(btn){
  const email=String((btn&&btn.dataset&&btn.dataset.email)||'').trim().toLowerCase();
  const uidKey=String((btn&&btn.dataset&&btn.dataset.uid)||'');
  const input=document.getElementById('rp-'+uidKey);
  const newPassword=input?String(input.value||''):'';
  if(!email)throw Error('Missing team member email.');
  if(newPassword.length<8)throw Error('New password must be at least 8 characters.');
  const me=B.me();
  const isSelf=(me.email&&me.email.toLowerCase()===email)||(me.id&&me.id===uidKey);
  btn.disabled=true;btn.textContent='Updating...';
  try{
    if(isSelf){
      const client=window.__SUPABASE_CLIENT__;
      if(!client||!client.auth)throw Error('Authentication client is not ready.');
      const {error}=await client.auth.updateUser({password:newPassword});
      if(error)throw Error(error.message||'Unable to update password.');
      if(input)input.value='';
      notify('Your password has been updated',1);
      return;
    }
    const tok=await getSupabaseAccessToken();
    if(!tok)throw Error('Sign in again before updating role passwords.');
    const res=await fetch('/api/admin/role-password',{
      method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+tok},
      body:JSON.stringify({email,password:newPassword,ownerId:B.ownerId()})
    });
    const j=await res.json().catch(()=>({}));
    if(!res.ok||!j.ok)throw Error(j.error||'Unable to update password. Use Send reset link instead.');
    if(input)input.value='';
    notify(j.message||'Role password updated',1);
  }finally{
    btn.disabled=false;btn.textContent='Update password';
  }
}

async function sendMemberPasswordReset(btn){
  const email=String((btn&&btn.dataset&&btn.dataset.email)||'').trim().toLowerCase();
  if(!email)throw Error('Missing team member email.');
  const client=window.__SUPABASE_CLIENT__;
  if(!client||!client.auth)throw Error('Authentication client is not ready.');
  btn.disabled=true;btn.textContent='Sending...';
  try{
    const redirectTo=window.location.origin+'/auth.html#signin';
    const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo});
    if(error)throw Error(error.message||'Unable to send reset email.');
    notify('Password reset link sent to '+email,1,7000);
  }finally{
    btn.disabled=false;btn.textContent='Send reset link';
  }
}

function pgAcctSet(){
  const me=B.me(),canUsers=B.can('users'),isOwner=B.role()==='OWNER';
  const tabs=[['profile','Profile'],['security','Password & security'],...(canUsers?[['roles','Roles & passwords']]:[])];
  const rawTab=ui.acctSetTab||'profile';
  const tab=tabs.some(x=>x[0]===rawTab)?rawTab:'profile';
  const members=canUsers?B.users():[];
  const roles=['ADMIN','BOOKKEEPER','ACCOUNTANT','VIEWER'];
  return`
    <div class="top">
      <div>
        <h1>Settings</h1>
        <div class="m">Manage your name, email address, account password${canUsers?', and team role passwords':''}.</div>
      </div>
    </div>
    ${pageTabsHtml('acctSetTab',tab,tabs)}
    ${tab==='profile'?`
      <div class="card">
        <h3>Display name</h3>
        <div class="f">
          <label>Full name<input id="ac-name" value="${esc(me.name||'')}" placeholder="Your full name"></label>
          <button type="button" onclick="act(submitAccountName)">Save name</button>
        </div>
      </div>
      <div class="card">
        <h3>Email address</h3>
        <div class="m" style="margin-bottom:12px">Current email: <strong class="mono">${esc(me.email||'—')}</strong>. Changing your email sends a verification link to the new address.</div>
        <div class="f">
          <label>New email address<input id="ac-email" type="email" value="" placeholder="new-email@company.com" autocomplete="email"></label>
          <button type="button" onclick="askConfirm('Send a verification link to update your sign-in email?',submitAccountEmail)">Update email</button>
        </div>
      </div>
    `:tab==='security'?`
      <div class="card">
        <h3>Change password</h3>
        <div class="vj-form-grid">
          <label><span>Current password</span><input id="ac-cur-pw" type="password" autocomplete="current-password" placeholder="Enter current password"></label>
          <label><span>New password (min 8 chars)</span><input id="ac-new-pw" type="password" minlength="8" autocomplete="new-password" placeholder="At least 8 characters"></label>
          <label><span>Confirm new password</span><input id="ac-conf-pw" type="password" minlength="8" autocomplete="new-password" placeholder="Re-enter new password"></label>
        </div>
        <div class="row" style="margin-top:14px">
          <button type="button" onclick="act(submitAccountPassword)">Update password</button>
        </div>
      </div>
      ${mfaCard()}
    `:`
      <div class="card">
        <h3>Roles &amp; role passwords</h3>
        <div class="m" style="margin-bottom:12px">Update team member roles, change your own password directly, or send a password reset link to any member.</div>
        ${tbl('role_passwords',['Name','Email','Role','Password','Actions'],members.map(x=>{
          const isTargetOwner=x.r==='OWNER';
          const isSelf=(me.email&&x.email&&me.email.toLowerCase()===x.email.toLowerCase())||x.id===me.id;
          const canManage=isOwner||!isTargetOwner;
          const canDirectPw=canManage&&(isSelf||!!ui.directRolePwReady);
          const pwCell=canDirectPw?{html:`<input id="rp-${esc(x.id)}" type="password" minlength="8" autocomplete="new-password" placeholder="Min 8 characters" style="min-width:150px">`}:{html:canManage?'<span class="m">Email reset</span>':'<span class="m">Owner only</span>'};
          const roleCell=isTargetOwner?(ROLE_LABELS[x.r]||x.r):{html:`<select id="rs-${esc(x.id)}" style="width:auto;min-width:145px">${opts(roles.map(rk=>[rk,ROLE_LABELS[rk]]),x.r)}</select> <button type="button" class="o s" data-uid="${esc(x.id)}" onclick="submitRoleUpdate(this)">Save role</button>`};
          const actBtns=canManage?`${canDirectPw?`<button type="button" class="s" data-uid="${esc(x.id)}" data-email="${esc(x.email)}" onclick="act(()=>submitMemberRolePassword(this))">Update password</button> `:''}<button type="button" class="o s" data-email="${esc(x.email)}" onclick="act(()=>sendMemberPasswordReset(this))">Send reset link</button>${(!isTargetOwner&&!isSelf)?` <button type="button" class="o s" data-uid="${esc(x.id)}" data-label="${esc(x.name||x.email)}" onclick="const id=this.dataset.uid,lb=this.dataset.label;askConfirm('Remove '+lb+' from the team directory?',async()=>{await B.deleteUser(id);notify('User removed from team directory',1)})">Remove</button>`:''}`:'<span class="m">Protected</span>';
          return[x.name,x.email,roleCell,pwCell,{html:actBtns}];
        }))}
      </div>
      <div class="card">
        <h3>Add team member &amp; assign role</h3>
        <form class="vj-form-grid" onsubmit="event.preventDefault();submitTeamInvite(this)" novalidate>
          <label><span>Name (optional)</span><input id="un" name="name" placeholder="Full name or auto from email"></label>
          <label><span>Email</span><input id="ue" name="email" type="email" placeholder="member@company.com" required></label>
          <label><span>Password (optional, min 8)</span><input id="up" name="password" type="password" minlength="8" autocomplete="new-password" placeholder="Set login password"></label>
          <label><span>Role</span><select id="ur" name="role">${opts(roles.map(x=>[x,ROLE_LABELS[x]]),'BOOKKEEPER')}</select></label>
          <div class="vj-field" style="justify-content:end"><button type="submit">Assign role</button></div>
        </form>
        <div id="usr-form-err" class="m" role="alert" aria-live="polite" style="color:#ff8a8a;margin-top:8px"></div>
      </div>
    `}
  `;
}

function pgSet(){
  const s=B.set(),a=B.can('users'),isOwner=B.role()==='OWNER';
  return`
    <div class="top"><div><h1>Business settings</h1><div class="m">Manage legal profile, GSTIN registrations, accounting basis, period locks, and workspace maintenance.</div></div></div>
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
    <div class="card">
      <h3>Related administration</h3>
      <div class="row">
        <button type="button" class="o" onclick="go('acctset')">Settings (profile, password &amp; roles)</button>
        <button type="button" class="o" onclick="go('audit')">Audit log</button>
        ${isOwner?'<button type="button" class="o" onclick="go(\'bill\')">Subscription &amp; billing</button>':''}
      </div>
    </div>
    ${B.can('write')?`<div class="card">
      <h3>Statutory retention &amp; data export</h3>
      <p class="m" style="margin:0 0 12px">Posted books are preserved under audit trail rules and cannot be deleted while the workspace is active. Use <strong>Reverse</strong> on individual entries to make corrections, and export a full backup anytime.</p>
      <div class="row">
        <button type="button" class="o" onclick="exAll()">Export full books (Excel / CSV)</button>
      </div>
    </div>`:''}
  `;
}

function pgLock(){
  const s=B.set(),tdsMap=s.tdsCfg||{},canLock=B.can('lock');
  const tab=ui.lockTab==='tax'?'tax':'lock';
  return`
    <div class="top"><div><h1>Period lock &amp; tax rules</h1><div class="m">Lock closed accounting periods and configure active GST slabs and TDS thresholds.</div></div></div>
    ${pageTabsHtml('lockTab',tab,[['lock','Period lock'],['tax','Tax rules',Object.keys(tdsMap).length]])}
    ${tab==='tax'?`
      <div class="card">
        <h3>GST slab rates</h3>
        <div class="f">
          <label>Allowed GST rates (%, comma-separated)<input id="grates" value="${esc((s.gstRates||[0,5,18,40]).join(', '))}"></label>
          <button type="button" ${canLock?'':'disabled'} onclick="act(async()=>{const rs=v('grates').split(',').map(x=>Number(x.trim())).filter(n=>!isNaN(n)&&n>=0&&n<=100);if(!rs.length)throw Error('Enter at least one GST rate');await B.saveTaxRules({gstRates:rs});notify('GST rates saved',1)})">Save GST rates</button>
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
    `:`
      <div class="card">
        <h3>Period lock</h3>
        <div class="f">
          <label>Lock all entries up to<input id="sl" type="date" value="${s.lock}"></label>
          <button type="button" ${canLock?'':'disabled'} onclick="act(async()=>{await B.lock(v('sl'));notify('Period lock updated',1)})">Save lock</button>
        </div>
      </div>
    `}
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
function cfRep(){
  const cf=buildDirectCashFlow(ui.repState?ui.repState.from:'',ui.repState?ui.repState.to:'');
  const rows=[
    ['Opening Cash and Bank Balance',Pp(cf.opening)],
    ['Operating Activities',''],
    ...cf.operating.map(x=>['  '+x.label,Pp(x.amt)]),
    ['Net Cash from Operating Activities',Pp(cf.opTotal)],
    ['Investing Activities',''],
    ...cf.investing.map(x=>['  '+x.label,Pp(x.amt)]),
    ['Net Cash from Investing Activities',Pp(cf.invTotal)],
    ['Financing Activities',''],
    ...cf.financing.map(x=>['  '+x.label,Pp(x.amt)]),
    ['Net Cash from Financing Activities',Pp(cf.finTotal)],
    ['Total Cash Inflow',Pp(cf.totalInflow)],
    ['Total Cash Outflow',Pp(cf.totalOutflow)],
    ['Net Cash Flow',Pp(cf.netCashFlow)],
    ['Closing Cash and Bank Balance',Pp(cf.closing)]
  ];
  return tbl('cash_flow',['Particulars','Amount'],rows,[1]);
}
const s3=a=>({A:{1000:'Cash and cash equivalents',1010:'Cash and cash equivalents',1100:'Trade receivables',1500:'Property, plant and equipment',1510:'Property, plant and equipment'}[a.code]||'Other current assets',L:{2200:'Long-term borrowings',2000:'Trade payables'}[a.code]||'Other current liabilities',Q:a.code=='3000'?'Share capital':'Other equity',I:a.code=='4100'?'Other income':'Revenue from operations',E:{5000:'Cost of materials and purchases',5100:'Employee benefit expense',5400:'Depreciation'}[a.code]||'Other expenses'}[a.type]);
function s3Rep(r,m,acc){const g=ty=>{const o={};acc.filter(a=>a.type==ty).forEach(a=>{const x=B.net(a,m);if(x)o[s3(a)]=(o[s3(a)]||0)+x});return Object.entries(o).map(([k,x])=>[k,Pp(x)])};return tbl('schedule_iii',['Schedule III line','Amount'],[['Balance sheet',''],['Equity and liabilities',''],...g('Q'),['Other equity: profit for the period',Pp(r.profit)],...g('L'),['Assets',''],...g('A'),['Statement of profit and loss',''],...g('I'),...g('E'),['Profit for the period',Pp(r.profit)]],[1])}
function recCard(){const d=B.d();return B.can('write')?`<div class="card"><h3>Recurring journals</h3><div class="f" style="margin-bottom:14px"><label>Name<input id="rn"></label><label>Repeats<select id="re">${opts([['M','Monthly'],['Q','Quarterly'],['Y','Yearly']])}</select></label><label>First date<input id="rd" type="date" value="${today()}"></label><label>Debit<select id="rdr">${accOpts('5200')}</select></label><label>Credit<select id="rcr">${accOpts('1010')}</select></label><label>Amount (₹)<input id="ra"></label><button type="button" onclick="act(async()=>{await B.addRec({name:v('rn'),every:v('re'),next:v('rd'),dr:v('rdr'),cr:v('rcr'),amt:v('ra')});render()})">Save schedule</button></div>${tbl('recurring',['Name','Repeats','Next date','Debit','Credit','Amount'],(d.rec||[]).map(r=>[r.name,r.every,fd(r.next),r.dr,r.cr,Pp(Math.round(Number(r.amt)*100))]),[5])}<div class="m" style="margin-top:10px">Due schedules post automatically when you open the app.</div></div>`:''}

function pgBank(){
  const d=B.d(),w=B.can('write'),ac=(typeof ui.arg==='string'&&ui.arg)||'1010',b=(d.bank||[]).filter(x=>x.ac==ac),un=b.filter(x=>!x.m).reduce((s,x)=>s+x.amt,0);
  const tab=w&&ui.bankTab==='rules'?'rules':'statements';
  return`
    <div class="top">
      <div>
        <h1>Bank reconciliation</h1>
        <div class="m">Import a CSV (date, description, amount or debit/credit) or OFX statement, match it to the ledger, and save rules for the rest.</div>
      </div>
      <label style="min-width:240px">Account<select onchange="go('bank',this.value)">${accOpts(ac,a=>a.type=='A')}</select></label>
    </div>
    ${w?pageTabsHtml('bankTab',tab,[['statements','Statements & matching',b.length],['rules','Saved rules',(d.rules||[]).length]]):''}
    ${tab==='rules'&&w?`
      <div class="card">
        <h3>Saved rules</h3>
        <div class="f">
          <label>If description contains<input id="bk"></label>
          <label>Post to account<select id="bc">${accOpts('5900')}</select></label>
          <button type="button" onclick="act(async()=>{await B.bankRule({k:v('bk'),c:v('bc')});render()})">Save rule</button>
        </div>
        <div class="rule-list">${(d.rules||[]).map(r=>`<span class="rule-item">${esc(r.k)} → ${r.c}</span>`).join('')||'<span class="m">No saved rules yet.</span>'}</div>
      </div>
    `:`
      <div class="card">
        ${w?`<div class="row">
          <input type="file" accept=".csv,.ofx,.qfx" data-ac="${esc(ac)}" onchange="readB(this,this.dataset.ac)" style="max-width:300px">
          <button type="button" class="o" data-ac="${esc(ac)}" onclick="const ac=this.dataset.ac;act(async()=>{notify((await B.bankMatch(ac))+' matched',1)})">Auto-match</button>
          <button type="button" class="o" data-ac="${esc(ac)}" onclick="const ac=this.dataset.ac;act(async()=>{notify((await B.bankPost(ac))+' entries posted from rules',1)})">Post unmatched using rules</button>
        </div>`:''}
        <div class="m">Unreconciled amount: <strong class="mono">${inr(un)}</strong></div>
        ${(()=>{const seen=new Set(),files=[];b.forEach(x=>{if(isFilePath(x.filePath)&&!seen.has(x.filePath)){seen.add(x.filePath);files.push({path:x.filePath,name:x.fileName||SS().fileNameFromPath(x.filePath)})}});return files.length?`<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><div class="m" style="font-size:12px;margin-bottom:6px">Uploaded statements (private Storage)</div>${files.map(f=>`<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:6px"><span class="mono" style="font-size:12px">${esc(f.name)}</span><span class="row" style="gap:6px">${storedFileActionBtn(f.path,f.name,w?{kind:'bank',ac,label:f.name||'bank statement'}:null)}</span></div>`).join('')}</div>`:''})()}
      </div>
      <div class="card">${tbl('bank_statement',['Date','Description','Amount','Status'],b.map(x=>[fd(x.date),x.desc,Pp(x.amt),x.m?'Matched':'Unmatched']),[2])}</div>
    `}
  `;
}

function readB(i,ac){
  const f=i&&i.files&&i.files[0];
  if(!f)return;
  if(!f.size||f.size<=0){notify('Selected file is empty.');i.value='';return;}
  if(f.size>MAX_IMPORT_BYTES){notify('File exceeds the 10 MB limit.');i.value='';return;}
  f.text()
    .then(t=>act(async()=>{try{const n=await B.bankImport(t,ac,f);notify(n+' new transactions imported and statement saved',1)}finally{if(i)i.value='';}}))
    .catch(()=>{notify('Could not read the bank statement file.');if(i)i.value='';});
}

function pgPar(){
  const d=B.d(),w=B.can('write'),ag=k=>B.ageing(k).sort((a,b)=>b.tot-a.tot).map(x=>[x.name,...x.b.map(Pp),Pp(x.tot)]),H=['Party','Not due','1-30 days','31-60 days','61-90 days','Over 90','Outstanding'],s=typeof ui.arg==='string'?ui.arg:'',nc=[1,2,3,4,5,6];
  if(s)ui.parTab='statement';
  const recRows=ag('R'),payRows=ag('P');
  const tab=['payables','statement'].includes(ui.parTab)?ui.parTab:'receivables';
  return`
    <div class="top">
      <div>
        <h1>Customers, vendors &amp; ageing</h1>
        <div class="m">Parties are added when you use their name on a voucher. Receipts and payments settle the oldest invoices first.</div>
      </div>
    </div>
    ${pageTabsHtml('parTab',tab,[['receivables','Receivables',recRows.length],['payables','Payables',payRows.length],['statement','Party statement',(d.par||[]).length]])}
    ${tab==='receivables'?`
      ${w?`<div class="card">
        <h3>Add customer or vendor</h3>
        <div class="f">
          <label>Name<input id="pn"></label>
          <label>GSTIN<input id="pg"></label>
          <label>Type<select id="pk">${opts([['C','Customer'],['V','Vendor']],'C')}</select></label>
          <button type="button" onclick="act(async()=>{await B.addParty({name:v('pn'),gstin:v('pg').toUpperCase(),kind:v('pk')});render()})">Add party</button>
        </div>
      </div>`:''}
      <div class="card"><h3>Receivables ageing</h3>${tbl('receivables_ageing',H,recRows,nc)}</div>
    `:tab==='payables'?`
      ${w?`<div class="card">
        <h3>Add customer or vendor</h3>
        <div class="f">
          <label>Name<input id="pn"></label>
          <label>GSTIN<input id="pg"></label>
          <label>Type<select id="pk">${opts([['C','Customer'],['V','Vendor']],'V')}</select></label>
          <button type="button" onclick="act(async()=>{await B.addParty({name:v('pn'),gstin:v('pg').toUpperCase(),kind:v('pk')});render()})">Add party</button>
        </div>
      </div>`:''}
      <div class="card"><h3>Payables ageing</h3>${tbl('payables_ageing',H,payRows,nc)}</div>
    `:`
      <div class="card">
        <h3>Party statement</h3>
        <label style="max-width:360px;margin-bottom:14px">Party<select onchange="ui.parTab='statement';go('par',this.value)"><option value="">Choose a party</option>${opts((d.par||[]).map(p=>[p.name,p.name+' ('+(p.kind=='C'?'customer':'vendor')+')']),s)}</select></label>
        ${s?tbl('statement',['Date','Entry','Type','Narration','Amount'],d.entries.filter(e=>e.party==s&&e.ka).map(e=>[fd(e.date),e.no,VT[e.type],e.narr||'',Pp(e.ka)]),[4]):'<div class="m">Select a customer or vendor to view their ledger statement.</div>'}
      </div>
    `}
  `;
}

function pgTds(){
  const d=B.d(),w=B.can('write'),te=d.entries.filter(e=>e.meta&&e.meta.sec),t=B.bal()['2120']||{dr:0,cr:0};
  const g2bRows=B.g2bMatch();
  const tab=ui.tdsTab==='gstr2b'?'gstr2b':'tds';
  return`
    <div class="top">
      <div>
        <h1>TDS &amp; GSTR-2B</h1>
        <div class="m">Manage TDS deductions, challans, and GSTR-2B purchase invoice reconciliation.</div>
      </div>
    </div>
    ${pageTabsHtml('tdsTab',tab,[['tds','TDS',te.length],['gstr2b','GSTR-2B',g2bRows.length]])}
    ${tab==='gstr2b'?`
      <div class="card">
        <h3>GSTR-2B reconciliation</h3>
        ${w?`<div class="row">
          <input type="file" accept=".json" onchange="readG(this)" style="max-width:300px">
          <span class="m">Upload the JSON file from the GST portal. Purchase vouchers need the supplier GSTIN and invoice number to match.</span>
        </div>`:''}
        ${(()=>{const f=(d.g2b||[]).find(r=>isFilePath(r.filePath));return f?`<div class="row" style="justify-content:space-between;align-items:center;margin:10px 0;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-sm)"><span class="mono" style="font-size:12px">${esc(f.fileName||SS().fileNameFromPath(f.filePath))}</span><span class="row" style="gap:6px">${storedFileActionBtn(f.filePath,f.fileName,w?{kind:'g2b',label:f.fileName||'GSTR-2B file'}:null)}</span></div>`:''})()}
        ${tbl('gstr2b_match',['GSTIN','Invoice','Status','Taxable','Tax'],g2bRows,[3,4])}
      </div>
    `:`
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
    `}
  `;
}

function readG(i){
  const f=i&&i.files&&i.files[0];
  if(!f)return;
  if(!f.size||f.size<=0){notify('Selected file is empty.');i.value='';return;}
  if(f.size>MAX_IMPORT_BYTES){notify('File exceeds the 10 MB limit.');i.value='';return;}
  f.text()
    .then(t=>act(async()=>{try{const n=await B.g2bImport(t,f);notify(n+' invoices imported and GSTR-2B file saved',1)}finally{if(i)i.value='';}}))
    .catch(()=>{notify('Could not read the GSTR-2B JSON file.');if(i)i.value='';});
}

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
if(typeof window.__SUPABASE_ON_BRIDGE_READY__==='function'){window.__SUPABASE_ON_BRIDGE_READY__()}
if(window.__SUPABASE_BRIDGE_READY__){render()}
else{lpShowLoader('Restoring your session...');setTimeout(()=>{if(!window.__SUPABASE_BRIDGE_READY__){lpHideLoader();if(B.signedIn())render()}},15000)}