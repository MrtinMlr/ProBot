import { kv } from 'sdk';
import { randomId } from './wallet.js';
// Telegram Serverless KV DOES support atomic add/incr/compareAndSwap
// (verified in the bundled SDK docs); locks use them when present and
// fall back to owner-token + verify-after-write on older runtimes.
// Multi-key money flows still are not one transaction: idempotency
// keys + journal remain the mitigation there.
const getArr=async k=>{try{const v=await kv.get(k);return Array.isArray(v)?v:[]}catch{return[]}};
const strictArr=async k=>{const v=await kv.get(k);if(v==null)return[];if(!Array.isArray(v))throw new Error('list corrupt');return v;};
const set=async(k,v)=>{try{await kv.set(k,v);return true}catch{return false}};
const localLocks=new Map();
// KV values cap at 64KB JSON. Count-only caps let lists grow past it and
// writes start failing; prune newest-first lists to a byte budget.
export const KV_BYTE_BUDGET=48000;
export const kvBytes=(v)=>{try{return new TextEncoder().encode(JSON.stringify(v)).length}catch{return JSON.stringify(v)?.length??0}};
export function pruneToBytes(list,budget=KV_BYTE_BUDGET,keep=null){
 if(!Array.isArray(list))return list;
 let out=list,bytes=kvBytes(out);
 while(out.length>1&&bytes>budget){
  let i=out.length-1;
  if(keep){while(i>0&&keep(out[i]))i--;if(i===0&&keep(out[0]))break;}
  out=out.filter((_,j)=>j!==i);bytes=kvBytes(out);
 }
 return out;
}
// Lock via atomic kv.add (only-if-absent) + CAS steal/release when the
// SDK supports them; owner-token verify-after-write is the fallback.
// No timers exist in serverless, so no auto-renewal:
// ttlMs must exceed the critical section. `retries` is opt-in for short
// internal sections (queue/journal/orders) where waiting beats failing;
// money entry points keep retries=0 so a double-tap is rejected, not queued.
export async function withLock(name,fn,opts={}){
 const ttlMs=typeof opts==='number'?opts:(opts.ttlMs??15000);
 const retries=typeof opts==='number'?0:(opts.retries??0);
 // staleMs (opt-in, provider calls): a lock older than this is presumed
 // hung and may be stolen long before ttlMs. Without it a hung CardGozar
 // fetch pinned create-link for the full 60s ttl, and the next tap
 // re-acquired and hung again, so every tap said LOCKED forever.
 const staleMs=typeof opts==='number'?null:(opts.staleMs??null);
 for(let attempt=0;;attempt++){
  const local=localLocks.get(name);
  // A hung provider fetch must not pin this runtime forever: the local
  // entry expires with the KV lock, so a later tap can recover instead
  // of returning LOCKED for the life of the warm instance.
  if(!local||local.expiresAt<=Date.now()||(staleMs!=null&&Date.now()-(local.acquiredAt??0)>=staleMs)){
   const owner=randomId('LL');
   localLocks.set(name,{owner,acquiredAt:Date.now(),expiresAt:Date.now()+ttlMs});
   try{const r=await withLockKv(name,fn,ttlMs,staleMs);
    if(r.ok||r.code!=='LOCKED'||attempt>=retries)return r;
   }finally{if(localLocks.get(name)?.owner===owner)localLocks.delete(name)}
  }else if(attempt>=retries)return{ok:false,code:'LOCKED'};
  try{await kv.get('lock:yield')}catch{return{ok:false,code:'LOCK_ERROR'}}
 }
}
async function withLockKv(name,fn,ttlMs,staleMs=null){
 const key=`lock:${name}`,owner=randomId('LK'),now=Date.now();
 const rec={owner,acquiredAt:now,expiresAt:now+ttlMs};
 const ttlSec=Math.max(1,Math.ceil(ttlMs/1000));
 let acquired=false;
 if(typeof kv.add==='function'){
  try{acquired=await kv.add(key,rec,{ttl:ttlSec})}catch{return{ok:false,code:'LOCK_ERROR'}}
  if(!acquired){
   // Held (or an expired-but-not-yet-evicted record): steal only when
   // expired/stale, atomically via CAS so two stealers cannot both win.
   let cur;try{cur=await kv.get(key)}catch{return{ok:false,code:'LOCK_ERROR'}}
   const stealable=!cur||cur.expiresAt<=now||(staleMs!=null&&(cur.acquiredAt==null||now-cur.acquiredAt>=staleMs));
   if(!stealable)return{ok:false,code:'LOCKED'};
   if(typeof kv.compareAndSwap==='function'){
    try{const r=await kv.compareAndSwap(key,cur,rec,{ttl:ttlSec});acquired=r?.ok===true}catch{return{ok:false,code:'LOCK_ERROR'}}
    if(!acquired)return{ok:false,code:'LOCKED'};
   }else{
    if(!await set(key,rec))return{ok:false,code:'LOCK_ERROR'};
    let verify;try{verify=await kv.get(key)}catch{return{ok:false,code:'LOCK_ERROR'}}
    if(verify?.owner!==owner)return{ok:false,code:'LOCKED'};
   }
  }
 }else{
  let cur;try{cur=await kv.get(key)}catch{return{ok:false,code:'LOCK_ERROR'}}
  if(cur&&cur.expiresAt>now&&!(staleMs!=null&&(cur.acquiredAt==null||now-cur.acquiredAt>=staleMs)))return{ok:false,code:'LOCKED'};
  if(!await set(key,rec))return{ok:false,code:'LOCK_ERROR'};
  let verify;try{verify=await kv.get(key)}catch{return{ok:false,code:'LOCK_ERROR'}}
  if(verify?.owner!==owner)return{ok:false,code:'LOCKED'};
 }
 try{return{ok:true,value:await fn()}}finally{
  // Release ONLY via CAS to a short-TTL tombstone, never an unconditional
  // delete: between a CAS-release and a delete, another invocation can
  // acquire the lock and the delete would remove THEIR lock (audit P0).
  // Tombstone is expired (expiresAt:0) so next acquirer steals via CAS;
  // TTL garbage-collects it if nobody does.
  try{
   const tomb={owner:null,expiresAt:0,releasedAt:Date.now()};
   if(typeof kv.compareAndSwap==='function')await kv.compareAndSwap(key,rec,tomb,{ttl:60});
   else{const c=await kv.get(key);if(c?.owner===owner)await kv.set(key,tomb,{ttl:60})}
  }catch{}
 }
}
export async function journal(entry){
 const locked=await withLock('journal',()=>journalInner(entry),{retries:20});
 return locked.ok?locked.value:{ok:false,code:'JOURNAL_ERROR',id:entry.id??null};
}
async function journalInner(entry){
 let list;try{list=await strictArr('admin:journal')}catch{return{ok:false,code:'JOURNAL_ERROR',id:entry.id??null}}
 const rec={id:entry.id??randomId('JR'),at:Date.now(),...entry};
 const i=list.findIndex(x=>x.id===rec.id);
 if(i>=0)list[i]={...list[i],...rec,steps:[...(list[i].steps??[]),...(rec.steps??[])].slice(-30)};
 else list.unshift(rec);
 const kept=pruneToBytes(list.filter((x,i)=>i<1000||x.status!=='done'),KV_BYTE_BUDGET,(x)=>x.status!=='done');
 if(!await set('admin:journal',kept))return{ok:false,code:'JOURNAL_ERROR',id:rec.id};
 return{ok:true,...rec};
}
export const listJournal=(limit=50)=>getArr('admin:journal').then(l=>l.slice(0,limit));
export async function listJournalResult(limit=50){try{const l=await strictArr('admin:journal');return{items:l.slice(0,limit),error:false}}catch{return{items:[],error:true}}}
export async function listNotificationQueueResult(limit=50){try{const l=await strictArr('admin:notify-queue');return{items:l.slice(0,limit),error:false}}catch{return{items:[],error:true}}}
export async function enqueueNotification(chatId,text,dedupeKey=null,replyMarkup=null){
 const locked=await withLock('notify-queue',()=>enqueueInner(chatId,text,dedupeKey,replyMarkup),{retries:20});
 return locked.ok?locked.value:{ok:false,code:'QUEUE_ERROR'};
}
async function enqueueInner(chatId,text,dedupeKey,replyMarkup=null){
 let list;try{list=await strictArr('admin:notify-queue')}catch{return{ok:false,code:'QUEUE_ERROR'}}
 if(dedupeKey&&list.some(x=>x.dedupeKey===dedupeKey&&x.status!=='failed'))return{ok:true,duplicate:true};
 const item={id:randomId('NQ'),chatId,text:String(text).slice(0,3500),dedupeKey,...(replyMarkup?{replyMarkup}:{}),status:'pending',attempts:0,createdAt:Date.now(),nextAt:Date.now()};
 if(list.filter(x=>x.status==='pending'||x.status==='processing').length>=1000)return{ok:false,code:'QUEUE_FULL'};
 list.unshift(item);const kept=pruneToBytes(list.filter((x,i)=>i<1000||x.status==='pending'||x.status==='processing'),KV_BYTE_BUDGET,(x)=>x.status==='pending'||x.status==='processing');
 // Protected pending/processing items are never pruned, so the byte
 // budget can be exceeded long before 1000 items: fail VISIBLY with
 // QUEUE_FULL (callers keep the recipient pending / alert admin)
 // instead of writing an oversized value KV rejects as QUEUE_ERROR.
 if(!kept.some(x=>x.id===item.id)||kvBytes(kept)>KV_BYTE_BUDGET)return{ok:false,code:'QUEUE_FULL',bytes:kvBytes(kept)};
 return await set('admin:notify-queue',kept)?{ok:true,item}:{ok:false,code:'QUEUE_ERROR'};
}
export const listNotificationQueue=(limit=50)=>getArr('admin:notify-queue').then(l=>l.slice(0,limit));
export async function processNotificationQueue(api,limit=20){
 // Phase 1 (locked, short): recover expired claims, claim due items.
 const claim=await withLock('notify-queue',async()=>{
  const owner=randomId('W');let list;try{list=await strictArr('admin:notify-queue')}catch{return{error:true,due:[],owner}}const now=Date.now();
  for(const x of list)if(x.status==='processing'&&x.claimExpiresAt<=now){x.status='pending';x.owner=null}
  const due=list.filter(x=>x.status==='pending'&&x.nextAt<=now).slice(0,limit);
  for(const x of due){x.status='processing';x.owner=owner;x.claimExpiresAt=now+120000;x.attempts++}
  if(due.length&&!await set('admin:notify-queue',list))return{error:true,due:[],owner};
  return{due:due.map(x=>({...x})),owner,pending:list.filter(x=>x.status==='pending').length};
 },{retries:20});
 if(!claim.ok)return{sent:0,failed:0,pending:0,locked:true};
 if(claim.value.error)return{sent:0,failed:0,pending:0,error:true};
 const {due,owner}=claim.value;
 // Phase 2 (unlocked): send. Enqueues during sending take the queue lock
 // and append to the fresh list; phase 3 merges by id, so a message added
 // mid-processing is never overwritten by this processor's stale copy.
 const results=new Map();
 for(const x of due){try{await api.sendMessage({chat_id:x.chatId,text:x.text,...(x.replyMarkup?{reply_markup:x.replyMarkup}:{})});
   results.set(x.id,{status:'sent',sentAt:Date.now(),owner:null});}
  catch(e){const failed=x.attempts>=5;
   results.set(x.id,{status:failed?'failed':'pending',owner:null,lastError:String(e?.message??e).slice(0,200),
    ...(failed?{}:{nextAt:Date.now()+Math.min(3600000,60000*2**x.attempts)})});}}
 // Phase 3 (locked): merge results into the CURRENT list by id, only for
 // items still claimed by this owner (an expired/reclaimed item is left
 // to its new owner; a duplicate send remains possible in that rare path
 // and is not hidden).
 const merge=await withLock('notify-queue',async()=>{
  let list;try{list=await strictArr('admin:notify-queue')}catch{return{sent:0,failed:0,pending:claim.value.pending,error:true}}let sent=0,failed=0;
  for(const x of list){const r=results.get(x.id);
   if(r&&x.status==='processing'&&x.owner===owner){Object.assign(x,r);
    if(r.status==='sent')sent++;if(r.status==='failed')failed++;}}
  const saved=await set('admin:notify-queue',list);
  return{sent,failed,pending:list.filter(x=>x.status==='pending').length,
   processing:list.filter(x=>x.status==='processing').length,error:!saved};
 },{retries:20});
 return merge.ok?merge.value:{sent:0,failed:0,pending:claim.value.pending,error:true};
}
export async function enqueueBroadcast(users,text){
 const bid=randomId('BC');let queued=0,duplicates=0,errors=0;
 for(const u of users){const r=await enqueueNotification(u.id??u,text,`broadcast:${bid}:${u.id??u}`);r.ok?(r.duplicate?duplicates++:queued++):errors++}
 return{ok:errors===0,broadcastId:bid,queued,duplicates,errors,total:users.length};
}
export function reconciliation(orders=[],journalRows=[],queue=[],ledgers={}){
 const paid=orders.filter(o=>o.status==='paid');
 const issues=[];
 for(const o of orders){
  if(o.status==='paid'&&!o.paidAt)issues.push({type:'paid_without_paidAt',orderId:o.id});
  if(o.refundStatus==='processing')issues.push({type:'refund_processing_stuck',orderId:o.id});
  if(o.refundStatus==='failed')issues.push({type:'refund_failed',orderId:o.id});
  if(o.refundStatus==='unknown')issues.push({type:'refund_outcome_unknown',orderId:o.id});
  if(o.status==='pending_payment'&&Date.now()-(o.createdAt??0)>86400000)issues.push({type:'pending_expired_not_persisted',orderId:o.id});
  if(o.status==='paid'&&o.activationStatus==='not_started'&&Date.now()-(o.paidAt??o.createdAt??0)>86400000)issues.push({type:'activation_overdue',orderId:o.id});
 }
 for(const o of paid){const led=ledgers[o.userId]??ledgers[String(o.userId)];
  if(led&&o.paymentMethod==='wallet'&&!led.some(x=>x.type==='purchase'&&(x.ref===o.checkoutId||x.ref===o.id)))issues.push({type:'wallet_paid_without_ledger',orderId:o.id});
  if(o.paymentMethod==='stars'&&!o.telegramPaymentChargeId)issues.push({type:'stars_paid_without_charge',orderId:o.id});}
 for(const [uid,led] of Object.entries(ledgers)){const refs=new Set();for(const x of led){if(x.ref&&refs.has(x.type+':'+x.ref))issues.push({type:'duplicate_ledger_ref',userId:uid,ref:x.ref});refs.add(x.type+':'+x.ref)}}
 return{checkedAt:Date.now(),timezone:'Asia/Tehran',orders:orders.length,paid:paid.length,
  revenueToman:paid.reduce((s,o)=>s+(o.priceToman||0),0),
  refunded:orders.filter(o=>o.status==='refunded').length,
  pending:orders.filter(o=>o.status==='pending_payment').length,
  journalOpen:journalRows.filter(x=>x.status&&x.status!=='done').length,
  queuePending:queue.filter(x=>x.status==='pending').length,
  queueFailed:queue.filter(x=>x.status==='failed').length,issues:issues.slice(0,100)};
}
export function analytics(orders=[],users=[]){
 const paid=orders.filter(o=>o.status==='paid'),refunded=orders.filter(o=>o.status==='refunded');
 const buyers=new Set(paid.map(o=>o.userId));
 const revenue=paid.reduce((s,o)=>s+(o.priceToman||0),0);
 return{users:users.length,buyers:buyers.size,orders:orders.length,paidOrders:paid.length,
  conversionPercent:users.length?Math.round(buyers.size/users.length*1000)/10:0,
  revenueToman:revenue,averageOrderToman:paid.length?Math.round(revenue/paid.length):0,
  refundRatePercent:paid.length+refunded.length?Math.round(refunded.length/(paid.length+refunded.length)*1000)/10:0};
}
export function expirySweep(orders=[],withinDays=7){
 const now=Date.now(),out=[];
 for(const o of orders){
  if(o.status==='pending_payment'&&now-(o.createdAt??0)>86400000)out.push({orderId:o.id,type:'pending_expired',userId:o.userId});
  if(o.status==='paid'&&o.activationStatus==='activated'&&o.durationMonths){
   const d=new Date(o.activatedAt??o.paidAt);const day=d.getDate();d.setDate(1);d.setMonth(d.getMonth()+o.durationMonths);
   const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();d.setDate(Math.min(day,last));
   const daysLeft=Math.ceil((d.getTime()-now)/86400000);
   if(daysLeft<=withinDays)out.push({orderId:o.id,type:daysLeft<0?'service_expired':'service_expiring',userId:o.userId,expiresAt:d.getTime(),daysLeft});
  }
 }
 return out;
}

export async function runExpirySweep(orders=[],{updateOrder=null,notify=null}={}){
 const items=expirySweep(orders,7);let persisted=0,notified=0;
 for(const it of items){
  if(it.type==='pending_expired'&&updateOrder){const o=orders.find(x=>x.id===it.orderId);if(o){await updateOrder(o.userId,o.id,{status:'expired',expiredAt:Date.now()});persisted++}}
  if((it.type==='service_expiring'||it.type==='service_expired')&&notify){await notify(it);notified++}
 }
 return{checkedAt:Date.now(),timezone:'Asia/Tehran',items,persisted,notified};
}
