import { kv } from 'sdk';
import { ADMIN_CHAT_ID } from './config.js';
import { listKnownUsers, getCart, getFavorites, getRecentViewed, getInterests, recordInterest, markInterestNotified, maintenanceOn } from './extras.js';
import { isBlacklisted } from './features.js';
import { listOrders } from './orders.js';
import { shopProduct, createPersonalDiscountCode } from './shop.js';
import { enqueueNotification, processNotificationQueue } from './reliability.js';
import { randomId } from './wallet.js';

// Marketing nudges (Martin, 2026-12-24):
// 1) Abandoned interest: viewed / carted / favorited a product, did not
//    buy it, and a full day passed -> one message with a personal,
//    owner-bound 5% code bound to THAT product only (Martin, 2026-12-29:
//    10% sold fixed-price Gram below cost, 250,000 -> 225,000; 5% is ok,
//    including Gram). Once per interest cycle.
// 2) Promo broadcast every 3 days to all known users with a personal 5%
//    code, so "discount on our products" is always literally true.
// Anti-spam: at most one marketing message per user per 2 days across
// both flows; admin and blacklisted users are skipped; nothing sends
// during maintenance. Runs from the daily scheduled task
// (tgcloud/tasks/marketing.js, 10:00 Tehran).
export const ABANDONED_DELAY_MS = 24 * 60 * 60 * 1000;
export const ABANDONED_DISCOUNT_PERCENT = 5;
export const BROADCAST_INTERVAL_MS = 3 * 24 * 60 * 60 * 1000;
export const BROADCAST_DISCOUNT_PERCENT = 5;
export const MARKETING_MIN_GAP_MS = 2 * 24 * 60 * 60 * 1000;
const DAY = 86400000;

const get = async (k, fb = null) => { try { const v = await kv.get(k); return v ?? fb; } catch { return fb; } };
const set = async (k, v) => { try { await kv.set(k, v); return true; } catch { return false; } };
const codeSuffix = () => randomId('X').replace(/[^A-Z0-9]/gi, '').slice(-8).toUpperCase();
const catalogBtn = { inline_keyboard: [[{ text: '🛍 مشاهده کاتالوگ', callback_data: 'shop', style: 'success' }]] };

async function lastPromoAt(uid) { return Number(await get(`marketing:last:${uid}`, 0)) || 0; }
// Marketing opt-out (/stop): transactional messages are unaffected.
export const isMarketingOptedOut = async (uid) => !!(await get(`marketing:optout:${uid}`, null));
export const setMarketingOptOut = async (uid, out) => {
  // KV cannot store null: /start re-opt-in must DELETE the key, or the
  // user stays opted out forever (audit P0).
  try { if (out) await kv.set(`marketing:optout:${uid}`, 1); else await kv.delete(`marketing:optout:${uid}`); return true; }
  catch { return false; }
};
const stableSuffix = (seed) => { let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h.toString(36).toUpperCase().padStart(7, '0').slice(-7); };
async function markPromo(uid, now) { await set(`marketing:last:${uid}`, now); }

// Seed interest timestamps for cart/favorites/recent items that predate
// interest tracking, so existing users get nudged after a day, not now.
async function seedInterests(uid, now) {
  const [cart, favs, recent] = await Promise.all([getCart(uid), getFavorites(uid), getRecentViewed(uid)]);
  const known = await getInterests(uid);
  for (const id of cart) if (!known[id]) await recordInterest(uid, id, 'cart', now);
  for (const id of favs) if (!known[id]) await recordInterest(uid, id, 'favorite', now);
  for (const id of recent) if (!known[id]) await recordInterest(uid, id, 'view', now);
}

export async function runAbandonedNudges(now = Date.now()) {
  const users = await listKnownUsers();
  let sent = 0, seeded = 0;
  for (const u of users) {
    const uid = u.id;
    if (!uid || uid === ADMIN_CHAT_ID) continue;
    if (await isBlacklisted(uid) || await isMarketingOptedOut(uid)) continue;
    const before = Object.keys(await getInterests(uid)).length;
    await seedInterests(uid, now);
    if (Object.keys(await getInterests(uid)).length > before) seeded++;
    if (now - await lastPromoAt(uid) < MARKETING_MIN_GAP_MS) continue;
    const interests = await getInterests(uid);
    const due = Object.entries(interests)
      .filter(([, v]) => !v.notifiedAt && now - (v.lastAt ?? 0) >= ABANDONED_DELAY_MS)
      .sort((a, b) => b[1].lastAt - a[1].lastAt);
    if (!due.length) continue;
    const orders = await listOrders(uid).catch(() => []);
    const bought = new Set(orders.filter((o) => o.status === 'paid').map((o) => o.productId));
    const pick = due.find(([id]) => shopProduct(id) && !bought.has(id));
    if (!pick) continue;
    const [productId] = pick;
    const product = shopProduct(productId);
    const code = `WINBACK-${codeSuffix()}`;
    const entry = await createPersonalDiscountCode({
      code, percent: ABANDONED_DISCOUNT_PERCENT, ownerId: uid,
      expiresAt: now + 3 * DAY, source: { type: 'abandoned', productId },
    });
    if (!entry) continue;
    const text = [
      '👋 سلام! دیدیم این محصول رو بررسی کردی ولی هنوز سفارشش ندادی:',
      '',
      `🧩 ${product.nameFa}`,
      '',
      `🎁 برای اینکه راحت‌تر تصمیم بگیری، یه کد تخفیف شخصی ${ABANDONED_DISCOUNT_PERCENT}٪ برات گذاشتیم:`,
      `🏷️ ${code}`,
      '',
      'موقع خرید همین محصول توی پیش‌فاکتور «ثبت کد تخفیف» رو بزن و کد رو وارد کن. کد فقط برای خودت و فقط برای همین محصوله، یک‌بارمصرفه و 3 روز اعتبار داره.',
      '', 'برای لغو پیام‌های تبلیغاتی /stop رو بفرست.',
    ].join('\n');
    const markup = { inline_keyboard: [
      [{ text: `🧩 ${product.nameFa}`, callback_data: `shop:product:${productId}`, style: 'success' }],
      [{ text: '🛍 مشاهده کاتالوگ', callback_data: 'shop', style: 'primary' }],
    ] };
    const q = await enqueueNotification(uid, text, `abandoned:${uid}:${productId}:${pick[1].lastAt}`, markup);
    if (!q.ok) continue;
    await markInterestNotified(uid, productId, now);
    await markPromo(uid, now);
    sent++;
  }
  return { sent, seeded, users: users.length };
}

