import { kv } from 'sdk';
import { FEATURE_FLAGS, CASHBACK_PERCENT, REFERRAL_REWARD_PERCENT, REFERRAL_REWARD_CAP_TOMAN } from './config.js';
import { creditWallet, randomId } from './wallet.js';
import { getReferrer } from './referral.js';

// Round-5 audit features. Everything here is kv-backed and fail-soft for
// display paths; money credits go through creditWallet (idempotent by ref).
const get = async (k, fb = null) => { try { const v = await kv.get(k); return v ?? fb; } catch { return fb; } };
const set = async (k, v) => { try { await kv.set(k, v); return true; } catch { return false; } };
const getArr = async (k) => { const v = await get(k, []); return Array.isArray(v) ? v : []; };

export function paginate(list, page = 0, size = 5) {
  const totalPages = Math.max(1, Math.ceil(list.length / size));
  const p = Math.min(Math.max(0, Number(page) || 0), totalPages - 1);
  return { items: list.slice(p * size, p * size + size), page: p, totalPages, total: list.length, hasPrev: p > 0, hasNext: p < totalPages - 1 };
}

// ---- Feature flags (config defaults + admin kv override) ----
export async function featureFlags() {
  const override = await get('admin:flags', {});
  return { ...FEATURE_FLAGS, ...(override && typeof override === 'object' ? override : {}) };
}
export const featureOn = async (name) => (await featureFlags())[name] !== false;
export async function setFeatureFlag(name, on) {
  if (!(name in FEATURE_FLAGS)) return null;
  const override = await get('admin:flags', {});
  const next = { ...(override ?? {}), [name]: on === true };
  return await set('admin:flags', next) ? { ...FEATURE_FLAGS, ...next } : null;
}

// ---- Rate limiting (fixed window per user+action) ----
export async function rateLimit(uid, action, limit = 20, windowMs = 60000) {
  if (!uid) return { ok: true };
  const k = `rl:${action}:${uid}`;
  const now = Date.now();
  const cur = await get(k, null);
  if (!cur || now - cur.start >= windowMs) { await set(k, { start: now, count: 1 }); return { ok: true, remaining: limit - 1 }; }
  if (cur.count >= limit) return { ok: false, retryAfterMs: windowMs - (now - cur.start) };
  await set(k, { start: cur.start, count: cur.count + 1 });
  return { ok: true, remaining: limit - cur.count - 1 };
}

// ---- Blacklist / admin notes / audit log ----
export const isBlacklisted = async (uid) => (await getArr('admin:blacklist')).some((x) => x.userId === uid);
export async function setBlacklisted(uid, on, reason = '') {
  let list = await getArr('admin:blacklist');
  list = list.filter((x) => x.userId !== uid);
  if (on) list.unshift({ userId: uid, reason: String(reason).slice(0, 200), at: Date.now() });
  return await set('admin:blacklist', list.slice(0, 1000)) ? list : null;
}
export const listBlacklist = () => getArr('admin:blacklist');
export async function addAdminNote(uid, text, by = null) {
  const k = `admin:notes:${uid}`;
  const list = await getArr(k);
  list.unshift({ text: String(text).slice(0, 500), by, at: Date.now() });
  return await set(k, list.slice(0, 50)) ? list : null;
}
export const listAdminNotes = (uid) => getArr(`admin:notes:${uid}`);
export async function auditLog(action, actor, detail = {}) {
  const list = await getArr('admin:audit');
  list.unshift({ id: randomId('AU'), action, actor, detail, at: Date.now() });
  await set('admin:audit', list.slice(0, 500));
}
export const listAuditLog = (limit = 50) => getArr('admin:audit').then((l) => l.slice(0, limit));

// ---- Onboarding ----
export const onboardingSeen = async (uid) => (await get(`onboarded:${uid}`)) === 1;
export const markOnboarded = (uid) => set(`onboarded:${uid}`, 1);

