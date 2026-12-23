import { api } from 'sdk';
import { getOrder } from '../lib/orders.js';
import { starsForUsd } from '../lib/menu.js';
import { getLang } from '../lib/user.js';

// Telegram requires answering within 10 seconds. Validate the order,
// currency and Stars amount before approving the checkout.
export default async function (payload) {
  const user = payload?.from ?? {};
  const lang = await getLang(user);
  const fail = (fa, en) => api.answerPreCheckoutQuery({
    pre_checkout_query_id: payload.id, ok: false,
    error_message: lang === 'fa' ? fa : en,
  });
  const order = payload?.invoice_payload ? await getOrder(user.id, payload.invoice_payload) : null;
  if (!order) return fail('سفارش پیدا نشد. دوباره از فروشگاه سفارش بده.', 'Order not found. Please order again from the shop.');
  if (order.status !== 'pending_payment') return fail('این سفارش دیگر قابل پرداخت نیست.', 'This order is no longer payable.');
  if (payload.currency !== 'XTR' || payload.total_amount !== starsForUsd(order.priceUsd)) {
    return fail('مبلغ پرداخت با فاکتور یکی نیست.', 'Payment amount does not match the invoice.');
  }
  return api.answerPreCheckoutQuery({ pre_checkout_query_id: payload.id, ok: true });
}
