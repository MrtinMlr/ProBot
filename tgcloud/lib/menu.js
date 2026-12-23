import { CHANNELS, SUPPORT_USERNAME, MINI_APP_URL } from './config.js';
import { SHOP_CATEGORIES, AI_HUB_SUBCATEGORIES, shopProducts, finalPriceUsd, roundToman } from './shop.js';
import { getUsdToman } from './rates.js';

// Main menu + profile layout inspired by common shop bots: two-column
// green (success) buttons, profile with balance/spent/orders and a green
// full-width Menu button. Skeleton only: balances are honest zeros, lists
// are empty, and there is no payment processing anywhere yet.

export const STRINGS = {
  fa: {
    welcome: (name) => `سلام ${name} 👋\nبه پروبات خوش اومدی.\nاز منوی زیر انتخاب کن:`,
    rates: '📈 نرخ‌ها', catalog: '🛍 کاتالوگ / فروشگاه', profile: '👤 پروفایل', addFunds: '➕ افزایش اعتبار',
    purchases: '🧾 خریدهای من', info: 'ℹ️ اطلاعات', support: '🆘 پشتیبانی',
    // legacy / secondary labels kept for commands and reply keyboard
    shop: '🛍 فروشگاه', credit: '💳 اعتبار من', invite: '🎁 معرفی به دوستان',
    channels: '📣 کانال‌ها', help: 'ℹ️ راهنما', settings: '⚙️ تنظیمات',
    back: '🔙 بازگشت به منو', menuBtn: '🏠 منوی اصلی', miniApp: '🚀 باز کردن مینی‌اپ',
    profileTitle: '👤 پروفایل', telegramId: 'شناسه تلگرام', username: 'نام کاربری',
    balance: 'موجودی', spent: 'خرج‌شده', orders: 'سفارش‌ها', zeroMoney: '۰ تومان', zero: '۰',
    pPurchases: '🧾 خریدها', pLanguage: '🌐 زبان', pTopups: '💳 شارژها',
    pPromo: '🏷️ کد تخفیف', pPreorder: '📦 پیش‌سفارش', pInvite: '🎁 معرفی دوستان',
    pApiKey: '🔑 کلید API',
    none: '—',
    addFundsTitle: '➕ افزایش اعتبار',
    addFundsBody: 'مبلغ شارژ رو انتخاب کن یا مبلغ دلخواه بفرست:',
    purchasesTitle: '🧾 خریدهای من', purchasesEmpty: 'هنوز سفارشی ثبت نشده.',
    orderBtn: '🛒 ثبت سفارش', orderConfirmBtn: '✅ تأیید سفارش', orderCancelBtn: '❌ انصراف',
    orderConfirmTitle: '🛒 تأیید سفارش', feeNote: 'قیمت نهایی شامل ۲۰٪ کارمزد خدمت ماست.',
    orderCreatedTitle: '✅ سفارش ثبت شد', orderId: 'شماره سفارش', orderStatus: 'وضعیت',
    statusPending: '⏳ در انتظار پرداخت', statusPaid: '✅ پرداخت‌شده', statusCancelled: '❌ لغوشده',
    orderPayNote: (id) => `برای پرداخت، شماره سفارش ${id} رو به پشتیبانی @${SUPPORT_USERNAME} بفرست.\nرمز عبور یا اطلاعات ورود اکانتت رو اینجا نفرست.`,
    orderConfirmNote: 'با تأیید، سفارش با وضعیت «در انتظار پرداخت» ثبت می‌شه و برای پرداخت به پشتیبانی راهنمایی می‌شی.',
    topupsTitle: '💳 شارژها', topupsEmpty: 'هنوز شارژی ثبت نشده.',
    promoTitle: '🏷️ کد تخفیف', promoBody: 'کد تخفیف هنوز فعال نشده.',
    preorderTitle: '📦 پیش‌سفارش', preorderEmpty: 'هنوز پیش‌سفارشی ثبت نشده.',
    apiKeyTitle: '🔑 کلید API', apiKeyBody: 'برای حسابت هنوز کلید API صادر نشده.',
    infoTitle: 'ℹ️ اطلاعات',
    infoBody: 'پروبات؛ فروشگاه محصولات و اشتراک‌های دیجیتال و ابزارهای هوش مصنوعی.\nاز کاتالوگ دسته‌ها رو ببین و از پروفایل خریدها و اعتبارت رو مدیریت کن.',
    inviteTitle: '🎁 معرفی به دوستان',
    inviteBody: 'این لینک اختصاصی توئه. برای دوستات بفرست تا مستقیم وارد پروبات بشن:',
    inviteCount: (n) => `تا حالا ${n} نفر با لینک تو اومدن.`,
    share: '📤 اشتراک‌گذاری لینک',
    channelsTitle: '📣 کانال‌های ما',
    supportTitle: '🆘 پشتیبانی',
    supportBody: 'برای هر سؤال یا مشکلی روی دکمه زیر بزن و مستقیم با پشتیبانی حرف بزن:',
    supportBtn: '💬 پیام به پشتیبانی',
    helpTitle: 'ℹ️ راهنما',
    helpBody: ['/start — منوی اصلی', '/shop — کاتالوگ / فروشگاه', '/profile — پروفایل', '/credit — افزایش اعتبار', '/purchases — خریدهای من', '/invite — لینک معرفی', '/channels — کانال‌ها', '/support — پشتیبانی', '/rates — نرخ‌ها', '/settings — تنظیمات', '', 'از دکمه‌های منو هم می‌تونی استفاده کنی.'].join('\n'),
    settingsTitle: '⚙️ تنظیمات', langBtn: '🌐 زبان: فارسی', langSwitch: 'Switch to English', langChanged: 'زبان به فارسی تغییر کرد ✅',
    shopTitle: '🛍 کاتالوگ / فروشگاه', shopBody: 'فعال‌سازی اشتراک با پرداخت دلاری توسط ما. یه دسته رو انتخاب کن:', shopRefresh: '🔄 به‌روزرسانی', shopRefreshed: 'به‌روز شد ✅', shopComingSoon: 'این بخش به‌زودی باز می‌شه. هنوز محصولی برای فروش نیست.', shopNotify: '🔔 وقتی باز شد خبرم کن', shopNotified: '✅ خبرت می‌کنیم', shopNotifyOff: '🔕 دیگه خبرم نکن', shopBack: '🔙 بازگشت به فروشگاه',
    creditTitle: '💳 اعتبار من', creditBody: 'موجودی کیف پولت اینجاست. برای شارژ از افزایش اعتبار استفاده کن.',
    unknown: 'متوجه نشدم. از منوی زیر انتخاب کن یا /help رو بزن.',
  },
  en: {
    welcome: (name) => `Hi ${name} 👋\nWelcome to ProBot.\nChoose from the menu below:`,
    rates: '📈 Rates', catalog: '🛍 Catalog / Shop', profile: '👤 Profile', addFunds: '➕ Add funds',
    purchases: '🧾 My purchases', info: 'ℹ️ Information', support: '🆘 Support',
    shop: '🛍 Shop', credit: '💳 My credit', invite: '🎁 Invite friends',
    channels: '📣 Channels', help: 'ℹ️ Help', settings: '⚙️ Settings',
    back: '🔙 Back to menu', menuBtn: '🏠 Menu', miniApp: '🚀 Open Mini App',
    profileTitle: '👤 Profile', telegramId: 'Telegram ID', username: 'Username',
    balance: 'Balance', spent: 'Spent', orders: 'Orders', zeroMoney: '$0.00', zero: '0',
    pPurchases: '🧾 Purchases', pLanguage: '🌐 Language', pTopups: '💳 Top-ups',
    pPromo: '🏷️ Promo codes', pPreorder: '📦 Preorders', pInvite: '🎁 Referrals',
    pApiKey: '🔑 API key',
    none: '—',
    addFundsTitle: '➕ Add funds',
    addFundsBody: 'Choose a top-up amount or enter a custom amount:',
    purchasesTitle: '🧾 My purchases', purchasesEmpty: 'No orders yet.',
    orderBtn: '🛒 Place order', orderConfirmBtn: '✅ Confirm order', orderCancelBtn: '❌ Cancel',
    orderConfirmTitle: '🛒 Confirm order', feeNote: 'Final price includes our 20% service fee.',
    orderCreatedTitle: '✅ Order placed', orderId: 'Order ID', orderStatus: 'Status',
    statusPending: '⏳ Pending payment', statusPaid: '✅ Paid', statusCancelled: '❌ Cancelled',
    orderPayNote: (id) => `To pay, send order ID ${id} to support @${SUPPORT_USERNAME}.\nDo not send your account password or login details here.`,
    orderConfirmNote: 'Confirming creates the order as pending payment and points you to support for payment.',
    topupsTitle: '💳 Top-ups', topupsEmpty: 'No top-ups yet.',
    promoTitle: '🏷️ Promo codes', promoBody: 'Promo codes are not enabled yet.',
    preorderTitle: '📦 Preorders', preorderEmpty: 'No preorders yet.',
    apiKeyTitle: '🔑 API key', apiKeyBody: 'No API key has been issued for your account yet.',
    infoTitle: 'ℹ️ Information',
    infoBody: 'ProBot: digital products, subscriptions and AI tools.\nBrowse the catalog and manage your purchases and balance from your profile.',
    inviteTitle: '🎁 Invite friends',
    inviteBody: 'This is your personal link. Send it to your friends so they land straight in ProBot:',
    inviteCount: (n) => `${n} people have joined with your link so far.`,
    share: '📤 Share link',
    channelsTitle: '📣 Our channels',
    supportTitle: '🆘 Support',
    supportBody: 'For any question or problem, tap below and talk to support directly:',
    supportBtn: '💬 Message support',
    helpTitle: 'ℹ️ Help',
    helpBody: ['/start — Main menu', '/shop — Catalog / Shop', '/profile — Profile', '/credit — Add funds', '/purchases — My purchases', '/invite — Invite link', '/channels — Channels', '/support — Support', '/rates — Rates', '/settings — Settings', '', 'You can also use the menu buttons.'].join('\n'),
    settingsTitle: '⚙️ Settings', langBtn: '🌐 Language: English', langSwitch: 'تغییر به فارسی', langChanged: 'Language changed to English ✅',
    shopTitle: '🛍 Catalog / Shop', shopBody: 'Subscription activation service — we pay in USD for you. Pick a category:', shopRefresh: '🔄 Refresh', shopRefreshed: 'Refreshed ✅', shopComingSoon: 'This section opens soon. Nothing is for sale yet.', shopNotify: '🔔 Notify me when it opens', shopNotified: "✅ We'll notify you", shopNotifyOff: "🔕 Don't notify me", shopBack: '🔙 Back to shop',
    creditTitle: '💳 My credit', creditBody: 'Your wallet balance is here. Use Add funds to top up.',
    unknown: "I didn't get that. Choose from the menu below or tap /help.",
  },
};

