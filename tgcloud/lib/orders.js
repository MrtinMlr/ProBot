import { kv } from 'sdk';
import { setInputState } from './inputstate.js';
import { SHOP_PRODUCTS, finalPriceUsd, finalPriceTon, priceTomanFor, normalizeRates, isTelegramProduct, isStarsProduct, isGramProduct, isFixedTomanProduct, isProductAvailable, SERVICE_MARGIN, redeemDiscount, reserveDiscount, releaseDiscount, validateDiscountForUser, cappedDiscountForProduct } from './shop.js';
import { randomId, PENDING_TTL_MS, isExpired } from './wallet.js';
import { withLock } from './reliability.js';
import { mirrorOrder } from './sqlmirror.js';
export { isExpired };
// Destination wallet: TON format, for Gram delivery.
export const normalizeTargetWallet = (product, v) => normalizeTonWallet(v);

// Orders live in kv as one array per user (newest first, capped).
// No passwords or account credentials are ever collected here.
const key = (userId) => `orders:${userId}`;
const MAX_ORDERS = 200;
// KV values cap at 64KB. One order serializes to ~1KB, so a count-only
// cap of 200 silently breaks every write once a user passes ~60 orders:
// createOrder's kv.set throws (order "not created") and updateOrder's
// kv.set throws while attaching the payment link (invoice exists, user
// never reaches payment). Prune by serialized bytes on every write,
// dropping oldest terminal orders first and never the order being
// written. Admin index summaries live on in the index for dropped rows.
const KV_VALUE_BUDGET = 48000;
const byteLen = (v) => { const s = JSON.stringify(v); try { return new TextEncoder().encode(s).length; } catch { return s.length * 2; } };
function pruneByBytes(list, keepId = null) {
  const out = list.slice(0, MAX_ORDERS);
  while (out.length > 1 && byteLen(out) > KV_VALUE_BUDGET) {
    let i = -1;
    for (let j = out.length - 1; j >= 0; j--) {
      if (out[j].id !== keepId && ['cancelled', 'expired', 'refunded'].includes(out[j].status)) { i = j; break; }
    }
    if (i < 0) for (let j = out.length - 1; j >= 0; j--) if (out[j].id !== keepId) { i = j; break; }
    if (i < 0) break;
    out.splice(i, 1);
  }
  return out;
}
async function saveOrders(userId, orders, keepId = null) {
  let list = pruneByBytes(orders, keepId);
  try { await kv.set(key(userId), list); return list; } catch { /* prune harder below */ }
  while (list.length > 1) {
    list = pruneByBytes(list.slice(0, Math.max(1, Math.floor(list.length / 2))), keepId);
    // keepId may have been sliced off if it was not newest; re-add it.
    if (keepId && !list.some((o) => o.id === keepId)) {
      const kept = orders.find((o) => o.id === keepId);
      if (kept) list = pruneByBytes([kept, ...list], keepId);
    }
    try { await kv.set(key(userId), list); return list; } catch { /* keep pruning */ }
  }
  return null;
}

// Honest read: error is distinguishable from "no orders".
export async function listOrdersResult(userId) {
  try {
    const v = await kv.get(key(userId));
    if (v == null) return { orders: [], error: false };
    if (!Array.isArray(v)) return { orders: [], error: true };
    return { orders: v, error: false };
  } catch { return { orders: [], error: true }; }
}
export async function listOrders(userId) {
  return (await listOrdersResult(userId)).orders;
}
// Strict load for mutations: a KV error must never overwrite real orders.
async function loadOrdersStrict(userId) {
  // Mutation path: consistent read so a just-written order/payment state
  // is never overwritten from a lagging replica copy (SDK docs).
  const v = await kv.get(key(userId), { consistent: true });
  if (v == null) return [];
  if (!Array.isArray(v)) throw new Error('orders corrupt');
  return v;
}

// Canonical lifecycle mapping. Payment status and activation status stay
// separate in storage; this derived status is what users/admins should see.
export const ORDER_FULFILLMENT_STATUSES = ['pending_payment', 'processing', 'fulfilled', 'failed', 'cancelled', 'expired', 'refunded', 'deactivated'];
export function orderFulfillmentStatus(order) {
  if (!order) return null;
  if (order.status === 'paid') {
    if (order.activationStatus === 'activated') return 'fulfilled';
    if (order.activationStatus === 'deactivated') return 'deactivated';
    if (order.activationStatus === 'failed') return 'failed';
    return 'processing';
  }
  return ORDER_FULFILLMENT_STATUSES.includes(order.status) ? order.status : 'pending_payment';
}
export const withFulfillmentStatus = (order) => order ? { ...order, fulfillmentStatus: orderFulfillmentStatus(order) } : order;

