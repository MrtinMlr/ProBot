import { kv } from 'sdk';
import { FEATURE_FLAGS, CASHBACK_PERCENT, REFERRAL_MIN_ORDER_TOMAN, REFERRAL_MIN_ACCOUNT_AGE_MS, REFERRAL_DAILY_REWARD_CAP, GIFT_CARD_MIN_TOMAN, GIFT_CARD_MAX_TOMAN, SPIN_PRIZES, VIP_DISCOUNT_PERCENT } from './config.js';
import { creditWallet, debitWallet, debitWalletClawback, refundWallet, getBalance, getWallet, randomId, tehranDayStart, appliedOpKey, getWalletOpResult } from './wallet.js';
import { getOrder, orderLabel } from './orders.js';
import { getReferrer, joinDate } from './referral.js';
import { createPersonalDiscountCode, personalDiscountEntry } from './shop.js';
import { withLock, pruneToBytes, kvBytes } from './reliability.js';
import { setInputState } from './inputstate.js';
import { mirrorTicket, mirrorAudit } from './sqlmirror.js';

// Round-5 audit features. Everything here is kv-backed and fail-soft for
// display paths; money credits go through creditWallet (idempotent by ref).
const get = async (k, fb = null) => { try { const v = await kv.get(k); return v ?? fb; } catch { return fb; } };
const set = async (k, v) => { try { await kv.set(k, v); return true; } catch { return false; } };
const del = async (k) => { try { await kv.delete(k); return true; } catch { return false; } }; // KV cannot store null
const getArr = async (k) => { const v = await get(k, []); return Array.isArray(v) ? v : []; };
// Strict list read for mutations: a KV error/corrupt value must never be
// treated as an empty list and then overwritten (that wipes tickets/audit).
async function strictArr(k){const v=await kv.get(k);if(v==null)return[];if(!Array.isArray(v))throw new Error('list corrupt');return v;}
async function lockedList(k,fn){try{const l=await withLock(`list:${k}`,async()=>{const list=await strictArr(k);const out=await fn(list);if(out?.save!==false&&!await set(k,out?.list??list))return null;return out?.value??out;},{retries:25});return l.ok?l.value:null;}catch{return null;}}

export function paginate(list, page = 0, size = 5) {
  const totalPages = Math.max(1, Math.ceil(list.length / size));
  const p = Math.min(Math.max(0, Number(page) || 0), totalPages - 1);
  return { items: list.slice(p * size, p * size + size), page: p, totalPages, total: list.length, hasPrev: p > 0, hasNext: p < totalPages - 1 };
}

// ---- Feature flags (config defaults + admin kv override) ----
// Fail-closed: a KV read error must not resurrect a feature the admin
// turned off, so unreadable flags report every feature as off.
export async function featureFlags() {
  let override;
  try { override = await kv.get('admin:flags'); } catch { return Object.fromEntries(Object.keys(FEATURE_FLAGS).map((k) => [k, false])); }
  if (override != null && (typeof override !== 'object' || Array.isArray(override)))
    return Object.fromEntries(Object.keys(FEATURE_FLAGS).map((k) => [k, false]));
  return { ...FEATURE_FLAGS, ...(override ?? {}) };
}
export const featureOn = async (name) => (await featureFlags())[name] === true;
export async function setFeatureFlag(name, on) {
  if (!(name in FEATURE_FLAGS)) return null;
  let override;
  try { override = await kv.get('admin:flags'); } catch { return null; }
  if (override != null && (typeof override !== 'object' || Array.isArray(override))) return null;
  const next = { ...(override ?? {}), [name]: on === true };
  return await set('admin:flags', next) ? { ...FEATURE_FLAGS, ...next } : null;
}

// ---- Rate limiting (fixed window per user+action) ----
export async function rateLimit(uid, action, limit = 20, windowMs = 60000) {
  if (!uid) return { ok: false, code: 'NO_USER' }; // fail-closed
  const now = Date.now();
  // Atomic counter per fixed window bucket when the SDK supports incr:
  // concurrent taps can no longer each read count=N and write N+1.
  if (typeof kv.incr === 'function') {
    const bucket = Math.floor(now / windowMs);
    try {
      const count = await kv.incr(`rl:${action}:${uid}:${bucket}`, 1, { ttl: Math.ceil(windowMs / 1000) + 5 });
      if (count > limit) return { ok: false, retryAfterMs: windowMs - (now % windowMs) };
      return { ok: true, remaining: limit - count };
    } catch { return { ok: false, code: 'RATE_LIMIT_UNAVAILABLE' }; }
  }
  const k = `rl:${action}:${uid}`;
  let cur; try { cur = await kv.get(k); } catch { return { ok: false, code: 'RATE_LIMIT_UNAVAILABLE' }; }
  if (!cur || now - cur.start >= windowMs) {
    if (!await set(k, { start: now, count: 1 })) return { ok: false, code: 'RATE_LIMIT_UNAVAILABLE' };
    return { ok: true, remaining: limit - 1 };
  }
  if (cur.count >= limit) return { ok: false, retryAfterMs: windowMs - (now - cur.start) };
  if (!await set(k, { start: cur.start, count: cur.count + 1 })) return { ok: false, code: 'RATE_LIMIT_UNAVAILABLE' };
  return { ok: true, remaining: limit - cur.count - 1 };
}

