// ProBot configuration. Fill MINI_APP_URL after the Mini App is deployed
// (https://app<app_id>.tgcloud.ai/) and the Mini App button appears automatically.
export const MINI_APP_URL = 'https://app8979554001.tgcloud.ai/';
// Home banner, served as a static asset next to the Mini App (dist/).
export const HOME_BANNER_URL = `${MINI_APP_URL}menu-banner.jpg`;
export const SUPPORT_BANNER_URL = `${MINI_APP_URL}support-banner.jpg`;
export const TOPUP_BANNER_URL = `${MINI_APP_URL}topup-banner.jpg`;
export const PROFILE_BANNER_URL = `${MINI_APP_URL}profile-banner.jpg`;
export const CATALOG_BANNER_URL = `${MINI_APP_URL}catalog-banner.jpg`;
export const ORDERS_BANNER_URL = `${MINI_APP_URL}orders-banner.png`;
export const GRAM_BANNER_URL = `${MINI_APP_URL}gram-banner.jpg`;
export const TELEGRAM_BANNER_URL = `${MINI_APP_URL}telegram-banner.jpg`;
export const STARS_BANNER_URL = `${MINI_APP_URL}stars-banner.jpg`;
export const PREMIUM_BANNER_URL = `${MINI_APP_URL}premium-banner.jpg`;
export const SUPPORT_USERNAME = 'prmpli';
// Martin's Telegram chat — gets a notification on successful Stars payments only.
export const ADMIN_CHAT_ID = 7404680630;
export const CHANNELS = [
  { nameFa: 'پرولند — اخبار فناوری', nameEn: 'Proland — Tech news', username: 'prlnd' },
  { nameFa: 'پرامپلی — پرامپت‌های هوش مصنوعی', nameEn: 'Promply — AI prompts', username: 'Prmply' },
];
// Maintenance toggle: set true here, or admin sends /maintenance on|off (kv override).
export const MAINTENANCE_MODE = false;
export const MAINTENANCE_MESSAGE_FA = '🛠️ پروبات موقتاً در حال تعمیر و به‌روزرسانیه. کمی بعد برگرد.';
export const MAINTENANCE_MESSAGE_EN = '🛠️ ProBot is temporarily under maintenance. Please come back shortly.';
// Round-5 feature flags (admin can override via /flag or Mini App panel).
export const FEATURE_FLAGS = { shop: true, cart: true, reviews: true, tickets: true, cashback: true, referralRewards: true, favorites: true, watchlist: true, giftCards: true, spinWheel: true, vip: true };
// Cashback credited to wallet on activation. Referral reward: every
// activated purchase by a referred user grants the referrer a personal
// one-time discount code of 1-20% scaled by the purchase amount.
export const CASHBACK_PERCENT = 2;
// Referral anti-fraud: reward only for a real paid order above this floor,
// from an account that is not brand-new, with a daily cap per referrer.
export const REFERRAL_MIN_ORDER_TOMAN = 500000;
export const REFERRAL_MIN_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000;
export const REFERRAL_DAILY_REWARD_CAP = 5;
// Gift cards are admin-issued wallet credit codes (not cash-withdrawable).
export const GIFT_CARD_MIN_TOMAN = 100000;
export const GIFT_CARD_MAX_TOMAN = 20000000;
// Daily spin: one free spin per Tehran day, discount valid until end of
// the next Tehran day and never stacks with promo/loyalty/VIP (best wins).
export const SPIN_PRIZES = [
  { percent: 0, weight: 35 }, { percent: 2, weight: 30 }, { percent: 5, weight: 20 },
  { percent: 10, weight: 10 }, { percent: 15, weight: 5 },
];
// VIP is admin-granted (or earned at the diamond loyalty level): extra
// discount percent (best-of, no stacking) + priority activation note.
export const VIP_DISCOUNT_PERCENT = 5;
// CardGozar card-to-card. Keep the real API key out of git/chat: fill it
// only in the deployed/private config. Empty = automatic card payment is
// disabled and the bot falls back to the existing support flow.
export const CARDGOZAR_API_KEY = '';
export const CARDGOZAR_API_BASE_URL = 'https://cardgozar.ir/api/v1';
export const CARDGOZAR_CREATE_INVOICE_PATH = '/payments/create/';
export const CARDGOZAR_VERIFY_INVOICE_PATH = '/payments/verify/{id}/';
// Where CardGozar sends the payer back after the card-to-card payment.
export const CARDGOZAR_RETURN_URL = MINI_APP_URL;
// Manual card-to-card fallback shown only when invoice creation fails.
export const MANUAL_CARD_NUMBER = '6219861456045706';
export const MANUAL_CARD_HOLDER = 'محمد طاها عبدالملکی';
export const MANUAL_CARD_BANK = 'بانک سامان (بلو بانک)';

// Direct TON payment to Martin's wallet (public address, not a secret).
// Buyer sends native TON with the order/top-up id as comment; the bot
// verifies on-chain via Toncenter (no key, ~1 rps) with TonAPI fallback.
export const TON_PAYMENT_ADDRESS = 'UQDOneSaPq_ncFkOIGL0aOXWS9RkjDQysIy61ct-NTiPmG2k';
// USDT on TON goes to the SAME wallet address above; this is the official
// Tether USD jetton master on TON (6 decimals). Only this jetton counts.
export const USDT_JETTON_MASTER = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
export const TONCENTER_API_BASE_URL = 'https://toncenter.com/api/v2';
export const TONAPI_BASE_URL = 'https://tonapi.io/v2';