// Human order number (#1, #2, ...). The long internal id stays the
// payment reference/comment/payload/callback key; displayNo is only
// what people see and type. Allocation uses atomic kv.incr when the
// SDK supports it, with the locked counter as fallback.
const ORDER_SEQ_KEY = 'orders:seq';
const ADMIN_ORDERS_KEY = 'admin:orders';
export const validDisplayNo = (v) => Number.isInteger(v) && v > 0 ? v : null;
export const orderLabel = (order) => validDisplayNo(order?.displayNo) ? `#${order.displayNo}` : (order?.id ?? '—');
export const parseOrderRef = (ref) => {
  const x = String(ref ?? '').trim().replace(/[۰-۹]/g,(d)=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,(d)=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const m = /^#?(\d+)$/.exec(x);
  return m ? { displayNo: Number(m[1]) } : { id: x.toUpperCase() };
};
async function allocateDisplayNo() {
  if (typeof kv.incr === 'function') {
    try {
      // Seed once from the existing index so legacy orders keep #1..#N.
      const cur = validDisplayNo(await kv.get(ORDER_SEQ_KEY)) ?? 0;
      if (!cur) {
        const idx = await kv.get(ADMIN_ORDERS_KEY).catch(() => null);
        const base = Array.isArray(idx) ? Math.max(idx.length, ...idx.map((o) => validDisplayNo(o.displayNo) ?? 0)) : 0;
        if (base > 0 && typeof kv.compareAndSwap === 'function') {
          const seeded = await kv.compareAndSwap(ORDER_SEQ_KEY, null, base).catch(() => null);
          if (!seeded?.ok && validDisplayNo(seeded?.value) == null) { /* fall through to incr */ }
        }
      }
      const next = await kv.incr(ORDER_SEQ_KEY, 1);
      return validDisplayNo(next);
    } catch { /* fall back to locked counter below */ }
  }
  const l = await withLock('orders:seq', async () => {
    let cur = null;
    try { cur = await kv.get(ORDER_SEQ_KEY); } catch { cur = null; }
    let base = validDisplayNo(cur) ?? 0;
    if (!base) {
      // First allocation after deploy: reserve the whole existing
      // indexed range so legacy orders backfill to #1..#N in
      // chronological order instead of colliding with new orders.
      try {
        const idx = await kv.get(ADMIN_ORDERS_KEY);
        if (Array.isArray(idx)) base = Math.max(idx.length, ...idx.map((o) => validDisplayNo(o.displayNo) ?? 0));
      } catch { /* counter still advances from 0 */ }
    }
    const next = base + 1;
    try { await kv.set(ORDER_SEQ_KEY, next); } catch { return null; }
    return next;
  }, { retries: 25 });
  return l.ok ? l.value : null;
}
// Backfill display numbers for orders created before numbering existed.
// Chronological over the admin index; smallest unused numbers first so
// legacy orders become #1, #2, ... even if a new order already took a
// later number. Per-user records are updated after releasing the seq
// lock (updateOrder takes the per-user + index locks itself).
export async function ensureOrderDisplayNumbers() {
  // Fast path (every profile/bootstrap load): one index read, no lock,
  // when everything is already numbered. The locked backfill below
  // used to run on every load and then updateOrder() per legacy order
  // (per-user lock + index lock each): ~960 KV ops for 30 orders,
  // which timed the Mini App bootstrap out into "Server error"
  // (2026-12-26). Backfill writes are batched per user now.
  try {
    const idx0 = await kv.get(ADMIN_ORDERS_KEY);
    if (!Array.isArray(idx0) || !idx0.some((o) => !validDisplayNo(o.displayNo))) return 0;
  } catch { return 0; }
  const l = await withLock('orders:seq', async () => {
    let idx;
    try { idx = await kv.get(ADMIN_ORDERS_KEY); } catch { return []; }
    if (!Array.isArray(idx) || !idx.length) return [];
    const used = new Set(idx.map((o) => validDisplayNo(o.displayNo)).filter(Boolean));
    let counter = 0;
    try { counter = validDisplayNo(await kv.get(ORDER_SEQ_KEY)) ?? 0; } catch { counter = 0; }
    let ceiling = Math.max(counter, idx.length, ...used);
    const missing = idx.filter((o) => !validDisplayNo(o.displayNo))
      .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || String(a.id).localeCompare(String(b.id)));
    if (!missing.length) return [];
    const assigned = [];
    let candidate = 1;
    for (const o of missing) {
      while (used.has(candidate)) candidate += 1;
      if (candidate > ceiling) ceiling = candidate;
      o.displayNo = candidate; used.add(candidate); assigned.push({ userId: o.userId, id: o.id, displayNo: candidate });
      candidate += 1;
    }
    // Persist the numbered index under its own lock so a concurrent
    // indexOrder write is not overwritten by this stale copy: re-read
    // and merge numbers by id.
    const il = await withLock('admin:orders-index', async () => {
      const fresh = await kv.get(ADMIN_ORDERS_KEY);
      if (!Array.isArray(fresh)) return false;
      const byId = new Map(assigned.map((a) => [a.id, a.displayNo]));
      for (const o of fresh) if (!validDisplayNo(o.displayNo) && byId.has(o.id)) o.displayNo = byId.get(o.id);
      await kv.set(ADMIN_ORDERS_KEY, pruneByBytes(fresh));
      return true;
    }, { retries: 25 });
    if (!il.ok) return [];
    try { await kv.set(ORDER_SEQ_KEY, ceiling); } catch { /* numbers still saved on records */ }
    return assigned;
  }, { retries: 25 });
  const assigned = l.ok ? l.value : [];
  const byUser = new Map();
  for (const a of assigned) {
    if (a.userId == null) continue;
    if (!byUser.has(a.userId)) byUser.set(a.userId, []);
    byUser.get(a.userId).push({ id: a.id, patch: { displayNo: a.displayNo } });
  }
  for (const [uid, patches] of byUser)
    await updateOrdersBatch(uid, patches).catch(() => null);
  return assigned.length;
}