export const t = (lang) => STRINGS[lang] ?? STRINGS.fa;
const cb = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) });
const rk = (text, style) => ({ text, ...(style ? { style } : {}) });

// Two-column green grid like the reference shop bots.
export function mainMenu(lang = 'fa') {
  const s = t(lang);
  const rows = [];
  if (MINI_APP_URL) rows.push([{ text: s.miniApp, web_app: { url: MINI_APP_URL } }]);
  rows.push([cb(s.catalog, 'shop', 'success'), cb(s.profile, 'profile', 'success')]);
  rows.push([cb(s.addFunds, 'addfunds', 'success'), cb(s.purchases, 'purchases', 'success')]);
  rows.push([cb(s.info, 'info', 'success'), cb(s.support, 'support', 'success')]);
  rows.push([cb(s.rates, 'rates', 'primary')]);
  return { inline_keyboard: rows };
}

export function backMenu(lang = 'fa') {
  return { inline_keyboard: [[cb(t(lang).menuBtn, 'menu', 'success')]] };
}

export function profileView(user, lang = 'fa', stats = {}) {
  const s = t(lang);
  const text = [
    s.profileTitle, '',
    `🆔 ${s.telegramId}: ${user?.id ?? s.none}`,
    `✏️ ${s.username}: ${user?.username ? '@' + user.username : s.none}`,
    '',
    `💳 ${s.balance}: ${money(stats.balance ?? 0, 0)} ${lang==='fa'?'تومان':'Toman'}`,
    `📊 ${s.spent}: ${money(stats.spent ?? 0, 0)} ${lang==='fa'?'تومان':'Toman'}`,
    `🧾 ${s.orders}: ${stats.orders ?? 0}`,
  ].join('\n');
  return {
    text,
    reply_markup: {
      inline_keyboard: [
        [cb(s.addFunds, 'addfunds'), cb(s.pPurchases, 'purchases')],
        [cb(s.pLanguage, 'settings'), cb(s.pTopups, 'topups')],
        [cb(s.pPromo, 'promo'), cb(s.pPreorder, 'preorder')],
        [cb(s.pInvite, 'invite'), cb(s.pApiKey, 'apikey')],
        [cb(s.menuBtn, 'menu', 'success')],
      ],
    },
  };
}

