import { db, kv, tasks } from 'sdk';
import { desc, asc, gt } from 'sdk/db';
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
const ID_BUCKETS=256, LEGACY_ID_BUCKETS=32, RETRY_BUCKETS=128, LEGACY_RETRY_BUCKETS=16, MAX_TRIES=10, CLAIM_MS=120000, BUCKET_BYTE_BUDGET=40000;
const bucketBytes=(v)=>{try{return new TextEncoder().encode(JSON.stringify(v)).length}catch{return JSON.stringify(v).length*2}};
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


// Bucket lists spill to overflow shards (key:1, key:2, ...) before the KV
// 64KB value cap, so a bucket can grow without bound (audit #5). Readers
// merge base + overflow shards; legacy 32/16-bucket keys are still read.
async function readBucketList(baseKey){
 const out=[];let error=false;
 for(let shard=0;shard<64;shard++){
  const k=shard?`${baseKey}:${shard}`:baseKey;
  let v;try{v=await kv.get(k)}catch{error=true;break}
  if(v==null){if(shard===0)continue;break}
  if(!Array.isArray(v)){error=true;break}
  out.push(...v);
 }
 return{items:out,error};
}
async function appendBucketList(baseKey,values){
 // values: array of strings to add if absent. Returns true on success.
 const l=await withBucketLock(baseKey,async()=>{
  const existing=new Set((await readBucketList(baseKey)).items.map(String));
  const fresh=[...new Set(values.map(String))].filter(v=>!existing.has(v));
  if(!fresh.length)return true;
  for(let shard=0;shard<64&&fresh.length;shard++){
   const k=shard?`${baseKey}:${shard}`:baseKey;
   const cur=await kv.get(k);
   if(cur!=null&&!Array.isArray(cur))return false;
   const arr=Array.isArray(cur)?[...cur]:[];
   while(fresh.length&&bucketBytes([...arr,fresh[0]])<=BUCKET_BYTE_BUDGET)arr.push(fresh.shift());
   if(arr.length!==(Array.isArray(cur)?cur.length:0))await kv.set(k,arr);
   else if(fresh.length&&bucketBytes(arr)>BUCKET_BYTE_BUDGET)continue;
   else if(fresh.length&&shard>0&&cur==null){/* unreachable guard */}
  }
  return fresh.length===0;
 });
 return l.ok&&l.value===true;
}
async function removeBucketList(baseKey,value){
 const l=await withBucketLock(baseKey,async()=>{
  for(let shard=0;shard<64;shard++){
   const k=shard?`${baseKey}:${shard}`:baseKey;
   const cur=await kv.get(k).catch(()=>null);
   if(cur==null){if(shard===0)continue;break}
   if(!Array.isArray(cur))continue;
   const arr=cur.filter(x=>x!==value);
   if(arr.length!==cur.length)await kv.set(k,arr);
  }
  return true;
 });
 return l.ok&&l.value===true;
}

// ---- id index ----
const idBucketKey=(kind,id)=>`mirror:ids:${kind}:${bucketOf(id,ID_BUCKETS)}`;
export async function indexMirrorId(kind,id){
 if(id==null||id==='')return false;
 const sid=String(id);
 try{
  if(await appendBucketList(idBucketKey(kind,sid),[sid])){
   if(await metaGet('indexedSince')==null)await metaCas('indexedSince',Date.now());
   return true;
  }
 }catch{}
 await metaIncr('indexErrors');
 return false;
}
export async function backfillMirrorIds(kind,ids){
 const uniq=[...new Set((ids??[]).filter(x=>x!=null&&x!=='').map(String))];
 let errors=0;const byBucket=new Map();
 for(const id of uniq){const k=idBucketKey(kind,id);byBucket.set(k,[...(byBucket.get(k)??[]),id])}
 for(const [key,list] of byBucket)if(!await appendBucketList(key,list))errors++;
 if(uniq.length&&await metaGet('indexedSince')==null)await metaCas('indexedSince',Date.now());
 return{added:uniq.length,errors,total:uniq.length};
}
async function readIndexedIds(kind){
 const ids=new Set();let error=false;
 const keys=[...Array.from({length:ID_BUCKETS},(_,i)=>`mirror:ids:${kind}:${i}`),
  ...Array.from({length:LEGACY_ID_BUCKETS},(_,i)=>`mirror:ids:${kind}:${i}`)];
 // Dedupe: new bucket numbers 0..31 overlap legacy keys (same key space).
 for(const k of [...new Set(keys)]){
  const r=await readBucketList(k);if(r.error)error=true;
  for(const id of r.items)ids.add(String(id));
 }
 return{ids,error};
}