// Per-user orders lock (atomic kv.add/CAS when available): concurrent creates/
// updates for one user serialize locally and merge on fresh reads instead
// of overwriting each other's whole-array copy.
export async function createOrder(user, product, usdTomanRate, opts={}) {
 const l=await withLock(`orders:${user.id}`,()=>createOrderInner(user,product,usdTomanRate,opts),{retries:25});
 const order=l.ok?l.value:null;
 // Mirror AFTER releasing the per-user lock: dual-write latency inside
 // the critical section starves concurrent patches (audit 2026-12-28c).
 if(order)await mirrorOrder(order).catch(()=>false);
 return order;
}
async function createOrderInner(user, product, usdTomanRate, opts={}) {
  if (!isProductAvailable(product)) return null;
  let orders; try { orders = await loadOrdersStrict(user.id); } catch { return null; }
  const now = Date.now();
  // Double-tap guard: same product still PENDING within a minute = same
  // order. A recently PAID order must never block buying the product again.
  const dup = opts.allowDuplicate ? null : orders.find((o) => o.productId === product.id && o.paymentMethod === (opts.paymentMethod??null) && (o.targetUsername??null)===normalizeTelegramUsername(opts.targetUsername) && (o.targetWallet??null)===normalizeTargetWallet(product, opts.targetWallet) && o.status === 'pending_payment' && !isExpired(o) && now - o.createdAt < 60000);
  if (dup) return dup;
  const discount = cappedDiscountForProduct(product, opts.discount);
  // A discount code must validate for THIS product at order creation too
  // (winback = that product only, max 5%): fail closed, callers retry
  // without the promo. Never trust a percent carried from an earlier step.
  if (opts.discountCode) {
    const check = await validateDiscountForUser(opts.discountCode, user.id, { productId: product.id }).catch(() => ({ ok: false }));
    if (!check.ok || check.percent < discount) return null;
  }
  const rates = normalizeRates(usdTomanRate);
  const finalUsd = finalPriceUsd(product, rates.tonUsd);
  if (finalUsd == null && !isFixedTomanProduct(product)) return null; // rate-priced without live rate: fail closed
  const priceTomanEarly = priceTomanFor(product, rates, discount);
  const priceUsd = finalUsd != null ? Math.round(finalUsd * (1 - discount/100) * 100) / 100
    : (rates.usdToman && priceTomanEarly ? Math.round(priceTomanEarly / rates.usdToman * 100) / 100 : null);
  const priceTon = isTelegramProduct(product) ? finalPriceTon(product, rates.tonUsd, discount) : null;
  const priceToman = priceTomanFor(product, rates, discount);
  if (priceToman == null) return null; // rate-priced item without its live rate: fail closed (Stars are fixed-Toman)
  const order = {
    id: randomId('PB'),
    userId: user.id,
    username: user.username ?? null,
    targetUsername: normalizeTelegramUsername(opts.targetUsername),
    targetWallet: normalizeTargetWallet(product, opts.targetWallet),
    productId: product.id,
    nameFa: product.nameFa,
    nameEn: product.nameEn,
    // Immutable purchase snapshot: later catalog/rate changes never rewrite
    // what this customer actually bought or the price they agreed to.
    productSnapshot: {
      id: product.id, category: product.category, subcategory: product.subcategory ?? null,
      nameFa: product.nameFa, nameEn: product.nameEn,
      listPriceUsd: product.priceUsd ?? null, tonAmount: product.tonAmount ?? null, pricing: isFixedTomanProduct(product) ? 'toman' : isTelegramProduct(product) ? 'ton' : 'usd', available: product.available === true, durationMonths: product.durationMonths ?? null, slaHours: product.slaHours ?? null, badges: product.badges ?? [],
    },
    serviceMargin: SERVICE_MARGIN, durationMonths: product.durationMonths ?? null,
    usdTomanRate: rates.usdToman, tonUsdRate: rates.tonUsd, tonTomanRate: rates.tonToman, priceLockedAt: now, rateLocked: isFixedTomanProduct(product) || rates.usdToman != null,
    priceUsd,
    priceTon, priceToman,
    paymentMethod: opts.paymentMethod ?? null,
    discountCode: opts.discountCode ?? null,
    stars: opts.stars ?? null,
    checkoutId: opts.checkoutId ?? null, checkoutIndex: opts.checkoutIndex ?? null, checkoutSignature: opts.checkoutSignature ?? null,
    discount,
    status: 'pending_payment', activationStatus: 'not_started', timeline: [{ at: now, event: 'created', status: 'pending_payment' }],
    createdAt: now, expiresAt: now + PENDING_TTL_MS,
  };
  // Personal (referral) codes are one-time: reserve for this order so the
  // same code cannot discount a second pending order. Released if this
  // order is cancelled/expires, consumed only when it is paid.
  if (order.discountCode && !await reserveDiscount(order.discountCode, user.id, order.id)) return null;
  order.displayNo = await allocateDisplayNo();
  orders.unshift(order);
  if (!await saveOrders(user.id, orders, order.id)) {
    if (order.discountCode) await releaseDiscount(order.discountCode, order.id);
    return null;
  }
  if(!await indexOrder(order))order.indexSyncError=true;
  // The applied promo now lives on this order; clear the applied state so
  // the same code cannot discount a second pending order. Quota itself is
  // only consumed when the order is paid (see updateOrder).
  if (order.discountCode) await clearPromoApplied(user.id, product.id);
  return order;
}

