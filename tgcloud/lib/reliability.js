import { kv } from 'sdk';
import { randomId } from './wallet.js';
// KV has no CAS/transactions. Locks/journal/queue below are mitigation:
// owner-token + expiry + idempotency keys, never a claim of atomicity.
const getArr=async k=>{try{const v=await kv.get(k);return Array.isArray(v)?v:[]}catch{return[]}};
const set=async(k,v)=>{try{await kv.set(k,v);return true}catch{return false}};
const localLocks=new Map();
export async function withLock(name,fn,ttlMs=15000){
 if(localLocks.has(name))return{ok:false,code:'LOCKED'};
 localLocks.set(name,1);
 try{return await withLockKv(name,fn,ttlMs)}finally{localLocks.delete(name)}
}
async function withLockKv(name,fn,ttlMs=15000){
 const key=`lock:${name}`,owner=randomId('LK'),now=Date.now();
 let cur;try{cur=await kv.get(key)}catch{return{ok:false,code:'LOCK_ERROR'}}
 if(cur&&cur.expiresAt>now)return{ok:false,code:'LOCKED'};
 if(!await set(key,{owner,expiresAt:now+ttlMs}))return{ok:false,code:'LOCK_ERROR'};
 try{return{ok:true,value:await fn()}}finally{
  try{const c=await kv.get(key);if(c?.owner===owner)await kv.set(key,null)}catch{}
 }
}
export async function journal(entry){
 const list=await getArr('admin:journal');
 const rec={id:entry.id??randomId('JR'),at:Date.now(),...entry};
 const i=list.findIndex(x=>x.id===rec.id);
 if(i>=0)list[i]={...list[i],...rec,steps:[...(list[i].steps??[]),...(rec.steps??[])].slice(-30)};
 else list.unshift(rec);
 await set('admin:journal',list.slice(0,1000));return rec;
}
export const listJournal=(limit=50)=>getArr('admin:journal').then(l=>l.slice(0,limit));
export async function enqueueNotification(chatId,text,dedupeKey=null){
 const list=await getArr('admin:notify-queue');
 if(dedupeKey&&list.some(x=>x.dedupeKey===dedupeKey&&x.status!=='failed'))return{ok:true,duplicate:true};
 const item={id:randomId('NQ'),chatId,text:String(text).slice(0,3500),dedupeKey,status:'pending',attempts:0,createdAt:Date.now(),nextAt:Date.now()};
 list.unshift(item);return await set('admin:notify-queue',list.slice(0,1000))?{ok:true,item}:{ok:false};
}
export const listNotificationQueue=(limit=50)=>getArr('admin:notify-queue').then(l=>l.slice(0,limit));
export async function processNotificationQueue(api,limit=20){
 const list=await getArr('admin:notify-queue');let sent=0,failed=0;
 for(const x of list.filter(x=>x.status==='pending'&&x.nextAt<=Date.now()).slice(0,limit)){
  x.attempts++;try{await api.sendMessage({chat_id:x.chatId,text:x.text});x.status='sent';x.sentAt=Date.now();sent++}
  catch(e){x.lastError=String(e?.message??e).slice(0,200);if(x.attempts>=5){x.status='failed';failed++}else x.nextAt=Date.now()+Math.min(3600000,60000*2**x.attempts)}
 }
 await set('admin:notify-queue',list.slice(0,1000));return{sent,failed,pending:list.filter(x=>x.status==='pending').length};
}
export function reconciliation(orders=[],journalRows=[],queue=[]){
 const paid=orders.filter(o=>o.status==='paid');
 const issues=[];
 for(const o of orders){
  if(o.status==='paid'&&!o.paidAt)issues.push({type:'paid_without_paidAt',orderId:o.id});
  if(o.refundStatus==='processing')issues.push({type:'refund_processing_stuck',orderId:o.id});
  if(o.refundStatus==='failed')issues.push({type:'refund_failed',orderId:o.id});
  if(o.status==='pending_payment'&&Date.now()-(o.createdAt??0)>86400000)issues.push({type:'pending_expired_not_persisted',orderId:o.id});
  if(o.status==='paid'&&o.activationStatus==='not_started'&&Date.now()-(o.paidAt??o.createdAt??0)>86400000)issues.push({type:'activation_overdue',orderId:o.id});
 }
 return{checkedAt:Date.now(),orders:orders.length,paid:paid.length,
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