// Honest empty skeleton screens: no payment, no fake records.
const simpleView = (title, body, lang) => ({
  text: [title, '', body].join('\n'),
  reply_markup: {
    inline_keyboard: [
      [cb(t(lang).profile, 'profile'), cb(t(lang).menuBtn, 'menu', 'success')],
    ],
  },
});
export function addFundsView(lang = 'fa', balance = 0) {
  const s = t(lang), fa = lang === 'fa';
  const rows = [];
  const presets = [500000, 1000000, 2000000, 5000000];
  for (let i = 0; i < presets.length; i += 2)
    rows.push(presets.slice(i, i + 2).map((a) => cb(`💳 ${money(a, 0)} ${fa ? 'تومان' : 'Toman'}`, `topup:amount:${a}`, 'success')));
  rows.push([cb(fa ? '✏️ مبلغ دلخواه' : '✏️ Custom amount', 'topup:custom', 'primary')]);
  rows.push([cb(s.pTopups, 'topups'), cb(s.menuBtn, 'menu', 'success')]);
  return { text: [s.addFundsTitle, '', `👛 ${fa ? 'موجودی کیف پول شما' : 'Your wallet balance'}: ${money(balance, 0)} ${fa ? 'تومان' : 'Toman'}`, '', s.addFundsBody].join('\n'), reply_markup: { inline_keyboard: rows } };
}
export function topupCustomView(lang = 'fa') {
  const fa = lang === 'fa';
  return { text: fa ? '✏️ مبلغ شارژ رو به تومان بفرست (حداقل ۱۰۰٬۰۰۰):' : '✏️ Send the top-up amount in Toman (minimum 100,000):',
    reply_markup: { inline_keyboard: [[cb(fa ? '❌ انصراف' : '❌ Cancel', 'addfunds', 'danger')]] } };
}
export function topupInvoiceView(topup, lang = 'fa', balance = 0) {
  const fa = lang === 'fa';
  const lines = [fa ? '🧾 پیش‌فاکتور افزایش اعتبار' : '🧾 Top-up invoice', '━━━━━━━━━━━━━━━', '',
    `🧾 ${fa ? 'شماره شارژ' : 'Top-up ID'}: ${topup.id}`,
    `💵 ${fa ? 'مبلغ شارژ' : 'Top-up amount'}: ${money(topup.amountToman, 0)} ${fa ? 'تومان' : 'Toman'}${topup.amountUsd ? ` · $${money(topup.amountUsd)}` : ''}`,
    `👛 ${fa ? 'موجودی فعلی کیف پول' : 'Current wallet balance'}: ${money(balance, 0)} ${fa ? 'تومان' : 'Toman'}`, '',
    fa ? '👇 روش پرداخت رو انتخاب کن:' : '👇 Choose a payment method:'];
  const rows = PAYMENT_METHODS.filter((m) => m.id !== 'wallet').map((m) => {
    let label = fa ? m.fa : m.en;
    if (m.id === 'stars' && topup.stars) label += ` (${topup.stars} ⭐)`;
    if (m.id === 'usdt' && topup.amountUsd) label += `: ${money(topup.amountUsd)}`;
    return [cb(label, `topup:pay:${m.id}:${topup.id}`, m.style)];
  });
  rows.push([cb(fa ? '❌ انصراف و بازگشت' : '❌ Cancel', 'addfunds', 'danger')]);
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}
export function topupStarsView(topup, lang = 'fa') {
  const fa = lang === 'fa', stars = topup.stars ?? 0;
  const text = [fa ? '🧾 فاکتور پرداخت با استارز تلگرام (Telegram Stars)' : '🧾 Telegram Stars payment invoice', '━━━━━━━━━━━━━━━', '',
    `➕ ${fa ? 'افزایش اعتبار' : 'Wallet top-up'}: ${money(topup.amountToman, 0)} ${fa ? 'تومان' : 'Toman'}`,
    `🧾 ${fa ? 'شماره شارژ' : 'Top-up ID'}: ${topup.id}`,
    `⭐ ${fa ? 'تعداد استارز' : 'Stars'}: ${stars} Stars`, '',
    fa ? '💡 بلافاصله پس از پرداخت استارز، موجودی کیف پولت شارژ می‌شود.' : '💡 Right after you pay with Stars, your wallet is credited.', '',
    fa ? '👇 برای پرداخت روی دکمه زیر کلیک کنید:' : '👇 Tap the button below to pay:'].join('\n');
  return { text, reply_markup: { inline_keyboard: [
    [cb(fa ? `⭐ پرداخت ${stars} Stars` : `⭐ Pay ${stars} Stars`, `topup:stars:pay:${topup.id}`, 'success')],
    [cb(fa ? '🔄 استعلام وضعیت پرداخت' : '🔄 Check payment status', `topup:stars:status:${topup.id}`, 'primary')],
    [cb(fa ? '❌ لغو شارژ' : '❌ Cancel top-up', `topup:stars:cancel:${topup.id}`, 'danger')],
  ] } };
}
export function topupStatusView(topup, lang = 'fa', balance = null) {
  const fa = lang === 'fa', s = t(lang);
  const status = !topup ? (fa ? 'شارژ پیدا نشد.' : 'Top-up not found.')
    : topup.status === 'paid' ? s.statusPaid : topup.status === 'cancelled' ? s.statusCancelled : s.statusPending;
  const text = [fa ? '⭐ وضعیت شارژ کیف پول' : '⭐ Wallet top-up status', '',
    ...(topup ? [`🧾 ${topup.id}`, `💵 ${money(topup.amountToman, 0)} ${fa ? 'تومان' : 'Toman'}`] : []),
    `⭐ ${s.orderStatus}: ${status}`,
    ...(balance !== null ? [`👛 ${fa ? 'موجودی کیف پول' : 'Wallet balance'}: ${money(balance, 0)} ${fa ? 'تومان' : 'Toman'}`] : [])].join('\n');
  return { text, reply_markup: { inline_keyboard: [[cb(s.addFunds, 'addfunds'), cb(s.menuBtn, 'menu', 'success')]] } };
}
export function topupInstructionsView(topup, method, lang = 'fa') {
  const fa = lang === 'fa', s = t(lang);
  const m = PAYMENT_METHODS.find((x) => x.id === method);
  const text = [fa ? '✅ درخواست شارژ ثبت شد' : '✅ Top-up request created', '',
    `🧾 ${fa ? 'شماره شارژ' : 'Top-up ID'}: ${topup.id}`,
    `💵 ${fa ? 'مبلغ شارژ' : 'Top-up amount'}: ${money(topup.amountToman, 0)} ${fa ? 'تومان' : 'Toman'}${topup.amountUsd ? ` · $${money(topup.amountUsd)}` : ''}`,
    `⭐ ${s.orderStatus}: ${s.statusPending}`, '',
    fa ? `برای تکمیل پرداخت با «${m ? m.fa : method}»، شماره شارژ رو به پشتیبانی @${SUPPORT_USERNAME} بفرست تا اطلاعات پرداخت رو بگیری. بعد از پرداخت، موجودی کیف پولت شارژ می‌شه.`
       : `To complete payment via ${m ? m.en : method}, send your top-up ID to support @${SUPPORT_USERNAME} for payment details. Your wallet will be credited after payment.`].join('\n');
  return { text, reply_markup: { inline_keyboard: [
    [{ text: s.supportBtn, url: `https://t.me/${SUPPORT_USERNAME}` }],
    [cb(s.pTopups, 'topups'), cb(s.menuBtn, 'menu', 'success')],
  ] } };
}
export function purchasesView(orders = [], lang = 'fa') {
  const s = t(lang), fa = lang === 'fa';
  if (!orders.length) return simpleView(s.purchasesTitle, s.purchasesEmpty, lang);
  const lines = [s.purchasesTitle, ''];
  for (const o of orders) {
    lines.push(`🧾 ${o.id}`, `⭐ ${fa ? o.nameFa : o.nameEn}`,
      `⭐ ${fa ? 'قیمت' : 'Price'}: $${money(o.priceUsd)}${o.priceToman ? ` · ${money(roundToman(o.priceToman), 0)} ${fa ? 'تومان' : 'Toman'}` : ''}`,
      `⭐ ${s.orderStatus}: ${o.status === 'pending_payment' ? s.statusPending : o.status === 'paid' ? s.statusPaid : o.status === 'cancelled' ? s.statusCancelled : o.status}`, '');
  }
  return { text: lines.join('\n').trim(), reply_markup: { inline_keyboard: [[cb(s.profile, 'profile'), cb(s.menuBtn, 'menu', 'success')]] } };
}
export function topupsView(topups = [], lang = 'fa', balance = 0) {
  const s = t(lang), fa = lang === 'fa';
  const lines = [s.topupsTitle, '', `👛 ${fa ? 'موجودی کیف پول' : 'Wallet balance'}: ${money(balance, 0)} ${fa ? 'تومان' : 'Toman'}`, ''];
  if (!topups.length) lines.push(s.topupsEmpty);
  for (const x of topups) lines.push(`🧾 ${x.id}`, `💵 ${money(x.amountToman, 0)} ${fa ? 'تومان' : 'Toman'}${x.stars ? ` · ${x.stars} ⭐` : ''}`,
    `⭐ ${s.orderStatus}: ${x.status === 'paid' ? s.statusPaid : x.status === 'cancelled' ? s.statusCancelled : s.statusPending}`, '');
  return { text: lines.join('\n').trim(), reply_markup: { inline_keyboard: [[cb(s.addFunds, 'addfunds', 'success')], [cb(s.profile, 'profile'), cb(s.menuBtn, 'menu', 'success')]] } };
}
export const promoView = (lang = 'fa') => simpleView(t(lang).promoTitle, t(lang).promoBody, lang);
export const preorderView = (lang = 'fa') => simpleView(t(lang).preorderTitle, t(lang).preorderEmpty, lang);
export const apiKeyView = (lang = 'fa') => simpleView(t(lang).apiKeyTitle, t(lang).apiKeyBody, lang);

