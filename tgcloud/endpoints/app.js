import { api, EndpointError } from 'sdk';
import { ADMIN_CHAT_ID, SUPPORT_USERNAME } from '../lib/config.js';
import { SHOP_CATEGORIES, AI_HUB_SUBCATEGORIES, SHOP_PRODUCTS, shopProduct, shopProducts, searchProducts, popularProducts, finalPriceUsd, roundToman, isProductAvailable } from '../lib/shop.js';
import { getUsdToman, rateCategoryView, RATE_CATEGORIES } from '../lib/rates.js';
import { listOrders, createOrder, getOrder, updateOrder, listAllOrders, orderFulfillmentStatus } from '../lib/orders.js';
import { getWallet, createTopup, debitWallet, refundWallet, setWalletLocked, TOPUP_PRESETS, TOPUP_MIN, TOPUP_MAX } from '../lib/wallet.js';
import { getCart, addToCart, removeFromCart, clearCart, listKnownUsers, registerKnownUser, firstSeen, maintenanceOn, setMaintenance, loyaltyFor } from '../lib/extras.js';
import { starsForUsd } from '../lib/menu.js';
import { referralCount, referralStats } from '../lib/referral.js';

// Single Mini App RPC endpoint. Identity comes only from verified initData;
// admin actions are re-checked server-side against ADMIN_CHAT_ID.
const pub = (p, rate) => ({
  id: p.id, category: p.category, subcategory: p.subcategory ?? null,
  nameFa: p.nameFa, nameEn: p.nameEn, descriptionFa: p.descriptionFa,
  priceUsd: finalPriceUsd(p), listUsd: p.priceUsd,
  priceToman: rate ? roundToman(finalPriceUsd(p) * rate) : null,
  stars: starsForUsd(finalPriceUsd(p)), sold: p.sold ?? 0, available: isProductAvailable(p),
});
const orderPub = (o) => o && ({
  id: o.id, userId: o.userId, username: o.username ?? null, productId: o.productId ?? null,
  nameFa: o.nameFa, nameEn: o.nameEn, priceUsd: o.priceUsd, priceToman: o.priceToman,
  status: o.status, activationStatus: o.activationStatus ?? 'not_started', fulfillmentStatus: orderFulfillmentStatus(o),
  paymentMethod: o.paymentMethod ?? null, createdAt: o.createdAt, paidAt: o.paidAt ?? null,
});

async function profile(user) {
  const [wallet, orders, joined, refs, refStats] = await Promise.all([
    getWallet(user.id), listOrders(user.id), firstSeen(user),
    referralCount(user.id).catch(() => 0), referralStats(user.id).catch(() => null),
  ]);
  const paid = orders.filter((o) => o.status === 'paid');
  const spent = paid.reduce((s, o) => s + (o.priceToman || 0), 0);
  return {
    user: { id: user.id, username: user.username ?? null, firstName: user.first_name ?? null },
    isAdmin: user.id === ADMIN_CHAT_ID,
    balance: wallet.balance, walletLocked: wallet.locked === true, ledger: (wallet.ledger ?? []).slice(0, 50),
    topups: (wallet.topups ?? []).slice(0, 20),
    orders: orders.map(orderPub), paidCount: paid.length, spentToman: spent,
    joinedAt: joined, referrals: refs, referralStats: refStats,
    loyalty: loyaltyFor(spent), support: SUPPORT_USERNAME,
  };
}

