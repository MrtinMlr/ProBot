import { db, kv, tasks } from 'sdk';
import { desc } from 'sdk/db';
import { probotOrders, probotTickets, probotAudit, probotWalletOps, probotKnownUsers } from '../schema.js';

// Staged SQLite migration: KV remains source of truth (audit 2026-12-28c).
// - Every mirrored entity id is recorded in a sharded KV id-index
//   (mirror:ids:{kind}:{bucket}) so reconciliation compares actual ID
//   sets, not capped list lengths. KV has no key scan, so entities that
//   were pruned from KV lists before this index existed are unknowable:
//   status reports legacyUnknown + indexedSince instead of fake zero.
// - Mirror failures land in per-entity retry records
//   (mirror:retry:{kind}:{hash}) indexed by bucket lists. Nothing is
//   ever dropped for queue size: claim is CAS, delete only after a
//   successful upsert, and after MAX_TRIES a record moves to dead-letter
//   state (kept, counted, skipped) instead of being deleted.
// - Metadata is atomic: error/dead counters via kv.incr, lastSyncAt /
//   lastError via CAS loop. No process-local throttle variable.
const json=(v)=>{try{return JSON.stringify(v??null)}catch{return 'null'}};
const hash=(v)=>{let h1=2166136261,h2=424242;for(const c of String(v)){h1=Math.imul(h1^c.charCodeAt(0),16777619)>>>0;h2=Math.imul(h2^c.charCodeAt(0),31)>>>0}return h1.toString(36)+h2.toString(36)};
const bucketOf=(id,n)=>{let h=0;for(const c of String(id))h=(Math.imul(h,31)+c.charCodeAt(0))>>>0;return h%n};
const ID_BUCKETS=32, RETRY_BUCKETS=16, MAX_TRIES=10, CLAIM_MS=120000;
const KINDS={
 order:{table:probotOrders,idField:'orderId'},
 ticket:{table:probotTickets,idField:'ticketId'},
 audit:{table:probotAudit,idField:'auditId'},
 walletOp:{table:probotWalletOps,idField:'opKey'},
 knownUser:{table:probotKnownUsers,idField:'tgId'},
};
const KIND_NAMES={order:'orders',ticket:'tickets',audit:'audit',walletOp:'walletOps',knownUser:'knownUsers'};

// Local bucket lock (kv.add + CAS steal + tombstone release, same pattern
// as reliability.withLock; local copy avoids a wallet<->sqlmirror cycle).
const bucketChains=new Map();
async function withBucketLock(name,fn){
 // Serialize same-runtime contenders on a promise chain first; the KV
 // lock below then only arbitrates across runtimes.
 const prev=bucketChains.get(name)??Promise.resolve();
 let release;const mine=new Promise(r=>{release=r});
 bucketChains.set(name,prev.then(()=>mine));
 await prev;
 try{return await withBucketLockKv(name,fn)}
 finally{release();if(bucketChains.get(name)===prev.then(()=>mine))bucketChains.delete(name)}
}
async function withBucketLockKv(name,fn){
 const key=`lock:mirror:${name}`,owner='ML'+hash(name+Date.now()+Math.random()),ttlSec=15;
 for(let attempt=0;attempt<40;attempt++){
  const rec={owner,acquiredAt:Date.now(),expiresAt:Date.now()+ttlSec*1000};
  let acquired=false;
  try{
   if(typeof kv.add==='function'){
    acquired=await kv.add(key,rec,{ttl:ttlSec});
    if(!acquired){
     const cur=await kv.get(key).catch(()=>null);
     if((!cur||cur.expiresAt<=Date.now())&&typeof kv.compareAndSwap==='function'){
      const r=await kv.compareAndSwap(key,cur,rec,{ttl:ttlSec}).catch(()=>null);
      acquired=r?.ok===true;
     }
    }
   }else{await kv.set(key,rec);acquired=(await kv.get(key))?.owner===owner}
  }catch{return{ok:false}}
  if(acquired){
   try{return{ok:true,value:await fn()}}
   finally{try{
     const tomb={owner:null,expiresAt:0,releasedAt:Date.now()};
     if(typeof kv.compareAndSwap==='function')await kv.compareAndSwap(key,rec,tomb,{ttl:60});
     else{const c=await kv.get(key);if(c?.owner===owner)await kv.set(key,tomb,{ttl:60})}
   }catch{}}
  }
  try{await kv.get('lock:yield')}catch{return{ok:false}}
 }
 return{ok:false};
}

