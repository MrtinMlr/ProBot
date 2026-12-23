import { kv } from 'sdk';
import { finalPriceUsd, roundToman } from './shop.js';

// Orders live in kv as one array per user (newest first, capped).
// No passwords or account credentials are ever collected here.
const key = (userId) => `orders:${userId}`;
const MAX_ORDERS = 50;

export async function listOrders(userId) {
  try {
    const v = await kv.get(key(userId));
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

export async function createOrder(user, product, usdTomanRate, opts={}) {
  const orders = await listOrders(user.id);
  const now = Date.now();
  // Double-tap guard: same product still pending within a minute = same order.
  const dup = orders.find((o) => o.productId === product.id && o.paymentMethod === (opts.paymentMethod??null) && o.status === 'pending_payment' && now - o.createdAt < 60000);
  if (dup) return dup;
  const discount = opts.discount ?? 0;
  const priceUsd = Math.round(finalPriceUsd(product) * (1 - discount/100) * 100) / 100;
  const order = {
    id: `PB-${now.toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    userId: user.id,
    username: user.username ?? null,
    productId: product.id,
    nameFa: product.nameFa,
    nameEn: product.nameEn,
    priceUsd,
    priceToman: usdTomanRate ? roundToman(priceUsd * usdTomanRate) : null,
    paymentMethod: opts.paymentMethod ?? null,
    discount,
    status: 'pending_payment',
    createdAt: now,
  };
  orders.unshift(order);
  await kv.set(key(user.id), orders.slice(0, MAX_ORDERS));
  return order;
}

// Discount-code entry state (next message is the code).
const promoKey=(uid)=>`promo-wait:${uid}`;
export async function setPromoWaiting(uid,productId){try{await kv.set(promoKey(uid),productId,{ttl:600});}catch{try{await kv.set(promoKey(uid),productId);}catch{}}}
export async function getPromoWaiting(uid){try{return await kv.get(promoKey(uid));}catch{return null;}}
export async function clearPromoWaiting(uid){try{await kv.set(promoKey(uid),null);}catch{}}

export async function getOrder(userId, orderId) {
  const orders = await listOrders(userId);
  return orders.find((o) => o.id === orderId) ?? null;
}

export async function updateOrder(userId, orderId, patch) {
  const orders = await listOrders(userId);
  const i = orders.findIndex((o) => o.id === orderId);
  if (i < 0) return null;
  orders[i] = { ...orders[i], ...patch };
  await kv.set(key(userId), orders.slice(0, MAX_ORDERS));
  return orders[i];
}