async function cartState(user, rate) {
  const ids = await getCart(user.id);
  const items = ids.map((id, index) => {
    const p = shopProduct(id);
    return p ? { index, ...pub(p, rate) } : null;
  }).filter(Boolean);
  return {
    items,
    totalUsd: Math.round(items.reduce((s, i) => s + i.priceUsd, 0) * 100) / 100,
    totalToman: items.some((i) => i.priceToman == null) ? null : items.reduce((s, i) => s + i.priceToman, 0),
    balance: (await getWallet(user.id)).balance,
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
      const [prof, cart] = await Promise.all([profile(user), cartState(user, rate)]);
      return {
        ok: true, maintenance: await maintenanceOn(), usdToman: rate,
        categories: SHOP_CATEGORIES, subcategories: AI_HUB_SUBCATEGORIES,
        popular: popularProducts().map((p) => pub(p, rate)),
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
      else if (input.category) list = shopProducts(String(input.category));
      else list = popularProducts();
      return { ok: true, usdToman: rate, products: list.map((p) => pub(p, rate)) };
    }
    case 'rates': {
      const cat = RATE_CATEGORIES.includes(input.category) ? input.category : 'currency';
      const view = await rateCategoryView(cat, 'fa', !!input.force);
      return { ok: true, category: cat, text: view.text };
    }
    case 'cart:add': {
      if (!isProductAvailable(shopProduct(String(input.productId ?? '')))) throw new EndpointError('این محصول فعلاً ناموجوده.');
      const r = await addToCart(user.id, String(input.productId));
      return { ok: true, full: !!r.full, cart: await cartState(user, rate) };
    }
    case 'cart:remove':
      await removeFromCart(user.id, Number(input.index));
      return { ok: true, cart: await cartState(user, rate) };
    case 'cart:clear':
      await clearCart(user.id);
      return { ok: true, cart: await cartState(user, rate) };
    case 'cart:checkout': {
      // Wallet checkout for the whole cart, with refund rollback per item.
      if (!rate) throw new EndpointError('نرخ دلار الان در دسترس نیست؛ کمی بعد تلاش کن.');
      const ids = await getCart(user.id);
      if (!ids.length) throw new EndpointError('سبد خرید خالیه.');
      const done = [];
      for (const id of ids) {
        const p = shopProduct(id); if (!p) continue;
        const order = await createOrder(user, p, rate, { paymentMethod: 'wallet' });
        if (!order) throw new EndpointError('ثبت سفارش انجام نشد. دوباره تلاش کن.');
        if (order.status === 'paid') { done.push(order); continue; }
        const bal = order.priceToman ? await debitWallet(user.id, order.priceToman, order.id) : null;
        if (bal == null) {
          await updateOrder(user.id, order.id, { status: 'cancelled', cancelledAt: Date.now() });
          throw new EndpointError('موجودی کیف پول برای همه سبد کافی نیست.', { code: 'INSUFFICIENT' });
        }
        const paidOrder = await updateOrder(user.id, order.id, { status: 'paid', paidAt: Date.now() });
        if (!paidOrder || paidOrder.status !== 'paid') {
          await refundWallet(user.id, order.priceToman, order.id);
          throw new EndpointError('پرداخت ثبت نشد و مبلغ برگشت. دوباره تلاش کن.');
        }
        done.push(paidOrder);
      }
      await clearCart(user.id);
      return { ok: true, orders: done.map(orderPub), profile: await profile(user), cart: await cartState(user, rate) };
    }
    case 'order:create': {
      const p = shopProduct(String(input.productId ?? ''));
      if (!isProductAvailable(p)) throw new EndpointError('این محصول فعلاً ناموجوده.');
      const method = ['wallet', 'stars', 'card', 'usdt', 'ton', 'trx'].includes(input.method) ? input.method : 'card';
      if (method === 'wallet' && !rate) throw new EndpointError('نرخ دلار الان در دسترس نیست؛ کمی بعد تلاش کن.');
      const order = await createOrder(user, p, rate, { paymentMethod: method });
      if (!order) throw new EndpointError('ثبت سفارش انجام نشد. دوباره تلاش کن.');
      if (method === 'wallet' && order.status !== 'paid') {
        const bal = order.priceToman ? await debitWallet(user.id, order.priceToman, order.id) : null;
        if (bal == null) {
          await updateOrder(user.id, order.id, { status: 'cancelled', cancelledAt: Date.now() });
          throw new EndpointError('موجودی کیف پول کافی نیست. اول افزایش اعتبار بده.', { code: 'INSUFFICIENT' });
        }
        const paidOrder = await updateOrder(user.id, order.id, { status: 'paid', paidAt: Date.now() });
        if (!paidOrder || paidOrder.status !== 'paid') {
          await refundWallet(user.id, order.priceToman, order.id);
          throw new EndpointError('پرداخت ثبت نشد و مبلغ برگشت.');
        }
        return { ok: true, order: orderPub(paidOrder), profile: await profile(user) };
      }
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
        if (order.status !== 'paid') throw new EndpointError('فقط سفارش پرداخت‌شده فعال می‌شه.');
        const updated = await updateOrder(uid, orderId, { activationStatus: 'activated', activatedAt: Date.now() });
        try { await api.sendMessage({ chat_id: uid, text: `✅ سفارشت فعال شد!\n🧾 ${orderId}\n🛍 ${order.nameFa}` }); } catch { /* customer unreachable */ }
        return { ok: true, order: orderPub(updated) };
      }
      if (order.status !== 'paid') throw new EndpointError('فقط سفارش پرداخت‌شده بازپرداخت می‌شه.');
      const updated = await updateOrder(uid, orderId, { status: 'refunded', refundedAt: Date.now(), activationStatus: 'failed' });
      let starsRefunded = false;
      if (updated?.status === 'refunded' && order.paymentMethod === 'stars' && order.telegramPaymentChargeId) {
        try { await api.refundStarPayment({ user_id: uid, telegram_payment_charge_id: order.telegramPaymentChargeId }); starsRefunded = true; } catch { /* wallet fallback */ }
      }
      if (updated?.status === 'refunded' && !starsRefunded && order.priceToman)
        await refundWallet(uid, order.priceToman, orderId);
      try { await api.sendMessage({ chat_id: uid, text: `↩️ سفارشت بازپرداخت شد.\n🧾 ${orderId}\n🛍 ${order.nameFa}` }); } catch { /* customer unreachable */ }
      return { ok: true, order: orderPub(updated), starsRefunded };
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