export function infoView(lang = 'fa') {
  const s = t(lang);
  return {
    text: [s.infoTitle, '', s.infoBody].join('\n'),
    reply_markup: {
      inline_keyboard: [
        [cb(s.channels, 'channels'), cb(s.help, 'help')],
        [cb(s.settings, 'settings'), cb(s.support, 'support')],
        [cb(s.menuBtn, 'menu', 'success')],
      ],
    },
  };
}

export function inviteView(botUsername, userId, lang = 'fa', count = 0) {
  const s = t(lang);
  const link = `https://t.me/${botUsername}?start=ref_${userId}`;
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('ProBot')}`;
  return {
    text: [s.inviteTitle, '', s.inviteBody, '', link, '', s.inviteCount(count)].join('\n'),
    reply_markup: { inline_keyboard: [[{ text: s.share, url: shareUrl }], [cb(s.menuBtn, 'menu', 'success')]] },
  };
}

export function channelsView(lang = 'fa') {
  const s = t(lang);
  const rows = CHANNELS.map((c) => [{ text: `📣 ${lang === 'fa' ? c.nameFa : c.nameEn}`, url: `https://t.me/${c.username}` }]);
  rows.push([cb(s.menuBtn, 'menu', 'success')]);
  return { text: s.channelsTitle, reply_markup: { inline_keyboard: rows } };
}