// Discount-code entry state (next message is the code).
const promoKey=(uid)=>`promo-wait:${uid}`;
export async function setPromoWaiting(uid,productId){await setInputState(uid,{kind:'promo',productId});try{await kv.set(promoKey(uid),productId,{ttl:600});}catch{try{await kv.set(promoKey(uid),productId);}catch{}}}
export async function getPromoWaiting(uid){try{return await kv.get(promoKey(uid));}catch{return null;}}
export async function clearPromoWaiting(uid){try{await kv.delete(promoKey(uid));}catch{}}
// Applied discount lives server-side; callback data must never carry the percent.
const promoAppliedKey=(uid,pid)=>`promo-applied:${uid}:${pid}`;
export async function setPromoApplied(uid,pid,pct,code=null){const v={percent:Math.min(90,Math.max(0,Number(pct)||0)),code:code?String(code).trim().toUpperCase():null};try{await kv.set(promoAppliedKey(uid,pid),v,{ttl:1800});return true;}catch{try{await kv.set(promoAppliedKey(uid,pid),v);return true;}catch{return false;}}}
export async function getPromoAppliedRecord(uid,pid){try{const v=await kv.get(promoAppliedKey(uid,pid));if(v&&typeof v==='object')return{percent:Math.min(90,Math.max(0,Number(v.percent)||0)),code:v.code??null};return{percent:Math.min(90,Math.max(0,Number(v)||0)),code:null};}catch{return{percent:0,code:null};}}
export async function getPromoApplied(uid,pid){return (await getPromoAppliedRecord(uid,pid)).percent;}
export async function clearPromoApplied(uid,pid){try{await kv.delete(promoAppliedKey(uid,pid));}catch{}}

// Switching payment method for the same product/target must not leave
// the old pending order payable too (double payment). Cancel superseded
// pending orders; a late payment on one alerts admin as paid-after-expiry.
export async function cancelSupersededPending(userId, productId, targetUsername, keepMethod, targetWallet = null) {
  const target = normalizeTelegramUsername(targetUsername); const wallet = normalizeTonWallet(targetWallet);
  const orders = await listOrders(userId);
  let cancelled = 0;
  for (const o of orders) {
    if (o.productId === productId && (o.targetUsername ?? null) === target && (o.targetWallet ?? null) === wallet
        && o.status === 'pending_payment' && !isExpired(o) && o.paymentMethod !== keepMethod) {
      const r = await updateOrder(userId, o.id, { status: 'cancelled', cancelledAt: Date.now(), cancelReason: 'superseded_by_new_payment_method' });
      if (r?.status === 'cancelled') cancelled += 1;
    }
  }
  return cancelled;
}
export async function getOrder(userId, orderId) {
  const orders = await listOrders(userId);
  return orders.find((o) => o.id === orderId) ?? null;
}

