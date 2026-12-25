import { kv } from 'sdk';
import { setInputState } from './inputstate.js';
import { finalPriceUsd, finalPriceTon, priceTomanFor, normalizeRates, isTelegramProduct, isStarsProduct, isGramProduct, isFixedTomanProduct, isProductAvailable, SERVICE_MARGIN, redeemDiscount, reserveDiscount, releaseDiscount } from './shop.js';
import { randomId, PENDING_TTL_MS, isExpired } from './wallet.js';
import { withLock } from './reliability.js';
export { isExpired };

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
  const v = await kv.get(key(userId));
  if (v == null) return [];
  if (!Array.isArray(v)) throw new Error('orders corrupt');
  return v;
}

// Canonical lifecycle mapping. Payment status and activation status stay
// separate in storage; this derived status is what users/admins should see.
export const ORDER_FULFILLMENT_STATUSES = ['pending_payment', 'processing', 'fulfilled', 'failed', 'cancelled', 'expired', 'refunded'];
export function orderFulfillmentStatus(order) {
  if (!order) return null;
  if (order.status === 'paid') {
    if (order.activationStatus === 'activated') return 'fulfilled';
    if (order.activationStatus === 'failed') return 'failed';
    return 'processing';
  }
  return ORDER_FULFILLMENT_STATUSES.includes(order.status) ? order.status : 'pending_payment';
}
export const withFulfillmentStatus = (order) => order ? { ...order, fulfillmentStatus: orderFulfillmentStatus(order) } : order;

// Per-user orders lock (best-effort, KV has no CAS): concurrent creates/
// updates for one user serialize locally and merge on fresh reads instead
// of overwriting each other's whole-array copy.
export async function createOrder(user, product, usdTomanRate, opts={}) {
 const l=await withLock(`orders:${user.id}`,()=>createOrderInner(user,product,usdTomanRate,opts),{retries:25});
 return l.ok?l.value:null;
}
async function createOrderInner(user, product, usdTomanRate, opts={}) {
  if (!isProductAvailable(product)) return null;
  let orders; try { orders = await loadOrdersStrict(user.id); } catch { return null; }
  const now = Date.now();
  // Double-tap guard: same product still PENDING within a minute = same
  // order. A recently PAID order must never block buying the product again.
  const dup = opts.allowDuplicate ? null : orders.find((o) => o.productId === product.id && o.paymentMethod === (opts.paymentMethod??null) && (o.targetUsername??null)===normalizeTelegramUsername(opts.targetUsername) && (o.targetWallet??null)===normalizeTonWallet(opts.targetWallet) && o.status === 'pending_payment' && !isExpired(o) && now - o.createdAt < 60000);
  if (dup) return dup;
  const discount = Math.min(90, Math.max(0, Number(opts.discount) || 0));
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
    targetWallet: normalizeTonWallet(opts.targetWallet),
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
  orders.unshift(order);
  if (!await saveOrders(user.id, orders, order.id)) {
    if (order.discountCode) await releaseDiscount(order.discountCode, order.id);
    return null;
  }
  await indexOrder(order);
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
export async function clearPromoWaiting(uid){try{await kv.set(promoKey(uid),null);}catch{}}
// Applied discount lives server-side; callback data must never carry the percent.
const promoAppliedKey=(uid,pid)=>`promo-applied:${uid}:${pid}`;
export async function setPromoApplied(uid,pid,pct,code=null){const v={percent:Math.min(90,Math.max(0,Number(pct)||0)),code:code?String(code).trim().toUpperCase():null};try{await kv.set(promoAppliedKey(uid,pid),v,{ttl:1800});return true;}catch{try{await kv.set(promoAppliedKey(uid,pid),v);return true;}catch{return false;}}}
export async function getPromoAppliedRecord(uid,pid){try{const v=await kv.get(promoAppliedKey(uid,pid));if(v&&typeof v==='object')return{percent:Math.min(90,Math.max(0,Number(v.percent)||0)),code:v.code??null};return{percent:Math.min(90,Math.max(0,Number(v)||0)),code:null};}catch{return{percent:0,code:null};}}
export async function getPromoApplied(uid,pid){return (await getPromoAppliedRecord(uid,pid)).percent;}
export async function clearPromoApplied(uid,pid){try{await kv.set(promoAppliedKey(uid,pid),null);}catch{}}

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
 return l.ok?l.value:null;
}
async function updateOrderInner(userId, orderId, patch) {
  let orders; try { orders = await loadOrdersStrict(userId); } catch { return null; }
  const i = orders.findIndex((o) => o.id === orderId);
  if (i < 0) return null;
  if (patch.status && !(ORDER_TRANSITIONS[orders[i].status] ?? []).includes(patch.status)) return orders[i];
  const wasPending = orders[i].status === 'pending_payment';
  const { priceUsd, priceToman, priceTon, productId, userId: _u, usdTomanRate, tonUsdRate, tonTomanRate, productSnapshot, serviceMargin, discount, discountCode, priceLockedAt, rateLocked, ...safe } = patch; // price-lock snapshot is immutable
  // Stars amount is locked once the invoice exists; never rewrite it.
  if (orders[i].stars && safe.stars && safe.stars !== orders[i].stars) delete safe.stars;
  const prev = orders[i];
  orders[i] = { ...orders[i], ...safe };
  if ((safe.status && safe.status !== prev.status) || (safe.activationStatus && safe.activationStatus !== prev.activationStatus) || safe.refundStatus)
    orders[i].timeline = [...(prev.timeline ?? []), { at: Date.now(), event: safe.activationStatus && safe.activationStatus !== prev.activationStatus ? `activation:${safe.activationStatus}` : safe.status ? `status:${safe.status}` : `refund:${safe.refundStatus}`, status: orders[i].status, activationStatus: orders[i].activationStatus ?? null }].slice(-50);
  orders[i].updatedAt = Date.now();
  // Never throw here: a failed write while attaching a payment link
  // used to kill the handler after the invoice was already created.
  if (!await saveOrders(userId, orders, orders[i].id)) return null;
  await indexOrder(orders[i]);
  // Discount quota is consumed exactly here: first transition to paid.
  if (wasPending && orders[i].status === 'paid' && orders[i].discountCode)
    await redeemDiscount(orders[i].discountCode, userId, orders[i].id);
  if (wasPending && ['cancelled', 'expired'].includes(orders[i].status) && orders[i].discountCode)
    await releaseDiscount(orders[i].discountCode, orders[i].id);
  return orders[i];
}

