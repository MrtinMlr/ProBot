import { kv } from 'sdk';
import { MAINTENANCE_MODE } from './config.js';

// Extra user state in kv: cart, compare list, price watchlist, known-user
// registry (for admin broadcast/stats), first-seen date, maintenance override.
const getArr = async (key) => { try { const v = await kv.get(key); return Array.isArray(v) ? v : []; } catch { return []; } };
const setVal = async (key, v) => { try { await kv.set(key, v); return true; } catch { return false; } };

// ---- Cart (product ids, max 10, duplicates allowed as quantity) ----
const cartKey = (uid) => `cart:${uid}`;
export const getCart = (uid) => getArr(cartKey(uid));
export async function addToCart(uid, productId) {
  const cart = await getCart(uid);
  if (cart.length >= 10) return { cart, full: true };
  cart.push(productId); await setVal(cartKey(uid), cart);
  return { cart, full: false };
}
export async function removeFromCart(uid, index) {
  const cart = await getCart(uid);
  if (index >= 0 && index < cart.length) cart.splice(index, 1);
  await setVal(cartKey(uid), cart); return cart;
}
export const clearCart = (uid) => setVal(cartKey(uid), []);

// ---- Compare (up to 3 product ids) ----
const cmpKey = (uid) => `compare:${uid}`;
export const getCompare = (uid) => getArr(cmpKey(uid));
export async function toggleCompare(uid, productId) {
  let list = await getCompare(uid);
  if (list.includes(productId)) list = list.filter((x) => x !== productId);
  else { if (list.length >= 3) list = [...list.slice(1), productId]; else list.push(productId); }
  await setVal(cmpKey(uid), list); return list;
}
export const clearCompare = (uid) => setVal(cmpKey(uid), []);

// ---- Price watchlist / alerts structure ----
// Entry: { asset: 'USD'|'GOLD18'|'BTC'|'ETH'|'TON', target, direction: 'above'|'below', createdAt }
export const WATCH_ASSETS = ['USD', 'GOLD18', 'BTC', 'ETH', 'TON'];
const watchKey = (uid) => `watchlist:${uid}`;
export const getWatchlist = (uid) => getArr(watchKey(uid));
export async function addWatch(uid, asset, target) {
  if (!WATCH_ASSETS.includes(asset) || !(Number(target) > 0)) return null;
  const list = await getWatchlist(uid);
  const entry = { asset, target: Number(target), createdAt: Date.now() };
  const next = [...list.filter((x) => x.asset !== asset), entry].slice(-10);
  await setVal(watchKey(uid), next); return next;
}
export async function removeWatch(uid, asset) {
  const next = (await getWatchlist(uid)).filter((x) => x.asset !== asset);
  await setVal(watchKey(uid), next); return next;
}
// Evaluate alerts against current prices {USD, GOLD18, BTC, ETH, TON}.
export function evaluateWatchlist(list, prices) {
  return list.map((w) => {
    const current = prices?.[w.asset] ?? null;
    return { ...w, current, hit: current != null && current >= w.target };
  });
}
const watchWaitKey = (uid) => `watch-wait:${uid}`;
export const setWatchWaiting = (uid, asset) => setVal(watchWaitKey(uid), asset);
export async function getWatchWaiting(uid) { try { return await kv.get(watchWaitKey(uid)); } catch { return null; } }
export const clearWatchWaiting = (uid) => setVal(watchWaitKey(uid), null);

// ---- Search waiting state ----
const searchWaitKey = (uid) => `search-wait:${uid}`;
export const setSearchWaiting = (uid) => setVal(searchWaitKey(uid), 1);
export async function getSearchWaiting(uid) { try { return await kv.get(searchWaitKey(uid)); } catch { return null; } }
export const clearSearchWaiting = (uid) => setVal(searchWaitKey(uid), null);

// ---- Known users registry (admin stats / broadcast) ----
const KNOWN_KEY = 'admin:known-users';
export async function registerKnownUser(user) {
  if (!user?.id) return;
  try {
    const v = await kv.get(KNOWN_KEY);
    const list = Array.isArray(v) ? v : [];
    const i = list.findIndex((u) => u.id === user.id);
    const entry = { id: user.id, username: user.username ?? null, lastSeen: Date.now() };
    if (i >= 0) { if (Date.now() - (list[i].lastSeen ?? 0) < 3600000) return; list[i] = { ...list[i], ...entry }; }
    else list.unshift({ ...entry, firstSeen: Date.now() });
    await kv.set(KNOWN_KEY, list.slice(0, 2000));
  } catch { /* best effort */ }
}
export const listKnownUsers = () => getArr(KNOWN_KEY);

// ---- First seen (join date) ----
export async function firstSeen(user) {
  if (!user?.id) return null;
  try {
    const k = `first-seen:${user.id}`;
    let v = await kv.get(k);
    if (!v) { v = Date.now(); await kv.set(k, v); }
    return Number(v) || null;
  } catch { return null; }
}

// ---- Maintenance override (admin /maintenance on|off) ----
export async function maintenanceOn() {
  try { const v = await kv.get('admin:maintenance'); if (v === 1 || v === 0) return v === 1; } catch { /* fall through */ }
  return MAINTENANCE_MODE === true;
}
export const setMaintenance = (on) => setVal('admin:maintenance', on ? 1 : 0);

// ---- Loyalty levels by lifetime paid spend (toman) ----
export const LOYALTY_LEVELS = [
  { id: 'bronze', fa: 'برنزی 🥉', en: 'Bronze 🥉', minSpent: 0, bonusPercent: 0 },
  { id: 'silver', fa: 'نقره‌ای 🥈', en: 'Silver 🥈', minSpent: 5000000, bonusPercent: 2 },
  { id: 'gold', fa: 'طلایی 🥇', en: 'Gold 🥇', minSpent: 20000000, bonusPercent: 5 },
];
export function loyaltyFor(spentToman = 0) {
  let cur = LOYALTY_LEVELS[0], next = null;
  for (const l of LOYALTY_LEVELS) { if (spentToman >= l.minSpent) cur = l; else { next = l; break; } }
  return { ...cur, next, toNext: next ? next.minSpent - spentToman : 0 };
}

// ---- Favorites (Mini App + bot share the same kv list) ----
const favKey = (uid) => `favorites:${uid}`;
export const getFavorites = (uid) => getArr(favKey(uid));
export async function toggleFavorite(uid, productId) {
  let list = await getFavorites(uid);
  const on = !list.includes(productId);
  list = on ? [...list, productId].slice(-50) : list.filter((x) => x !== productId);
  const ok = await setVal(favKey(uid), list);
  return { ok, favorites: list, favorite: on };
}
