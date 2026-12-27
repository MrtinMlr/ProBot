import { db, kv, tasks } from 'sdk';
import { eq, desc } from 'sdk/db';
import { probotOrders, probotTickets, probotAudit, probotWalletOps, probotKnownUsers } from '../schema.js';

// Staged SQLite migration: KV remains source of truth. Mirror failures are
// never silent: they land in a bounded KV retry queue drained by the
// `mirror` background task, and reconciliation reports KV vs SQLite
// counts, missing rows, retry depth, errors and last successful sync.
const json=(v)=>{try{return JSON.stringify(v??null)}catch{return 'null'}};
const RETRY_KEY='mirror:retry', META_KEY='mirror:meta';
let lastMetaSync=0;
async function meta(patch){if(patch.lastSyncAt&&Date.now()-lastMetaSync<60000)return;lastMetaSync=Date.now();try{const cur=(await kv.get(META_KEY))||{};await kv.set(META_KEY,{...cur,...patch})}catch{}}
export async function enqueueMirrorRetry(kind,args){
 try{
  const q=(await kv.get(RETRY_KEY))||[];
  const id=kind+':'+json(args).slice(0,160);
  if(!q.some(x=>x.id===id))q.push({id,kind,args,at:Date.now(),tries:0});
  while(q.length>200||JSON.stringify(q).length>45000)q.shift();
  await kv.set(RETRY_KEY,q);
  try{await tasks.enqueue('mirror',{})}catch{}
  return true;
 }catch{return false}
}
async function upsert(table,target,values,kind,args,opts={}){
 try{await db.insert(table).values(values).onConflictDoUpdate({target,set:values}).run();
  await meta({lastSyncAt:Date.now()});return true;
 }catch(e){
  const cur=await kv.get(META_KEY).catch(()=>null);
  await meta({errors:(cur?.errors||0)+1,lastError:String(e?.message||e).slice(0,160),lastErrorAt:Date.now()});
  if(!opts.noRetry)await enqueueMirrorRetry(kind,args);
  return false;
 }
}
const M={
 order:(o,opts)=>o?.id?upsert(probotOrders,probotOrders.orderId,{orderId:o.id,userId:o.userId??0,displayNo:o.displayNo??null,status:o.status??'',activationStatus:o.activationStatus??null,priceToman:o.priceToman??null,productId:o.productId??null,payload:json(o),createdAt:o.createdAt??null,updatedAt:Date.now()},'order',[o],opts):Promise.resolve(false),
 ticket:(t,opts)=>t?.id?upsert(probotTickets,probotTickets.ticketId,{ticketId:t.id,userId:t.userId??0,status:t.status??'',payload:json(t),createdAt:t.createdAt??null,updatedAt:Date.now()},'ticket',[t],opts):Promise.resolve(false),
 audit:(row,opts)=>row?.id?upsert(probotAudit,probotAudit.auditId,{auditId:row.id,action:row.action??'',actor:row.actor??null,payload:json(row),createdAt:row.at??Date.now()},'audit',[row],opts):Promise.resolve(false),
 walletOp:(a,opts)=>a?.ref?upsert(probotWalletOps,probotWalletOps.opKey,{opKey:`${a.uid}:${a.type}:${a.ref}`.slice(0,200),userId:a.uid,type:a.type,ref:String(a.ref).slice(0,120),amountToman:a.amountToman,balanceAfter:a.balanceAfter??null,createdAt:Date.now()},'walletOp',[a],opts):Promise.resolve(false),
 knownUser:(u,opts)=>u?.id?upsert(probotKnownUsers,probotKnownUsers.tgId,{tgId:u.id,username:u.username??null,firstSeen:u.firstSeen??null,lastSeen:u.lastSeen??Date.now()},'knownUser',[u],opts):Promise.resolve(false),
};
export const mirrorOrder=(o)=>M.order(o);
export const mirrorTicket=(t)=>M.ticket(t);
export const mirrorAudit=(r)=>M.audit(r);
export const mirrorWalletOp=(uid,type,ref,amountToman,balanceAfter)=>M.walletOp({uid,type,ref,amountToman,balanceAfter});
export const mirrorKnownUser=(u)=>M.knownUser(u);
export async function processMirrorRetry(limit=20){
 let q;try{q=(await kv.get(RETRY_KEY))||[]}catch{return{done:0,pending:-1,error:true}}
 const batch=q.slice(0,limit),rest=q.slice(limit);let done=0;
 for(const item of batch){
  const fn=M[item.kind];
  const ok=fn?await fn(item.args?.[0],{noRetry:true}).catch(()=>false):false;
  if(ok)done++;else if((item.tries||0)<10)rest.push({...item,tries:(item.tries||0)+1});
 }
 try{await kv.set(RETRY_KEY,rest)}catch{return{done,pending:rest.length,error:true}}
 if(rest.length)try{await tasks.enqueue('mirror',{})}catch{}
 return{done,pending:rest.length,error:false};
}
export async function listMirroredOrders(limit=50,offset=0){
 try{const rows=await db.select().from(probotOrders).orderBy(desc(probotOrders.createdAt)).limit(limit).offset(offset).all();return{items:rows,error:false}}
 catch{return{items:[],error:true}}
}
// kvCounts: {orders,tickets,audit,walletOps,knownUsers} from KV lists;
// walletOps KV count is null (per-op keys, no index) -> reported unknown.
export async function sqliteMigrationStatus(kvCounts={}){
 const counts={},reconciliation={};let error=false;
 for(const [name,table] of [['orders',probotOrders],['tickets',probotTickets],['audit',probotAudit],['walletOps',probotWalletOps],['knownUsers',probotKnownUsers]]){
  try{counts[name]=await db.$count(table)}catch{counts[name]=null;error=true}
  const kvCount=Number.isFinite(kvCounts[name])?kvCounts[name]:null;
  reconciliation[name]={kv:kvCount,sqlite:counts[name],
   missing:(kvCount!=null&&counts[name]!=null)?Math.max(0,kvCount-counts[name]):null,
   diff:(kvCount!=null&&counts[name]!=null)?counts[name]-kvCount:null};
 }
 let retryPending=null,m={};
 try{retryPending=((await kv.get(RETRY_KEY))||[]).length}catch{error=true}
 try{m=(await kv.get(META_KEY))||{}}catch{}
 return{stage:'dual-write-mirror',sourceOfTruth:'kv',counts,reconciliation,retryPending,
  mirrorErrors:m.errors||0,lastSyncAt:m.lastSyncAt||null,lastError:m.lastError||null,error,
  note:error?'migration not applied yet or DB unavailable; KV fallback active':'mirror tables readable; do not switch reads until missing=0'};
}