// ---- Global order index for admin (summary only, newest first) ----
const ADMIN_ORDERS_KEY = 'admin:orders';
export async function indexOrder(order) {
  const l=await withLock('admin:orders-index',()=>indexOrderInner(order),{retries:25});
  return l.ok;
}
const orderSummary = (order) => ({ id: order.id, userId: order.userId, username: order.username ?? null, productId: order.productId ?? null,
  nameFa: order.nameFa, nameEn: order.nameEn, targetUsername: order.targetUsername ?? null, targetWallet: order.targetWallet ?? null, priceUsd: order.priceUsd, priceToman: order.priceToman, priceTon: order.priceTon ?? null,
  status: order.status, activationStatus: order.activationStatus ?? null, timeline: order.timeline ?? [], deliveryEvidence: order.deliveryEvidence ?? null, refundStatus: order.refundStatus ?? null, fulfillmentStatus: orderFulfillmentStatus(order),
  paymentMethod: order.paymentMethod ?? null, createdAt: order.createdAt, paidAt: order.paidAt ?? null });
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
export async function listAllOrders(limit = 50) {
  try { const v = await kv.get(ADMIN_ORDERS_KEY); return Array.isArray(v) ? v.slice(0, limit) : []; }
  catch { return []; }
}

// Real sold counts from the admin order index (paid, not refunded).
export async function soldCounts() {
  const all = await listAllOrders(2000);
  const counts = {};
  for (const o of all) if (o.status === 'paid' && o.productId) counts[o.productId] = (counts[o.productId] ?? 0) + 1;
  return counts;
}

export function normalizeTelegramUsername(v){const x=String(v??'').trim().replace(/^@/,'');return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(x)?x:null;}
// Gram destination may be a TON wallet address instead of a username.
export function normalizeTonWallet(v){const x=String(v??'').trim();return /^(?:[EU]Q[A-Za-z0-9_-]{46}|-?\d+:[0-9a-fA-F]{64})$/.test(x)?x:null;}
export const targetLabel = (o) => o?.targetWallet ? o.targetWallet : o?.targetUsername ? '@'+o.targetUsername : null;
const tgTargetKey=(uid)=>`tg-target-wait:${uid}`;
export async function setTgTargetWaiting(uid,v){await setInputState(uid,{kind:'tgTarget',value:v});try{await kv.set(tgTargetKey(uid),v,{ttl:900});}catch{try{await kv.set(tgTargetKey(uid),v);}catch{}}}
export async function getTgTargetWaiting(uid){try{return await kv.get(tgTargetKey(uid));}catch{return null;}}
export async function clearTgTargetWaiting(uid){try{await kv.set(tgTargetKey(uid),null);}catch{}}
