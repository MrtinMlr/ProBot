import { kv } from 'sdk';
import { MAINTENANCE_MODE } from './config.js';
import { withLock, pruneToBytes } from './reliability.js';
import { setInputState } from './inputstate.js';
import { mirrorKnownUser } from './sqlmirror.js';

// Extra user state in kv: cart, favorites, price watchlist, known-user
// registry (for admin broadcast/stats), first-seen date, maintenance override.
const getArr = async (key) => (await getArrResult(key)).items;
// Honest read: KV error is distinguishable from a genuinely empty list.
export async function getArrResult(key) {
  try { const v = await kv.get(key); if (v == null) return { items: [], error: false };
    return Array.isArray(v) ? { items: v, error: false } : { items: [], error: true };
  } catch { return { items: [], error: true }; }
}
const setVal = async (key, v) => { try { await kv.set(key, v); return true; } catch { return false; } };
const delVal = async (key) => { try { await kv.delete(key); return true; } catch { return false; } }; // KV cannot store null

// ---- Cart (product ids, max 10, duplicates allowed as quantity) ----
const cartKey = (uid) => `cart:${uid}`;
// Crypto purchase section removed 2026-12-28: stale crypto-* ids in a
// saved cart are dropped on read (and pruned on the next cart write),
// so checkout never dead-ends on a product that no longer exists.
const withoutRemovedCrypto = (items) => items.filter((id) => !/^crypto-/.test(String(id)));
export const getCart = async (uid) => withoutRemovedCrypto(await getArr(cartKey(uid)));
export const getCartResult = async (uid) => { const r = await getArrResult(cartKey(uid)); return { items: withoutRemovedCrypto(r.items), error: r.error }; };
export async function addToCart(uid, productId) { return withLock(`cart:${uid}`,()=>addToCartInner(uid,productId),{staleMs:10000,ttl:15}).then(r=>r.ok?r.value:{ok:false,error:true,cart:[],full:false}); }
async function addToCartInner(uid, productId) {
  const { items: cart, error } = await getCartResult(uid);
  if (error) return { ok: false, error: true, cart: [], full: false };
  if (cart.length >= 10) return { ok: false, cart, full: true };
  const next = [...cart, productId];
  if (!await setVal(cartKey(uid), next)) return { ok: false, error: true, cart, full: false };
  await recordInterest(uid, productId, 'cart');
  return { ok: true, cart: next, full: false };
}
export async function removeFromCart(uid, index) { return withLock(`cart:${uid}`,()=>removeFromCartInner(uid,index),{staleMs:10000,ttl:15}).then(r=>r.ok?r.value:{ok:false,error:true,cart:[]}); }
async function removeFromCartInner(uid, index) {
  const { items: cart, error } = await getCartResult(uid);
  if (error) return { ok: false, error: true, cart: [] };
  const next = [...cart];
  if (index >= 0 && index < next.length) next.splice(index, 1);
  if (!await setVal(cartKey(uid), next)) return { ok: false, error: true, cart };
  return { ok: true, cart: next };
}
export const clearCart = (uid) => setVal(cartKey(uid), []);

