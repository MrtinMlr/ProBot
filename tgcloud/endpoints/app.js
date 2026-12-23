import { api, EndpointError } from 'sdk';
import { ADMIN_CHAT_ID, SUPPORT_USERNAME } from '../lib/config.js';
import { SHOP_CATEGORIES, AI_HUB_SUBCATEGORIES, SHOP_PRODUCTS, shopProduct, shopProducts, searchProducts, popularProducts, finalPriceUsd, roundToman, isProductAvailable } from '../lib/shop.js';
import { getUsdToman, rateCategoryView, RATE_CATEGORIES } from '../lib/rates.js';
import { listOrders, listOrdersResult, createOrder, getOrder, updateOrder, listAllOrders, orderFulfillmentStatus, soldCounts, setPromoApplied, getPromoApplied } from '../lib/orders.js';
import { checkoutWallet, activateOrder, refundOrder, effectiveDiscount } from '../lib/checkout.js';
import { getWallet, createTopup, debitWallet, refundWallet, setWalletLocked, TOPUP_PRESETS, TOPUP_MIN, TOPUP_MAX } from '../lib/wallet.js';
import { getCart, getCartResult, addToCart, removeFromCart, clearCart, listKnownUsers, registerKnownUser, firstSeen, maintenanceOn, setMaintenance, loyaltyFor, getFavorites, getFavoritesResult, toggleFavorite } from '../lib/extras.js';
import { validateDiscount, checkDiscountLimits, redeemDiscount } from '../lib/shop.js';
import { starsForUsd } from '../lib/menu.js';
import { referralCount, referralStats } from '../lib/referral.js';

// Single Mini App RPC endpoint. Identity comes only from verified initData;
// admin actions are re-checked server-side against ADMIN_CHAT_ID.
const pub = (p, rate, sold = {}, favorites = []) => ({
  id: p.id, category: p.category, subcategory: p.subcategory ?? null,
  nameFa: p.nameFa, nameEn: p.nameEn, descriptionFa: p.descriptionFa,
  priceUsd: finalPriceUsd(p), listUsd: p.priceUsd,
  priceToman: rate ? roundToman(finalPriceUsd(p) * rate) : null,
  stars: starsForUsd(finalPriceUsd(p)), sold: sold[p.id] ?? 0, available: isProductAvailable(p), favorite: favorites.includes(p.id), duration: /1 year/i.test(p.nameEn) ? 'year' : 'month',
});
const orderPub = (o) => o && ({
  id: o.id, userId: o.userId, username: o.username ?? null, productId: o.productId ?? null,
  nameFa: o.nameFa, nameEn: o.nameEn, priceUsd: o.priceUsd, priceToman: o.priceToman,
  status: o.status, activationStatus: o.activationStatus ?? 'not_started', refundStatus: o.refundStatus ?? null, fulfillmentStatus: orderFulfillmentStatus(o), discount: o.discount ?? 0,
  paymentMethod: o.paymentMethod ?? null, createdAt: o.createdAt, paidAt: o.paidAt ?? null,
});

async function profile(user) {
  const [wallet, ordersResult, joined, refs, refStats, favorites] = await Promise.all([
    getWallet(user.id), listOrdersResult(user.id), firstSeen(user),
    referralCount(user.id).catch(() => 0), referralStats(user.id).catch(() => null), getFavoritesResult(user.id),
  ]);
  const orders = ordersResult.orders;
  const paid = orders.filter((o) => o.status === 'paid');
  const spent = paid.reduce((s, o) => s + (o.priceToman || 0), 0);
  return {
    user: { id: user.id, username: user.username ?? null, firstName: user.first_name ?? null },
    isAdmin: user.id === ADMIN_CHAT_ID,
    balance: wallet.error ? null : wallet.balance, walletError: wallet.error === true, ordersError: ordersResult.error, favorites: favorites.items, favoritesError: favorites.error, walletLocked: wallet.locked === true, ledger: (wallet.ledger ?? []).slice(0, 50),
    // My Services: digital subscriptions derived from real orders only.
    services: orders.filter((o) => ['paid','refunded'].includes(o.status)).map((o) => ({
      ...orderPub(o),
      serviceStatus: o.status === 'refunded' ? 'refunded' : o.activationStatus === 'activated' ? 'active' : o.activationStatus === 'failed' ? 'failed' : 'pending_activation',
    })),
    topups: (wallet.topups ?? []).slice(0, 20),
    orders: orders.map(orderPub), paidCount: paid.length, spentToman: spent,
    joinedAt: joined, referrals: refs, referralStats: refStats,
    loyalty: loyaltyFor(spent), support: SUPPORT_USERNAME,
  };
}