// ---- atomic metadata ----
async function metaIncr(name,delta=1){
 try{if(typeof kv.incr==='function')return await kv.incr(`mirror:meta:${name}`,delta);
  const cur=Number(await kv.get(`mirror:meta:${name}`))||0;
  await kv.set(`mirror:meta:${name}`,cur+delta);return cur+delta;
 }catch{return null}
}
async function metaCas(name,value,onlyIfNewer=false){
 for(let i=0;i<4;i++){
  try{
   const cur=await kv.get(`mirror:meta:${name}`);
   if(onlyIfNewer&&cur&&Number(cur.at??cur)>=Number(value.at??value))return true;
   if(typeof kv.compareAndSwap!=='function'){await kv.set(`mirror:meta:${name}`,value);return true}
   const r=await kv.compareAndSwap(`mirror:meta:${name}`,cur??null,value);
   if(r?.ok)return true;
  }catch{return false}
 }
 return false;
}
const metaGet=async(name)=>{try{return await kv.get(`mirror:meta:${name}`)}catch{return null}};

// ---- id index ----
const idBucketKey=(kind,id)=>`mirror:ids:${kind}:${bucketOf(id,ID_BUCKETS)}`;
export async function indexMirrorId(kind,id){
 if(id==null||id==='')return false;
 const sid=String(id),key=idBucketKey(kind,sid);
 try{
  const cur=await kv.get(key);
  if(Array.isArray(cur)&&cur.includes(sid))return true;
  const l=await withBucketLock(key,async()=>{
   const list=await kv.get(key);
   if(list!=null&&!Array.isArray(list))return false;
   const arr=Array.isArray(list)?list:[];
   if(!arr.includes(sid)){arr.push(sid);await kv.set(key,arr)}
   return true;
  });
  if(l.ok&&l.value===true){
   // First indexed entity stamps the honest coverage boundary.
   if(await metaGet('indexedSince')==null)await metaCas('indexedSince',Date.now());
   return true;
  }
 }catch{}
 await metaIncr('indexErrors');
 return false;
}
export async function backfillMirrorIds(kind,ids){
 const uniq=[...new Set((ids??[]).filter(x=>x!=null&&x!=='').map(String))];
 let added=0,errors=0;
 const byBucket=new Map();
 for(const id of uniq){const k=idBucketKey(kind,id);byBucket.set(k,[...(byBucket.get(k)??[]),id])}
 for(const [key,list] of byBucket){
  const l=await withBucketLock(key,async()=>{
   const cur=await kv.get(key);
   if(cur!=null&&!Array.isArray(cur))return -1;
   const arr=Array.isArray(cur)?cur:[];let n=0;
   for(const id of list)if(!arr.includes(id)){arr.push(id);n++}
   if(n)await kv.set(key,arr);
   return n;
  });
  if(l.ok&&l.value>=0)added+=l.value;else errors++;
 }
 if(added&&await metaGet('indexedSince')==null)await metaCas('indexedSince',Date.now());
 return{added,errors,total:uniq.length};
}
async function readIndexedIds(kind){
 const ids=new Set();let error=false;
 const keys=Array.from({length:ID_BUCKETS},(_,i)=>`mirror:ids:${kind}:${i}`);
 const lists=await Promise.all(keys.map(k=>kv.get(k).catch(()=>{error=true;return null})));
 for(const l of lists)if(Array.isArray(l))for(const id of l)ids.add(String(id));
 return{ids,error};
}