const ORDER_TRANSITIONS = { pending_payment: ['pending_payment', 'paid', 'cancelled', 'expired'], paid: ['paid', 'refunded'], cancelled: ['cancelled'], expired: ['expired'], refunded: ['refunded'] };
export async function updateOrder(userId, orderId, patch) {
 const l=await withLock(`orders:${userId}`,()=>updateOrderInner(userId,orderId,patch),{retries:25});
 const order=l.ok?l.value:null;
 if(order)await mirrorOrder(order).catch(()=>false); // after lock, see createOrder
 return order;
}
// Apply one patch to one order record in place (shared by the single
// and batch updaters so transition/immutability rules cannot drift).
// Returns { order, wasPending } or null when the transition is illegal.
function applyOrderPatch(orders, i, patch) {
  if (patch.status && !(ORDER_TRANSITIONS[orders[i].status] ?? []).includes(patch.status)) return null;
  const wasPending = orders[i].status === 'pending_payment';
  const { priceUsd, priceToman, priceTon, productId, userId: _u, usdTomanRate, tonUsdRate, tonTomanRate, productSnapshot, serviceMargin, discount, discountCode, priceLockedAt, rateLocked, displayNo: patchDisplayNo, ...safe } = patch; // price-lock snapshot is immutable
  // Display number is immutable once assigned; backfill may set it once.
  if (!validDisplayNo(orders[i].displayNo) && validDisplayNo(patchDisplayNo)) safe.displayNo = patchDisplayNo;
  // Stars amount is locked once the invoice exists; never rewrite it.
  if (orders[i].stars && safe.stars && safe.stars !== orders[i].stars) delete safe.stars;
  const prev = orders[i];
  orders[i] = { ...orders[i], ...safe };
  if ((safe.status && safe.status !== prev.status) || (safe.activationStatus && safe.activationStatus !== prev.activationStatus) || safe.refundStatus)
    orders[i].timeline = [...(prev.timeline ?? []), { at: Date.now(), event: safe.activationStatus && safe.activationStatus !== prev.activationStatus ? `activation:${safe.activationStatus}` : safe.status ? `status:${safe.status}` : `refund:${safe.refundStatus}`, status: orders[i].status, activationStatus: orders[i].activationStatus ?? null }].slice(-50);
  orders[i].updatedAt = Date.now();
  return { order: orders[i], wasPending };
}
async function updateOrderInner(userId, orderId, patch) {
  let orders; try { orders = await loadOrdersStrict(userId); } catch { return null; }
  const i = orders.findIndex((o) => o.id === orderId);
  if (i < 0) return null;
  const applied = applyOrderPatch(orders, i, patch);
  if (!applied) return orders[i];
  const wasPending = applied.wasPending;
  // Never throw here: a failed write while attaching a payment link
  // used to kill the handler after the invoice was already created.
  if (!await saveOrders(userId, orders, orders[i].id)) return null;
  if(!await indexOrder(orders[i]))orders[i].indexSyncError=true;
  // Discount quota is consumed exactly here: first transition to paid.
  if (wasPending && orders[i].status === 'paid') await recordPaidCounters(orders[i], orders);
  if (orders[i].status === 'refunded' && patch.status === 'refunded') await recordRefundCounters(orders[i], orders);
  if (wasPending && orders[i].status === 'paid' && orders[i].discountCode)
    await redeemDiscount(orders[i].discountCode, userId, orders[i].id);
  if (wasPending && ['cancelled', 'expired'].includes(orders[i].status) && orders[i].discountCode)
    await releaseDiscount(orders[i].discountCode, orders[i].id);
  return orders[i];
}

// ---- Global order index for admin (summary only, newest first) ----
export async function indexOrder(order) {
  const l=await withLock('admin:orders-index',()=>indexOrderInner(order),{retries:25});
  const ok=l.ok&&l.value===true;
   if(!ok)await recordIndexError(order).catch(()=>null);
  return ok;
}
// Index sync failures are recorded, never silently swallowed: admin can
// see them and rebuildOrderIndex repairs the index from per-user truth.
export async function recordIndexError(order){
 const l=await withLock('admin:index-errors',async()=>{
  const v=await kv.get('admin:index-errors');
  const list=Array.isArray(v)?v:[];
  list.unshift({orderId:order?.id??null,userId:order?.userId??null,at:Date.now()});
  await kv.set('admin:index-errors',list.slice(0,100));return true;
 },{retries:10});
 return l.ok;
}
export async function listIndexErrorsResult(){
 try{const v=await kv.get('admin:index-errors');if(v==null)return{items:[],error:false};
  return Array.isArray(v)?{items:v,error:false}:{items:[],error:true}}catch{return{items:[],error:true}}
}
const orderSummary = (order) => ({ id: order.id, displayNo: validDisplayNo(order.displayNo), userId: order.userId, username: order.username ?? null, productId: order.productId ?? null,
  nameFa: order.nameFa, nameEn: order.nameEn, targetUsername: order.targetUsername ?? null, targetWallet: order.targetWallet ?? null, priceUsd: order.priceUsd, priceToman: order.priceToman, priceTon: order.priceTon ?? null,
  status: order.status, activationStatus: order.activationStatus ?? null, timeline: order.timeline ?? [], deliveryEvidence: order.deliveryEvidence ?? null, refundStatus: order.refundStatus ?? null, fulfillmentStatus: orderFulfillmentStatus(order),
  paymentMethod: order.paymentMethod ?? null, createdAt: order.createdAt, paidAt: order.paidAt ?? null,
  cancelledAt: order.cancelledAt ?? null, expiredAt: order.expiredAt ?? null, deactivatedAt: order.deactivatedAt ?? null });