// ---- Blacklist / admin notes / audit log ----
// Fail-closed: unreadable blacklist = restricted (support/terms stay open
// in the handlers), never silently unblocked by a KV error.
export async function isBlacklisted(uid) {
  let list;
  try { list = await kv.get('admin:blacklist'); } catch { return true; }
  if (list == null) return false;
  if (!Array.isArray(list)) return true;
  return list.some((x) => x.userId === uid);
}
export async function setBlacklisted(uid, on, reason = '') {
  return lockedList('admin:blacklist', async (list0) => {
    const list=list0.filter((x) => x.userId !== uid);
    if (on) list.unshift({ userId: uid, reason: String(reason).slice(0, 200), at: Date.now() });
    const kept=pruneToBytes(list.slice(0,2000)); return { list:kept, value:kept };
  });
}
export const listBlacklist = () => getArr('admin:blacklist');
export async function addAdminNote(uid, text, by = null) {
  return lockedList(`admin:notes:${uid}`, async (list) => {
    list.unshift({ text: String(text).slice(0, 500), by, at: Date.now() });
    return { list:list.slice(0,50), value:list.slice(0,50) };
  });
}
export const listAdminNotes = (uid) => getArr(`admin:notes:${uid}`);
export async function auditLog(action, actor, detail = {}) {
  const row={ id: randomId('AU'), action, actor, detail: JSON.parse(JSON.stringify(detail ?? {})), at: Date.now() };
  const r=await lockedList('admin:audit', async (list) => {
    list.unshift(row);
    return { list:pruneToBytes(list.slice(0,2000)), value:true };
  });
  if(r===true)await mirrorAudit(row).catch(()=>false);
  return r===true;
}
export const listAuditLog = (limit = 50) => getArr('admin:audit').then((l) => l.slice(0, limit));
export async function listAuditLogResult(limit=50){try{const l=await strictArr('admin:audit');return{items:l.slice(0,limit),error:false}}catch{return{items:[],error:true}}}
export async function listBlacklistResult(){try{const l=await strictArr('admin:blacklist');return{items:l,error:false}}catch{return{items:[],error:true}}}

// ---- Onboarding ----
export const onboardingSeen = async (uid) => (await get(`onboarded:${uid}`)) === 1;
export const markOnboarded = (uid) => set(`onboarded:${uid}`, 1);

// ---- Support tickets ----
const TICKETS_KEY = 'support:tickets';
export async function createTicket(user, text, orderId = null) {
  const body = String(text ?? '').trim().slice(0, 1500);
  if (!body) return null;
  const ticket = { id: randomId('TK'), userId: user.id, username: user.username ?? null, orderId, text: body, status: 'open', replies: [], createdAt: Date.now() };
  const saved=await lockedList(TICKETS_KEY,async(list)=>{const open=list.filter(t=>t.status==='open');if(kvBytes(open)+kvBytes(ticket)>44000)return{save:false,value:false};list.unshift(ticket);return{list:pruneToBytes(list.slice(0,2000),48000,(t)=>t.status==='open'),value:true};});
  if(saved!==true)return null;
  let indexed=await lockedList(`tickets:${user.id}`,async(mine)=>{if(!mine.includes(ticket.id))mine.unshift(ticket.id);return{list:mine.slice(0,200),value:true};});
  if(indexed!==true)indexed=await lockedList(`tickets:${user.id}`,async(mine)=>{if(!mine.includes(ticket.id))mine.unshift(ticket.id);return{list:mine.slice(0,200),value:true};});
  ticket.indexError=indexed!==true; // listUserTickets self-heals from main list
  await mirrorTicket(ticket).catch(()=>false);
  return ticket;
}
export const listTickets = (limit = 50) => getArr(TICKETS_KEY).then((l) => l.slice(0, limit));
export async function listTicketsResult(limit=50){try{const l=await strictArr(TICKETS_KEY);return{items:l.slice(0,limit),error:false}}catch{return{items:[],error:true}}}
export async function listUserTicketsResult(uid){
 let ids,all;
 try{ids=await strictArr(`tickets:${uid}`);all=await strictArr(TICKETS_KEY)}
 catch{return{tickets:[],error:true}}
 const byId=new Map(all.map(t=>[t.id,t]));
 const mine=ids.map(id=>byId.get(id)).filter(Boolean);
 // Self-heal (#17): a ticket whose per-user index write failed is still
 // visible to its owner via the main list.
 for(const t of all)if(t.userId===uid&&!mine.some(x=>x.id===t.id))mine.push(t);
 return{tickets:mine.sort((a,b)=>(b.createdAt??0)-(a.createdAt??0)),error:false};
}
export async function listUserTickets(uid){return (await listUserTicketsResult(uid)).tickets}
export async function updateTicket(id, patch) {
  const updated=await lockedList(TICKETS_KEY,async(list)=>{
    const i=list.findIndex((t)=>t.id===id);if(i<0)return{save:false,value:null};
    const { id: _id, userId: _u, ...safe } = patch;
    list[i]={...list[i],...safe};return{list:pruneToBytes(list,48000,(t)=>t.status==='open'||t.id===id),value:list[i]};
  });
  if(updated)await mirrorTicket(updated).catch(()=>false);
  return updated;
}
export const ticketWaitingKey = (uid) => `ticket-wait:${uid}`;
export const setTicketWaiting = async (uid, orderId = null) => { await setInputState(uid, { kind: 'ticket', orderId }); return set(ticketWaitingKey(uid), orderId ?? 1); };
export const getTicketWaiting = (uid) => get(ticketWaitingKey(uid));
export const clearTicketWaiting = (uid) => del(ticketWaitingKey(uid));