// ---- retry queue: per-entity records, CAS claim, DLQ, never dropped ----
const retryKey=(kind,id)=>`mirror:retry:${kind}:${hash(id)}`;
const retryBucketKey=(key)=>`mirror:retry-idx:${bucketOf(key,RETRY_BUCKETS)}`;
async function retryIndexAdd(key){return appendBucketList(retryBucketKey(key),[key])}
async function retryIndexRemove(key){
 const legacy=`mirror:retry-idx:${bucketOf(key,LEGACY_RETRY_BUCKETS)}`;
 const a=await removeBucketList(retryBucketKey(key),key);
 const b=legacy===retryBucketKey(key)?true:await removeBucketList(legacy,key);
 return a&&b;
}
async function readRetryKeys(){
 const keys=new Set();let error=false;
 const bases=[...Array.from({length:RETRY_BUCKETS},(_,i)=>`mirror:retry-idx:${i}`)];
 for(const k of bases){const r=await readBucketList(k);if(r.error)error=true;for(const x of r.items)keys.add(x)}
 return{keys:[...keys],error};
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
  try{await tasks.enqueue('mirror',{})}catch{await metaIncr('enqueueErrors')} // record kept; daily task + admin stats also drain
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
 const {keys,error}=await readRetryKeys();
 let done=0,attempted=0,dead=0;
 for(const key of keys){
  if(attempted>=limit)break;
  const rec=await claimRetry(key);
  if(!rec)continue;
  attempted++;
  const fn=M[rec.kind];
  const ok=fn?await fn(rec.args?.[0],{noRetry:true}).catch(()=>false):false;
  if(ok){
   // Delete only after success AND only our claimed version. If CAS
   // fails the record was updated concurrently (newer payload): keep
   // it indexed so the new version is retried, never orphan it (#4).
   let removed=false;
   try{
    if(typeof kv.compareAndSwap==='function'){
     const r=await kv.compareAndSwap(key,rec,{...rec,status:'done',doneAt:Date.now()});
     if(r?.ok){await kv.delete(key);removed=true}
    }else{await kv.delete(key);removed=true}
   }catch{}
   if(removed){await retryIndexRemove(key);done++}
  }else{
   const tries=(rec.tries||0)+1;
   const isDead=tries>=MAX_TRIES;
   const next={...rec,tries,status:isDead?'dead':'pending',claimOwner:null,claimExpiresAt:null,lastErrorAt:Date.now()};
   let saved=false;
   try{
    if(typeof kv.compareAndSwap==='function'){const r=await kv.compareAndSwap(key,rec,next);saved=r?.ok===true}
    else{await kv.set(key,next);saved=true}
   }catch{}
   if(saved&&isDead){dead++;await metaIncr('dead')}
  }
 }
 const after=await readRetryKeys();
 const pending=after.keys.length;
 if(pending>dead)try{await tasks.enqueue('mirror',{})}catch{await metaIncr('enqueueErrors')}
 return{done,pending,dead,error:error||after.error};
}
// Admin DLQ replay (#14): dead records return to pending with tries reset.
export async function replayDeadLetters(limit=100){
 const {keys}=await readRetryKeys();let replayed=0;
 for(const key of keys){
  if(replayed>=limit)break;
  const cur=await kv.get(key).catch(()=>null);
  if(!cur||cur.status!=='dead')continue;
  const next={...cur,status:'pending',tries:0,claimOwner:null,claimExpiresAt:null,replayedAt:Date.now()};
  let ok=false;
  try{
   if(typeof kv.compareAndSwap==='function'){const r=await kv.compareAndSwap(key,cur,next);ok=r?.ok===true}
   else{await kv.set(key,next);ok=true}
  }catch{}
  if(ok){replayed++;await metaIncr('dead',-1)}
 }
 if(replayed)try{await tasks.enqueue('mirror',{})}catch{await metaIncr('enqueueErrors')}
 return{replayed};
}
export async function listDeadLetters(limit=20){
 const {keys}=await readRetryKeys();const out=[];
 for(const key of keys){if(out.length>=limit)break;
  const cur=await kv.get(key).catch(()=>null);
  if(cur?.status==='dead')out.push({kind:cur.kind,id:cur.id,tries:cur.tries,at:cur.at,lastErrorAt:cur.lastErrorAt??null});}
 return out;
}
export async function mirrorRetryStatus(){
 const {keys,error}=await readRetryKeys();
 const dead=Number(await metaGet('dead'))||0;
 return{queued:keys.length,deadLetter:dead,pending:Math.max(0,keys.length-dead),error};
}