export function supportView(lang = 'fa') {
  const s = t(lang);
  return {
    text: [s.supportTitle, '', s.supportBody].join('\n'),
    reply_markup: { inline_keyboard: [[{ text: s.supportBtn, url: `https://t.me/${SUPPORT_USERNAME}` }], [cb(s.menuBtn, 'menu', 'success')]] },
  };
}

export function helpView(lang = 'fa') {
  const s = t(lang);
  return { text: [s.helpTitle, '', s.helpBody].join('\n'), reply_markup: backMenu(lang) };
}

export function settingsView(lang = 'fa') {
  const s = t(lang);
  return {
    text: [s.settingsTitle, '', s.langBtn].join('\n'),
    reply_markup: { inline_keyboard: [[cb(`🌐 ${s.langSwitch}`, 'lang:toggle')], [cb(s.profile, 'profile'), cb(s.menuBtn, 'menu', 'success')]] },
  };
}

const FA_CAT={aihub:'هوش مصنوعی | کلید API',chatgpt:'چت‌جی‌پی‌تی',gemini:'جمنای',capcut:'کپ‌کات',grok:'گراک',claude:'کلاد',spotify:'اسپاتیفای',duolingo:'دولینگو',kling:'کلینگ',suno:'سونو',elevenlabs:'ایلون‌لبز',netflix:'نتفلیکس',veo:'ویو ۳',youtube:'یوتیوب'};
const money=(v,d=2)=>Number(v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
export async function shopAiHubView(lang='fa'){
 const rows=[[cb(lang==='fa'?'☯️ API کلاد و کدکس':'☯️ API CLAUDE & CODEX','shop:sub:claude','primary')]];
 for(let i=0;i<AI_HUB_SUBCATEGORIES.length;i+=2) rows.push(AI_HUB_SUBCATEGORIES.slice(i,i+2).map(c=>cb(`${c.icon} API ${c.name}`,`shop:sub:${c.id}`,'primary')));
 rows.push([cb(t(lang).shopRefresh,'shop:refresh:aihub')]);
 rows.push([cb(lang==='fa'?'⬅️ بازگشت':'⬅️ Back','shop'),cb(lang==='fa'?'🛍 کاتالوگ':'🛍 Catalog','shop')]);
 return {text:lang==='fa'?'🧩 هوش مصنوعی | کلید API\n\nیه سرویس رو انتخاب کن:':'🧩 AI HUB | API KEYS\n\nPick a service:',reply_markup:{inline_keyboard:rows}};
}
export async function shopProductListView(title,products,lang='fa',back='shop',refresh='shop:refresh'){
 const rate=await getUsdToman();
 const rows=products.map(p=>[cb(`${lang==='fa'?p.nameFa:p.nameEn}: ${rate?`${money(roundToman(finalPriceUsd(p)*rate),0)} ${lang==='fa'?'تومان':'Toman'}`:`$${money(finalPriceUsd(p))}`}`,`shop:product:${p.id}`,'success')]);
 if(!products.length) rows.push([cb(lang==='fa'?'هنوز محصولی ثبت نشده':'No products yet','shop:noop')]);
 rows.push([cb(t(lang).shopRefresh,refresh)]);
 rows.push([cb(lang==='fa'?'⬅️ بازگشت':'⬅️ Back',back),cb(lang==='fa'?'🛍 کاتالوگ':'🛍 Catalog','shop')]);
 return {text:title,reply_markup:{inline_keyboard:rows}};
}
export async function shopProductView(p,lang='fa'){
 const fa=lang==='fa', rate=await getUsdToman();
 const lines=[`🧩 ${fa?p.nameFa:p.nameEn}`,'',`⭐ ${fa?'قیمت نهایی':'Final price'}: $${money(finalPriceUsd(p))}${rate?` · ${money(roundToman(finalPriceUsd(p)*rate),0)} ${fa?'تومان':'Toman'}`:''}`,`⭐ ${t(lang).feeNote}`,`⭐ ${fa?'خدمت':'Service'}: ${fa?'فعال‌سازی اشتراک با پرداخت دلاری توسط ما':'Subscription activation service — we pay in USD for you'}`,`⭐ ${fa?'فروخته‌شده':'Sold'}: ${p.sold??0}`,'',`⭐ ${fa?'توضیحات':'Description'}:`,'',fa?p.descriptionFa:p.descriptionEn,'',`⭐ ${fa?'گارانتی':'Warranty'}: ${fa?p.warrantyFa:p.warrantyEn}`,'',`⭐ ${fa?'قالب تحویل':'Issuance format'}:`,'',fa?p.formatFa:p.formatEn];
 for(const d of p.details??[]) lines.push('',`⭐ ${fa?d.labelFa:d.labelEn}: ${fa?d.valueFa:d.valueEn}`);
 return {text:lines.join('\n'),reply_markup:{inline_keyboard:[[cb(t(lang).orderBtn,`shop:order:${p.id}`,'success')],[cb(t(lang).shopRefresh,`shop:refresh:product:${p.id}`)],[cb(fa?'⬅️ بازگشت':'⬅️ Back',p.subcategory?`shop:sub:${p.subcategory}`:`shop:cat:${p.category}`),cb(fa?'🛍 کاتالوگ':'🛍 Catalog','shop')]]}};
}
export async function orderConfirmView(p, lang = 'fa') {
  const fa = lang === 'fa', s = t(lang), rate = await getUsdToman(), price = finalPriceUsd(p);
  const text = [s.orderConfirmTitle, '', `🧩 ${fa ? p.nameFa : p.nameEn}`,
    `⭐ ${fa ? 'قیمت نهایی' : 'Final price'}: $${money(price)}${rate ? ` · ${money(roundToman(price * rate), 0)} ${fa ? 'تومان' : 'Toman'}` : ''}`,
    `⭐ ${s.feeNote}`, '', s.orderConfirmNote].join('\n');
  return { text, reply_markup: { inline_keyboard: [
    [cb(s.orderConfirmBtn, `shop:confirm:${p.id}`, 'success')],
    [cb(s.orderCancelBtn, `shop:product:${p.id}`, 'danger')],
  ] } };
}
export function orderCreatedView(order, lang = 'fa') {
  const fa = lang === 'fa', s = t(lang);
  const text = [s.orderCreatedTitle, '', `🧾 ${s.orderId}: ${order.id}`,
    `⭐ ${fa ? order.nameFa : order.nameEn}`,
    `⭐ ${fa ? 'قیمت نهایی' : 'Final price'}: $${money(order.priceUsd)}${order.priceToman ? ` · ${money(roundToman(order.priceToman), 0)} ${fa ? 'تومان' : 'Toman'}` : ''}`,
    `⭐ ${s.orderStatus}: ${s.statusPending}`, '', s.orderPayNote(order.id)].join('\n');
  return { text, reply_markup: { inline_keyboard: [
    [{ text: s.supportBtn, url: `https://t.me/${SUPPORT_USERNAME}` }],
    [cb(s.purchases, 'purchases'), cb(s.menuBtn, 'menu', 'success')],
  ] } };
}
export function shopView(lang = 'fa') {
  const s = t(lang);
  const rows = [];
  let pair = [];
  for (const c of SHOP_CATEGORIES) {
    const btn = cb(`${c.icon} ${lang==='fa' ? (FA_CAT[c.id] ?? c.name) : c.name}`, `shop:cat:${c.id}`, 'primary');
    if (c.full) {
      if (pair.length) { rows.push(pair); pair = []; }
      rows.push([btn]);
    } else {
      pair.push(btn);
      if (pair.length === 2) { rows.push(pair); pair = []; }
    }
  }
  if (pair.length) rows.push(pair);
  rows.push([cb(s.shopRefresh, 'shop:refresh')]);
  rows.push([cb(s.menuBtn, 'menu', 'success')]);
  return { text: [s.shopTitle, '', s.shopBody].join('\n'), reply_markup: { inline_keyboard: rows } };
}

export function shopCategoryView(category, lang = 'fa', notified = false) {
  const s = t(lang);
  const rows = [
    [cb(notified ? s.shopNotifyOff : s.shopNotify, `shop:notify:${category.id}`, notified ? 'danger' : 'success')],
    [cb(s.shopBack, 'shop'), cb(s.menuBtn, 'menu', 'success')],
  ];
  const lines = [`${category.icon} ${category.name}`, '', s.shopComingSoon];
  if (notified) lines.push('', s.shopNotified);
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

export function creditView(lang = 'fa') {
  const s = t(lang);
  return { text: [s.creditTitle, '', s.creditBody].join('\n'), reply_markup: backMenu(lang) };
}

// Persistent bottom keyboard mirroring the main menu grid.
export function replyKeyboard(lang = 'fa') {
  const s = t(lang);
  return {
    keyboard: [
      [rk(s.catalog, 'success'), rk(s.profile, 'success')],
      [rk(s.addFunds, 'success'), rk(s.purchases, 'success')],
      [rk(s.info, 'success'), rk(s.support, 'success')],
      [rk(s.rates, 'primary')],
    ],
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: lang === 'fa' ? 'از منو انتخاب کن…' : 'Choose from the menu…',
  };
}

export const REPLY_ACTIONS = Object.fromEntries(
  Object.values(STRINGS).flatMap((s) => [
    [s.rates, 'rates'], [s.catalog, 'shop'], [s.shop, 'shop'], [s.addFunds, 'addfunds'],
    [s.credit, 'addfunds'], [s.purchases, 'purchases'], [s.pPurchases, 'purchases'],
    [s.profile, 'profile'], [s.info, 'info'], [s.invite, 'invite'], [s.pInvite, 'invite'],
    [s.channels, 'channels'], [s.support, 'support'], [s.help, 'help'],
    [s.settings, 'settings'], [s.menuBtn, 'menu'],
  ]).concat([
    // Labels from the previous reply keyboard still on users' phones.
    ['👤 پروفایل من', 'profile'], ['🆘 تماس با پشتیبانی', 'support'],
    ['👤 My profile', 'profile'], ['🆘 Contact support', 'support'],
  ]),
);

// ---- Order invoice (پیش‌فاکتور) with payment methods ----
export const PAYMENT_METHODS = [
  { id:'card', fa:'💳 کارت‌به‌کارت', en:'💳 Card to card', style:'primary' },
  { id:'wallet', fa:'👛 خرید با کیف پول', en:'👛 Pay with wallet', style:'success' },
  { id:'stars', fa:'⭐ استارز تلگرام', en:'⭐ Telegram Stars', style:'primary' },
  { id:'usdt', fa:'🟢 تتر (USDT)', en:'🟢 Tether (USDT)', style:'primary' },
  { id:'ton', fa:'🔵 تون (TON)', en:'🔵 Toncoin (TON)', style:'primary' },
  { id:'trx', fa:'🔴 ترون (TRX)', en:'🔴 Tron (TRX)', style:'primary' },
];
// Telegram Stars: approx 1 star = $0.013.
export const STAR_USD = 0.013;
export const starsForUsd = (usd) => Math.max(1, Math.ceil(usd / STAR_USD));
export const starsApprox = starsForUsd;
const durationOf = (p, fa) => /1 year/i.test(p.nameEn) ? (fa?'یک سال':'1 year') : (fa?'یک ماه':'1 month');
export async function invoiceView(p, lang='fa', discount=0, walletBalance=0){
  const fa=lang==='fa', rate=await getUsdToman();
  const usd=Math.round(finalPriceUsd(p)*(1-discount/100)*100)/100;
  const toman=rate?roundToman(usd*rate):null;
  const lines=[fa?'🧾 پیش‌فاکتور سفارش':'🧾 Order invoice','━━━━━━━━━━━━━━━','',
    `📦 ${fa?'پلن انتخابی':'Selected plan'}: ${fa?p.nameFa:p.nameEn}`,
    `⏳ ${fa?'مدت اعتبار':'Duration'}: ${durationOf(p,fa)}`,
    `💵 ${fa?'مبلغ قابل پرداخت':'Amount due'}: ${toman?`${money(toman,0)} ${fa?'تومان':'Toman'} · `:''}$${money(usd)}`,
    ...(discount?[`🏷️ ${fa?'تخفیف اعمال شد':'Discount applied'}: ${discount}٪`]:[]),
    `👛 ${fa?'موجودی کیف پول شما':'Your wallet balance'}: ${money(walletBalance,0)} ${fa?'تومان':'Toman'}`,'',
    `⭐ ${t(lang).feeNote}`,'',
    fa?'👇 جهت پرداخت یا اعمال کد تخفیف، یکی از گزینه‌های زیر را انتخاب نمایید:':'👇 Choose a payment method or apply a discount code:'];
  const rows=PAYMENT_METHODS.map(m=>{
    let label=fa?m.fa:m.en;
    if(m.id==='stars') label+=` (${starsApprox(usd)} ⭐)`;
    if(m.id==='usdt') label+=`: ${money(usd)}`;
    const enough = m.id==='wallet' && toman && walletBalance >= toman;
    if(m.id==='wallet' && !enough) label=fa?`👛 موجودی کیف پول ناکافی است (${money(walletBalance,0)} تومان)`:`👛 Wallet balance insufficient (${money(walletBalance,0)})`;
    return [cb(label,`shop:pay:${m.id}:${p.id}${discount?`:${discount}`:''}`,m.id==='wallet'?(enough?'success':'danger'):m.style)];
  });
  rows.push([cb(fa?'🎁 ثبت کد تخفیف':'🎁 Enter discount code',`shop:promo:${p.id}`,'primary')]);
  rows.push([cb(fa?'❌ انصراف و بازگشت':'❌ Cancel',`shop:product:${p.id}`,'danger')]);
  return {text:lines.join('\n'),reply_markup:{inline_keyboard:rows}};
}
export function promoPromptView(p, lang='fa'){
  const fa=lang==='fa';
  return {text:fa?'🎁 کد تخفیف رو بفرست:':'🎁 Send your discount code:',
    reply_markup:{inline_keyboard:[[cb(fa?'❌ انصراف':'❌ Cancel',`shop:order:${p.id}`,'danger')]]}};
}
export function paymentInstructionsView(order, method, lang='fa'){
  const fa=lang==='fa', s=t(lang);
  const m=PAYMENT_METHODS.find(x=>x.id===method);
  const extra = method==='wallet' && order.status==='paid'
    ? (fa?'✅ از موجودی کیف پولت پرداخت شد و سفارش ثبت شد. فعال‌سازی شروع می‌شود.':'✅ Paid from your wallet balance. Activation will start.')
    : method==='wallet'
    ? (fa?'موجودی کیف پولت کافی نیست؛ اول از «افزایش اعتبار» شارژ کن یا یه روش دیگه انتخاب کن.':'Your wallet balance is insufficient; top up first or pick another method.')
    : (fa?`برای تکمیل پرداخت با «${m?m.fa:method}»، شماره سفارش رو به پشتیبانی @${SUPPORT_USERNAME} بفرست تا اطلاعات پرداخت رو بگیری.\nرمز عبور یا اطلاعات ورود اکانتت رو اینجا نفرست.`
         :`To complete payment via ${m?m.en:method}, send your order ID to support @${SUPPORT_USERNAME} for payment details.\nDo not send your account password or login details here.`);
  const text=[s.orderCreatedTitle,'',`🧾 ${s.orderId}: ${order.id}`,
    `⭐ ${fa?order.nameFa:order.nameEn}`,
    `⭐ ${fa?'مبلغ قابل پرداخت':'Amount due'}: ${order.priceToman?`${money(roundToman(order.priceToman),0)} ${fa?'تومان':'Toman'} · `:''}$${money(order.priceUsd)}`,
    ...(method==='stars'?[`⭐ ${fa?'استارز تقریبی':'Approx. Stars'}: ${starsApprox(order.priceUsd)} ⭐`]:[]),
    `⭐ ${s.orderStatus}: ${order.status==='paid'?s.statusPaid:s.statusPending}`,'',extra].join('\n');
  return {text,reply_markup:{inline_keyboard:[
    [{text:s.supportBtn,url:`https://t.me/${SUPPORT_USERNAME}`}],
    [cb(s.purchases,'purchases'),cb(s.menuBtn,'menu','success')],
  ]}};
}

// ---- Telegram Stars invoice screen (like the reference bot) ----
export function starsInvoiceView(order, lang='fa'){
  const fa=lang==='fa', stars=starsForUsd(order.priceUsd);
  const text=[fa?'🧾 فاکتور پرداخت با استارز تلگرام (Telegram Stars)':'🧾 Telegram Stars payment invoice',
    '━━━━━━━━━━━━━━━','',
    `📦 ${fa?'پلن':'Plan'}: ${fa?order.nameFa:order.nameEn}`,
    `🧾 ${fa?'شماره سفارش':'Order ID'}: ${order.id}`,
    `⭐ ${fa?'تعداد استارز':'Stars'}: ${stars} Stars`,'',
    fa?'💡 بلافاصله پس از پرداخت استارز در تلگرام، سفارش ثبت و فعال‌سازی شروع می‌شود.':'💡 Right after you pay with Stars in Telegram, your order is confirmed and activation starts.','',
    fa?'👇 برای پرداخت روی دکمه زیر کلیک کنید:':'👇 Tap the button below to pay:'].join('\n');
  return {text,reply_markup:{inline_keyboard:[
    [cb(fa?`⭐ پرداخت ${stars} Stars`:`⭐ Pay ${stars} Stars`,`shop:stars:pay:${order.id}`,'success')],
    [cb(fa?'🔄 استعلام وضعیت پرداخت':'🔄 Check payment status',`shop:stars:status:${order.id}`,'primary')],
    [cb(fa?'❌ لغو سفارش':'❌ Cancel order',`shop:stars:cancel:${order.id}`,'danger')],
  ]}};
}
export function starsStatusView(order, lang='fa'){
  const fa=lang==='fa', s=t(lang);
  const status = !order ? (fa?'سفارش پیدا نشد.':'Order not found.')
    : order.status==='paid' ? s.statusPaid
    : order.status==='cancelled' ? s.statusCancelled : s.statusPending;
  const text=[fa?'⭐ وضعیت پرداخت استارز':'⭐ Stars payment status','',
    ...(order?[`🧾 ${s.orderId}: ${order.id}`,`⭐ ${fa?order.nameFa:order.nameEn}`]:[]),
    `⭐ ${s.orderStatus}: ${status}`].join('\n');
  return {text,reply_markup:{inline_keyboard:[
    [cb(s.purchases,'purchases'),cb(s.menuBtn,'menu','success')],
  ]}};
}