export async function runPromoBroadcast(now = Date.now()) {
  let state = await get('marketing:broadcast', null);
  if (!state?.lastAt && !state?.pending?.length) {
    // First run after deploy only starts the clock: first promo goes out
    // one interval later, not as a surprise blast on deploy day.
    await set('marketing:broadcast', { lastAt: now });
    return { sent: 0, started: true, pending: 0 };
  }
  // A campaign with pending recipients always continues (queue-full or
  // enqueue failures must not lose people); the 3-day clock (lastAt) only
  // advances when every recipient has been enqueued.
  if (!state.pending?.length) {
    if (now - state.lastAt < BROADCAST_INTERVAL_MS) return { sent: 0, pending: 0, dueInMs: BROADCAST_INTERVAL_MS - (now - state.lastAt) };
    const users = await listKnownUsers();
    const pending = [];
    for (const u of users) {
      if (!u.id || u.id === ADMIN_CHAT_ID) continue;
      if (await isBlacklisted(u.id) || await isMarketingOptedOut(u.id)) continue;
      if (now - await lastPromoAt(u.id) < MARKETING_MIN_GAP_MS) continue;
      pending.push(u.id);
    }
    state = { lastAt: state.lastAt, campaignId: `c${Math.floor(now / DAY)}-${stableSuffix(now)}`, pending, sent: 0 };
    if (!await set('marketing:broadcast', state)) return { sent: 0, pending: pending.length, error: true };
  }
  let sent = 0;
  const remaining = [];
  for (const uid of state.pending) {
    if (await isBlacklisted(uid) || await isMarketingOptedOut(uid)) continue; // dropped, not pending
    const code = `PROMO-${stableSuffix(state.campaignId + ':' + uid)}`;
    const entry = await createPersonalDiscountCode({
      code, percent: BROADCAST_DISCOUNT_PERCENT, ownerId: uid,
      expiresAt: now + 3 * DAY, source: { type: 'broadcast', campaignId: state.campaignId },
    });
    if (!entry) { remaining.push(uid); continue; }
    const text = [
      '🎁 روی محصولات پروبات تخفیف گذاشتیم!',
      '',
      `یه کد تخفیف شخصی ${BROADCAST_DISCOUNT_PERCENT}٪ برای تو:`,
      `🏷️ ${code}`,
      '',
      'اشتراک‌های دیجیتال و ابزارهای هوش مصنوعی با فعال‌سازی روی اکانت خودت و بدون نیاز به رمز عبور. موقع خرید توی پیش‌فاکتور «ثبت کد تخفیف» رو بزن و کد رو وارد کن؛ کد فقط برای خودته، یک‌بارمصرفه و 3 روز اعتبار داره.',
      '',
      'برای لغو پیام‌های تبلیغاتی /stop رو بفرست.',
    ].join('\n');
    const q = await enqueueNotification(uid, text, `promo-broadcast:${state.campaignId}:${uid}`, catalogBtn);
    if (!q.ok) { remaining.push(uid); continue; }
    await markPromo(uid, now);
    sent++;
  }
  const done = remaining.length === 0;
  await set('marketing:broadcast', done
    ? { lastAt: now, sent: (state.sent ?? 0) + sent, campaignId: state.campaignId, pending: [] }
    : { ...state, pending: remaining, sent: (state.sent ?? 0) + sent });
  return { sent, pending: remaining.length, campaignId: state.campaignId };
}

export async function runMarketing(api, now = Date.now()) {
  if (await maintenanceOn()) return { skipped: 'maintenance' };
  const abandoned = await runAbandonedNudges(now);
  let broadcast = null, queue = null;
  // Drain the queue in batches and keep feeding a pending campaign into
  // the freed space, so >1000 recipients are not stranded until tomorrow.
  for (let round = 0; round < 12; round++) {
    broadcast = await runPromoBroadcast(now);
    if (!api) break;
    let sent = 0, failed = 0, pending = 0;
    for (let batch = 0; batch < 20; batch++) {
      const r = await processNotificationQueue(api, 50);
      sent += r.sent ?? 0; failed += r.failed ?? 0; pending = r.pending ?? 0;
      if (!r.sent && !r.failed) break;
    }
    queue = { sent, failed, pending };
    if (!broadcast.pending) break;
  }
  return { abandoned, broadcast, queue };
}