// ---- Product reviews (verified buyers only; caller checks paid order) ----
export async function addReview(uid, productId, stars, text = '') {
  const s = Number(stars);
  if (!Number.isInteger(s) || s < 1 || s > 5) return null;
  return lockedList(`reviews:${productId}`,async(list0)=>{
    const list=list0.filter((r)=>r.userId!==uid);
    list.unshift({ userId: uid, stars: s, text: String(text).slice(0, 300), at: Date.now() });
    const capped=pruneToBytes(list.slice(0,200));return{list:capped,value:reviewSummary(capped)};
  });
}
export function reviewSummary(list = []) {
  if (!list.length) return { count: 0, average: null };
  return { count: list.length, average: Math.round((list.reduce((a, r) => a + r.stars, 0) / list.length) * 10) / 10 };
}
// Public catalog only needs aggregate rating; never expose reviewer ids/text.
export const productReviews = async (productId) => reviewSummary(await getArr(`reviews:${productId}`));

// ---- Renewal / expiry data derived from real activated orders ----
export function orderExpiry(order, durationMonths = null) {
  const months = durationMonths ?? order?.durationMonths
    ?? (/12 months|1 year/i.test(order?.nameEn ?? '') ? 12 : /6 months/i.test(order?.nameEn ?? '') ? 6 : /3 months/i.test(order?.nameEn ?? '') ? 3 : 1);
  const start = order?.activatedAt ?? order?.paidAt ?? null;
  if (!start || order?.status !== 'paid' || !(months > 0)) return null; // API credit has no subscription expiry
  const d = new Date(start); const day=d.getDate(); d.setDate(1); d.setMonth(d.getMonth()+months); const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate(); d.setDate(Math.min(day,last));
  return { expiresAt: d.getTime(), durationMonths: months, daysLeft: Math.ceil((d.getTime() - Date.now()) / 86400000) };
}
export function renewalReminders(orders = [], withinDays = 7) {
  return orders.map((o) => ({ order: o, ...orderExpiry(o) }))
    .filter((x) => x.expiresAt && x.daysLeft <= withinDays)
    .sort((a, b) => a.expiresAt - b.expiresAt);
}

// ---- Referral discount codes ----
// Every activated purchase by a referred user earns the referrer a
// personal one-time discount code. Percent scales with the purchase
// amount: ~1% per 1,000,000 Toman, clamped to 1..20%.
export const referralDiscountPercentForPurchase = (priceToman) =>
  Math.min(20, Math.max(1, Math.round((Number(priceToman) || 0) / 1000000)));
export const listReferralEvents = (uid) => getArr(`referral-events:${uid}`);
export async function listReferralCodes(uid) {
  const codes = await getArr(`referral-codes:${uid}`);
  const out = [];
  for (const c of codes) {
    const live = await personalDiscountEntry(c.code).catch(() => null);
    out.push({ ...c, status: live?.status ?? c.status, expiresAt: live?.expiresAt ?? c.expiresAt,
      usedAt: live?.usedAt ?? null, reserved: !!live?.reservedByOrderId });
  }
  return out;
}
async function issueReferralDiscountCode(referrerId, order) {
  const events = await listReferralEvents(referrerId);
  const existing = events.find((e) => e.orderId === order.id && e.code);
  if (existing) return existing;
  const percent = referralDiscountPercentForPurchase(order.priceToman);
  const suffix = randomId('REF').replace(/[^A-Z0-9]/gi, '').slice(-8).toUpperCase();
  const code = `REF-${suffix}`;
  const expiresAt = Date.now() + 90 * 86400000;
  const entry = await createPersonalDiscountCode({ code, percent, ownerId: referrerId, expiresAt,
    source: { type: 'referral', referredUserId: order.userId, orderId: order.id, priceToman: order.priceToman } });
  if (!entry) return null;
  const event = { orderId: order.id, referredUserId: order.userId, referredUsername: order.username ?? null,
    productId: order.productId ?? null, nameFa: order.nameFa ?? null, nameEn: order.nameEn ?? null,
    priceToman: order.priceToman, percent, code, expiresAt, at: Date.now() };
  await lockedList(`referral-events:${referrerId}`,async(list)=>{if(!list.some(e=>e.orderId===order.id))list.unshift(event);return{list:list.slice(0,200),value:true};});
  await lockedList(`referral-codes:${referrerId}`,async(codes)=>{if(!codes.some(c=>c.code===code))codes.unshift({ code, percent, status: 'active', expiresAt, createdAt: event.at,
    referredUserId: order.userId, orderId: order.id, priceToman: order.priceToman });return{list:codes.slice(0,100),value:true};});
  return event;
}

// ---- Cashback + referral discount code, granted once per order on activation ----
export async function grantOrderRewards(order) {
  const out = { cashback: 0, referralReward: 0, referrerId: null, referralCode: null, referralPercent: 0 };
  if (!order?.priceToman || order.status !== 'paid') return out;
  const flags = await featureFlags();
  if (flags.cashback && CASHBACK_PERCENT > 0) {
    const amount = Math.floor(order.priceToman * CASHBACK_PERCENT / 100);
    if (amount > 0 && await creditWallet(order.userId, amount, `cashback:${order.id}`, 'cashback') != null) out.cashback = amount;
  }
  if (flags.referralRewards) {
    const referrerId = await getReferrer(order.userId).catch(() => null);
    if (referrerId && referrerId !== order.userId) {
      // Idempotent per order: a repeated activation returns the same code.
      const existing = (await listReferralEvents(referrerId)).find((e) => e.orderId === order.id && e.code);
      if (existing) {
        out.referrerId = referrerId; out.referralCode = existing.code;
        out.referralPercent = existing.percent; out.referralAlreadyIssued = true;
      } else {
        const [joined, events, refBlack, userBlack] = await Promise.all([
          joinDate(order.userId).catch(() => null), listReferralEvents(referrerId),
          isBlacklisted(referrerId), isBlacklisted(order.userId),
        ]);
        const rewardsToday = events.filter((x) => x.code && x.at >= tehranDayStart()).length;
        const check = referralFraudCheck({ order, referrerId,
          accountAgeMs: joined ? Date.now() - joined : null, rewardsToday,
          referrerBlacklisted: refBlack, referredBlacklisted: userBlack });
        if (!check.ok) out.referralBlocked = check.reason;
        else {
          const event = await issueReferralDiscountCode(referrerId, order);
          if (event) {
            out.referrerId = referrerId; out.referralCode = event.code;
            out.referralPercent = event.percent;
          }
        }
      }
    }
  }
  return out;
}