// ---- retry queue: per-entity records, CAS claim, DLQ, never dropped ----
const retryKey=(kind,id)=>`mirror:retry:${kind}:${hash(id)}`;
const retryBucketKey=(key)=>`mirror:retry-idx:${bucketOf(key,RETRY_BUCKETS)}`;
async function retryIndexAdd(key){
 const bk=retryBucketKey(key);
 const cur=await kv.get(bk).catch(()=>null);
 if(Array.isArray(cur)&&cur.includes(key))return true;
 const l=await withBucketLock(bk,async()=>{
  const list=await kv.get(bk);
  if(list!=null&&!Array.isArray(list))return false;
  const arr=Array.isArray(list)?list:[];
  if(!arr.includes(key)){arr.push(key);await kv.set(bk,arr)}
  return true;
 });
 return l.ok&&l.value===true;
}
async function retryIndexRemove(key){
 const bk=retryBucketKey(key);
 const l=await withBucketLock(bk,async()=>{
  const list=await kv.get(bk);
  if(!Array.isArray(list))return true;
  const arr=list.filter(k=>k!==key);
  if(arr.length!==list.length)await kv.set(bk,arr);
  return true;
 });
 return l.ok;
}
export async function enqueueMirrorRetry(kind,args,entityId){
 const id=entityId??args?.[0]?.id??args?.[0]?.ref??json(args).slice(0,80);
 const key=retryKey(kind,id);
 try{
  for(let i=0;i<5;i++){
   const cur=await kv.get(key);
   if(cur==null){
    const rec={id:String(id),kind,args,at:Date.now(),tries:0,status:'pending',lastError:null};
    if(typeof kv.add==='function'){if(await kv.add(key,rec))break;continue}
    await kv.set(key,rec);break;
   }
   // Existing record: newest payload wins; a dead record revives.
   const revived=cur.status==='dead';
   const next={...cur,args,at:Date.now(),status:revived?'pending':cur.status,tries:revived?0:(cur.tries||0)};
   if(typeof kv.compareAndSwap==='function'){
    const r=await kv.compareAndSwap(key,cur,next);
    if(r?.ok){if(revived)await metaIncr('dead',-1);break}
    continue;
   }
   await kv.set(key,next);if(revived)await metaIncr('dead',-1);break;
  }
  const indexed=await retryIndexAdd(key);
  if(!indexed){await metaIncr('indexErrors');return false}
  try{await tasks.enqueue('mirror',{})}catch{}
  return true;
 }catch{await metaIncr('indexErrors');return false}
}
async function claimRetry(key){
 for(let i=0;i<4;i++){
  const cur=await kv.get(key).catch(()=>null);
  if(!cur||cur.status==='dead')return null;
  const now=Date.now();
  if(cur.status==='processing'&&(cur.claimExpiresAt??0)>now)return null;
  const owner='MR'+hash(key+now+Math.random());
  const next={...cur,status:'processing',claimOwner:owner,claimExpiresAt:now+CLAIM_MS};
  if(typeof kv.compareAndSwap==='function'){
   const r=await kv.compareAndSwap(key,cur,next).catch(()=>null);
   if(r?.ok)return next;
   continue;
  }
  await kv.set(key,next);return next;
 }
 return null;
}
export async function processMirrorRetry(limit=20){
 let keys=[];let error=false;
 const buckets=await Promise.all(Array.from({length:RETRY_BUCKETS},(_,i)=>
  kv.get(`mirror:retry-idx:${i}`).catch(()=>{error=true;return null})));
 for(const b of buckets)if(Array.isArray(b))keys.push(...b);
 keys=[...new Set(keys)];
 let done=0,attempted=0,dead=0;
 for(const key of keys){
  if(attempted>=limit)break;
  const rec=await claimRetry(key);
  if(!rec)continue;
  attempted++;
  const fn=M[rec.kind];
  const ok=fn?await fn(rec.args?.[0],{noRetry:true}).catch(()=>false):false;
  if(ok){
   // Delete only after success, and only our claimed version.
   try{
    if(typeof kv.compareAndSwap==='function'){
     const r=await kv.compareAndSwap(key,rec,{...rec,status:'done',doneAt:Date.now()});
     if(r?.ok)await kv.delete(key);
    }else await kv.delete(key);
   }catch{}
   await retryIndexRemove(key);
   done++;
  }else{
   const tries=(rec.tries||0)+1;
   const isDead=tries>=MAX_TRIES;
   const next={...rec,tries,status:isDead?'dead':'pending',claimOwner:null,claimExpiresAt:null,
    lastErrorAt:Date.now()};
   try{
    if(typeof kv.compareAndSwap==='function')await kv.compareAndSwap(key,rec,next);
    else await kv.set(key,next);
   }catch{}
   if(isDead){dead++;await metaIncr('dead')}
  }
 }
 // Remaining = indexed records not done (pending+processing+dead).
 let pending=0;
 const after=await Promise.all(Array.from({length:RETRY_BUCKETS},(_,i)=>
  kv.get(`mirror:retry-idx:${i}`).catch(()=>null)));
 for(const b of after)if(Array.isArray(b))pending+=b.length;
 if(pending>dead)try{await tasks.enqueue('mirror',{})}catch{}
 return{done,pending,dead,error};
}
export async function mirrorRetryStatus(){
 let indexed=0,error=false;
 const buckets=await Promise.all(Array.from({length:RETRY_BUCKETS},(_,i)=>
  kv.get(`mirror:retry-idx:${i}`).catch(()=>{error=true;return null})));
 for(const b of buckets)if(Array.isArray(b))indexed+=b.length;
 const dead=Number(await metaGet('dead'))||0;
 return{queued:indexed,deadLetter:dead,pending:Math.max(0,indexed-dead),error};
}