async function indexOrderInner(order) {
  try {
    const v = await kv.get(ADMIN_ORDERS_KEY);
    if(v!=null&&!Array.isArray(v))return false;
    const list = Array.isArray(v) ? v : [];
    const summary = orderSummary(order);
    const i = list.findIndex((o) => o.id === order.id);
    if (i >= 0) list[i] = summary; else list.unshift(summary);
    await kv.set(ADMIN_ORDERS_KEY, pruneByBytes(list, order.id));
    return true;
  } catch { return false; /* index is best-effort; per-user record stays source of truth, rebuildOrderIndex repairs it */ }
}
// Batch update: many patches for one user under ONE per-user lock, one
// save, one index merge. Sweeps (display-number backfill, auto-expire,
// CardGozar diagnostics) must use this: per-order updateOrder() meant
// two locks + ~30 KV ops per order and timed bootstrap out.
export async function updateOrdersBatch(userId, patches) {
  if (!patches?.length) return [];
  const l = await withLock(`orders:${userId}`, async () => {
    let orders; try { orders = await loadOrdersStrict(userId); } catch { return []; }
    const changed = [];
    for (const { id, patch } of patches) {
      const i = orders.findIndex((o) => o.id === id);
      if (i < 0) continue;
      const applied = applyOrderPatch(orders, i, patch);
      if (applied) changed.push(applied);
    }
    if (!changed.length) return [];
    if (!await saveOrders(userId, orders, changed[0].order.id)) return [];
    const il = await withLock('admin:orders-index', async () => {
      try {
        const v = await kv.get(ADMIN_ORDERS_KEY);
        if (v != null && !Array.isArray(v)) return false;
        const list = Array.isArray(v) ? v : [];
        for (const { order } of changed) {
          const summary = orderSummary(order);
          const i = list.findIndex((o) => o.id === order.id);
          if (i >= 0) list[i] = summary; else list.unshift(summary);
        }
        await kv.set(ADMIN_ORDERS_KEY, pruneByBytes(list, changed[0].order.id));
        return true;
      } catch { return false; }
    }, { retries: 25 });
    if(!il.ok||il.value!==true)for(const {order} of changed){order.indexSyncError=true;await recordIndexError(order).catch(()=>null)}
    for (const { order, wasPending } of changed) {
      if (wasPending && order.status === 'paid') await recordPaidCounters(order, orders);
      if (wasPending && order.status === 'paid' && order.discountCode)
        await redeemDiscount(order.discountCode, userId, order.id).catch(() => null);
      if (wasPending && ['cancelled', 'expired'].includes(order.status) && order.discountCode)
        await releaseDiscount(order.discountCode, order.id).catch(() => null);
    }
    return changed.map((c) => c.order);
  }, { retries: 25 });
  return l.ok ? l.value : [];
}
// Rebuild the admin index from per-user order records (source of truth).
// Entries for scanned users are replaced wholesale (stale/deleted orders
// of those users are pruned); entries for unscanned users are kept, since
// the known-user list may be capped. Any per-user read error makes the
// result partial (ok:false), never a false full success.
export async function rebuildOrderIndex(userIds = []) {
  const ids = [...new Set((userIds ?? []).map((u) => u?.id ?? u).filter((x) => x != null))];
  const fresh = []; let errors = 0;
  for (const uid of ids) {
    const r = await listOrdersResult(uid);
    if (r.error) { errors += 1; continue; }
    for (const o of r.orders) fresh.push(orderSummary(o));
  }
  const l = await withLock('admin:orders-index', async () => {
    const v = await kv.get(ADMIN_ORDERS_KEY);
    if(v!=null&&!Array.isArray(v))throw new Error('admin orders corrupt');
    const scanned = new Set(ids.map(String));
    const byId = new Map((Array.isArray(v) ? v : []).filter((o) => !scanned.has(String(o.userId))).map((o) => [o.id, o]));
    for (const s of fresh) byId.set(s.id, s);
    const merged = pruneByBytes([...byId.values()].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)));
    await kv.set(ADMIN_ORDERS_KEY, merged);
    return merged.length;
  }, { retries: 25 });
  return l.ok ? { ok: errors === 0, partial: errors > 0, users: ids.length, orders: fresh.length, indexed: l.value, errors }
              : { ok: false, partial: true, users: ids.length, orders: fresh.length, indexed: 0, errors: errors + 1 };
}
export async function listAllOrdersResult(limit = 50) {
  try { const v = await kv.get(ADMIN_ORDERS_KEY);
    if(v==null)return{orders:[],error:false};
    return Array.isArray(v)?{orders:v.slice(0,limit),error:false}:{orders:[],error:true};
  } catch { return {orders:[],error:true}; }
}
export async function listAllOrders(limit = 50) {
  return (await listAllOrdersResult(limit)).orders;
}