// Reverse activation rewards when the order is refunded: cashback is
// clawed back from the buyer; an unused referral code is revoked, and a
// used one is clawed back from the referrer at its realized discount value.
export async function revokeOrderRewards(order){
 const out={cashbackClawed:0,referralRevoked:false,referralClawed:0};
 if(!order?.priceToman)return out;
 const cashback=Math.floor(order.priceToman*CASHBACK_PERCENT/100);
 if(cashback>0){
  const w=await getWallet(order.userId).catch(()=>({error:true,ledger:[]}));
  const granted=!w.error&&((w.appliedOps??{})[appliedOpKey('cashback',`cashback:${order.id}`)]!=null||(w.ledger??[]).some(x=>x.type==='cashback'&&x.ref===`cashback:${order.id}`));
  if(granted&&await debitWalletClawback(order.userId,cashback,`cashback-reversal:${order.id}`,'cashback-reversal')!=null)out.cashbackClawed=cashback;
 }
 const referrerId=await getReferrer(order.userId).catch(()=>null);
 if(referrerId&&referrerId!==order.userId){
  const event=(await listReferralEvents(referrerId)).find(e=>e.orderId===order.id&&e.code);
  if(event){
   const entry=await personalDiscountEntry(event.code).catch(()=>null);
   if(entry&&(entry.status==='active')){
    const key=`personal-discount:${entry.code}`;
    if(await set(key,{...entry,status:'revoked',reservedByOrderId:null,revokedAt:Date.now(),revokeReason:'order_refunded'}))out.referralRevoked=true;
   }else if(entry?.status==='used'&&entry.usedByOrderId){
    const usedOrder=await getOrder(referrerId,entry.usedByOrderId).catch(()=>null);
    const value=usedOrder?.priceToman&&usedOrder.discount?Math.floor(usedOrder.priceToman*usedOrder.discount/(100-usedOrder.discount)):0;
    if(value>0&&await debitWalletClawback(referrerId,value,`referral-reversal:${order.id}`,'referral-reversal')!=null)out.referralClawed=value;
    else await auditLog('referral.clawback.pending',referrerId,{orderId:order.id,code:event.code}).catch(()=>{});
   }
  }
 }
 return out;
}

// ---- Spend chart data (last N Tehran-ish months from paid orders) ----
export function monthlySpend(orders = [], months = 6) {
  const out = [];
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const total = orders.filter((o) => o.status === 'paid' && o.paidAt
      && new Date(o.paidAt).getFullYear() === d.getFullYear() && new Date(o.paidAt).getMonth() === d.getMonth())
      .reduce((s, o) => s + (o.priceToman || 0), 0);
    out.push({ month: key, totalToman: total });
  }
  return out;
}
export function dailyRevenue(orders = [], days = 14) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const start = new Date(tehranDayStart() - i*86400000);
    const end = start.getTime() + 86400000;
    const day = orders.filter((o) => o.status === 'paid' && o.paidAt >= start.getTime() && o.paidAt < end);
    out.push({ date: new Date(start.getTime()+3.5*3600000).toISOString().slice(0, 10), orders: day.length, revenueToman: day.reduce((s, o) => s + (o.priceToman || 0), 0) });
  }
  return out;
}

async function updateGiftIndex(fn){return lockedList('admin:gift-cards',async(index)=>{const out=await fn(index);return{list:(out?.list??index).slice(0,500),value:true};});}
// ---- Gift cards (admin-issued wallet credit codes) ----
// Codes are stored by a non-reversible-ish key hash so a kv dump / admin
// list never exposes a redeemable code; only the creation response shows it.

// Synchronous SHA-256 (serverless has no node:crypto import guarantee and
// gift lookup is synchronous-key based). Verified against the "abc" vector
// in tests. Legacy FNV-style hashes remain readable for cards already sold.
const SHA256_K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
export function sha256Hex(input){
 const bytes=[...new TextEncoder().encode(String(input))];const bitLen=bytes.length*8;
 bytes.push(0x80);while(bytes.length%64!==56)bytes.push(0);
 for(let i=7;i>=0;i--)bytes.push(Math.floor(bitLen/2**(8*i))%256);
 let h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
 const rr=(x,n)=>(x>>>n)|(x<<(32-n));
 for(let off=0;off<bytes.length;off+=64){const w=new Array(64);
  for(let i=0;i<16;i++)w[i]=(bytes[off+i*4]<<24)|(bytes[off+i*4+1]<<16)|(bytes[off+i*4+2]<<8)|bytes[off+i*4+3];
  for(let i=16;i<64;i++){const s0=rr(w[i-15],7)^rr(w[i-15],18)^(w[i-15]>>>3);const s1=rr(w[i-2],17)^rr(w[i-2],19)^(w[i-2]>>>10);w[i]=(w[i-16]+s0+w[i-7]+s1)|0;}
  let[a,b,c,d,e,f,g,hh]=h;
  for(let i=0;i<64;i++){const S1=rr(e,6)^rr(e,11)^rr(e,25);const ch=(e&f)^(~e&g);const t1=(hh+S1+ch+SHA256_K[i]+w[i])|0;const S0=rr(a,2)^rr(a,13)^rr(a,22);const maj=(a&b)^(a&c)^(b&c);const t2=(S0+maj)|0;hh=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0;}
  h=h.map((x,i)=>(x+[a,b,c,d,e,f,g,hh][i])|0);}
 return h.map(x=>(x>>>0).toString(16).padStart(8,'0')).join('');
}
export const giftCardHash=(code)=>sha256Hex(`probot-gift:${normalizeGiftCode(code)}`);
const legacyGiftHash = (code) => {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (const c of String(code)) { h1 = Math.imul(h1 ^ c.charCodeAt(0), 0x01000193) >>> 0; h2 = Math.imul(h2 + c.charCodeAt(0), 0x85ebca6b) >>> 0; }
  return `${h1.toString(36)}${h2.toString(36)}`;
};
const giftHash = giftCardHash;