// ---- Price watchlist / alerts structure ----
// Entry: { asset: 'USD'|'GOLD18'|'BTC'|'ETH'|'TON', target, direction: 'above'|'below', createdAt }
export const WATCH_ASSETS = ['USD', 'GOLD18', 'BTC', 'ETH', 'TON'];
const watchKey = (uid) => `watchlist:${uid}`;
export const getWatchlist = (uid) => getArr(watchKey(uid));
export async function addWatch(uid, asset, target) { return withLock(`watch:${uid}`,()=>addWatchInner(uid,asset,target),{staleMs:10000,ttl:15}).then(r=>r.ok?r.value:null); }
async function addWatchInner(uid, asset, target) {
  if (!WATCH_ASSETS.includes(asset) || !(Number(target) > 0)) return null;
  const list = await getWatchlist(uid);
  const entry = { asset, target: Number(target), createdAt: Date.now() };
  const next = [...list.filter((x) => x.asset !== asset), entry].slice(-10);
  await setVal(watchKey(uid), next); return next;
}
export async function removeWatch(uid, asset) { return withLock(`watch:${uid}`,()=>removeWatchInner(uid,asset),{staleMs:10000,ttl:15}).then(r=>r.ok?r.value:[]); }
async function removeWatchInner(uid, asset) {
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
export const setWatchWaiting = async (uid, asset) => { await setInputState(uid, { kind: 'watch', asset }); return setVal(watchWaitKey(uid), asset); };
export async function getWatchWaiting(uid) { try { return await kv.get(watchWaitKey(uid)); } catch { return null; } }
export const clearWatchWaiting = (uid) => delVal(watchWaitKey(uid));

// ---- Search waiting state ----
const searchWaitKey = (uid) => `search-wait:${uid}`;
export const setSearchWaiting = async (uid) => { await setInputState(uid, { kind: 'search' }); return setVal(searchWaitKey(uid), 1); };
export async function getSearchWaiting(uid) { try { return await kv.get(searchWaitKey(uid)); } catch { return null; } }
export const clearSearchWaiting = (uid) => delVal(searchWaitKey(uid));
// Last search query, so result pagination callbacks stay within Telegram's
// 64-byte callback_data limit regardless of query length/language.
const searchQueryKey = (uid) => `search-query:${uid}`;
export const setLastSearchQuery = (uid, query) => setVal(searchQueryKey(uid), String(query).slice(0, 200));
export async function getLastSearchQuery(uid) { try { const v = await kv.get(searchQueryKey(uid)); return typeof v === 'string' ? v : null; } catch { return null; } }

// ---- Known users registry (admin stats / broadcast) ----
const KNOWN_KEY = 'admin:known-users';
const knownSeenAt = new Map();
export async function registerKnownUser(user) {
  if (!user?.id) return;
  // Throttle: this runs on every tap and takes a global lock; once an
  // hour per user per runtime is plenty for lastSeen/stats.
  if (Date.now() - (knownSeenAt.get(user.id) ?? 0) < 3600000) return true;
  const l=await withLock('known-users',async()=>{
    const v=await kv.get(KNOWN_KEY);
    if(v!=null&&!Array.isArray(v))return false; // corrupt: never wipe registry
    const list=Array.isArray(v)?v:[];
    const i=list.findIndex((u)=>u.id===user.id);
    const entry={id:user.id,username:user.username??null,lastSeen:Date.now()};
    if(i>=0){if(Date.now()-(list[i].lastSeen??0)<3600000)return true;list[i]={...list[i],...entry};}
    else list.unshift({...entry,firstSeen:Date.now()});
    await kv.set(KNOWN_KEY,pruneToBytes(list.slice(0,5000)));return true;
  },{retries:25});
  const ok=l.ok&&l.value===true;
  if(ok){knownSeenAt.set(user.id, Date.now());await mirrorKnownUser({id:user.id,username:user.username??null,lastSeen:Date.now()}).catch(()=>false);} // only after success, else retry next tap
  return ok;
}
export const listKnownUsers = () => getArr(KNOWN_KEY);
export const listKnownUsersResult = async () => { const r=await getArrResult(KNOWN_KEY); return {users:r.items,error:r.error}; };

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
  // Fail-closed: if the override cannot be read, treat the shop as under
  // maintenance rather than silently reopening a shop the admin closed.
  try { const v = await kv.get('admin:maintenance'); if (v === 1 || v === 0) return v === 1; if (v != null) return true; }
  catch { return true; }
  return MAINTENANCE_MODE === true;
}
export const setMaintenance = (on) => setVal('admin:maintenance', on ? 1 : 0);

// ---- Loyalty levels by lifetime paid spend (toman) ----
export const LOYALTY_LEVELS = [
  { id: 'bronze', fa: 'برنزی 🥉', en: 'Bronze 🥉', minSpent: 0, bonusPercent: 0 },
  { id: 'silver', fa: 'نقره‌ای 🥈', en: 'Silver 🥈', minSpent: 5000000, bonusPercent: 2 },
  { id: 'gold', fa: 'طلایی 🥇', en: 'Gold 🥇', minSpent: 20000000, bonusPercent: 5 },
  { id: 'diamond', fa: 'الماس VIP 💎', en: 'Diamond VIP 💎', minSpent: 50000000, bonusPercent: 8 },
];
export function loyaltyFor(spentToman = 0) {
  let cur = LOYALTY_LEVELS[0], next = null;
  for (const l of LOYALTY_LEVELS) { if (spentToman >= l.minSpent) cur = l; else { next = l; break; } }
  return { ...cur, next, toNext: next ? next.minSpent - spentToman : 0 };
}