// ---- upserts ----
async function upsert(kind,entityId,table,target,values,args,opts={}){
 const indexed=await indexMirrorId(kind,entityId);
 try{
  await db.insert(table).values(values).onConflictDoUpdate({target,set:values}).run();
  await metaCas('lastSyncAt',{at:Date.now()},true);
  return indexed;
 }catch(e){
  await metaIncr('errors');
  await metaCas('lastError',{at:Date.now(),message:String(e?.message||e).slice(0,160)},true);
  if(!opts.noRetry)await enqueueMirrorRetry(kind,args,entityId);
  return false;
 }
}
const M={
 order:(o,opts)=>o?.id?upsert('order',o.id,probotOrders,probotOrders.orderId,{orderId:o.id,userId:o.userId??0,displayNo:o.displayNo??null,status:o.status??'',activationStatus:o.activationStatus??null,priceToman:o.priceToman??null,productId:o.productId??null,payload:json(o),createdAt:o.createdAt??null,updatedAt:Date.now()},[o],opts):Promise.resolve(false),
 ticket:(t,opts)=>t?.id?upsert('ticket',t.id,probotTickets,probotTickets.ticketId,{ticketId:t.id,userId:t.userId??0,status:t.status??'',payload:json(t),createdAt:t.createdAt??null,updatedAt:Date.now()},[t],opts):Promise.resolve(false),
 audit:(row,opts)=>row?.id?upsert('audit',row.id,probotAudit,probotAudit.auditId,{auditId:row.id,action:row.action??'',actor:row.actor??null,payload:json(row),createdAt:row.at??Date.now()},[row],opts):Promise.resolve(false),
 walletOp:(a,opts)=>a?.ref?upsert('walletOp',`${a.uid}:${a.type}:${a.ref}`.slice(0,200),probotWalletOps,probotWalletOps.opKey,{opKey:`${a.uid}:${a.type}:${a.ref}`.slice(0,200),userId:a.uid,type:a.type,ref:String(a.ref).slice(0,120),amountToman:a.amountToman,balanceAfter:a.balanceAfter??null,createdAt:Date.now()},[a],opts):Promise.resolve(false),
 knownUser:(u,opts)=>u?.id?upsert('knownUser',u.id,probotKnownUsers,probotKnownUsers.tgId,{tgId:u.id,username:u.username??null,firstSeen:u.firstSeen??null,lastSeen:u.lastSeen??Date.now()},[u],opts):Promise.resolve(false),
};
export const mirrorOrder=(o)=>M.order(o);
export const mirrorTicket=(t)=>M.ticket(t);
export const mirrorAudit=(r)=>M.audit(r);
export const mirrorWalletOp=(uid,type,ref,amountToman,balanceAfter)=>M.walletOp({uid,type,ref,amountToman,balanceAfter});
export const mirrorKnownUser=(u)=>M.knownUser(u);
export async function listMirroredOrders(limit=50,offset=0){
 try{const rows=await db.select().from(probotOrders).orderBy(desc(probotOrders.createdAt)).limit(limit).offset(offset).all();return{items:rows,error:false}}
 catch{return{items:[],error:true}}
}