// Durable lifetime counters (audit #10/#11): paid spend per user and
// sold count per product live in atomic kv.incr counters, seeded once
// from the current (capped) lists. After seeding, prune of order lists
// / admin index no longer shrinks lifetime spend, loyalty or sold stats.
// A per-ref marker makes each transition count exactly once.
const spendKey=(uid)=>`spend-lifetime:${uid}`;
const SOLD_KEY='sold-counts:v1';
async function countedOnce(ref){
 try{
  if(typeof kv.add==='function')return await kv.add(`counted:${ref}`,1);
  if(await kv.get(`counted:${ref}`))return false;
  await kv.set(`counted:${ref}`,1);return true;
 }catch{return false}
}
async function bumpCounter(key,delta,seed){
 try{
  const cur=await kv.get(key);
  if(cur==null){await kv.set(key,Math.max(0,seed));return true}
  if(typeof kv.incr==='function'){await kv.incr(key,delta);return true}
  await kv.set(key,Math.max(0,Number(cur)+delta));return true;
 }catch{return false}
}
async function bumpSold(pid,delta){
 // One map record (bootstrap reads it in 1 KV op); seeded from index.
 const l=await withLock('sold-counts',async()=>{
  let map;try{map=await kv.get(SOLD_KEY)}catch{return false}
  if(!map||typeof map!=='object'||Array.isArray(map)){
   map={};const idx=await listAllOrders(100000).catch(()=>[]);
   for(const o of idx)if(o.status==='paid'&&o.productId)map[o.productId]=(map[o.productId]??0)+1;
   // Seed already includes the just-paid order (index updated first);
   // only apply delta for refunds / when seed missed it.
   if(delta>0&&!map[pid])map[pid]=1;
   else if(delta<0)map[pid]=Math.max(0,(map[pid]??0)+delta);
  }else map[pid]=Math.max(0,(Number(map[pid])||0)+delta);
  try{await kv.set(SOLD_KEY,map);return true}catch{return false}
 },{retries:25});
 return l.ok&&l.value===true;
}
export async function recordPaidCounters(order,userOrders=null){
 if(!order?.id||order.status!=='paid')return;
 if(await countedOnce(`paid:${order.id}`)){
  const listSum=(userOrders??[]).filter(o=>o.status==='paid').reduce((a,o)=>a+(o.priceToman||0),0);
  await bumpCounter(spendKey(order.userId),order.priceToman||0,listSum);
  if(order.productId)await bumpSold(order.productId,1);
 }
}
export async function recordRefundCounters(order,userOrders=null){
 if(!order?.id)return;
 if(await countedOnce(`refunded:${order.id}`)){
  const listSum=(userOrders??[]).filter(o=>o.status==='paid').reduce((a,o)=>a+(o.priceToman||0),0);
  await bumpCounter(spendKey(order.userId),-(order.priceToman||0),listSum);
  if(order.productId)await bumpSold(order.productId,-1);
 }
}
// Lifetime paid spend: counter when seeded, else seed from current list.
export async function lifetimeSpentToman(userId,orders=null){
 const list=orders??await listOrders(userId);
 const listSum=list.filter(o=>o.status==='paid').reduce((a,o)=>a+(o.priceToman||0),0);
 try{
  const cur=await kv.get(spendKey(userId));
  if(cur==null){await kv.set(spendKey(userId),listSum);return listSum}
  return Math.max(Number(cur)||0,listSum);
 }catch{return listSum}
}
export async function soldCounts() {
  try{
   const map=await kv.get(SOLD_KEY);
   if(map&&typeof map==='object'&&!Array.isArray(map))return map;
  }catch{}
  const all = await listAllOrders(100000);
  const counts = {};
  for (const o of all) if (o.status === 'paid' && o.productId) counts[o.productId] = (counts[o.productId] ?? 0) + 1;
  try{await kv.set(SOLD_KEY,counts)}catch{}
  return counts;
}