// ---- Support tickets ----
const TICKETS_KEY = 'support:tickets';
export async function createTicket(user, text, orderId = null) {
  const body = String(text ?? '').trim().slice(0, 1500);
  if (!body) return null;
  const ticket = { id: randomId('TK'), userId: user.id, username: user.username ?? null, orderId, text: body, status: 'open', replies: [], createdAt: Date.now() };
  const list = await getArr(TICKETS_KEY);
  list.unshift(ticket);
  if (!await set(TICKETS_KEY, list.slice(0, 500))) return null;
  const mine = await getArr(`tickets:${user.id}`); mine.unshift(ticket.id);
  await set(`tickets:${user.id}`, mine.slice(0, 50));
  return ticket;
}
export const listTickets = (limit = 50) => getArr(TICKETS_KEY).then((l) => l.slice(0, limit));
export async function listUserTickets(uid) {
  const ids = await getArr(`tickets:${uid}`);
  const all = await getArr(TICKETS_KEY);
  return ids.map((id) => all.find((t) => t.id === id)).filter(Boolean);
}
export async function updateTicket(id, patch) {
  const list = await getArr(TICKETS_KEY);
  const i = list.findIndex((t) => t.id === id);
  if (i < 0) return null;
  const { id: _id, userId: _u, ...safe } = patch;
  list[i] = { ...list[i], ...safe };
  return await set(TICKETS_KEY, list) ? list[i] : null;
}
export const ticketWaitingKey = (uid) => `ticket-wait:${uid}`;
export const setTicketWaiting = (uid, orderId = null) => set(ticketWaitingKey(uid), orderId ?? 1);
export const getTicketWaiting = (uid) => get(ticketWaitingKey(uid));
export const clearTicketWaiting = (uid) => set(ticketWaitingKey(uid), null);

// ---- Product reviews (verified buyers only; caller checks paid order) ----
export async function addReview(uid, productId, stars, text = '') {
  const s = Number(stars);
  if (!Number.isInteger(s) || s < 1 || s > 5) return null;
  const k = `reviews:${productId}`;
  const list = (await getArr(k)).filter((r) => r.userId !== uid);
  list.unshift({ userId: uid, stars: s, text: String(text).slice(0, 300), at: Date.now() });
  return await set(k, list.slice(0, 200)) ? reviewSummary(list) : null;
}
export function reviewSummary(list = []) {
  if (!list.length) return { count: 0, average: null };
  return { count: list.length, average: Math.round((list.reduce((a, r) => a + r.stars, 0) / list.length) * 10) / 10 };
}
export const productReviews = async (productId) => { const list = await getArr(`reviews:${productId}`); return { ...reviewSummary(list), reviews: list.slice(0, 10) }; };

// ---- Renewal / expiry data derived from real activated orders ----
export function orderExpiry(order, durationMonths = null) {
  const months = durationMonths ?? order?.durationMonths
    ?? (/12 months|1 year/i.test(order?.nameEn ?? '') ? 12 : /6 months/i.test(order?.nameEn ?? '') ? 6 : /3 months/i.test(order?.nameEn ?? '') ? 3 : 1);
  const start = order?.activatedAt ?? order?.paidAt ?? null;
  if (!start || order?.status !== 'paid') return null;
  const d = new Date(start); d.setMonth(d.getMonth() + months);
  return { expiresAt: d.getTime(), durationMonths: months, daysLeft: Math.ceil((d.getTime() - Date.now()) / 86400000) };
}
export function renewalReminders(orders = [], withinDays = 7) {
  return orders.map((o) => ({ order: o, ...orderExpiry(o) }))
    .filter((x) => x.expiresAt && x.daysLeft <= withinDays)
    .sort((a, b) => a.expiresAt - b.expiresAt);
}

// ---- Cashback + referral reward, credited once per order on activation ----
export async function grantOrderRewards(order) {
  const out = { cashback: 0, referralReward: 0, referrerId: null };
  if (!order?.priceToman || order.status !== 'paid') return out;
  const flags = await featureFlags();
  if (flags.cashback && CASHBACK_PERCENT > 0) {
    const amount = Math.floor(order.priceToman * CASHBACK_PERCENT / 100);
    if (amount > 0 && await creditWallet(order.userId, amount, `cashback:${order.id}`, 'cashback') != null) out.cashback = amount;
  }
  if (flags.referralRewards && REFERRAL_REWARD_PERCENT > 0) {
    const referrerId = await getReferrer(order.userId).catch(() => null);
    if (referrerId && referrerId !== order.userId) {
      const amount = Math.min(REFERRAL_REWARD_CAP_TOMAN, Math.floor(order.priceToman * REFERRAL_REWARD_PERCENT / 100));
      // One reward per referred user (first activated order wins by ref).
      if (amount > 0 && await creditWallet(referrerId, amount, `referral:${order.userId}`, 'referral') != null) {
        out.referralReward = amount; out.referrerId = referrerId;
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
    const start = new Date(); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - i);
    const end = start.getTime() + 86400000;
    const day = orders.filter((o) => o.status === 'paid' && o.paidAt >= start.getTime() && o.paidAt < end);
    out.push({ date: start.toISOString().slice(0, 10), orders: day.length, revenueToman: day.reduce((s, o) => s + (o.priceToman || 0), 0) });
  }
  return out;
}