// ---- upserts ----
async function upsert(kind,entityId,table,target,values,args,opts={}){
 const indexed=await indexMirrorId(kind,entityId);
 try{
  await db.insert(table).values(values).onConflictDoUpdate({target,set:values}).run();
  await metaCas('lastSyncAt',{at:Date.now()},true);
  // Index failure must not be lost (#3): retry re-runs index+upsert
  // (upsert is idempotent). In noRetry mode return false so the retry
  // record itself stays queued instead of being deleted as done.
  if(!indexed&&!opts.noRetry)await enqueueMirrorRetry(kind,args,entityId);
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
 // Keyset pagination on the unique id column with stable order (#6):
 // offset paging without ORDER BY can skip/duplicate rows under inserts.
 const {table,idField}=KINDS[kind];
 const ids=new Set();const PAGE=500,MAX_PAGES=200;let truncated=false,cursor=null;
 for(let page=0;page<MAX_PAGES;page++){
  let q=db.select().from(table);
  if(cursor!=null)q=q.where(gt(table[idField],cursor));
  const rows=await q.orderBy(asc(table[idField])).limit(PAGE).all();
  for(const r of rows)if(r?.[idField]!=null){ids.add(String(r[idField]));cursor=r[idField]}
  if(rows.length<PAGE)break;
  if(page===MAX_PAGES-1)truncated=true;
 }
 return{ids,truncated};
}
// kvIds: {orders:[ids],tickets:[ids],audit:[ids],knownUsers:[ids],
// walletOps:null} — full current KV list ids, backfilled into the index
// before comparing. A plain number is accepted as a list count only
// (no backfill). walletOps has no KV list; its index is the KV truth.
export async function sqliteMigrationStatus(kvIds={},opts={}){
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
   complete:!!sql&&!indexed.error&&!truncated&&!opts.partial&&missingIds.length===0&&extraIds.length===0,
  };
 }
 const retry=await mirrorRetryStatus();
 const [errors,lastSync,lastError,indexedSince,indexErrors,enqueueErrors]=await Promise.all([
  metaGet('errors'),metaGet('lastSyncAt'),metaGet('lastError'),metaGet('indexedSince'),metaGet('indexErrors'),metaGet('enqueueErrors')]);
 return{stage:'dual-write-mirror',sourceOfTruth:'kv',counts,reconciliation,
  retryPending:retry.pending,retryQueued:retry.queued,deadLetter:retry.deadLetter,
  mirrorErrors:Number(errors)||0,indexErrors:Number(indexErrors)||0,enqueueErrors:Number(enqueueErrors)||0,partial:opts.partial===true,
  lastSyncAt:lastSync?.at??lastSync??null,
  lastError:lastError?.message??null,lastErrorAt:lastError?.at??null,
  indexedSince:indexedSince??null,legacyUnknown:true,
  error:error||retry.error,
  note:'KV is source of truth; do not switch reads until every kind complete=true (missing=0 AND extra=0 by ID, full scan). Entities pruned from KV before indexedSince cannot be enumerated (no KV scan).'};
}