// ---- Order lifecycle: cancel (pending), deactivate (paid), auto-expire ----
// Cancelling a paid order is never a plain status flip (money moved):
// paid orders are deactivated (service off, payment kept) or refunded
// through refundOrder. Pending orders past the 24h TTL expire; a late
// payment on a cancelled/expired order still alerts admin through the
// existing PAID_AFTER_EXPIRY paths in the payment confirmers.
export async function cancelOrder(userId, orderId, { by = 'customer' } = {}) {
  const order = await getOrder(userId, orderId);
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  if (order.status === 'cancelled') return { ok: true, order, already: true };
  if (order.status === 'expired') return { ok: false, code: 'EXPIRED', order };
  if (order.status === 'pending_payment' && isExpired(order)) {
    const expired = await updateOrder(userId, orderId, { status: 'expired', expiredAt: Date.now() });
    return { ok: false, code: 'EXPIRED', order: expired ?? order };
  }
  if (order.status !== 'pending_payment') return { ok: false, code: 'NOT_PENDING', order };
  const updated = await updateOrder(userId, orderId, { status: 'cancelled', cancelledAt: Date.now(), cancelledBy: by });
  return updated?.status === 'cancelled' ? { ok: true, order: updated, already: false }
    : { ok: false, code: 'UPDATE_FAILED', order: updated ?? order };
}
export async function deactivateOrder(userId, orderId, { by = 'admin' } = {}) {
  const order = await getOrder(userId, orderId);
  if (!order) return { ok: false, code: 'NOT_FOUND' };
  if (order.status !== 'paid') return { ok: false, code: 'NOT_PAID', order };
  if (order.activationStatus === 'deactivated') return { ok: true, order, already: true };
  const updated = await updateOrder(userId, orderId, { activationStatus: 'deactivated', deactivatedAt: Date.now(), deactivatedBy: by });
  return updated?.activationStatus === 'deactivated' ? { ok: true, order: updated, already: false }
    : { ok: false, code: 'UPDATE_FAILED', order: updated ?? order };
}
// No timers exist in serverless: expiry is persisted opportunistically
// whenever orders are loaded for display/admin. Callers reconcile
// CardGozar first so a gateway-paid order is not expired unseen.
export async function expirePendingOrders(userId, orders = null) {
  const list = orders ?? await listOrders(userId);
  const stale = list.filter((o) => o.status === 'pending_payment' && isExpired(o));
  if (!stale.length) return list;
  const now = Date.now();
  const updated = await updateOrdersBatch(userId,
    stale.map((o) => ({ id: o.id, patch: { status: 'expired', expiredAt: now } }))).catch(() => []);
  const byId = new Map(updated.map((o) => [o.id, o]));
  return list.map((o) => byId.get(o.id)
    ?? (o.status === 'pending_payment' && isExpired(o) ? { ...o, status: 'expired', expiredAt: now } : o));
}
export async function expireAllPendingOrders(summaries = []) {
  const stale = summaries.filter((o) => o.status === 'pending_payment' && isExpired(o));
  if (!stale.length) return { orders: summaries, changed: false };
  const byUser = new Map();
  for (const o of stale) {
    if (!byUser.has(o.userId)) byUser.set(o.userId, []);
    byUser.get(o.userId).push(o);
  }
  const done = new Map();
  for (const [uid, list] of byUser) {
    const updated = await expirePendingOrders(uid, list).catch(() => list);
    for (const o of updated) if (o.status === 'expired') done.set(o.id, o);
  }
  let changed = false;
  const out = summaries.map((o) => {
    const u = done.get(o.id);
    if (!u) return o;
    changed = true;
    return { ...o, status: 'expired', expiredAt: u.expiredAt ?? Date.now(), fulfillmentStatus: 'expired' };
  });
  return { orders: out, changed };
}
export async function getOrderByRef(userId, ref) {
  const parsed = parseOrderRef(ref);
  const orders = await listOrders(userId);
  return parsed.displayNo ? orders.find((o) => o.displayNo === parsed.displayNo) ?? null
    : orders.find((o) => o.id === parsed.id) ?? null;
}
export const findOrderSummaryByRef = (summaries, ref) => {
  const parsed = parseOrderRef(ref);
  return parsed.displayNo ? summaries.find((o) => o.displayNo === parsed.displayNo) ?? null
    : summaries.find((o) => o.id === parsed.id) ?? null;
};

export function normalizeTelegramUsername(v){const x=String(v??'').trim().replace(/^@/,'');return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(x)?x:null;}
// Gram destination may be a TON wallet address instead of a username.
export function normalizeTonWallet(v){const x=String(v??'').trim();return /^(?:[EU]Q[A-Za-z0-9_-]{46}|-?\d+:[0-9a-fA-F]{64})$/.test(x)?x:null;}
export const targetLabel = (o) => o?.targetWallet ? o.targetWallet : o?.targetUsername ? '@'+o.targetUsername : null;
const tgTargetKey=(uid)=>`tg-target-wait:${uid}`;
export async function setTgTargetWaiting(uid,v){await setInputState(uid,{kind:'tgTarget',value:v});try{await kv.set(tgTargetKey(uid),v,{ttl:900});}catch{try{await kv.set(tgTargetKey(uid),v);}catch{}}}
export async function getTgTargetWaiting(uid){try{return await kv.get(tgTargetKey(uid));}catch{return null;}}
export async function clearTgTargetWaiting(uid){try{await kv.delete(tgTargetKey(uid));}catch{}}
