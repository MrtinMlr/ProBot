import { api } from 'sdk';
import { getOrder } from '../lib/orders.js';
import { starsForUsd } from '../lib/menu.js';
import { getLang } from '../lib/user.js';
import { getTopup, isExpired } from '../lib/wallet.js';
import { getConfigOrder } from '../lib/config_store.js';
import { configStarsForToman } from '../lib/config_ui.js';

// Telegram requires answering within 10 seconds. Validate the order,
// currency and Stars amount before approving the checkout.
export default async function (payload) {
  const user = payload?.from ?? {};
  const lang = await getLang(user);
  const fail = (fa, en) => api.answerPreCheckoutQuery({
    pre_checkout_query_id: payload.id, ok: false,
    error_message: lang === 'fa' ? fa : en,
  });
  if (String(payload?.invoice_payload ?? '').startsWith('TU-')) {
    const topup = await getTopup(user.id, payload.invoice_payload);
    if (!topup) return fail('درخواست شارژ پیدا نشد. دوباره از افزایش اعتبار شروع کن.', 'Top-up not found. Please start again from Add funds.');
    if (topup.status !== 'pending_payment' || isExpired(topup)) return fail('این شارژ دیگر قابل پرداخت نیست.', 'This top-up is no longer payable.');
    if (payload.currency !== 'XTR' || payload.total_amount !== topup.stars)
      return fail('مبلغ پرداخت با فاکتور یکی نیست.', 'Payment amount does not match the invoice.');
    return api.answerPreCheckoutQuery({ pre_checkout_query_id: payload.id, ok: true });
  }
  if (String(payload?.invoice_payload ?? '').startsWith('CG-')) {
    const cfgOrder = await getConfigOrder(user.id, payload.invoice_payload);
    if (!cfgOrder) return fail('سفارش کانفیگ پیدا نشد. دوباره از فروشگاه کانفیگ سفارش بده.', 'Config order not found. Please order again from the config store.');
    if (cfgOrder.status !== 'pending_payment' || isExpired(cfgOrder)) return fail('این سفارش کانفیگ دیگر قابل پرداخت نیست.', 'This config order is no longer payable.');
    if (payload.currency !== 'XTR' || payload.total_amount !== configStarsForToman(cfgOrder.selection?.priceToman))
      return fail('مبلغ پرداخت با فاکتور یکی نیست.', 'Payment amount does not match the invoice.');
    return api.answerPreCheckoutQuery({ pre_checkout_query_id: payload.id, ok: true });
  }
  const order = payload?.invoice_payload ? await getOrder(user.id, payload.invoice_payload) : null;
  if (!order) return fail('سفارش پیدا نشد. دوباره از فروشگاه سفارش بده.', 'Order not found. Please order again from the shop.');
  if (order.status !== 'pending_payment' || isExpired(order)) return fail('این سفارش دیگر قابل پرداخت نیست.', 'This order is no longer payable.');
  if (payload.currency !== 'XTR' || payload.total_amount !== (order.stars ?? starsForUsd(order.priceUsd))) {
    return fail('مبلغ پرداخت با فاکتور یکی نیست.', 'Payment amount does not match the invoice.');
  }
  return api.answerPreCheckoutQuery({ pre_checkout_query_id: payload.id, ok: true });
}