async function cartState(user, rate) {
  const { items: ids, error: cartError } = await getCartResult(user.id);
  const items = ids.map((id, index) => {
    const p = shopProduct(id);
    return p ? { index, ...pub(p, rate) } : null;
  }).filter(Boolean);
  return {
    error: cartError, items,
    totalUsd: Math.round(items.reduce((s, i) => s + i.priceUsd, 0) * 100) / 100,
    totalToman: items.some((i) => i.priceToman == null) ? null : items.reduce((s, i) => s + i.priceToman, 0),
    balance: await (async () => { const w = await getWallet(user.id); return w.error ? null : w.balance; })(),
  };
}

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user?.id) throw new EndpointError('احراز هویت انجام نشد. مینی‌اپ رو از داخل بات باز کن.', { code: 'UNAUTHORIZED' });
  const action = String(input?.action ?? '');
  const isAdmin = user.id === ADMIN_CHAT_ID;
  registerKnownUser(user);

  if (action.startsWith('admin:') && !isAdmin)
    throw new EndpointError('این بخش فقط برای ادمینه.', { code: 'FORBIDDEN' });
  if (!isAdmin && await maintenanceOn() && !['bootstrap', 'rates'].includes(action))
    throw new EndpointError('پروبات موقتاً در حال تعمیر و به‌روزرسانیه. کمی بعد برگرد.', { code: 'MAINTENANCE' });

  const rate = await getUsdToman().catch(() => null);

  switch (action) {
    case 'bootstrap': {
      const [prof, cart, sold] = await Promise.all([profile(user), cartState(user, rate), soldCounts()]);
      return {
        ok: true, maintenance: await maintenanceOn(), usdToman: rate,
        categories: SHOP_CATEGORIES, subcategories: AI_HUB_SUBCATEGORIES,
        popular: popularProducts().map((p) => pub(p, rate, sold, prof.favorites)),
        profile: prof, cart, topupPresets: TOPUP_PRESETS,
      };
    }
    case 'catalog': {
      const q = String(input.query ?? '').trim().slice(0, 80);
      let list;
      if (q) list = searchProducts(q, 60);
      else if (input.category === 'popular') list = popularProducts();
      else if (input.category === 'aihub') list = SHOP_PRODUCTS.filter((p) => p.subcategory);
      else if (input.subcategory) list = shopProducts(null, String(input.subcategory));
      else if (input.category === 'favorites') { const favs = await getFavorites(user.id); list = favs.map((id) => shopProduct(id)).filter(Boolean); }
      else if (input.category) list = shopProducts(String(input.category));
      else list = popularProducts();
      if (input.duration === 'month' || input.duration === 'year')
        list = list.filter((p) => (/1 year/i.test(p.nameEn) ? 'year' : 'month') === input.duration);
      const maxUsd = Number(input.maxUsd);
      if (Number.isFinite(maxUsd) && maxUsd > 0) list = list.filter((p) => finalPriceUsd(p) <= maxUsd);
      if (input.sort === 'priceAsc') list = [...list].sort((a, b) => finalPriceUsd(a) - finalPriceUsd(b));
      if (input.sort === 'priceDesc') list = [...list].sort((a, b) => finalPriceUsd(b) - finalPriceUsd(a));
      const [sold, favorites] = await Promise.all([soldCounts(), getFavorites(user.id)]);
      return { ok: true, usdToman: rate, products: list.map((p) => pub(p, rate, sold, favorites)) };
    }
    case 'rates': {
      const cat = RATE_CATEGORIES.includes(input.category) ? input.category : 'currency';
      const view = await rateCategoryView(cat, 'fa', !!input.force);
      return { ok: true, category: cat, text: view.text };
    }
    case 'favorite:toggle': {
      const pid = String(input.productId ?? '');
      if (!shopProduct(pid)) throw new EndpointError('محصول پیدا نشد.');
      const r = await toggleFavorite(user.id, pid);
      if (!r.ok) throw new EndpointError('ذخیره علاقه‌مندی انجام نشد. دوباره تلاش کن.');
      return { ok: true, favorites: r.favorites, favorite: r.favorite };
    }
    case 'cart:add': {
      if (!isProductAvailable(shopProduct(String(input.productId ?? '')))) throw new EndpointError('این محصول فعلاً ناموجوده.');
      const r = await addToCart(user.id, String(input.productId));
      if (r.error) throw new EndpointError('سبد خرید موقتاً قابل ذخیره نیست. دوباره تلاش کن.', { code: 'CART_ERROR' });
      return { ok: true, full: !!r.full, cart: await cartState(user, rate) };
    }
    case 'cart:remove': {
      const r = await removeFromCart(user.id, Number(input.index));
      if (r.error) throw new EndpointError('حذف از سبد انجام نشد. دوباره تلاش کن.', { code: 'CART_ERROR' });
      return { ok: true, cart: await cartState(user, rate) };
    }
    case 'cart:clear':
      if (!await clearCart(user.id)) throw new EndpointError('خالی کردن سبد انجام نشد. دوباره تلاش کن.', { code: 'CART_ERROR' });
      return { ok: true, cart: await cartState(user, rate) };
    case 'cart:checkout': {
      if (!rate) throw new EndpointError('نرخ دلار الان در دسترس نیست؛ کمی بعد تلاش کن.');
      const { items: ids, error: cartErr } = await getCartResult(user.id);
      if (cartErr) throw new EndpointError('سبد خرید موقتاً قابل خواندن نیست؛ چیزی کم نشد.', { code: 'CART_ERROR' });
      if (!ids.length) throw new EndpointError('سبد خرید خالیه.');
      const r = await checkoutWallet(user, ids, rate);
      if (!r.ok) {
        const msg = { INSUFFICIENT: 'موجودی کیف پول برای همه سبد کافی نیست؛ چیزی کم نشد.',
          UNAVAILABLE: 'یکی از محصولات سبد ناموجوده؛ سبد دست نخورده موند.',
          WALLET_LOCKED: 'کیف پولت قفله؛ با پشتیبانی در تماس باش.',
          DAILY_LIMIT: 'سقف خرج روزانه کیف پول پر شده.' }[r.code] ?? 'خرید انجام نشد و چیزی کم نشد. دوباره تلاش کن.';
        throw new EndpointError(msg, { code: r.code });
      }
      await clearCart(user.id);
      return { ok: true, orders: r.orders.map(orderPub), profile: await profile(user), cart: await cartState(user, rate) };
    }
    case 'promo:apply': {
      const p = shopProduct(String(input.productId ?? ''));
      if (!isProductAvailable(p)) throw new EndpointError('این محصول فعلاً ناموجوده.');
      const code = String(input.code ?? '').trim().slice(0, 40);
      if (!code) throw new EndpointError('کد تخفیف رو وارد کن.');
      const check = validateDiscount(code, { priceUsd: finalPriceUsd(p) });
      const limits = check.ok ? await checkDiscountLimits(code, user.id) : check;
      if (!check.ok || !limits.ok) {
        const reason = !check.ok ? check.reason : limits.reason;
        throw new EndpointError({ expired: 'این کد تخفیف منقضی شده.', exhausted: 'ظرفیت استفاده از این کد تموم شده.',
          perUser: 'قبلاً از این کد استفاده کردی.', min: `این کد برای خریدهای بالای $${check.minUsd} است.` }[reason]
          ?? 'این کد تخفیف معتبر نیست.', { code: 'PROMO_INVALID' });
      }
      if (!await redeemDiscount(code, user.id) || !await setPromoApplied(user.id, p.id, check.percent))
        throw new EndpointError('ثبت کد تخفیف انجام نشد. دوباره تلاش کن.', { code: 'PROMO_ERROR' });
      const discount = await effectiveDiscount(user.id, p.id);
      return { ok: true, percent: check.percent, discount,
        priceUsd: Math.round(finalPriceUsd(p) * (1 - discount / 100) * 100) / 100 };
    }
    case 'order:create': {
      const p = shopProduct(String(input.productId ?? ''));
      if (!isProductAvailable(p)) throw new EndpointError('این محصول فعلاً ناموجوده.');
      const method = ['wallet', 'stars', 'card', 'usdt', 'ton', 'trx'].includes(input.method) ? input.method : 'card';
      if (method === 'wallet') {
        if (!rate) throw new EndpointError('نرخ دلار الان در دسترس نیست؛ کمی بعد تلاش کن.');
        const r = await checkoutWallet(user, [p.id], rate);
        if (!r.ok) throw new EndpointError(r.code === 'INSUFFICIENT' ? 'موجودی کیف پول کافی نیست. اول افزایش اعتبار بده.' : 'خرید انجام نشد و چیزی کم نشد. دوباره تلاش کن.', { code: r.code });
        return { ok: true, order: orderPub(r.orders[0]), profile: await profile(user) };
      }
      const order = await createOrder(user, p, rate, { paymentMethod: method, discount: await effectiveDiscount(user.id, p.id) });
      if (!order) throw new EndpointError('ثبت سفارش انجام نشد. دوباره تلاش کن.');
      if (method === 'stars' && order.status === 'pending_payment') {
        const stars = starsForUsd(order.priceUsd);
        await updateOrder(user.id, order.id, { stars });
        const invoiceLink = await api.createInvoiceLink({
          title: 'پرداخت با استارز تلگرام',
          description: `${order.nameFa} · ${order.id}`,
          payload: order.id, provider_token: '', currency: 'XTR',
          prices: [{ label: 'استارز تلگرام', amount: stars }],
        });
        return { ok: true, order: orderPub(order), invoiceLink, stars };
      }
      return { ok: true, order: orderPub(order), support: SUPPORT_USERNAME };
    }
    case 'wallet:topup': {
      const amount = Number(input.amount);
      if (!Number.isInteger(amount) || amount < TOPUP_MIN || amount > TOPUP_MAX)
        throw new EndpointError(`مبلغ شارژ باید بین ${TOPUP_MIN.toLocaleString('en-US')} و ${TOPUP_MAX.toLocaleString('en-US')} تومان باشه.`);
      const stars = rate ? starsForUsd(amount / rate) : null;
      const topup = await createTopup(user, amount, rate, stars);
      if (!topup) throw new EndpointError('درخواست شارژ ثبت نشد. دوباره تلاش کن.');
      if (input.method === 'stars') {
        if (!topup.stars) throw new EndpointError('نرخ دلار الان در دسترس نیست؛ با روش دیگه پرداخت کن.');
        const invoiceLink = await api.createInvoiceLink({
          title: 'افزایش اعتبار با استارز',
          description: `شارژ کیف پول · ${topup.id}`,
          payload: topup.id, provider_token: '', currency: 'XTR',
          prices: [{ label: 'استارز تلگرام', amount: topup.stars }],
        });
        return { ok: true, topup, invoiceLink };
      }
      return { ok: true, topup, support: SUPPORT_USERNAME };
    }
    case 'profile':
      return { ok: true, profile: await profile(user), cart: await cartState(user, rate) };

    // ---- Admin panel (ADMIN_CHAT_ID only, checked above) ----
    case 'admin:stats': {
      const [users, orders] = await Promise.all([listKnownUsers(), listAllOrders(500)]);
      const paid = orders.filter((o) => o.status === 'paid');
      return {
        ok: true, maintenance: await maintenanceOn(),
        stats: {
          users: users.length, orders: orders.length, paid: paid.length,
          pending: orders.filter((o) => o.status === 'pending_payment').length,
          refunded: orders.filter((o) => o.status === 'refunded').length,
          revenueToman: paid.reduce((s, o) => s + (o.priceToman || 0), 0),
          revenueUsd: Math.round(paid.reduce((s, o) => s + (o.priceUsd || 0), 0) * 100) / 100,
        },
        orders: orders.slice(0, 100).map(orderPub),
      };
    }
    case 'admin:activate':
    case 'admin:refund': {
      const orderId = String(input.orderId ?? '');
      const all = await listAllOrders(500);
      const summary = all.find((o) => o.id === orderId);
      if (!summary) throw new EndpointError('سفارش پیدا نشد.');
      const uid = summary.userId;
      const order = await getOrder(uid, orderId);
      if (!order) throw new EndpointError('سفارش پیدا نشد.');
      if (action === 'admin:activate') {
        const r = await activateOrder(api, uid, order);
        if (!r.ok) throw new EndpointError(r.code === 'NOT_PAID' ? 'فقط سفارش پرداخت‌شده فعال می‌شه.' : 'فعال‌سازی ثبت نشد. دوباره تلاش کن.', { code: r.code });
        return { ok: true, order: orderPub(r.order), already: r.already };
      }
      const r = await refundOrder(api, uid, order);
      if (!r.ok) throw new EndpointError(r.code === 'STARS_CHARGE_MISSING'
        ? 'این سفارش استارزی شناسه تراکنش نداره؛ بازپرداخت خودکار ممکن نیست و به کیف پول هم منتقل نشد. دستی بررسی کن.'
        : 'بازپرداخت انجام نشد؛ سفارش هنوز پرداخت‌شده است و می‌توانی دوباره تلاش کنی.', { code: r.code });
      return { ok: true, order: orderPub(r.order), already: r.already, refundMethod: r.method ?? null };
    }
    case 'admin:wallet-lock': {
      const uid = Number(input.userId);
      if (!Number.isInteger(uid) || uid <= 0) throw new EndpointError('شناسه کاربر معتبر نیست.');
      const wallet = await setWalletLocked(uid, !!input.locked);
      if (!wallet) throw new EndpointError('تغییر وضعیت قفل کیف پول انجام نشد.');
      return { ok: true, userId: uid, walletLocked: wallet.locked === true };
    }
    case 'admin:maintenance':
      await setMaintenance(!!input.on);
      return { ok: true, maintenance: !!input.on };
    case 'admin:broadcast': {
      const text = String(input.text ?? '').trim().slice(0, 3500);
      if (!text) throw new EndpointError('متن پیام همگانی خالیه.');
      const users = (await listKnownUsers()).slice(0, 500);
      let sent = 0, failed = 0;
      for (const u of users) {
        try { await api.sendMessage({ chat_id: u.id, text }); sent++; }
        catch { failed++; }
      }
      return { ok: true, sent, failed, total: users.length };
    }
    default:
      throw new EndpointError('درخواست نامعتبره.', { code: 'BAD_ACTION' });
  }
}