// Paginated SQLite id listing for set comparison (cap reported honestly).
async function sqliteIds(kind){
 const {table,idField}=KINDS[kind];
 const ids=new Set();const PAGE=500,MAX_PAGES=40;let truncated=false;
 for(let page=0;page<MAX_PAGES;page++){
  const rows=await db.select().from(table).limit(PAGE).offset(page*PAGE).all();
  for(const r of rows)if(r?.[idField]!=null)ids.add(String(r[idField]));
  if(rows.length<PAGE)break;
  if(page===MAX_PAGES-1)truncated=true;
 }
 return{ids,truncated};
}
// kvIds: {orders:[ids],tickets:[ids],audit:[ids],knownUsers:[ids],
// walletOps:null} — full current KV list ids, backfilled into the index
// before comparing. A plain number is accepted as a list count only
// (no backfill). walletOps has no KV list; its index is the KV truth.
export async function sqliteMigrationStatus(kvIds={}){
 const counts={},reconciliation={};let error=false;
 for(const [kind,name] of Object.entries(KIND_NAMES)){
  const input=kvIds[name];
  let kvList=null;
  if(Array.isArray(input)){kvList=input.length;await backfillMirrorIds(kind,input)}
  else if(Number.isFinite(input))kvList=input;
  let indexed={ids:new Set(),error:true},sql=null,truncated=false;
  try{indexed=await readIndexedIds(kind)}catch{indexed={ids:new Set(),error:true}}
  try{const r=await sqliteIds(kind);sql=r.ids;truncated=r.truncated;
   counts[name]=await db.$count(KINDS[kind].table);
  }catch{counts[name]=null;error=true}
  if(indexed.error)error=true;
  const missingIds=sql?[...indexed.ids].filter(id=>!sql.has(id)):[];
  const extraIds=sql?[...sql].filter(id=>!indexed.ids.has(id)):[];
  reconciliation[name]={
   kv:indexed.ids.size,kvList,sqlite:counts[name],
   missing:sql?missingIds.length:null,
   extra:sql?extraIds.length:null,
   missingIds:missingIds.slice(0,10),extraIds:extraIds.slice(0,10),
   diff:(counts[name]!=null)?counts[name]-indexed.ids.size:null,
   truncated,
   complete:!!sql&&!indexed.error&&!truncated&&missingIds.length===0,
  };
 }
 const retry=await mirrorRetryStatus();
 const [errors,lastSync,lastError,indexedSince,indexErrors]=await Promise.all([
  metaGet('errors'),metaGet('lastSyncAt'),metaGet('lastError'),metaGet('indexedSince'),metaGet('indexErrors')]);
 return{stage:'dual-write-mirror',sourceOfTruth:'kv',counts,reconciliation,
  retryPending:retry.pending,retryQueued:retry.queued,deadLetter:retry.deadLetter,
  mirrorErrors:Number(errors)||0,indexErrors:Number(indexErrors)||0,
  lastSyncAt:lastSync?.at??lastSync??null,
  lastError:lastError?.message??null,lastErrorAt:lastError?.at??null,
  indexedSince:indexedSince??null,legacyUnknown:true,
  error:error||retry.error,
  note:'KV is source of truth; do not switch reads until every kind complete=true (missing=0 by ID). Entities pruned from KV before indexedSince cannot be enumerated (no KV scan).'};
}