export const normalizeGiftCode = (code) => String(code ?? '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
export async function createGiftCard(amountToman, { expiresDays = 90, note = '', by = null } = {}) {
  const amount = Number(amountToman);
  if (!Number.isInteger(amount) || amount < GIFT_CARD_MIN_TOMAN || amount > GIFT_CARD_MAX_TOMAN) return null;
  if (!await featureOn('giftCards')) return null;
  const raw = randomId('GIFT').replace(/[^A-Z0-9]/gi, '').slice(-12).toUpperCase();
  const code = `GIFT-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  const card = { amountToman: amount, note: String(note).slice(0, 200), createdBy: by,
    createdAt: Date.now(), expiresAt: Date.now() + Math.max(1, Number(expiresDays) || 90) * 86400000,
    status: 'active', redeemedBy: null, redeemedAt: null };
  if (!await set(`gift:${giftHash(code)}`, card)) return null;
  await updateGiftIndex(async(index)=>{index.unshift({ id: giftHash(code), amountToman: amount, status: 'active', createdAt: card.createdAt, expiresAt: card.expiresAt, note: card.note });});
  await auditLog('gift.create', by, { amountToman: amount }).catch(() => {});
  return { code, ...card };
}
export async function redeemGiftCard(uid, codeInput) {
  const code0 = normalizeGiftCode(codeInput);
  if (!uid || !code0) return redeemGiftCardInner(uid, codeInput);
  // Per-card lock: two users racing the same code serialize here, so the
  // second sees status 'redeemed' instead of both claiming. Best-effort
  // KV lock (no CAS); creditWallet's idempotent ref is the backstop.
  const l = await withLock(`gift:${giftHash(code0)}`, () => redeemGiftCardInner(uid, codeInput), { retries: 25 });
  return l.ok ? l.value : { ok: false, code: 'ERROR' };
}
async function redeemGiftCardInner(uid, codeInput) {
  if (!uid || !await featureOn('giftCards')) return { ok: false, code: 'DISABLED' };
  const code = normalizeGiftCode(codeInput);
  if (!code) return { ok: false, code: 'INVALID' };
  let foundId=giftHash(code);let key=`gift:${foundId}`;
  let card;
  try { card = await kv.get(key);
    if(!card){const legacy=legacyGiftHash(code);const old=await kv.get(`gift:${legacy}`);if(old){card=old;foundId=legacy;key=`gift:${legacy}`;}}
  } catch { return { ok: false, code: 'ERROR' }; }
  if (!card) return { ok: false, code: 'INVALID' };
  if (card.status === 'redeemed') return { ok: false, code: card.redeemedBy === uid ? 'ALREADY_YOURS' : 'USED' };
  if (card.status !== 'active') return { ok: false, code: 'DISABLED' };
  if (card.expiresAt && Date.now() > card.expiresAt) return { ok: false, code: 'EXPIRED' };
  if (card.source === 'user_wallet' && card.createdBy === uid) return { ok: false, code: 'SELF' };
  if (await isBlacklisted(uid)) return { ok: false, code: 'BLACKLISTED' };
  // Claim first, then credit (idempotent by ref). If credit fails, release
  // the claim so the legitimate holder can retry; never report fake success.
  const claimed = { ...card, status: 'redeemed', redeemedBy: uid, redeemedAt: Date.now() };
  if (!await set(key, claimed)) return { ok: false, code: 'ERROR' };
  const balance = await creditWallet(uid, card.amountToman, `gift:${foundId}`, 'gift');
  if (balance == null) { await set(key, card); return { ok: false, code: 'ERROR' }; }
  await updateGiftIndex(async(index)=>{const i=index.findIndex((x)=>x.id===foundId);if(i>=0)index[i]={...index[i],status:'redeemed',redeemedBy:uid,redeemedAt:claimed.redeemedAt};});
  await auditLog('gift.redeem', uid, { amountToman: card.amountToman }).catch(() => {});
  return { ok: true, amountToman: card.amountToman, balance };
}
export const listGiftCards = () => getArr('admin:gift-cards');

// User-funded gift cards: a user turns wallet balance into a gift code
// for a friend (Martin, 2026-12-24). Money safety order: create the card
// record as 'pending_funding' (not redeemable), debit the wallet
// idempotently by card ref, then activate. Any failure after the debit
// refunds idempotently; a crash mid-way leaves a non-redeemable card and
// a ledger ref admin can trace, never free money.
export async function createGiftCardFromWallet(uid, amountToman, opts = {}) {
  // Per-user lock + dedupe: a double-tap (same amount within 10s, or the
  // same explicit idempotencyKey) creates ONE card and ONE debit.
  const l = await withLock(`gift-create:${uid}`, () => createGiftCardFromWalletInner(uid, amountToman, opts), { retries: 25 });
  return l.ok ? l.value : { ok: false, code: 'ERROR' };
}
async function createGiftCardFromWalletInner(uid, amountToman, { expiresDays = 90, idempotencyKey = null } = {}) {
  const amount0 = Number(amountToman);
  if (uid && Number.isInteger(amount0)) {
    const prior = await get(`gift-create-dedupe:${uid}`, null);
    const key = idempotencyKey ? `k:${idempotencyKey}` : `a:${amount0}`;
    if (prior && prior.key === key && Date.now() - prior.at < (idempotencyKey ? 86400000 : 10000))
      return { ok: false, code: 'DUPLICATE', duplicate: true, balance: await getBalance(uid) };
  }
  const amount = Number(amountToman);
  if (!uid || !Number.isInteger(amount) || amount < GIFT_CARD_MIN_TOMAN || amount > GIFT_CARD_MAX_TOMAN)
    return { ok: false, code: 'INVALID_AMOUNT' };
  if (!await featureOn('giftCards')) return { ok: false, code: 'DISABLED' };
  if (await isBlacklisted(uid)) return { ok: false, code: 'BLACKLISTED' };
  const balance = await getBalance(uid);
  if (balance == null) return { ok: false, code: 'WALLET_ERROR' };
  if (balance < amount) return { ok: false, code: 'INSUFFICIENT', balance };
  const raw = randomId('GIFT').replace(/[^A-Z0-9]/gi, '').slice(-12).toUpperCase();
  const code = `GIFT-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  const hash = giftHash(code);
  const card = { amountToman: amount, note: '', createdBy: uid, source: 'user_wallet',
    createdAt: Date.now(), expiresAt: Date.now() + Math.max(1, Number(expiresDays) || 90) * 86400000,
    status: 'pending_funding', redeemedBy: null, redeemedAt: null };
  if (!await set(`gift:${hash}`, card)) return { ok: false, code: 'ERROR' };
  // Index the pending card too, so recovery can find and settle it if the
  // process dies between debit and activation.
  await updateGiftIndex(async(index)=>{index.unshift({ id: hash, amountToman: amount, status: 'pending_funding', createdAt: card.createdAt, expiresAt: card.expiresAt, note: `user:${uid}` });});
  const after = await debitWallet(uid, amount, `gift-create:${hash}`);
  if (after == null) { await set(`gift:${hash}`, { ...card, status: 'cancelled' });
    return { ok: false, code: 'INSUFFICIENT', balance: await getBalance(uid) }; }
  const active = { ...card, status: 'active' };
  if (!await set(`gift:${hash}`, active)) {
    await refundWallet(uid, amount, `gift-create-refund:${hash}`);
    return { ok: false, code: 'ERROR', balance: await getBalance(uid) };
  }
  await lockedList(`gift-created:${uid}`,async(mine)=>{mine.unshift({ id: hash, amountToman: amount, status: 'active', createdAt: card.createdAt, expiresAt: card.expiresAt });return{list:mine.slice(0,100),value:true};});
  await updateGiftIndex(async(index)=>{const i=index.findIndex(x=>x.id===hash);const row={ id: hash, amountToman: amount, status: 'active', createdAt: card.createdAt, expiresAt: card.expiresAt, note: `user:${uid}` };if(i>=0)index[i]=row;else index.unshift(row);});
  await set(`gift-create-dedupe:${uid}`, { key: idempotencyKey ? `k:${idempotencyKey}` : `a:${amount}`, at: Date.now() });
  await auditLog('gift.create.user', uid, { amountToman: amount }).catch(() => {});
  return { ok: true, code, amountToman: amount, balance: after, expiresAt: card.expiresAt };
}
export async function listUserGiftCards(uid) {
  const mine = await getArr(`gift-created:${uid}`);
  const out = [];
  for (const x of mine.slice(0, 20)) {
    const live = await get(`gift:${x.id}`, null);
    out.push({ ...x, status: live?.status ?? x.status, redeemedAt: live?.redeemedAt ?? null });
  }
  return out;
}
// Recovery for user gift cards stuck in pending_funding (crash between
// debit and activation, or a failed compensating refund): if the wallet
// ledger shows the debit and no refund, activate the card (the buyer paid
// for it); otherwise cancel it. Idempotent; safe to run daily.
export async function recoverPendingGiftCards(now = Date.now(), minAgeMs = 60000) {
  const index = await getArr('admin:gift-cards');
  let activated = 0, cancelled = 0, checked = 0;
  for (const row of index) {
    if (row.status !== 'pending_funding') continue;
    const card = await get(`gift:${row.id}`, null);
    if (!card || card.status !== 'pending_funding' || now - (card.createdAt ?? 0) < minAgeMs) continue;
    checked++;
    const w = card.createdBy ? await getWallet(card.createdBy) : { error: true, ledger: [], appliedOps:{} };
    // Applied marker / durable op record first (#8): ledger is prunable
    // and must not be the only proof the buyer paid.
    const debitOp = card.createdBy ? await getWalletOpResult(card.createdBy,'purchase',`gift-create:${row.id}`) : {state:'error'};
    const refundOp = card.createdBy ? await getWalletOpResult(card.createdBy,'refund',`gift-create-refund:${row.id}`) : {state:'error'};
    if (debitOp.state==='error' || refundOp.state==='error' || w.error) continue; // never cancel on unreadable proof
    const debited = debitOp.op?.status==='done' || w.appliedOps?.[appliedOpKey('purchase',`gift-create:${row.id}`)]!=null
      || (w.ledger ?? []).some((x) => x.type === 'purchase' && x.ref === `gift-create:${row.id}`);
    const refunded = refundOp.op?.status==='done' || w.appliedOps?.[appliedOpKey('refund',`gift-create-refund:${row.id}`)]!=null
      || (w.ledger ?? []).some((x) => x.ref === `gift-create-refund:${row.id}`);
    const next = debited && !refunded ? 'active' : 'cancelled';
    if (await set(`gift:${row.id}`, { ...card, status: next, recoveredAt: now })) {
      row.status = next;
      if (next === 'active') activated++; else cancelled++;
    }
  }
  if (checked) await updateGiftIndex(async(fresh)=>{for(const row of index){const i=fresh.findIndex(x=>x.id===row.id);if(i>=0&&row.status!=='pending_funding')fresh[i]={...fresh[i],status:row.status};}});
  return { checked, activated, cancelled };
}
export const setGiftCreateWaiting = async (uid) => { await setInputState(uid, { kind: 'giftCreate' }); return set(`gift-create-wait:${uid}`, 1); };
export const getGiftCreateWaiting = (uid) => get(`gift-create-wait:${uid}`);
export const clearGiftCreateWaiting = (uid) => del(`gift-create-wait:${uid}`);

// ---- Daily spin wheel (discount, one per Tehran day) ----
export const tehranDayKey = (now = Date.now()) =>
  new Date(now + 3.5 * 3600000).toISOString().slice(0, 10);
export function spinPrize(roll = null) {
  const total = SPIN_PRIZES.reduce((s, p) => s + p.weight, 0);
  let r = roll == null ? (() => { try { return crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296; } catch { return Math.random(); } })() : roll;
  r = Math.min(0.999999, Math.max(0, Number(r) || 0)) * total;
  for (const p of SPIN_PRIZES) { if (r < p.weight) return p.percent; r -= p.weight; }
  return 0;
}
export async function spinStatus(uid) {
  const rec = await get(`spin:${uid}`, null);
  const today = tehranDayKey();
  const active = rec && rec.expiresAt > Date.now() ? rec.percent : 0;
  return { spunToday: rec?.day === today, percent: active, day: rec?.day ?? null, expiresAt: rec?.expiresAt ?? null };
}
export async function spinWheel(uid, roll = null) {
  if (!uid) return { ok: false, code: 'DISABLED' };
  // Per-user lock so concurrent taps cannot both pass the once-per-day check.
  const l = await withLock(`spin:${uid}`, () => spinWheelInner(uid, roll), { retries: 25 });
  return l.ok ? l.value : { ok: false, code: 'ERROR' };
}
async function spinWheelInner(uid, roll = null) {
  if (!await featureOn('spinWheel')) return { ok: false, code: 'DISABLED' };
  const today = tehranDayKey();
  let existing;
  try { existing = await kv.get(`spin:${uid}`); } catch { return { ok: false, code: 'ERROR' }; }
  if (existing?.day === today) return { ok: false, code: 'ALREADY_SPUN', percent: existing.percent, expiresAt: existing.expiresAt };
  const percent = spinPrize(roll);
  // Valid through the end of tomorrow (Tehran) so a late-night spin is usable.
  const expiresAt = Date.now() + 36 * 3600000;
  if (!await set(`spin:${uid}`, { day: today, percent, at: Date.now(), expiresAt }))
    return { ok: false, code: 'ERROR' };
  return { ok: true, percent, expiresAt };
}
export async function spinDiscountPercent(uid) {
  if (!uid || !await featureOn('spinWheel')) return 0;
  const rec = await get(`spin:${uid}`, null);
  return rec && rec.expiresAt > Date.now() ? Math.min(90, Math.max(0, Number(rec.percent) || 0)) : 0;
}

// ---- VIP (admin-granted, time-boxed) ----
export async function setVip(uid, days = 30, by = null) {
  if (!Number.isInteger(Number(uid)) || Number(uid) <= 0) return null;
  const d = Math.min(3650, Math.max(-3650, Number(days) || 0)); if (!Number.isFinite(Number(days))) return null;
  const rec = d > 0 ? { vip: true, grantedBy: by, grantedAt: Date.now(), expiresAt: Date.now() + d * 86400000 }
    : { vip: false, grantedBy: by, grantedAt: Date.now(), expiresAt: null };
  if (!await set(`vip:${uid}`, rec)) return null;
  await auditLog(d > 0 ? 'vip.grant' : 'vip.revoke', by, { uid: Number(uid), days: d }).catch(() => {});
  return rec;
}
export async function vipStatus(uid, spentToman = 0) {
  const rec = uid ? await get(`vip:${uid}`, null) : null;
  const granted = !!(rec?.vip && (!rec.expiresAt || rec.expiresAt > Date.now()));
  const earned = spentToman >= 50000000; // diamond loyalty level
  const active = granted || earned;
  return { vip: active && await featureOn('vip'), granted, earned, expiresAt: granted ? rec.expiresAt : null,
    discountPercent: active && await featureOn('vip') ? VIP_DISCOUNT_PERCENT : 0 };
}
export async function vipDiscountPercent(uid, spentToman = 0) {
  return (await vipStatus(uid, spentToman)).discountPercent;
}

// ---- System status (honest, derived from real signals) ----
export function systemStatus({ maintenance = false, usdToman = null, flags = {}, now = Date.now() } = {}) {
  const services = [
    { id: 'shop', fa: 'فروشگاه و سفارش', en: 'Shop & orders', ok: !maintenance && flags.shop !== false },
    { id: 'wallet', fa: 'کیف پول', en: 'Wallet', ok: !maintenance },
    { id: 'tickets', fa: 'پشتیبانی و تیکت', en: 'Support tickets', ok: flags.tickets !== false },
    { id: 'miniapp', fa: 'مینی‌اپ', en: 'Mini App', ok: true },
  ];
  return { ok: services.every((s) => s.ok), maintenance, usdToman: usdToman ?? null, checkedAt: now, services };
}

// ---- Downloadable invoice text (order snapshot = price lock proof) ----
export function orderInvoiceText(order, lang = 'fa') {
  if (!order) return null;
  const fa = lang === 'fa';
  const snap = order.productSnapshot ?? {};
  const lines = [
    fa ? 'فاکتور پروبات' : 'ProBot invoice', '━━━━━━━━━━━━━━━',
    `${fa ? 'شماره سفارش' : 'Order ID'}: ${orderLabel(order)}`,
    `${fa ? 'محصول' : 'Product'}: ${fa ? order.nameFa : order.nameEn}`,
    `${fa ? 'قیمت رسمی' : 'Official price'}: $${snap.listPriceUsd ?? '—'}`,
    `${fa ? 'کارمزد خدمت' : 'Service margin'}: ${Math.round((order.serviceMargin ?? 0.2) * 100)}%`,
    ...(order.discount ? [`${fa ? 'تخفیف' : 'Discount'}: ${order.discount}%`] : []),
    `${fa ? 'مبلغ نهایی' : 'Final amount'}: ${order.priceUsd != null ? '$' + order.priceUsd + ' · ' : ''}${order.priceToman ? Number(order.priceToman).toLocaleString('en-US') + ' ' + (fa ? 'تومان' : 'Toman') : '—'}`,
    ...(order.targetWallet ? [`${fa ? 'کیف پول مقصد' : 'Target wallet'}: ${order.targetWallet}`] : order.targetUsername ? [`${fa ? 'اکانت مقصد' : 'Target account'}: @${order.targetUsername}`] : []),
    ...(order.usdTomanRate ? [`${fa ? 'نرخ دلار قفل‌شده' : 'Locked USD rate'}: ${Number(order.usdTomanRate).toLocaleString('en-US')} ${fa ? 'تومان' : 'Toman'}`] : []),
    `${fa ? 'روش پرداخت' : 'Payment method'}: ${order.paymentMethod ?? '—'}`,
    `${fa ? 'وضعیت پرداخت' : 'Payment status'}: ${order.status}`,
    `${fa ? 'وضعیت فعال‌سازی' : 'Activation status'}: ${order.activationStatus ?? 'not_started'}`,
    `${fa ? 'تاریخ ثبت' : 'Created'}: ${new Date(order.createdAt).toISOString()}`,
    ...(order.paidAt ? [`${fa ? 'تاریخ پرداخت' : 'Paid'}: ${new Date(order.paidAt).toISOString()}`] : []),
    '', fa ? 'قیمت و نرخ این سفارش هنگام ثبت قفل شده و با تغییر نرخ بازار عوض نمی‌شود.' : 'Price and rate were locked when this order was created.',
    fa ? 'ضمانت فعال‌سازی: اگر فعال‌سازی ممکن نباشد مبلغ کامل برمی‌گردد.' : 'Activation guarantee: full refund if activation is impossible.',
  ];
  return lines.join('\n');
}

// ---- CSV export (admin) with spreadsheet formula-injection guard ----
const csvCell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsv(rows = [], columns = []) {
  const head = columns.map((c) => csvCell(c.label ?? c.key)).join(',');
  const body = rows.map((r) => columns.map((c) => csvCell(typeof c.value === 'function' ? c.value(r) : r[c.key])).join(','));
  return [head, ...body].join('\r\n') + '\r\n';
}
export const ordersCsv = (orders = []) => toCsv(orders, [
  { label: 'order_no', value: (o) => o.displayNo ? `#${o.displayNo}` : '' }, { key: 'id', label: 'order_id' }, { key: 'userId', label: 'user_id' }, { key: 'username' },
  { key: 'productId', label: 'product_id' }, { key: 'nameEn', label: 'product' },
  { key: 'priceUsd', label: 'price_usd' }, { key: 'priceToman', label: 'price_toman' },
  { key: 'status' }, { key: 'activationStatus', label: 'activation_status' },
  { key: 'paymentMethod', label: 'payment_method' },
  { label: 'created_at', value: (o) => o.createdAt ? new Date(o.createdAt).toISOString() : '' },
  { label: 'paid_at', value: (o) => o.paidAt ? new Date(o.paidAt).toISOString() : '' },
]);
export const usersCsv = (users = []) => toCsv(users, [
  { key: 'id', label: 'user_id' }, { key: 'username' },
  { label: 'first_seen', value: (u) => u.firstSeen ? new Date(u.firstSeen).toISOString() : '' },
  { label: 'last_seen', value: (u) => u.lastSeen ? new Date(u.lastSeen).toISOString() : '' },
]);

// ---- Referral anti-fraud (pure check, used before any reward credit) ----
export function referralFraudCheck({ order, referrerId, accountAgeMs = null, rewardsToday = 0, referrerBlacklisted = false, referredBlacklisted = false } = {}) {
  if (!order || !referrerId || referrerId === order.userId) return { ok: false, reason: 'self_or_missing' };
  if (order.status !== 'paid') return { ok: false, reason: 'not_paid' };
  if ((order.priceToman ?? 0) < REFERRAL_MIN_ORDER_TOMAN) return { ok: false, reason: 'below_min_order' };
  if (accountAgeMs != null && accountAgeMs < REFERRAL_MIN_ACCOUNT_AGE_MS) return { ok: false, reason: 'account_too_new' };
  if (rewardsToday >= REFERRAL_DAILY_REWARD_CAP) return { ok: false, reason: 'daily_cap' };
  if (referrerBlacklisted || referredBlacklisted) return { ok: false, reason: 'blacklisted' };
  return { ok: true };
}
export const setGiftWaiting = async (uid) => { await setInputState(uid, { kind: 'gift' }); return set(`gift-wait:${uid}`, 1); };
export const getGiftWaiting = (uid) => get(`gift-wait:${uid}`);
export const clearGiftWaiting = (uid) => del(`gift-wait:${uid}`);
