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
//    owner-bound 10% code (chosen over 5%: first-customer phase, the 20%
//    service margin still leaves profit). Once per interest cycle.
// 2) Promo broadcast every 3 days to all known users with a personal 5%
//    code, so "discount on our products" is always literally true.
// Anti-spam: at most one marketing message per user per 2 days across
// both flows; admin and blacklisted users are skipped; nothing sends
// during maintenance. Runs from the daily scheduled task
// (tgcloud/tasks/marketing.js, 10:00 Tehran).
export const ABANDONED_DELAY_MS = 24 * 60 * 60 * 1000;
export const ABANDONED_DISCOUNT_PERCENT = 10;
export const BROADCAST_INTERVAL_MS = 3 * 24 * 60 * 60 * 1000;
export const BROADCAST_DISCOUNT_PERCENT = 5;
export const MARKETING_MIN_GAP_MS = 2 * 24 * 60 * 60 * 1000;
const DAY = 86400000;

const get = async (k, fb = null) => { try { const v = await kv.get(k); return v ?? fb; } catch { return fb; } };
const set = async (k, v) => { try { await kv.set(k, v); return true; } catch { return false; } };
const codeSuffix = () => randomId('X').replace(/[^A-Z0-9]/gi, '').slice(-8).toUpperCase();
const catalogBtn = { inline_keyboard: [[{ text: '🛍 مشاهده کاتالوگ', callback_data: 'shop', style: 'success' }]] };

async function lastPromoAt(uid) { return Number(await get(`marketing:last:${uid}`, 0)) || 0; }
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
    if (await isBlacklisted(uid)) continue;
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
      'موقع خرید توی پیش‌فاکتور «ثبت کد تخفیف» رو بزن و کد رو وارد کن. کد فقط برای خودته، یک‌بارمصرفه و ۳ روز اعتبار داره.',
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
  const state = await get('marketing:broadcast', null);
  if (!state?.lastAt) {
    // First run after deploy only starts the clock: first promo goes out
    // one interval later, not as a surprise blast on deploy day.
    await set('marketing:broadcast', { lastAt: now });
    return { sent: 0, started: true };
  }
  if (now - state.lastAt < BROADCAST_INTERVAL_MS) return { sent: 0, dueInMs: BROADCAST_INTERVAL_MS - (now - state.lastAt) };
  const users = await listKnownUsers();
  let sent = 0;
  for (const u of users) {
    const uid = u.id;
    if (!uid || uid === ADMIN_CHAT_ID) continue;
    if (await isBlacklisted(uid)) continue;
    if (now - await lastPromoAt(uid) < MARKETING_MIN_GAP_MS) continue;
    const code = `PROMO-${codeSuffix()}`;
    const entry = await createPersonalDiscountCode({
      code, percent: BROADCAST_DISCOUNT_PERCENT, ownerId: uid,
      expiresAt: now + 3 * DAY, source: { type: 'broadcast' },
    });
    if (!entry) continue;
    const text = [
      '🎁 روی محصولات پروبات تخفیف گذاشتیم!',
      '',
      `یه کد تخفیف شخصی ${BROADCAST_DISCOUNT_PERCENT}٪ برای تو:`,
      `🏷️ ${code}`,
      '',
      'اشتراک‌های دیجیتال و ابزارهای هوش مصنوعی با فعال‌سازی روی اکانت خودت و بدون نیاز به رمز عبور. موقع خرید توی پیش‌فاکتور «ثبت کد تخفیف» رو بزن و کد رو وارد کن؛ کد فقط برای خودته، یک‌بارمصرفه و ۳ روز اعتبار داره.',
    ].join('\n');
    const q = await enqueueNotification(uid, text, `promo-broadcast:${uid}:${Math.floor(now / DAY)}`, catalogBtn);
    if (!q.ok) continue;
    await markPromo(uid, now);
    sent++;
  }
  await set('marketing:broadcast', { lastAt: now, sent });
  return { sent, users: users.length };
}

export async function runMarketing(api, now = Date.now()) {
  if (await maintenanceOn()) return { skipped: 'maintenance' };
  const abandoned = await runAbandonedNudges(now);
  const broadcast = await runPromoBroadcast(now);
  const queue = api ? await processNotificationQueue(api, 50) : null;
  return { abandoned, broadcast, queue };
}
