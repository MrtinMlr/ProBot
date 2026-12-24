import { kv } from 'sdk';
import { FEATURE_FLAGS, CASHBACK_PERCENT, REFERRAL_MIN_ORDER_TOMAN, REFERRAL_MIN_ACCOUNT_AGE_MS, REFERRAL_DAILY_REWARD_CAP, GIFT_CARD_MIN_TOMAN, GIFT_CARD_MAX_TOMAN, SPIN_PRIZES, VIP_DISCOUNT_PERCENT } from './config.js';
import { creditWallet, debitWallet, refundWallet, getBalance, getWallet, randomId, tehranDayStart } from './wallet.js';
import { getReferrer, joinDate } from './referral.js';
import { createPersonalDiscountCode, personalDiscountEntry } from './shop.js';
import { withLock } from './reliability.js';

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
  const k = `rl:${action}:${uid}`;
  const now = Date.now();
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
  let list;
  try { list = await kv.get('admin:blacklist'); } catch { return null; }
  if (list == null) list = [];
  if (!Array.isArray(list)) return null;
  list = list.filter((x) => x.userId !== uid);
  if (on) list.unshift({ userId: uid, reason: String(reason).slice(0, 200), at: Date.now() });
  return await set('admin:blacklist', list.slice(0, 2000)) ? list : null;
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
  await set('admin:audit', list.slice(0, 2000));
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
  if (!await set(TICKETS_KEY, list.slice(0, 2000))) return null;
  const mine = await getArr(`tickets:${user.id}`); mine.unshift(ticket.id);
  await set(`tickets:${user.id}`, mine.slice(0, 200));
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
  events.unshift(event);
  await set(`referral-events:${referrerId}`, events.slice(0, 200));
  const codes = await getArr(`referral-codes:${referrerId}`);
  codes.unshift({ code, percent, status: 'active', expiresAt, createdAt: event.at,
    referredUserId: order.userId, orderId: order.id, priceToman: order.priceToman });
  await set(`referral-codes:${referrerId}`, codes.slice(0, 100));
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

