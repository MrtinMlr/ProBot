import { api } from 'sdk';
import {
  t, mainMenu, replyKeyboard, REPLY_ACTIONS, profileView, inviteView,
  channelsView, supportView, helpView, settingsView, shopView,
  addFundsView, purchasesView, topupsView, promoView, preorderView,
  apiKeyView, infoView, topupInvoiceView, starsForUsd,
} from '../lib/menu.js';
import { ratesView } from '../lib/rates.js';
import { getLang, getBotUsername } from '../lib/user.js';
import { parseReferrer, recordStart, referralCount } from '../lib/referral.js';
import { listOrders, getPromoWaiting, clearPromoWaiting, getOrder, updateOrder, setPromoApplied } from '../lib/orders.js';
import { shopProduct, discountPercent } from '../lib/shop.js';
import { invoiceView } from '../lib/menu.js';
import { ADMIN_CHAT_ID } from '../lib/config.js';
import { getWallet, getBalance, createTopup, creditTopup, parseAmount, getTopupWaiting, clearTopupWaiting, claimChargeId, getTopup, isExpired } from '../lib/wallet.js';
import { getUsdToman } from '../lib/rates.js';

export default async function (payload) {
  const chatId = payload?.chat?.id;
  if (!chatId) return;
  const user = payload.from ?? {};
  const lang = await getLang(user);
  const text = (payload.text ?? '').trim();
  const command = text.split(/\s+/)[0].split('@')[0].toLowerCase();
  const send = (view) => api.sendMessage({ chat_id: chatId, ...view });

  const payment = payload.successful_payment;
  if (payment && String(payment.invoice_payload ?? '').startsWith('TU-')) {
    const expected = await getTopup(user.id, payment.invoice_payload);
    const validTopup = expected && payment.currency === 'XTR' && payment.total_amount === expected.stars
      && (expected.status === 'pending_payment' || expected.status === 'paid') && !isExpired(expected)
      && await claimChargeId(payment.telegram_payment_charge_id, expected.id);
    if (!validTopup) {
      const fa = lang === 'fa';
      return send({ text: fa ? '❌ پرداخت با فاکتور مطابقت نداشت و شارژی ثبت نشد. با پشتیبانی در تماس باش.' : '❌ Payment did not match the invoice; no credit was applied. Contact support.', reply_markup: mainMenu(lang) });
    }
    const { topup, balance, credited } = await creditTopup(user.id, payment.invoice_payload, {
      paymentMethod: 'stars', stars: payment.total_amount,
      telegramPaymentChargeId: payment.telegram_payment_charge_id ?? null,
      providerPaymentChargeId: payment.provider_payment_charge_id ?? null,
    });
    const fa = lang === 'fa';
    if (topup && credited) {
      try {
        await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
          '⭐ شارژ موفق کیف پول با استارز', '',
          `🧾 شماره شارژ: ${topup.id}`,
          `💵 مبلغ شارژ: ${topup.amountToman.toLocaleString('en-US')} تومان`,
          `⭐ مبلغ: ${payment.total_amount} Stars`,
          `👤 مشتری: ${user.username ? '@' + user.username : (user.first_name ?? '—')}`,
          `🆔 شناسه مشتری: ${user.id}`,
        ].join('\n') });
      } catch { /* admin unreachable must not break customer confirmation */ }
    }
    return send({ text: [
      fa ? '✅ پرداخت استارز با موفقیت انجام شد!' : '✅ Stars payment successful!',
      ...(topup ? ['', `🧾 ${fa?'شماره شارژ':'Top-up ID'}: ${topup.id}`,
        `💵 ${fa?'مبلغ شارژ':'Top-up amount'}: ${topup.amountToman.toLocaleString('en-US')} ${fa?'تومان':'Toman'}`,
        `👛 ${fa?'موجودی کیف پول':'Wallet balance'}: ${balance.toLocaleString('en-US')} ${fa?'تومان':'Toman'}`] : []),
    ].join('\n'), reply_markup: mainMenu(lang) });
  }
  if (payment) {
    const orderId = payment.invoice_payload;
    let order = orderId ? await getOrder(user.id, orderId) : null;
    const validOrder = order && payment.currency === 'XTR' && payment.total_amount === starsForUsd(order.priceUsd)
      && (order.status === 'pending_payment' || order.status === 'paid') && !isExpired(order)
      && await claimChargeId(payment.telegram_payment_charge_id, order.id);
    if (order && !validOrder) {
      const fa = lang === 'fa';
      return send({ text: fa ? '❌ پرداخت با فاکتور مطابقت نداشت و سفارش پرداخت‌شده ثبت نشد. با پشتیبانی در تماس باش.' : '❌ Payment did not match the invoice; the order was not marked paid. Contact support.', reply_markup: mainMenu(lang) });
    }
    if (validOrder) {
      const wasPaid = order.status === 'paid';
      order = await updateOrder(user.id, order.id, {
        status: 'paid', paidAt: Date.now(), paymentMethod: 'stars',
        stars: payment.total_amount,
        telegramPaymentChargeId: payment.telegram_payment_charge_id ?? null,
        providerPaymentChargeId: payment.provider_payment_charge_id ?? null,
      });
      // Admin notification: successful Stars payment only, once per order.
      if (order && !wasPaid) {
        try {
          await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: [
            '⭐ پرداخت موفق استارز',
            '',
            `🧾 شماره سفارش: ${order.id}`,
            `🛍 محصول: ${order.nameFa}`,
            `⭐ مبلغ: ${payment.total_amount} Stars`,
            `👤 مشتری: ${user.username ? '@' + user.username : (user.first_name ?? '—')}`,
            `🆔 شناسه مشتری: ${user.id}`,
          ].join('\n') });
        } catch { /* admin unreachable must not break customer confirmation */ }
      }
    }
    const fa = lang === 'fa';
    return send({ text: [
      fa ? '✅ پرداخت استارز با موفقیت انجام شد!' : '✅ Stars payment successful!',
      ...(order ? ['', `🧾 ${fa?'شماره سفارش':'Order ID'}: ${order.id}`,
        `⭐ ${fa?order.nameFa:order.nameEn}`,
        `⭐ ${payment.total_amount} Stars`] : []),
      '', fa ? 'سفارش ثبت شد و فعال‌سازی شروع می‌شود. برای پیگیری با پشتیبانی در تماس باش.' : 'Your order is confirmed and activation will start. Contact support to follow up.',
    ].join('\n'), reply_markup: mainMenu(lang) });
  }
  const menu = () => send({ text: t(lang).welcome(user.first_name ?? ''), reply_markup: mainMenu(lang) });

  const views = {
    rates: () => ratesView(lang),
    shop: () => shopView(lang),
    addfunds: async () => addFundsView(lang, await getBalance(user.id)),
    purchases: async () => purchasesView(await listOrders(user.id), lang),
    topups: async () => { const w = await getWallet(user.id); return topupsView(w.topups, lang, w.balance); },
    promo: () => promoView(lang),
    preorder: () => preorderView(lang),
    apikey: () => apiKeyView(lang),
    info: () => infoView(lang),
    profile: async () => { const [w, orders] = await Promise.all([getWallet(user.id), listOrders(user.id)]);
      return profileView(user, lang, { balance: w.balance, orders: orders.length,
        spent: orders.filter((o) => o.status === 'paid').reduce((a, o) => a + (o.priceToman ?? 0), 0) }); },
    invite: async () => inviteView(await getBotUsername(), user.id, lang, await referralCount(user.id)),
    channels: () => channelsView(lang),
    support: () => supportView(lang),
    settings: () => settingsView(lang),
    help: () => helpView(lang),
  };

  const action = REPLY_ACTIONS[text];
  if (action || command.startsWith('/')) { await clearPromoWaiting(user.id); await clearTopupWaiting(user.id); }
  if (action === 'menu') return menu();
  if (action && views[action]) return send(await views[action]());

  const commands = {
    '/rates': 'rates', '/shop': 'shop', '/catalog': 'shop', '/credit': 'addfunds', '/addfunds': 'addfunds',
    '/purchases': 'purchases', '/topups': 'topups', '/promo': 'promo',
    '/preorder': 'preorder', '/apikey': 'apikey', '/info': 'info',
    '/profile': 'profile', '/invite': 'invite', '/channels': 'channels',
    '/support': 'support', '/settings': 'settings', '/help': 'help',
  };
  if (commands[command]) return send(await views[commands[command]]());

  if (!command.startsWith('/') && !action && await getTopupWaiting(user.id)) {
    const amount = parseAmount(text);
    if (!amount) return send({ text: lang==='fa'
      ? '❌ مبلغ معتبر نیست. یه عدد به تومان بفرست، حداقل ۱۰۰٬۰۰۰.'
      : '❌ Invalid amount. Send a number in Toman, minimum 100,000.' });
    await clearTopupWaiting(user.id);
    const rate = await getUsdToman();
    const topup = await createTopup(user, amount, rate, rate ? starsForUsd(amount / rate) : null);
    if (!topup) return send({ text: lang==='fa' ? '❌ الان نمی‌تونم شارژ بسازم. یه کم دیگه تلاش کن.' : '❌ Could not create the top-up right now. Try again shortly.' });
    return send(topupInvoiceView(topup, lang, await getBalance(user.id)));
  }
  if (!command.startsWith('/') && !action) {
    const promoProductId = await getPromoWaiting(user.id);
    if (promoProductId && shopProduct(promoProductId)) {
      await clearPromoWaiting(user.id);
      const pct = discountPercent(text);
      if (!pct) {
        await send({ text: lang==='fa' ? '❌ این کد تخفیف معتبر نیست.' : '❌ This discount code is not valid.' });
        return send(await invoiceView(shopProduct(promoProductId), lang, 0, await getBalance(user.id)));
      }
      await setPromoApplied(user.id, promoProductId, pct);
      await send({ text: lang==='fa' ? `✅ کد تخفیف ${pct}٪ اعمال شد.` : `✅ ${pct}% discount applied.` });
      return send(await invoiceView(shopProduct(promoProductId), lang, pct, await getBalance(user.id)));
    }
  }
  if (command === '/start' || command === '/menu') {
    if (command === '/start') await recordStart(user, parseReferrer(text));
    return menu();
  }
  if (payload.chat.type === 'private') {
    return send({ text: t(lang).unknown, reply_markup: mainMenu(lang) });
  }
}
