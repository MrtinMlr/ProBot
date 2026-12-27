import { api } from 'sdk';
import { searchProducts, popularProducts, priceTomanFor, finalPriceUsd, isProductAvailable, loadCatalog } from '../lib/shop.js';
import { getPricingRates } from '../lib/rates.js';
import { getBotUsername } from '../lib/user.js';
import { MINI_APP_URL, GRAM_BANNER_URL, TELEGRAM_BANNER_URL, STARS_BANNER_URL, PREMIUM_BANNER_URL } from '../lib/config.js';

// Inline mode (Martin, 2026-12-26): typing @PromplyBot <query> in ANY chat
// searches the shop; picking a result shares a product card whose button
// deep-links into the bot at that exact product (prod_<id> start param).
// Empty query shows the popular products. Prices are the live final prices
// (internal pricing rates; there is no user-facing rates section).
const PAGE = 20;
const money = (v) => Number(v).toLocaleString('en-US');

export function inlineResults(products, rates, botUsername) {
  return products.map((p) => {
    const toman = priceTomanFor(p, rates);
    const usd = finalPriceUsd(p, rates?.tonUsd);
    const price = !isProductAvailable(p) ? 'فعلاً ناموجود'
      : toman ? `${money(toman)} تومان${usd ? ` · $${money(usd)}` : ''}`
      : usd ? `$${money(usd)}` : 'قیمت در بات';
    const link = `https://t.me/${botUsername}?start=prod_${p.id}`;
    return {
      type: 'article',
      id: p.id.slice(0, 64),
      title: p.nameFa,
      description: `${price} · ${p.subcategory==='crypto'?'ارسال دستی به کیف پول شما بعد از پرداخت ریالی':'فعال‌سازی روی اکانت شما'}`,
      thumbnail_url: p.subcategory==='tg-ton'?`${MINI_APP_URL}catalog-banner.jpg`:p.subcategory==='tg-stars'?STARS_BANNER_URL:p.subcategory==='tg-premium'?PREMIUM_BANNER_URL:p.category==='telegram'?TELEGRAM_BANNER_URL:`${MINI_APP_URL}logo.png`,
      input_message_content: {
        message_text: [
          `🛍 ${p.nameFa}`,
          '',
          `💰 قیمت نهایی: ${price}`,
          '⚡ فعال‌سازی روی اکانت خودت، بدون رمز عبور',
          '',
          `🤖 پروبات: @${botUsername}`,
        ].join('\n'),
        link_preview_options: { is_disabled: true },
      },
      reply_markup: {
        inline_keyboard: [[
          { text: '🛒 خرید در پروبات', url: link },
          { text: '🔎 محصول دیگه', switch_inline_query: '' },
        ]],
      },
    };
  });
}

export default async function (payload) {
  if (!payload?.id) return;
  await loadCatalog();
  const query = String(payload.query ?? '').trim().slice(0, 80);
  const offset = Math.max(0, Math.floor(Number(payload.offset) || 0));
  const all = query ? searchProducts(query, 200) : popularProducts();
  const page = all.slice(offset, offset + PAGE);
  const [rates, botUsername] = await Promise.all([
    getPricingRates().catch(() => null),
    getBotUsername().catch(() => 'PromplyBot'),
  ]);
  await api.answerInlineQuery({
    inline_query_id: payload.id,
    results: inlineResults(page, rates, botUsername || 'PromplyBot'),
    cache_time: 5,
    is_personal: false,
    ...(offset + PAGE < all.length ? { next_offset: String(offset + PAGE) } : {}),
    ...(query && !all.length
      ? { button: { text: '🛍 دیدن فروشگاه پروبات', start_parameter: 'shop' } }
      : {}),
  });
}