// ---- Gift cards (admin-issued wallet credit codes) ----
// Codes are stored by a non-reversible-ish key hash so a kv dump / admin
// list never exposes a redeemable code; only the creation response shows it.
const giftHash = (code) => {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (const c of String(code)) { h1 = Math.imul(h1 ^ c.charCodeAt(0), 0x01000193) >>> 0; h2 = Math.imul(h2 + c.charCodeAt(0), 0x85ebca6b) >>> 0; }
  return `${h1.toString(36)}${h2.toString(36)}`;
};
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
  const index = await getArr('admin:gift-cards');
  index.unshift({ id: giftHash(code), amountToman: amount, status: 'active', createdAt: card.createdAt, expiresAt: card.expiresAt, note: card.note });
  await set('admin:gift-cards', index.slice(0, 500));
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
  const key = `gift:${giftHash(code)}`;
  let card;
  try { card = await kv.get(key); } catch { return { ok: false, code: 'ERROR' }; }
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
  const balance = await creditWallet(uid, card.amountToman, `gift:${giftHash(code)}`, 'gift');
  if (balance == null) { await set(key, card); return { ok: false, code: 'ERROR' }; }
  const index = await getArr('admin:gift-cards');
  const i = index.findIndex((x) => x.id === giftHash(code));
  if (i >= 0) { index[i] = { ...index[i], status: 'redeemed', redeemedBy: uid, redeemedAt: claimed.redeemedAt }; await set('admin:gift-cards', index); }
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
  const pendingIndex = await getArr('admin:gift-cards');
  pendingIndex.unshift({ id: hash, amountToman: amount, status: 'pending_funding', createdAt: card.createdAt, expiresAt: card.expiresAt, note: `user:${uid}` });
  await set('admin:gift-cards', pendingIndex.slice(0, 500));
  const after = await debitWallet(uid, amount, `gift-create:${hash}`);
  if (after == null) { await set(`gift:${hash}`, { ...card, status: 'cancelled' });
    return { ok: false, code: 'INSUFFICIENT', balance: await getBalance(uid) }; }
  const active = { ...card, status: 'active' };
  if (!await set(`gift:${hash}`, active)) {
    await refundWallet(uid, amount, `gift-create-refund:${hash}`);
    return { ok: false, code: 'ERROR', balance: await getBalance(uid) };
  }
  const mine = await getArr(`gift-created:${uid}`);
  mine.unshift({ id: hash, amountToman: amount, status: 'active', createdAt: card.createdAt, expiresAt: card.expiresAt });
  await set(`gift-created:${uid}`, mine.slice(0, 100));
  const index = await getArr('admin:gift-cards');
  index.unshift({ id: hash, amountToman: amount, status: 'active', createdAt: card.createdAt, expiresAt: card.expiresAt, note: `user:${uid}` });
  await set('admin:gift-cards', index.slice(0, 500));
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
    const w = card.createdBy ? await getWallet(card.createdBy) : { error: true, ledger: [] };
    const debited = !w.error && (w.ledger ?? []).some((x) => x.type === 'purchase' && x.ref === `gift-create:${row.id}`);
    const refunded = !w.error && (w.ledger ?? []).some((x) => x.ref === `gift-create-refund:${row.id}`);
    const next = debited && !refunded ? 'active' : 'cancelled';
    if (await set(`gift:${row.id}`, { ...card, status: next, recoveredAt: now })) {
      row.status = next;
      if (next === 'active') activated++; else cancelled++;
    }
  }
  if (checked) await set('admin:gift-cards', index);
  return { checked, activated, cancelled };
}
export const setGiftCreateWaiting = (uid) => set(`gift-create-wait:${uid}`, 1);
export const getGiftCreateWaiting = (uid) => get(`gift-create-wait:${uid}`);
export const clearGiftCreateWaiting = (uid) => set(`gift-create-wait:${uid}`, null);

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
    discountPercent: active ? VIP_DISCOUNT_PERCENT : 0 };
}
export async function vipDiscountPercent(uid, spentToman = 0) {
  return (await vipStatus(uid, spentToman)).discountPercent;
}

// ---- System status (honest, derived from real signals) ----
export function systemStatus({ maintenance = false, usdToman = null, flags = {}, now = Date.now() } = {}) {
  const services = [
    { id: 'shop', fa: 'فروشگاه و سفارش', en: 'Shop & orders', ok: !maintenance && flags.shop !== false },
    { id: 'rates', fa: 'نرخ دلار', en: 'USD rate', ok: Number(usdToman) > 0 },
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
    `${fa ? 'شماره سفارش' : 'Order ID'}: ${order.id}`,
    `${fa ? 'محصول' : 'Product'}: ${fa ? order.nameFa : order.nameEn}`,
    `${fa ? 'قیمت رسمی' : 'Official price'}: $${snap.listPriceUsd ?? '—'}`,
    `${fa ? 'کارمزد خدمت' : 'Service margin'}: ${Math.round((order.serviceMargin ?? 0.2) * 100)}%`,
    ...(order.discount ? [`${fa ? 'تخفیف' : 'Discount'}: ${order.discount}%`] : []),
    `${fa ? 'مبلغ نهایی' : 'Final amount'}: $${order.priceUsd}${order.priceToman ? ` · ${Number(order.priceToman).toLocaleString('en-US')} ${fa ? 'تومان' : 'Toman'}` : ''}`,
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
  { key: 'id', label: 'order_id' }, { key: 'userId', label: 'user_id' }, { key: 'username' },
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
export const setGiftWaiting = (uid) => set(`gift-wait:${uid}`, 1);
export const getGiftWaiting = (uid) => get(`gift-wait:${uid}`);
export const clearGiftWaiting = (uid) => set(`gift-wait:${uid}`, null);