// ---- Favorites (Mini App + bot share the same kv list) ----
const favKey = (uid) => `favorites:${uid}`;
export const getFavorites = async (uid) => withoutRemovedCrypto(await getArr(favKey(uid)));
export const getFavoritesResult = async (uid) => { const r = await getArrResult(favKey(uid)); return { items: withoutRemovedCrypto(r.items), error: r.error }; };
export async function toggleFavorite(uid, productId) { return withLock(`fav:${uid}`,()=>toggleFavoriteInner(uid,productId),{staleMs:10000,ttl:15}).then(r=>r.ok?r.value:{ok:false,error:true,favorites:[],favorite:false}); }
async function toggleFavoriteInner(uid, productId) {
  const read = await getFavoritesResult(uid);
  if (read.error) return { ok: false, error: true, favorites: [], favorite: false };
  let list = read.items;
  const on = !list.includes(productId);
  list = on ? [...list, productId].slice(-50) : list.filter((x) => x !== productId);
  const ok = await setVal(favKey(uid), list);
  if (ok && on) await recordInterest(uid, productId, 'favorite');
  return { ok, favorites: list, favorite: on };
}

// ---- Recently viewed products (max 2, newest first, deduped; Martin) ----
const recentKey = (uid) => `recent-viewed:${uid}`;
export const getRecentViewed = async (uid) => withoutRemovedCrypto(await getArr(recentKey(uid))).slice(0, 2);
export async function recordRecentView(uid, productId) {
  if (!uid || !productId) return [];
  const read = await getArrResult(recentKey(uid));
  if (read.error) return [];
  const next = [productId, ...read.items.filter((x) => x !== productId)].slice(0, 2);
  await setVal(recentKey(uid), next);
  await recordInterest(uid, productId, 'view');
  return next;
}

const starsWaitKey=(uid)=>`stars-wait:${uid}`;
export const setStarsWaiting=async(uid)=>{await setInputState(uid,{kind:'stars'});return setVal(starsWaitKey(uid),1);};
export async function getStarsWaiting(uid){try{return await kv.get(starsWaitKey(uid));}catch{return null;}}
export const clearStarsWaiting=(uid)=>delVal(starsWaitKey(uid));
const gramWaitKey=(uid)=>`gram-wait:${uid}`;
export const setGramWaiting=async(uid)=>{await setInputState(uid,{kind:'gram'});return setVal(gramWaitKey(uid),1);};
export async function getGramWaiting(uid){try{return await kv.get(gramWaitKey(uid));}catch{return null;}}
export const clearGramWaiting=(uid)=>delVal(gramWaitKey(uid));

// ---- Product interest (abandoned view/cart/favorite -> discount nudge) ----
// interest:<uid> = { [productId]: { firstAt, lastAt, sources:[], notifiedAt } }
// A fresh interaction after a nudge starts a new cycle (notifiedAt reset),
// so the user can be nudged again only after another full day of silence.
const interestKey = (uid) => `interest:${uid}`;
export async function getInterests(uid) {
  try { const v = await kv.get(interestKey(uid)); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  catch { return {}; }
}
export async function recordInterest(uid, productId, source = 'view', now = Date.now()) {
  if (!uid || !productId) return null;
  const all = await getInterests(uid);
  const cur = all[productId];
  const freshCycle = !cur || (cur.notifiedAt && now > cur.notifiedAt);
  all[productId] = {
    firstAt: freshCycle ? now : cur.firstAt,
    lastAt: now,
    sources: [...new Set([...(freshCycle ? [] : cur.sources ?? []), source])],
    notifiedAt: freshCycle ? null : cur.notifiedAt ?? null,
  };
  // Keep the map bounded: newest 30 products.
  const kept = Object.fromEntries(Object.entries(all).sort((a, b) => b[1].lastAt - a[1].lastAt).slice(0, 30));
  await setVal(interestKey(uid), kept);
  return kept[productId];
}
export async function markInterestNotified(uid, productId, now = Date.now()) {
  const all = await getInterests(uid);
  if (!all[productId]) return false;
  all[productId] = { ...all[productId], notifiedAt: now };
  return setVal(interestKey(uid), all);
}
