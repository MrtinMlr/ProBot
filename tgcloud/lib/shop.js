import { kv } from 'sdk';
import { withLock } from './reliability.js';

// ProShop categories. Activation service: no inventory/stock anywhere;
// products are not live yet, so a category tap lands on a "coming soon"
// screen with a notify-me toggle stored in the Serverless kv store.
export const SHOP_CATEGORIES = [
  { id: 'aihub', icon: '🔑', name: 'API KEYS', nameFa: 'کلید API', full: true },
  { id: 'chatgpt', icon: '🤖', name: 'ChatGPT', nameFa: 'چت‌جی‌پی‌تی' },
  { id: 'gemini', icon: '✨', name: 'Gemini', nameFa: 'جمنای' },
  { id: 'capcut', icon: '✂️', name: 'CapCut', nameFa: 'کپ‌کات' },
  { id: 'grok', icon: '𝕏', name: 'Grok', nameFa: 'گراک' },
  { id: 'claude', icon: '🟠', name: 'Claude', nameFa: 'کلاد' },
  { id: 'spotify', icon: '🎵', name: 'Spotify', nameFa: 'اسپاتیفای' },
  { id: 'duolingo', icon: '🦉', name: 'Duolingo', nameFa: 'دولینگو' },
  { id: 'kling', icon: '🎬', name: 'Kling AI', nameFa: 'کلینگ' },
  { id: 'suno', icon: '🎧', name: 'Suno AI', nameFa: 'سونو' },
  { id: 'elevenlabs', icon: '🎙️', name: 'ElevenLabs', nameFa: 'ایلون‌لبز' },
  { id: 'netflix', icon: '🎞️', name: 'Netflix', nameFa: 'نتفلیکس' },
  { id: 'veo', icon: '📹', name: 'Veo 3', nameFa: 'ویو 3' },
  { id: 'youtube', icon: '▶️', name: 'YouTube', nameFa: 'یوتیوب' },
  { id: 'telegram', icon: '✈️', name: 'Telegram', nameFa: 'تلگرام', full: true },
  { id: 'midjourney', icon: '🎨', name: 'Midjourney', nameFa: 'میدجورنی' },
  { id: 'canva', icon: '🖌️', name: 'Canva', nameFa: 'کانوا' },
  { id: 'perplexity', icon: '🔎', name: 'Perplexity', nameFa: 'پرپلکسیتی' },
  { id: 'cursor', icon: '💻', name: 'Cursor', nameFa: 'کرسر' },
  { id: 'applemusic', icon: '🍎', name: 'Apple Music', nameFa: 'اپل موزیک' },
  { id: 'discord', icon: '🎮', name: 'Discord', nameFa: 'دیسکورد' },
  { id: 'notion', icon: '📝', name: 'Notion', nameFa: 'نوشن' },
  { id: 'grammarly', icon: '✍️', name: 'Grammarly', nameFa: 'گرامرلی' },
  { id: 'linkedin', icon: '💼', name: 'LinkedIn', nameFa: 'لینکدین', full: true },
  { id: 'x', icon: '𝕏', name: 'X (Twitter)', nameFa: 'ایکس (توییتر)' },
  { id: 'facebook', icon: '📘', name: 'Facebook', nameFa: 'فیسبوک' },
  { id: 'tiktok', icon: '🎵', name: 'TikTok', nameFa: 'تیک‌تاک' },
  { id: 'kick', icon: '🟢', name: 'Kick', nameFa: 'کیک' },
  { id: 'twitch', icon: '🟣', name: 'Twitch', nameFa: 'توییچ' },
  { id: 'tradingview', icon: '📈', name: 'TradingView', nameFa: 'تریدینگ‌ویو' },
  { id: 'figma', icon: '🎨', name: 'Figma', nameFa: 'فیگما' },
  { id: 'inshot', icon: '🎞️', name: 'InShot', nameFa: 'اینشات' },
  { id: 'adobe', icon: '🅰️', name: 'Adobe', nameFa: 'ادوبی' },
  { id: 'microsoft365', icon: '🪟', name: 'Microsoft 365', nameFa: 'مایکروسافت 365' },
  { id: 'googleone', icon: '☁️', name: 'Google One', nameFa: 'گوگل وان' },
  { id: 'youtubemusic', icon: '🎧', name: 'YouTube Music', nameFa: 'یوتیوب موزیک' },
  { id: 'soundcloud', icon: '☁️', name: 'SoundCloud', nameFa: 'ساوندکلاد' },
  { id: 'lovable', icon: '💜', name: 'Lovable', nameFa: 'لاوابل' },
  { id: 'muse', icon: '✨', name: 'Muse', nameFa: 'میوز' },
  { id: 'antigravity', icon: '🚀', name: 'Antigravity', nameFa: 'آنتی‌گراویتی' },
  { id: 'huggingface', icon: '🤗', name: 'Hugging Face', nameFa: 'هاگینگ‌فیس' },
  { id: 'vn-usa', icon: '🇺🇸', name: 'USA', nameFa: 'آمریکا' },
  { id: 'vn-germany', icon: '🇩🇪', name: 'Germany', nameFa: 'آلمان' },
  { id: 'vn-turkey', icon: '🇹🇷', name: 'Turkey', nameFa: 'ترکیه' },
  { id: 'vn-italy', icon: '🇮🇹', name: 'Italy', nameFa: 'ایتالیا' },
  { id: 'vn-uk', icon: '🇬🇧', name: 'United Kingdom', nameFa: 'انگلیس' },
  { id: 'vn-france', icon: '🇫🇷', name: 'France', nameFa: 'فرانسه' },
  { id: 'vn-netherlands', icon: '🇳🇱', name: 'Netherlands', nameFa: 'هلند' },
  { id: 'vn-uae', icon: '🇦🇪', name: 'UAE', nameFa: 'امارات' },
  { id: 'vn-canada', icon: '🇨🇦', name: 'Canada', nameFa: 'کانادا' },
  { id: 'vn-spain', icon: '🇪🇸', name: 'Spain', nameFa: 'اسپانیا' },
  { id: 'coin-ton', icon: '💎', name: 'Gram (TON)', nameFa: 'گرام(تون)' },
  { id: 'coin-usdt', icon: '🟢', name: 'Tether (USDT)', nameFa: 'تتر (USDT)' },
  { id: 'coin-btc', icon: '₿', name: 'Bitcoin (BTC)', nameFa: 'بیت‌کوین (BTC)' },
  { id: 'coin-eth', icon: 'Ξ', name: 'Ethereum (ETH)', nameFa: 'اتریوم (ETH)' },
  { id: 'coin-trx', icon: '🔺', name: 'Tron (TRX)', nameFa: 'ترون (TRX)' },
  { id: 'coin-bnb', icon: '🟡', name: 'BNB', nameFa: 'بی‌ان‌بی (BNB)' },
  { id: 'coin-sol', icon: '◎', name: 'Solana (SOL)', nameFa: 'سولانا (SOL)' },
  { id: 'coin-doge', icon: 'Ð', name: 'Dogecoin (DOGE)', nameFa: 'دوج‌کوین (DOGE)' },
  { id: 'coin-xrp', icon: '✕', name: 'XRP', nameFa: 'ریپل (XRP)' },
  { id: 'coin-ltc', icon: 'Ł', name: 'Litecoin (LTC)', nameFa: 'لایت‌کوین (LTC)' },
];

export const shopCategory = (id) => SHOP_CATEGORIES.find((c) => c.id === id) ?? null;

// Catalog navigation: groups -> brands (SHOP_CATEGORIES) -> plans.
// API keys live inside the AI group as its first full-width green button.
export const SHOP_GROUPS = [
  { id: 'ai', icon: '🤖', name: 'AI', nameFa: 'هوش مصنوعی', brands: ['chatgpt','claude','gemini','grok','perplexity','cursor','lovable','antigravity','huggingface','muse','midjourney','kling','suno','elevenlabs','veo'] },
  // Entertainment brands live at the end of Social (Martin, 2026-12-24);
  // there is no separate Entertainment group.
  { id: 'social', icon: '🌐', name: 'Social', nameFa: 'شبکه اجتماعی', brands: ['youtube','telegram','discord','linkedin','x','facebook','tiktok','kick','twitch','spotify','netflix','applemusic','youtubemusic','soundcloud'] },
  { id: 'tools', icon: '🛠️', name: 'Tools', nameFa: 'ابزارها', brands: ['notion','canva','duolingo','capcut','grammarly','tradingview','figma','inshot','adobe','microsoft365','googleone'] },
  { id: 'virtualnumbers', icon: '📱', name: 'Virtual Numbers', nameFa: 'شماره مجازی', brands: ['vn-usa','vn-germany','vn-turkey','vn-italy','vn-uk','vn-france','vn-netherlands','vn-uae','vn-canada','vn-spain'] },
  // Crypto (Martin, 2026-12-27): rial payment, manual delivery to the
  // customer's wallet after payment. No hot wallet / auto transfer.
  { id: 'crypto', icon: '🪙', name: 'Crypto', nameFa: 'ارز دیجیتال', brands: ['coin-ton','coin-usdt','coin-btc','coin-eth','coin-trx','coin-bnb','coin-sol','coin-doge','coin-xrp','coin-ltc'] },
];
export const shopGroup = (id) => SHOP_GROUPS.find((g) => g.id === id) ?? null;
export const groupOfBrand = (brandId) => SHOP_GROUPS.find((g) => g.brands.includes(brandId)) ?? null;
export const brandsInGroup = (groupId) => (shopGroup(groupId)?.brands ?? []).map(shopCategory).filter(Boolean);
export const groupProducts = (groupId) => {
  const brands = new Set(shopGroup(groupId)?.brands ?? []);
  return SHOP_PRODUCTS.filter((p) => brands.has(p.category));
};

// 10% service margin on top of the official list price (Martin, 2026-12-24).
export const SERVICE_MARGIN = 0.10;
// Telegram Stars: fixed price, 5,000 Toman each (Martin, 2026-12-25).
export const STARS_TOMAN_EACH = 5000;
// Gram (TON): fixed price, 250,000 Toman each (Martin, 2026-12-25).
export const GRAM_TOMAN_EACH = 250000;
// Telegram Premium: fixed Toman prices (Martin, 2026-12-25):
// 3 months 4,000,000 / 6 months 5,500,000 / 1 year 10,000,000.
export const PREMIUM_TOMAN_PRICES = { 'tg-premium-3m': 4000000, 'tg-premium-6m': 5500000, 'tg-premium-12m': 10000000 };
export const isStarsProduct = (product) => product?.subcategory === 'tg-stars' && Number(product?.starsAmount) > 0;
export const isGramProduct = (product) => product?.subcategory === 'tg-ton' && Number(product?.tonAmount) > 0;
export const isPremiumProduct = (product) => product?.subcategory === 'tg-premium' && Number(PREMIUM_TOMAN_PRICES[product?.id]) > 0;
export const isFixedTomanProduct = (product) => Number(product?.priceTomanOverride) > 0 || isStarsProduct(product) || isGramProduct(product) || isPremiumProduct(product);
// Undiscounted fixed Toman price, or null for rate-priced products.
export const fixedTomanPrice = (product) => Number(product?.priceTomanOverride) > 0 ? Math.round(Number(product.priceTomanOverride)) : isPremiumProduct(product) ? PREMIUM_TOMAN_PRICES[product.id]
  : isGramProduct(product) ? product.tonAmount * GRAM_TOMAN_EACH
  : isStarsProduct(product) ? product.starsAmount * STARS_TOMAN_EACH : null;
export const isTelegramProduct = (product) => product?.category === 'telegram';
export const isCryptoProduct = (product) => product?.subcategory === 'crypto' && !!product?.cryptoSymbol;
export const CRYPTO_COINS = [
  { id:'coin-ton', symbol:'TON', nameFa:'گرام(تون)', nameEn:'Gram (TON)' },
  { id:'coin-usdt', symbol:'USDT', nameFa:'تتر (USDT)', nameEn:'Tether (USDT)' },
  { id:'coin-btc', symbol:'BTC', nameFa:'بیت‌کوین (BTC)', nameEn:'Bitcoin (BTC)' },
  { id:'coin-eth', symbol:'ETH', nameFa:'اتریوم (ETH)', nameEn:'Ethereum (ETH)' },
  { id:'coin-trx', symbol:'TRX', nameFa:'ترون (TRX)', nameEn:'Tron (TRX)' },
  { id:'coin-bnb', symbol:'BNB', nameFa:'بی‌ان‌بی (BNB)', nameEn:'BNB' },
  { id:'coin-sol', symbol:'SOL', nameFa:'سولانا (SOL)', nameEn:'Solana (SOL)' },
  { id:'coin-doge', symbol:'DOGE', nameFa:'دوج‌کوین (DOGE)', nameEn:'Dogecoin (DOGE)' },
  { id:'coin-xrp', symbol:'XRP', nameFa:'ریپل (XRP)', nameEn:'XRP' },
  { id:'coin-ltc', symbol:'LTC', nameFa:'لایت‌کوین (LTC)', nameEn:'Litecoin (LTC)' },
];
// Generic destination-wallet check (networks differ): one token, no
// spaces, plausible length. Admin verifies network/address before sending.
export const normalizeCryptoWallet = (v) => { const s=String(v??'').trim(); return /^[A-Za-z0-9:_-]{20,140}$/.test(s) ? s : null; };
// Coin amount the customer receives for a USD-denominated pack, at the
// live coin price locked into the order. Null = no live price, fail closed.
export const cryptoAmountFor = (product, rates) => {
  if (!isCryptoProduct(product)) return null;
  const px = product.cryptoSymbol === 'TON' ? rates?.tonUsd : rates?.cryptoUsd?.[product.cryptoSymbol];
  return Number(px) > 0 && Number(product.priceUsd) > 0 ? product.priceUsd / Number(px) : null;
};
// Stars/Gram/Premium are fixed-Toman (above); paying for them in TON,
// USDT or Stars converts the fixed Toman price at the live rate at order
// time. Never hardcode a TON/USD value here (it was stale at $1.60 while
// the market was ~$0.73).
export const basePriceTon = (product, tonUsd) => {
  if (!isTelegramProduct(product)) return null;
  if (Number(product.tonAmount) > 0) return Number(product.tonAmount);
  return Number(tonUsd) > 0 && Number(product.priceUsd) > 0 ? product.priceUsd / tonUsd : null;
};
export const finalPriceTon = (product, tonUsd, discount = 0) => {
  if (isFixedTomanProduct(product)) return null; // Stars/Gram/Premium are fixed-Toman, not TON-priced
  const base = basePriceTon(product, tonUsd);
  if (base == null) return null;
  const d = Math.min(90, Math.max(0, Number(discount) || 0));
  return Math.round(base * (1 + SERVICE_MARGIN) * (1 - d / 100) * 10000) / 10000;
};
export const finalPriceUsd = (product, tonUsd = null) => {
  if (Number(product?.priceTomanOverride) > 0 || isGramProduct(product) || isPremiumProduct(product)) return null; // fixed Toman; USD only via live rate where needed
  if (Number(product?.tonAmount) > 0)
    return Number(tonUsd) > 0 ? Math.round(product.tonAmount * tonUsd * (1 + SERVICE_MARGIN) * 100) / 100 : null;
  return Math.round(product.priceUsd * (1 + SERVICE_MARGIN) * 100) / 100;
};
// Rates bundle: { usdToman, tonUsd, tonToman }; a plain number is legacy usdToman.
export const normalizeRates = (rates) => typeof rates === 'number'
  ? { usdToman: rates, tonUsd: null, tonToman: null }
  : { usdToman: rates?.usdToman ?? null, tonUsd: rates?.tonUsd ?? null,
      tonToman: rates?.tonToman ?? (rates?.tonUsd && rates?.usdToman ? rates.tonUsd * rates.usdToman : null), cryptoUsd: rates?.cryptoUsd ?? null };
export const priceTomanFor = (product, rates, discount = 0) => {
  if (isFixedTomanProduct(product)) {
    const d = Math.min(90, Math.max(0, Number(discount) || 0));
    return Math.round(fixedTomanPrice(product) * (1 - d / 100));
  }
  const r = normalizeRates(rates);
  if (isTelegramProduct(product)) {
    const ton = finalPriceTon(product, r.tonUsd);
    return ton == null || !r.tonToman ? null : discountedToman(ton, r.tonToman, discount);
  }
  return discountedToman(finalPriceUsd(product, r.tonUsd), r.usdToman, discount);
};
// Toman prices are EXACT (Martin, 2026-12-24): USD x live free-market
// rate, rounded only to the nearest single Toman. No 100k rounding.
export const roundToman = (v) => v==null?null:Math.round(v);
export const discountedToman = (baseUsd, rate, discount=0) => {
  if(!rate) return null;
  const base = roundToman(baseUsd*rate);
  const d = Math.min(90, Math.max(0, Number(discount)||0));
  if(!d) return base;
  return Math.floor(base*(1-d/100));
};
// Discount codes. Structure per code (all fields optional except percent):
// { CODE: { percent, expiresAt: '2027-01-01' | epochMs, maxUses, perUserLimit, minUsd } }
// A plain number is still accepted as percent for backward compatibility.
// Empty until Martin adds codes.
export const DISCOUNT_CODES = {};
export const normalizeDiscount = (entry) => entry == null ? null
  : typeof entry === 'number' ? { percent: entry } : entry;
export const discountEntry = (code) => normalizeDiscount(DISCOUNT_CODES[String(code??'').trim().toUpperCase()]);
export const discountPercent = (code) => Math.min(90, Math.max(0, Number(discountEntry(code)?.percent) || 0));
// Pure validation (expiry/minimum); usage limits are enforced against kv counters.
export function validateDiscount(code, { now = Date.now(), priceUsd = null } = {}) {
  const e = discountEntry(code);
  if (!e || !(Number(e.percent) > 0)) return { ok: false, reason: 'invalid', percent: 0 };
  const exp = e.expiresAt ? (typeof e.expiresAt === 'number' ? e.expiresAt : Date.parse(e.expiresAt)) : null;
  if (exp && now > exp) return { ok: false, reason: 'expired', percent: 0 };
  if (e.minUsd && priceUsd != null && priceUsd < e.minUsd) return { ok: false, reason: 'min', percent: 0, minUsd: e.minUsd };
  return { ok: true, percent: Math.min(90, Number(e.percent)), entry: e };
}
const usesKey = (code) => `discount-uses:${String(code).trim().toUpperCase()}`;
const userUsesKey = (code, uid) => `discount-uses:${String(code).trim().toUpperCase()}:${uid}`;
// Personal one-time discount codes (referral rewards). Stored in kv by
// code; owner-only, reserved by the first pending order that uses the
// code, consumed only when that order is actually paid.
export const normalizeDiscountCode = (code) => String(code ?? '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
const personalKey = (code) => `personal-discount:${normalizeDiscountCode(code)}`;
export async function personalDiscountEntry(code) {
  const c = normalizeDiscountCode(code);
  if (!/^(REF|WINBACK|PROMO)-/.test(c)) return null;
  try { const v = await kv.get(personalKey(c)); return v && typeof v === 'object' ? { ...v, code: c } : null; }
  catch { return null; }
}
export async function createPersonalDiscountCode({ code, percent, ownerId, expiresAt = null, source = null }) {
  const c = normalizeDiscountCode(code);
  const pct = Math.min(20, Math.max(1, Math.round(Number(percent) || 0)));
  if (!/^(REF|WINBACK|PROMO)-/.test(c) || !ownerId) return null;
  const existing = await personalDiscountEntry(c);
  if (existing) return existing.ownerId === ownerId ? existing : null;
  const entry = { code: c, percent: pct, ownerId, source, status: 'active',
    createdAt: Date.now(), expiresAt, reservedByOrderId: null, usedByOrderId: null, usedAt: null };
  try { await kv.set(personalKey(c), entry); } catch { return null; }
  return entry;
}
const adminDiscountKey=(code)=>`admin-discount:${normalizeDiscountCode(code)}`;
export async function adminDiscountEntry(code){const c=normalizeDiscountCode(code);if(!c||/^(REF|WINBACK|PROMO)-/.test(c))return null;try{const v=await kv.get(adminDiscountKey(c));return v&&typeof v==='object'?{...v,code:c}:null}catch{return null}}
export async function createAdminDiscountCode({code,percent,days=30,maxUses=0,perUserLimit=1,by=null}={}){
 const c=normalizeDiscountCode(code);const pct=Math.round(Number(percent)||0);
 if(!/^[A-Z0-9][A-Z0-9-]{2,39}$/.test(c)||pct<1||pct>90)return null;
 const locked=await withLock(`discount:${c}`,async()=>{
  if(await adminDiscountEntry(c))return null;
  const entry={code:c,percent:pct,createdAt:Date.now(),createdBy:by,expiresAt:days>0?Date.now()+Math.min(3650,days)*86400000:null,maxUses:Math.max(0,Math.floor(Number(maxUses)||0))||null,perUserLimit:Math.max(0,Math.floor(Number(perUserLimit)||0))||null,active:true};
  await kv.set(adminDiscountKey(c),entry);
  const listLock=await withLock('admin-discount-codes',async()=>{
    const v=await kv.get('admin-discount-codes');
    if(v!=null&&!Array.isArray(v))return false;
    const arr=Array.isArray(v)?v:[];
    if(!arr.includes(c)){arr.unshift(c);await kv.set('admin-discount-codes',arr.slice(0,500));}
    return true;
  },{retries:25});
  return listLock.ok?entry:null;
 },{retries:25});
 return locked.ok?locked.value:null;
}
export async function deleteAdminDiscountCode(code){
 const c=normalizeDiscountCode(code);if(!c||/^(REF|WINBACK|PROMO)-/.test(c))return false;
 const locked=await withLock(`discount:${c}`,async()=>{
  const existing=await adminDiscountEntry(c);if(!existing)return false;
  // Disable first: from here the code cannot validate even if a later
  // step fails; no step error is swallowed, and a retry resumes cleanup
  // because the disabled record still exists until the final delete.
  try{await kv.set(adminDiscountKey(c),{...existing,active:false,deletedAt:Date.now()})}catch{return false}
  try{await saveReservations(c,[])}catch{return false}
  const listLock=await withLock('admin-discount-codes',async()=>{
   const v=await kv.get('admin-discount-codes');
   if(v!=null&&!Array.isArray(v))return false;
   await kv.set('admin-discount-codes',(Array.isArray(v)?v:[]).filter(x=>x!==c));return true;
  },{retries:25});
  if(!listLock.ok||listLock.value!==true)return false;
  try{if(typeof kv.delete==='function')await kv.delete(adminDiscountKey(c))}catch{return false}
  return true;
 },{retries:25});
 return locked.ok&&locked.value===true;
}
export async function listAdminDiscountCodes(){try{const list=await kv.get('admin-discount-codes');const codes=Array.isArray(list)?list:[];const out=[];for(const c of codes.slice(0,100)){const e=await adminDiscountEntry(c);if(e)out.push({...e,uses:Number(await kv.get(usesKey(c)).catch(()=>0)||0),reserved:(await discountReservations(c)).length})}return out}catch{return[]}}
export async function validateDiscountForUser(code, userId, opts = {}) {
  const statik = validateDiscount(code, opts);
  if (statik.ok) return statik;
  const admin=await adminDiscountEntry(code);
  if(admin&&admin.active!==false&&Number(admin.percent)>0){
    if(admin.expiresAt&&(opts.now??Date.now())>admin.expiresAt)return{ok:false,reason:'expired',percent:0};
    const lim=await checkDiscountLimits(code,userId,opts);if(!lim.ok)return{ok:false,reason:lim.reason,percent:0};
    return{ok:true,percent:Math.min(90,Number(admin.percent)),entry:admin,admin:true};
  }
  const e = await personalDiscountEntry(code);
  if (!e || !(Number(e.percent) > 0)) return { ok: false, reason: 'invalid', percent: 0 };
  if (e.ownerId !== userId) return { ok: false, reason: 'not_yours', percent: 0 };
  if (e.status === 'used') return { ok: false, reason: 'exhausted', percent: 0 };
  if (e.status !== 'active') return { ok: false, reason: 'invalid', percent: 0 };
  if (e.expiresAt && (opts.now ?? Date.now()) > e.expiresAt) return { ok: false, reason: 'expired', percent: 0 };
  if (e.reservedByOrderId && e.reservedByOrderId !== opts.orderId) return { ok: false, reason: 'reserved', percent: 0 };
  return { ok: true, percent: Math.min(20, Number(e.percent)), entry: e, personal: true };
}

const reservationsKey=(code)=>`discount-reservations:${normalizeDiscountCode(code)}`;
export async function discountReservationsResult(code){
 try{const v=await kv.get(reservationsKey(code),{consistent:true});const now=Date.now();
  if(v==null)return{items:[],error:false};
  if(!Array.isArray(v))return{items:[],error:true};
  return{items:v.filter(x=>x&&x.orderId&&(!x.expiresAt||x.expiresAt>now)),error:false};
 }catch{return{items:[],error:true}}
}
export async function discountReservations(code){return (await discountReservationsResult(code)).items}
// Active reservations are NEVER pruned by count: dropping one silently
// corrupts quota counting (audit P0). Expired ones are filtered on read;
// if active reservations alone exceed the KV byte budget, saving fails
// closed and reserveDiscount refuses instead of losing quota state.
// Each reservation also gets an independent per-order record (TTL 24h)
// so it survives even if the list value is damaged.
const reservationRecordKey=(code,orderId)=>`discount-reservation:${normalizeDiscountCode(code)}:${orderId}`;
async function saveReservations(code,list){
 const now=Date.now();
 const active=list.filter(x=>x&&x.orderId&&(!x.expiresAt||x.expiresAt>now));
 if(new TextEncoder().encode(JSON.stringify(active)).length>48000)throw new Error('RESERVATIONS_TOO_LARGE');
 await kv.set(reservationsKey(code),active);
}
// Reserve quota at pending-order creation (not only payment): several
// pending orders can no longer each claim a maxUses=1 / per-user code.
// Reservation expires with the pending order (24h) and is released on
// cancel/expire, converted to a consumed use on payment.
export async function reserveDiscount(code,userId,orderId){
 const personal=await personalDiscountEntry(code);
 if(personal)return reservePersonalDiscount(code,userId,orderId);
 const e=discountEntry(code)||await adminDiscountEntry(code);
 if(!e||e.active===false)return false;
 const locked=await withLock(`discount:${normalizeDiscountCode(code)}`,async()=>{
  const rr=await discountReservationsResult(code);if(rr.error)return false;
  const list=rr.items;
  if(list.some(x=>x.orderId===orderId))return true;
  const uses=Number(await kv.get(usesKey(code))||0);
  const userUses=Number(await kv.get(userUsesKey(code,userId))||0);
  if(e.maxUses&&uses+list.length>=e.maxUses)return false;
  if(e.perUserLimit&&userUses+list.filter(x=>x.userId===userId).length>=e.perUserLimit)return false;
  const rec={orderId,userId,at:Date.now(),expiresAt:Date.now()+86400000};
  list.push(rec);
  try{await saveReservations(code,list)}catch{return false}
  try{await kv.set(reservationRecordKey(code,orderId),rec,{ttl:86400})}catch{}
  return true;
 },{retries:25});
 return locked.ok&&locked.value===true;
}
export async function releaseDiscount(code,orderId){
 const personal=await personalDiscountEntry(code);
 if(personal)return releasePersonalDiscount(code,orderId);
 const locked=await withLock(`discount:${normalizeDiscountCode(code)}`,async()=>{
  const rr=await discountReservationsResult(code);if(rr.error)return false;
  const list=rr.items;const next=list.filter(x=>x.orderId!==orderId);
  if(next.length!==list.length)await saveReservations(code,next);
  try{await kv.delete(reservationRecordKey(code,orderId))}catch{}
  return true;
 },{retries:25});
 return locked.ok&&locked.value===true;
}
export async function reservePersonalDiscount(code, userId, orderId) {
  const e = await personalDiscountEntry(code);
  if (!e) return true; // static code: nothing to reserve
  if (e.ownerId !== userId || e.status !== 'active') return false;
  if (e.reservedByOrderId && e.reservedByOrderId !== orderId) return false;
  if (e.reservedByOrderId === orderId) return true;
  try { await kv.set(personalKey(code), { ...e, reservedByOrderId: orderId }); return true; }
  catch { return false; }
}
export async function releasePersonalDiscount(code, orderId) {
  const e = await personalDiscountEntry(code);
  if (!e || e.status !== 'active' || e.reservedByOrderId !== orderId) return false;
  try { await kv.set(personalKey(code), { ...e, reservedByOrderId: null }); return true; }
  catch { return false; }
}
// Check maxUses / perUserLimit without consuming.
export async function checkDiscountLimits(code, userId, opts={}) {
  const personal = await personalDiscountEntry(code);
  if (personal) {
    const v = await validateDiscountForUser(code, userId);
    return v.ok ? { ok: true } : { ok: false, reason: v.reason };
  }
  const e = discountEntry(code) || await adminDiscountEntry(code); if (!e || e.active===false) return { ok: false, reason: 'invalid' };
  try {
    const rr=await discountReservationsResult(code);if(rr.error)return{ok:false,reason:'error'};
    const reservations=rr.items.filter(x=>x.orderId!==opts.orderId);
    if (e.maxUses && Number(await kv.get(usesKey(code)) || 0)+reservations.length >= e.maxUses) return { ok: false, reason: 'exhausted' };
    if (e.perUserLimit && Number(await kv.get(userUsesKey(code, userId)) || 0)+reservations.filter(x=>x.userId===userId).length >= e.perUserLimit) return { ok: false, reason: 'perUser' };
  } catch { return { ok: false, reason: 'error' }; }
  return { ok: true };
}
// Consume one use. Called ONLY when an order is actually paid (never when
// the code is merely applied), idempotent by payment ref (order id) so a
// retried payment confirmation cannot burn quota twice.
export async function redeemDiscount(code, userId, ref = null) {
  if (!code) return false;
  try {
    const claimKey = ref ? `discount-redeemed:${ref}` : null;
    if (claimKey && await kv.get(claimKey)) return true;
    const personal = await personalDiscountEntry(code);
    if (personal) {
      if (personal.ownerId !== userId) return false;
      if (personal.status === 'used') return personal.usedByOrderId === ref;
      if (personal.status !== 'active') return false;
      await kv.set(personalKey(code), { ...personal, status: 'used', usedByOrderId: ref, usedAt: Date.now(), reservedByOrderId: null });
      if (claimKey) await kv.set(claimKey, normalizeDiscountCode(code));
      return true;
    }
    const locked=await withLock(`discount:${normalizeDiscountCode(code)}`,async()=>{
      if(claimKey&&await kv.get(claimKey))return true;
      const e=discountEntry(code)||await adminDiscountEntry(code);if(!e||e.active===false)return false;
      const rr=await discountReservationsResult(code);if(rr.error)return false;
      const reservations=rr.items;
      const others=reservations.filter(x=>x.orderId!==ref);
      const uses=Number(await kv.get(usesKey(code))||0);
      const userUses=Number(await kv.get(userUsesKey(code,userId))||0);
      if(e.maxUses&&uses+others.length>=e.maxUses)return false;
      if(e.perUserLimit&&userUses+others.filter(x=>x.userId===userId).length>=e.perUserLimit)return false;
      if(typeof kv.incr==='function'){await kv.incr(usesKey(code),1);await kv.incr(userUsesKey(code,userId),1)}
      else{await kv.set(usesKey(code),uses+1);await kv.set(userUsesKey(code,userId),userUses+1)}
      await saveReservations(code,others);
      if(ref)try{await kv.delete(reservationRecordKey(code,ref))}catch{}
      if(claimKey)await kv.set(claimKey,normalizeDiscountCode(code));
      return true;
    },{retries:25});
    return locked.ok&&locked.value===true;
  } catch { return false; }
}

const notifyKey = (categoryId, userId) => `shop-notify:${categoryId}:${userId}`;

export async function isNotified(categoryId, userId) {
  try { return (await kv.get(notifyKey(categoryId, userId))) === 1; } catch { return false; }
}

// Toggle honestly: callers must not claim success when KV read/write fails.
// Returns { ok, notified, error? }; on failure `notified` is the last known
// state (or null when even the current state could not be read).
export async function toggleNotify(categoryId, userId) {
  let current;
  try { current = (await kv.get(notifyKey(categoryId, userId))) === 1; }
  catch { return { ok: false, notified: null, error: true }; }
  const next = !current;
  try { await kv.set(notifyKey(categoryId, userId), next ? 1 : 0); }
  catch { return { ok: false, notified: current, error: true }; }
  return { ok: true, notified: next };
}

export const AI_HUB_SUBCATEGORIES = [
  { id:'openai', icon:'🤖', name:'OpenAI', nameFa:'اوپن‌ای‌آی' },
  { id:'google', icon:'✨', name:'Google', nameFa:'گوگل' },
  { id:'anthropic', icon:'🟠', name:'Anthropic', nameFa:'آنتروپیک' },
  { id:'deepseek', icon:'🐳', name:'DeepSeek', nameFa:'دیپ‌سیک' },
  { id:'alibaba', icon:'🟣', name:'Alibaba', nameFa:'علی‌بابا' },
  { id:'zai', icon:'🧠', name:'Z.ai', nameFa:'زد.ای‌آی' },
  { id:'minimax', icon:'🔷', name:'MiniMax', nameFa:'مینی‌مکس' },
  { id:'meta', icon:'♾️', name:'Meta', nameFa:'متا' },
  { id:'xai', icon:'𝕏', name:'xAI', nameFa:'ایکس‌ای‌آی' },
  { id:'moonshot', icon:'🌙', name:'Moonshot AI', nameFa:'مون‌شات' },
  { id:'mistral', icon:'🟧', name:'Mistral AI', nameFa:'میسترال' },
  { id:'cohere', icon:'🟢', name:'Cohere', nameFa:'کوهیر' },
];
export const aiSubcategory = (id) => AI_HUB_SUBCATEGORIES.find(c=>c.id===id) ?? null;
// Only companies that actually have API products are shown.
export const aiHubSubcategories = () => AI_HUB_SUBCATEGORIES.filter(c =>
  SHOP_PRODUCTS.some(p => p.subcategory === c.id));

// Martin fills his own catalog here. Fields:
// { id, category, subcategory?, nameFa, nameEn, priceUsd, sold,
//   descriptionFa, descriptionEn, warrantyFa, warrantyEn, formatFa, formatEn,
//   details: [{labelFa,labelEn,valueFa,valueEn}] }
// Official US list prices checked 2026-12-23 (see report). Reference only:
// Activation service (we pay in USD for the client). Toman = USD x live rate.
const POPULAR_SET = new Set(['chatgpt-plus','claude-pro','tg-premium-12m','google-ai-pro','spotify-individual','netflix-standard','youtube-individual','midjourney-basic','canva-pro','perplexity-pro','cursor-plus','discord-nitro','grok-plus','capcut-pro']);
const NEW_SET = new Set(['tg-premium-3m','tg-premium-6m','tg-premium-12m','midjourney-basic','perplexity-pro','cursor-plus','linkedin-career']);
export const durationMonthsOf = (nameEn) => /12 months|1 year/i.test(nameEn) ? 12 : /6 months/i.test(nameEn) ? 6 : /3 months/i.test(nameEn) ? 3 : 1;
// Clean product copy (Martin, 2026-12-24): one relevant line per brand on
// top; short fixed warranty/activation note at the bottom. No fee lectures.
const CATEGORY_DESC = {
  chatgpt: ['دسترسی به مدل‌های پیشرفته OpenAI برای چت، کدنویسی و تحلیل.', 'Access to advanced OpenAI models for chat, coding and analysis.'],
  claude: ['دستیار هوشمند Anthropic برای متن، کدنویسی و کارهای طولانی.', 'Anthropic assistant for writing, coding and long tasks.'],
  gemini: ['هوش مصنوعی گوگل برای چت، تصویر و ویدیو.', 'Google AI for chat, images and video.'],
  grok: ['هوش مصنوعی xAI با دسترسی به داده‌های زنده ایکس.', 'xAI assistant with live X data.'],
  perplexity: ['جستجوی هوشمند با پاسخ منبع‌دار.', 'AI search with sourced answers.'],
  cursor: ['ویرایشگر کد هوشمند برای برنامه‌نویسی سریع‌تر.', 'AI code editor for faster programming.'],
  lovable: ['ساخت وب‌سایت و اپ با هوش مصنوعی.', 'Build websites and apps with AI.'],
  antigravity: ['محیط کدنویسی ایجنتی گوگل.', "Google's agentic coding environment."],
  huggingface: ['دسترسی به مدل‌ها و ابزارهای هوش مصنوعی متن‌باز.', 'Access to open AI models and tools.'],
  muse: ['دستیار هوش مصنوعی متا.', "Meta's AI assistant."],
  midjourney: ['ساخت تصویر هنری با هوش مصنوعی.', 'AI art and image generation.'],
  kling: ['ساخت ویدیو با هوش مصنوعی.', 'AI video generation.'],
  suno: ['ساخت آهنگ با هوش مصنوعی.', 'AI music generation.'],
  elevenlabs: ['تولید صدا و دوبله با هوش مصنوعی.', 'AI voice generation and dubbing.'],
  veo: ['ساخت ویدیو با مدل Veo گوگل.', "Video generation with Google's Veo model."],
  youtube: ['تماشای بدون تبلیغ یوتیوب و پخش پس‌زمینه.', 'Ad-free YouTube with background play.'],
  discord: ['امکانات اضافه دیسکورد مثل ایموجی و کیفیت بالاتر.', 'Extra Discord perks like custom emoji and higher quality.'],
  linkedin: ['امکانات حرفه‌ای لینکدین برای کار و شبکه‌سازی.', 'LinkedIn professional features for work and networking.'],
  x: ['تیک آبی و امکانات اضافه ایکس.', 'Blue check and extra X features.'],
  facebook: ['تیک تأیید و پشتیبانی متا.', 'Meta verification badge and support.'],
  tiktok: ['سکه برای هدیه دادن به سازنده‌ها در لایو.', 'Coins for gifting creators on live streams.'],
  kick: ['اشتراک کانال در کیک، بدون تبلیغ.', 'Kick channel subscription, ad-free.'],
  twitch: ['تماشای توییچ و حمایت از استریمرها.', 'Watch Twitch and support streamers.'],
  notion: ['فضای کاری کامل برای یادداشت و مدیریت پروژه.', 'Full workspace for notes and project management.'],
  canva: ['ابزارهای حرفه‌ای طراحی گرافیک.', 'Professional graphic design tools.'],
  duolingo: ['یادگیری زبان بدون تبلیغ و با امکانات کامل.', 'Language learning, ad-free with full features.'],
  capcut: ['ویرایش ویدیو با امکانات حرفه‌ای.', 'Video editing with pro features.'],
  grammarly: ['اصلاح گرامر و بهتر کردن متن انگلیسی.', 'Grammar correction and better English writing.'],
  tradingview: ['نمودار و ابزار تحلیل بازار.', 'Market charts and analysis tools.'],
  figma: ['طراحی رابط کاربری به‌صورت تیمی.', 'Collaborative UI design.'],
  inshot: ['ویرایش ویدیو و عکس با موبایل.', 'Mobile video and photo editing.'],
  adobe: ['مجموعه نرم‌افزارهای حرفه‌ای ادوبی.', "Adobe's professional software suite."],
  microsoft365: ['ورد، اکسل و فضای ابری مایکروسافت.', 'Word, Excel and Microsoft cloud storage.'],
  googleone: ['فضای ابری اضافه برای گوگل.', 'Extra Google cloud storage.'],
  spotify: ['موسیقی بدون تبلیغ با کیفیت بالا.', 'Ad-free, high-quality music.'],
  netflix: ['تماشای فیلم و سریال نتفلیکس.', 'Watch Netflix movies and series.'],
  applemusic: ['موسیقی بدون تبلیغ اپل.', 'Ad-free Apple music streaming.'],
  youtubemusic: ['موسیقی بدون تبلیغ یوتیوب.', 'Ad-free YouTube music.'],
  soundcloud: ['موسیقی بدون تبلیغ ساوندکلاد.', 'Ad-free SoundCloud music.'],
};
const durationFa = (m) => m >= 12 ? 'یک سال' : m === 6 ? 'شش ماه' : m === 3 ? 'سه ماه' : 'یک ماه';
const durationEn = (m) => m >= 12 ? '1 year' : m === 6 ? '6 months' : m === 3 ? '3 months' : '1 month';
const officialPlan = (id, category, subcategory, nameEn, nameFa, priceUsd) => {
  const months = durationMonthsOf(nameEn);
  const starsN = subcategory === 'tg-stars' ? Number((/(\d+) Stars/.exec(nameEn) ?? [])[1]) || null : null;
  const desc = subcategory === 'tg-stars'
    ? [`${starsN} استارز تلگرام، دونه‌ای 5,000 تومان. برای خرید داخل تلگرام و حمایت از کانال‌ها.`, `${starsN} Telegram Stars at a fixed 5,000 Toman each.`]
    : subcategory === 'tg-premium'
      ? [`پریمیوم تلگرام ${durationFa(months)}، ${months >= 12 ? '10 میلیون' : months === 6 ? '5.5 میلیون' : '4 میلیون'} تومان، به‌صورت هدیه روی اکانت شما؛ بدون نیاز به رمز عبور. آیدی اکانت مقصد رو بده تا همون‌جا فعال بشه.`, `Telegram Premium for ${durationEn(months)} at a fixed ${(PREMIUM_TOMAN_PRICES[id] ?? 0).toLocaleString('en-US')} Toman, gifted to your account. No password needed; just give the target username.`]
      : subcategory === 'tg-ton'
        ? [`گرام(تون) برای پرداخت‌های داخل تلگرام و ولت تون؛ دونه‌ای 250 هزار تومان، بدون نیاز به رمز عبور. آیدی اکانت یا آدرس کیف پول مقصد رو بده تا همون‌جا ارسال بشه.`, `Gram (TON) at a fixed 250,000 Toman each. Give your account username or wallet address and it is sent there.`]
        : CATEGORY_DESC[category] ?? ['اشتراک رسمی، فعال‌سازی توسط ما.', 'Official subscription, activated by us.'];
  return {
  id, category, ...(subcategory ? { subcategory } : {}), ...(starsN ? { starsAmount: starsN } : {}), nameEn, nameFa, priceUsd, sold: 0, available: true,
  durationMonths: months, slaHours: 24,
  badges: [...(POPULAR_SET.has(id) ? ['popular'] : []), ...(NEW_SET.has(id) ? ['new'] : [])],
  descriptionFa: desc[0], descriptionEn: desc[1],
  warrantyFa: 'اگه فعال نشد، مبلغ کامل برمی‌گرده.', warrantyEn: 'Full refund if activation fails.',
  formatFa: subcategory === 'tg-stars' ? 'ارسال به اکانت تلگرام شما' : subcategory === 'tg-ton' ? 'ارسال به آیدی اکانت یا آدرس کیف پول شما' : subcategory === 'tg-premium' ? 'ارسال هدیه به اکانت تلگرام شما' : 'فعال‌سازی روی اکانت شما',
  formatEn: subcategory === 'tg-stars' ? 'Sent to your Telegram account' : subcategory === 'tg-ton' ? 'Sent to your account username or wallet address' : subcategory === 'tg-premium' ? 'Gifted to your Telegram account' : 'Activation on your account',
  details: [],
  };
};

// ---- API keys: $10 API credit per model, usage priced per 1M tokens ----
// Rates are the providers' USD list prices checked 2026-12-23 (standard
// tier; DeepSeek peak, off-peak is half). The customer buys $10 of API
// credit; consumption is deducted at the input/output rates below.
export const API_CREDIT_USD = 10;
const faNum = (v) => String(v); // Martin 2026-12-27: displayed numbers are English digits everywhere
const apiPlan = (company, modelEn, modelFa, inputPer1M, outputPer1M, noteFa = '', noteEn = '') => {
  const c = AI_HUB_SUBCATEGORIES.find((x) => x.id === company);
  const id = `api-${company}-${modelEn.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return {
    ...officialPlan(id, 'aihub', company,
      `${c.name} API — ${modelEn} ($10 credit · input $${inputPer1M} / output $${outputPer1M} per 1M tokens)`,
      `کلید API ${c.nameFa} — ${modelFa} (اعتبار 10 دلاری · ورودی ${faNum(inputPer1M)} دلار / خروجی ${faNum(outputPer1M)} دلار هر 1 میلیون توکن)`,
      API_CREDIT_USD),
    durationMonths: 0, apiCompany: company, apiInputPer1M: inputPer1M, apiOutputPer1M: outputPer1M,
    descriptionEn: `$10 of ${c.name} API credit. Input $${inputPer1M} / output $${outputPer1M} per 1M tokens.${noteEn ? ' ' + noteEn : ''}`,
    descriptionFa: `10 دلار اعتبار API ${c.nameFa}. ورودی ${faNum(inputPer1M)} دلار / خروجی ${faNum(outputPer1M)} دلار هر 1 میلیون توکن.${noteFa ? ' ' + noteFa : ''}`,
    formatEn: 'API credit activation', formatFa: 'فعال‌سازی اعتبار API',
    details: [],
  };
};
export const API_PRODUCTS = [
  apiPlan('openai', 'GPT-5.5', 'جی‌پی‌تی 5.5', 5, 30),
  apiPlan('openai', 'GPT-5.4', 'جی‌پی‌تی 5.4', 2.5, 15),
  apiPlan('openai', 'GPT-5.4 mini', 'جی‌پی‌تی 5.4 مینی', 0.75, 4.5),
  apiPlan('openai', 'GPT-5.4 nano', 'جی‌پی‌تی 5.4 نانو', 0.2, 1.25),
  apiPlan('google', 'Gemini 4 Carbon', 'جمنای 4 کربن', 4, 20),
  apiPlan('google', 'Gemini 4 Neon', 'جمنای 4 نئون', 3, 15),
  apiPlan('google', 'Gemini 4 Hydrogen', 'جمنای 4 هیدروژن', 1.5, 7.5),
  apiPlan('google', 'Gemini 3.8 Flash', 'جمنای 3.8 فلش', 0.75, 3.75, 'قیمت معرفی تا پایان 2026؛ از 2027 دو برابر می‌شود.', 'Introductory pricing through 2026; doubles from 2027.'),
  apiPlan('google', 'Gemini 3.5 Flash-Lite', 'جمنای 3.5 فلش‌لایت', 0.3, 2.5),
  apiPlan('anthropic', 'Claude Fable 5.2', 'کلاد فیبل 5.2', 8, 40),
  apiPlan('anthropic', 'Claude Opus 5.6', 'کلاد اوپوس 5.6', 4, 20),
  apiPlan('anthropic', 'Claude Sonnet 5.6', 'کلاد سونت 5.6', 2, 10),
  apiPlan('anthropic', 'Claude Haiku 5.5', 'کلاد هایکو 5.5', 0.1, 0.5, 'برای درخواست‌های تا 100 هزار توکن؛ بالاتر از آن 0.5 و 2.5 دلار است.', 'Prompts up to 100K tokens; above that $0.50 / $2.50.'),
  apiPlan('deepseek', 'DeepSeek V4.1 Flash', 'دیپ‌سیک وی4.1 فلش', 0.3, 1.2, 'نرخ ساعت اوج؛ خارج از اوج نصف می‌شود.', 'Peak rate; half off-peak.'),
  apiPlan('deepseek', 'DeepSeek V4 Pro', 'دیپ‌سیک وی4 پرو', 1.32, 3.96, 'نرخ ساعت اوج؛ خارج از اوج نصف می‌شود.', 'Peak rate; half off-peak.'),
  apiPlan('alibaba', 'Qwen4-Max', 'کوئن 4 مکس', 1.5, 4.5),
  apiPlan('alibaba', 'Qwen3.7-Plus', 'کوئن 3.7 پلاس', 0.4, 1.6, 'برای درخواست‌های تا 256 هزار توکن.', 'Requests up to 256K tokens.'),
  apiPlan('alibaba', 'Qwen3.8-Flash', 'کوئن 3.8 فلش', 0.15, 0.47),
  apiPlan('zai', 'GLM-5.4', 'جی‌ال‌ام 5.4', 1.4, 4.4),
  apiPlan('zai', 'GLM-4.7', 'جی‌ال‌ام 4.7', 0.6, 2.2),
  apiPlan('zai', 'GLM-5.3-Flash', 'جی‌ال‌ام 5.3 فلش', 0.15, 0.5),
  apiPlan('minimax', 'MiniMax-M4', 'مینی‌مکس ام4', 0.8, 3.1),
  apiPlan('minimax', 'MiniMax-M3', 'مینی‌مکس ام3', 0.3, 1.2),
  apiPlan('minimax', 'MiniMax-M3.1-Flash', 'مینی‌مکس ام3.1 فلش', 0.15, 0.6),
  apiPlan('meta', 'Muse Wonder', 'میوز واندر', 4, 20),
  apiPlan('meta', 'Muse Spark 1.3', 'میوز اسپارک 1.3', 1.25, 4.25),
  apiPlan('meta', 'Muse Glimmer 1.5', 'میوز گلیمر 1.5', 0.3, 1.2),
  apiPlan('meta', 'Muse Ember 1.1', 'میوز امبر 1.1', 0.07, 0.35),
  apiPlan('xai', 'Grok 4.7', 'گراک 4.7', 2, 6, 'برای درخواست‌های زیر 200 هزار توکن؛ بالاتر دو برابر می‌شود.', 'Prompts under 200K tokens; doubles above.'),
  apiPlan('xai', 'Grok 4.3', 'گراک 4.3', 1.25, 2.5),
  apiPlan('moonshot', 'Kimi K3.1 Pro', 'کیمی کی3.1 پرو', 2, 10),
  apiPlan('moonshot', 'Kimi K3', 'کیمی کی3', 3, 15),
  apiPlan('mistral', 'Mistral Medium 3.5', 'میسترال مدیوم 3.5', 1.5, 7.5),
  apiPlan('mistral', 'Mistral Large 4', 'میسترال لارج 4', 0.7, 2.1),
  apiPlan('mistral', 'Mistral Small 4', 'میسترال اسمال 4', 0.15, 0.6),
  apiPlan('cohere', 'Command A', 'کامند ای', 2.5, 10),
  apiPlan('cohere', 'Command A+', 'کامند ای پلاس', 0.3, 1.5),
  apiPlan('cohere', 'Command R7B', 'کامند آر7بی', 0.0375, 0.15),
];

export const SHOP_PRODUCTS = [
  officialPlan("chatgpt-plus", "chatgpt", null, "ChatGPT Plus — 1 month", "چت‌جی‌پی‌تی پلاس — یک ماه", 20),
  officialPlan("chatgpt-pro100", "chatgpt", null, "ChatGPT Pro 100 — 1 month", "چت‌جی‌پی‌تی پرو 100 — یک ماه", 100),
  officialPlan("chatgpt-pro200", "chatgpt", null, "ChatGPT Pro 200 — 1 month", "چت‌جی‌پی‌تی پرو 200 — یک ماه", 200),
  officialPlan("chatgpt-pro500", "chatgpt", null, "ChatGPT Pro 500 — 1 month", "چت‌جی‌پی‌تی پرو 500 — یک ماه", 500),
  officialPlan("google-ai-plus", "gemini", null, "Google AI Plus — 1 month", "گوگل ای‌آی پلاس — یک ماه", 4.99),
  officialPlan("google-ai-pro", "gemini", null, "Google AI Pro — 1 month", "گوگل ای‌آی پرو — یک ماه", 19.99),
  officialPlan("google-ai-ultra5", "gemini", null, "Google AI Ultra 5x — 1 month", "گوگل ای‌آی اولترا 5 برابر — یک ماه", 99.99),
  officialPlan("google-ai-ultra20", "gemini", null, "Google AI Ultra 20x — 1 month", "گوگل ای‌آی اولترا 20 برابر — یک ماه", 199.99),
  officialPlan("claude-pro", "claude", null, "Claude Pro — 1 month", "کلاد پرو — یک ماه", 20),
  officialPlan("claude-max", "claude", null, "Claude Max — 1 month", "کلاد مکس — یک ماه", 100),
  officialPlan("claude-ultra", "claude", null, "Claude Ultra — 1 month", "کلاد اولترا — یک ماه", 200),
  officialPlan("capcut-pro", "capcut", null, "CapCut Pro — 1 month", "کپ‌کات پرو — یک ماه", 19.99),
  officialPlan("capcut-ultra", "capcut", null, "CapCut Ultra — 1 month", "کپ‌کات اولترا — یک ماه", 79),
  officialPlan("grok-plus", "grok", null, "Grok Plus — 1 month", "گراک پلاس — یک ماه", 8),
  officialPlan("grok-premium", "grok", null, "Grok Premium — 1 month", "گراک پریمیوم — یک ماه", 30),
  officialPlan("grok-super", "grok", null, "Grok Super — 1 month", "گراک سوپر — یک ماه", 100),
  officialPlan("grok-ultra", "grok", null, "Grok Ultra — 1 month", "گراک اولترا — یک ماه", 200),
  officialPlan("spotify-individual", "spotify", null, "Spotify Premium Individual — 1 month", "اسپاتیفای پریمیوم شخصی — یک ماه", 12.99),
  officialPlan("spotify-student", "spotify", null, "Spotify Premium Student — 1 month", "اسپاتیفای پریمیوم دانشجویی — یک ماه", 6.99),
  officialPlan("spotify-duo", "spotify", null, "Spotify Premium Duo — 1 month", "اسپاتیفای پریمیوم دونفره — یک ماه", 18.99),
  officialPlan("spotify-family", "spotify", null, "Spotify Premium Family — 1 month", "اسپاتیفای پریمیوم خانوادگی — یک ماه", 21.99),
  officialPlan("duolingo-super", "duolingo", null, "Super Duolingo — 1 month (approx.)", "سوپر دولینگو — یک ماه (تقریبی)", 12.99),
  officialPlan("duolingo-super-family", "duolingo", null, "Super Duolingo Family — 1 year (approx.)", "سوپر دولینگو خانوادگی — یک سال (تقریبی)", 119.99),
  officialPlan("kling-standard", "kling", null, "Kling Standard — 1 month", "کلینگ استاندارد — یک ماه", 8.8),
  officialPlan("kling-pro", "kling", null, "Kling Pro — 1 month", "کلینگ پرو — یک ماه", 32.56),
  officialPlan("kling-premier", "kling", null, "Kling Premier 18K — 1 month", "کلینگ پریمیر 18 هزار — یک ماه", 181.99),
  officialPlan("kling-ultra", "kling", null, "Kling Ultra+ — 1 month", "کلینگ اولترا پلاس — یک ماه", 544.99),
  officialPlan("suno-pro", "suno", null, "Suno Pro — 1 month", "سونو پرو — یک ماه", 10),
  officialPlan("suno-premier", "suno", null, "Suno Premier — 1 month", "سونو پریمیر — یک ماه", 30),
  officialPlan("suno-platinum", "suno", null, "Suno Platinum — 1 month", "سونو پلاتینیوم — یک ماه", 120),
  officialPlan("eleven-starter", "elevenlabs", null, "ElevenLabs Starter — 1 month", "الون‌لبز استارتر — یک ماه", 6),
  officialPlan("eleven-creator", "elevenlabs", null, "ElevenLabs Creator — 1 month", "الون‌لبز کریتور — یک ماه", 22),
  officialPlan("eleven-pro", "elevenlabs", null, "ElevenLabs Pro — 1 month", "الون‌لبز پرو — یک ماه", 99),
  officialPlan("eleven-scale", "elevenlabs", null, "ElevenLabs Scale — 1 month", "الون‌لبز اسکیل — یک ماه", 299),
  officialPlan("eleven-business", "elevenlabs", null, "ElevenLabs Business — 1 month", "الون‌لبز بیزنس — یک ماه", 990),
  officialPlan("netflix-ads", "netflix", null, "Netflix Standard with ads — 1 month", "نتفلیکس استاندارد با تبلیغ — یک ماه", 8.99),
  officialPlan("netflix-standard", "netflix", null, "Netflix Standard — 1 month", "نتفلیکس استاندارد — یک ماه", 19.99),
  officialPlan("netflix-premium", "netflix", null, "Netflix Premium — 1 month", "نتفلیکس پریمیوم — یک ماه", 26.99),
  officialPlan("veo-ai-plus", "veo", null, "Veo via Google AI Plus — 1 month", "وئو با گوگل ای‌آی پلاس — یک ماه", 4.99),
  officialPlan("veo-ai-pro", "veo", null, "Veo via Google AI Pro — 1 month", "وئو با گوگل ای‌آی پرو — یک ماه", 19.99),
  officialPlan("veo-ai-ultra5", "veo", null, "Veo via Google AI Ultra 5x — 1 month", "وئو با گوگل ای‌آی اولترا 5 برابر — یک ماه", 99.99),
  officialPlan("veo-ai-ultra20", "veo", null, "Veo via Google AI Ultra 20x — 1 month", "وئو با گوگل ای‌آی اولترا 20 برابر — یک ماه", 199.99),
  officialPlan("youtube-lite", "youtube", null, "YouTube Premium Lite — 1 month", "یوتیوب پریمیوم لایت — یک ماه", 8.99),
  officialPlan("youtube-individual", "youtube", null, "YouTube Premium Individual — 1 month", "یوتیوب پریمیوم شخصی — یک ماه", 15.99),
  officialPlan("youtube-student", "youtube", null, "YouTube Premium Student — 1 month", "یوتیوب پریمیوم دانشجویی — یک ماه", 8.99),

  // Telegram Premium: fixed Toman prices (Martin, 2026-12-25), no USD list.
  officialPlan("tg-premium-3m", "telegram", "tg-premium", "Telegram Premium — 3 months", "پریمیوم تلگرام سه ماه", null),
  officialPlan("tg-premium-6m", "telegram", "tg-premium", "Telegram Premium — 6 months", "پریمیوم تلگرام شش ماه", null),
  officialPlan("tg-premium-12m", "telegram", "tg-premium", "Telegram Premium — 12 months", "پریمیوم تلگرام یک سال", null),
  officialPlan("midjourney-basic", "midjourney", null, "Midjourney Basic — 1 month", "میدجورنی بیسیک — یک ماه", 10),
  officialPlan("midjourney-standard", "midjourney", null, "Midjourney Standard — 1 month", "میدجورنی استاندارد — یک ماه", 30),
  officialPlan("midjourney-pro", "midjourney", null, "Midjourney Pro — 1 month", "میدجورنی پرو — یک ماه", 60),
  officialPlan("midjourney-mega", "midjourney", null, "Midjourney Mega — 1 month", "میدجورنی مگا — یک ماه", 120),
  officialPlan("canva-pro", "canva", null, "Canva Pro — 1 month", "کانوا پرو — یک ماه", 18),
  officialPlan("canva-pro-year", "canva", null, "Canva Pro — 1 year", "کانوا پرو — یک سال", 144),
  officialPlan("perplexity-pro", "perplexity", null, "Perplexity Pro — 1 month", "پرپلکسیتی پرو — یک ماه", 20),
  officialPlan("perplexity-max", "perplexity", null, "Perplexity Max — 1 month", "پرپلکسیتی مکس — یک ماه", 200),
  officialPlan("cursor-plus", "cursor", null, "Cursor Plus — 1 month", "کرسر پلاس — یک ماه", 8),
  officialPlan("cursor-premium", "cursor", null, "Cursor Premium — 1 month", "کرسر پریمیوم — یک ماه", 30),
  officialPlan("applemusic-individual", "applemusic", null, "Apple Music Individual — 1 month", "اپل موزیک شخصی — یک ماه", 11.99),
  officialPlan("applemusic-student", "applemusic", null, "Apple Music Student — 1 month", "اپل موزیک دانشجویی — یک ماه", 6.99),
  officialPlan("applemusic-family", "applemusic", null, "Apple Music Family — 1 month", "اپل موزیک خانوادگی — یک ماه", 19.99),
  officialPlan("discord-nitro-basic", "discord", null, "Discord Nitro Basic — 1 month", "دیسکورد نیترو بیسیک — یک ماه", 2.99),
  officialPlan("discord-nitro", "discord", null, "Discord Nitro — 1 month", "دیسکورد نیترو — یک ماه", 9.99),
  officialPlan("notion-plus", "notion", null, "Notion Plus — 1 month", "نوشن پلاس — یک ماه", 10),
  officialPlan("grammarly-pro-month", "grammarly", null, "Grammarly Pro — 1 month", "گرامرلی پرو — یک ماه", 30),
  officialPlan("grammarly-pro-year", "grammarly", null, "Grammarly Pro — 1 year", "گرامرلی پرو — یک سال", 144),
  officialPlan("linkedin-career", "linkedin", null, "LinkedIn Premium Career — 1 month", "لینکدین پریمیوم کریر — یک ماه", 39.99),
  officialPlan("linkedin-business", "linkedin", null, "LinkedIn Premium Business — 1 month", "لینکدین پریمیوم بیزنس — یک ماه", 69.99),

  // Social / tools / entertainment expansion (official US list approx., checked 2026-12-23)
  officialPlan("x-plus", "x", null, "X Plus — 1 month", "ایکس پلاس — یک ماه", 8),
  officialPlan("x-premium", "x", null, "X Premium — 1 month", "ایکس پریمیوم — یک ماه", 30),
  officialPlan("facebook-meta-verified", "facebook", null, "Meta Verified (Facebook) — 1 month", "متا وریفاید فیسبوک — یک ماه", 14.99),
  officialPlan("facebook-meta-verified-plus", "facebook", null, "Meta Verified Plus (Facebook) — 1 month", "متا وریفاید پلاس فیسبوک — یک ماه", 49.99),
  officialPlan("tiktok-coins-100", "tiktok", null, "TikTok Coins — 100 coins (approx.)", "سکه تیک‌تاک — 100 سکه (تقریبی)", 1.29),
  officialPlan("tiktok-coins-1000", "tiktok", null, "TikTok Coins — 1000 coins (approx.)", "سکه تیک‌تاک — 1000 سکه (تقریبی)", 12.99),
  officialPlan("kick-sub", "kick", null, "Kick Channel Subscription — 1 month (approx.)", "اشتراک کانال کیک — یک ماه (تقریبی)", 4.99),
  officialPlan("twitch-turbo", "twitch", null, "Twitch Turbo — 1 month", "توییچ توربو — یک ماه", 11.99),
  officialPlan("twitch-sub", "twitch", null, "Twitch Channel Subscription Tier 1 — 1 month", "اشتراک کانال توییچ سطح 1 — یک ماه", 4.99),
  officialPlan("tradingview-essential", "tradingview", null, "TradingView Essential — 1 month", "تریدینگ‌ویو اسنشال — یک ماه", 14.95),
  officialPlan("tradingview-plus", "tradingview", null, "TradingView Plus — 1 month", "تریدینگ‌ویو پلاس — یک ماه", 29.95),
  officialPlan("tradingview-premium", "tradingview", null, "TradingView Premium — 1 month", "تریدینگ‌ویو پریمیوم — یک ماه", 59.95),
  officialPlan("figma-professional", "figma", null, "Figma Professional — 1 month", "فیگما پروفشنال — یک ماه", 15),
  officialPlan("inshot-pro", "inshot", null, "InShot Pro — 1 month (approx.)", "اینشات پرو — یک ماه (تقریبی)", 4.99),
  officialPlan("inshot-pro-year", "inshot", null, "InShot Pro — 1 year (approx.)", "اینشات پرو — یک سال (تقریبی)", 19.99),
  officialPlan("adobe-creative-cloud", "adobe", null, "Adobe Creative Cloud — 1 month", "ادوبی کریتیو کلاد — یک ماه", 69.99),
  officialPlan("microsoft365-personal", "microsoft365", null, "Microsoft 365 Personal — 1 month", "مایکروسافت 365 شخصی — یک ماه", 9.99),
  officialPlan("googleone-100gb", "googleone", null, "Google One 100 GB — 1 month", "گوگل وان 100 گیگ — یک ماه", 1.99),
  officialPlan("googleone-2tb", "googleone", null, "Google One 2 TB — 1 month", "گوگل وان 2 ترا — یک ماه", 9.99),
  officialPlan("youtubemusic-individual", "youtubemusic", null, "YouTube Music Premium Individual — 1 month", "یوتیوب موزیک پریمیوم شخصی — یک ماه", 11.99),
  officialPlan("youtubemusic-student", "youtubemusic", null, "YouTube Music Premium Student — 1 month", "یوتیوب موزیک پریمیوم دانشجویی — یک ماه", 5.99),
  officialPlan("soundcloud-goplus", "soundcloud", null, "SoundCloud Go+ — 1 month", "ساوندکلاد گو پلاس — یک ماه", 11.99),
  // Telegram subcategories: Stars/Premium/Gram are fixed-Toman priced.
  ...[50,75,100,150,250,500,1000,2500,5000].map((n)=>officialPlan(`tg-stars-${n}`,"telegram","tg-stars",`Telegram Stars — ${n} Stars`,`${n} استارز تلگرام`,Math.round(n*1.5)/100)),
  ...[1,5,10].map((n)=>({ ...officialPlan(`tg-ton-${n}`,"telegram","tg-ton",`Gram (TON) — ${n}`,`${n} عدد گرام(تون)`,null), tonAmount:n, durationMonths:0 })),
  officialPlan("youtube-family", "youtube", null, "YouTube Premium Family — 1 month", "یوتیوب پریمیوم خانوادگی — یک ماه", 26.99),
  officialPlan("lovable-pro", "lovable", null, "Lovable Pro (100 credits) — 1 month", "لاوابل پرو (100 اعتبار) — یک ماه", 25),
  officialPlan("lovable-pro-year", "lovable", null, "Lovable Pro (100 credits) — 1 year", "لاوابل پرو (100 اعتبار) — یک سال", 250),
  officialPlan("lovable-business", "lovable", null, "Lovable Business (100 credits) — 1 month", "لاوابل بیزنس (100 اعتبار) — یک ماه", 50),
  officialPlan("lovable-business-year", "lovable", null, "Lovable Business (100 credits) — 1 year", "لاوابل بیزنس (100 اعتبار) — یک سال", 500),
  officialPlan("muse-power", "muse", null, "Muse Power — 1 month", "میوز پاور — یک ماه", 20),
  officialPlan("muse-maximum", "muse", null, "Muse Maximum — 1 month", "میوز مکسیمم — یک ماه", 100),
  officialPlan("antigravity-pro", "antigravity", null, "Antigravity via Google AI Pro — 1 month", "آنتی‌گراویتی با گوگل ای‌آی پرو — یک ماه", 19.99),
  officialPlan("antigravity-ultra5", "antigravity", null, "Antigravity via Google AI Ultra 5x — 1 month", "آنتی‌گراویتی با گوگل ای‌آی اولترا 5 برابر — یک ماه", 99.99),
  officialPlan("antigravity-ultra20", "antigravity", null, "Antigravity via Google AI Ultra 20x — 1 month", "آنتی‌گراویتی با گوگل ای‌آی اولترا 20 برابر — یک ماه", 199.99),
  officialPlan("huggingface-pro", "huggingface", null, "Hugging Face PRO — 1 month", "هاگینگ‌فیس پرو — یک ماه", 9),
  officialPlan("huggingface-team", "huggingface", null, "Hugging Face Team (per user) — 1 month", "هاگینگ‌فیس تیم (هر کاربر) — یک ماه", 20),
  officialPlan("huggingface-enterprise", "huggingface", null, "Hugging Face Enterprise (per user) — 1 month", "هاگینگ‌فیس اینترپرایز (هر کاربر) — یک ماه", 500),
  // Crypto packs: USD-denominated value, live price + 10% margin in
  // Toman, rial payment (card/wallet), manual delivery to target wallet.
  ...CRYPTO_COINS.flatMap((c) => [10, 25, 50, 100].map((usd) => ({
    ...officialPlan(`crypto-${c.symbol.toLowerCase()}-${usd}`, c.id, 'crypto',
      `${c.nameEn} — $${usd} worth`, `${c.nameFa} — معادل ${usd} دلار`, usd),
    durationMonths: 0, cryptoSymbol: c.symbol, cryptoUsdValue: usd,
    descriptionFa: `خرید ${c.nameFa} معادل ${usd} دلار، پرداخت ریالی، قیمت لحظه‌ای + 10٪. مقدار ارز هنگام پرداخت قفل و دستی به کیف پولت ارسال می‌شه.`,
    descriptionEn: `Buy $${usd} worth of ${c.nameEn} with rial payment at the live price + 10%. The coin amount locks at payment time and is sent manually to your wallet address. Check network and address carefully; a wrong address cannot be reversed.`,
    formatFa: 'ارسال دستی به کیف پول مقصد بعد از پرداخت ریالی', formatEn: 'Manual delivery to your wallet after rial payment',
  }))),
  ...API_PRODUCTS,
];
export const shopProducts = (category, subcategory=null) => SHOP_PRODUCTS.filter(p=>
  subcategory ? (!category || p.category===category) && p.subcategory===subcategory : p.category===category);
export const TELEGRAM_SUBCATEGORIES = [
  { id:'tg-stars', icon:'⭐', name:'Telegram Stars', nameFa:'خرید استارز' },
  { id:'tg-premium', icon:'✈️', name:'Telegram Premium', nameFa:'خرید پریمیوم' },
  { id:'tg-ton', icon:'💎', name:'Gram (TON)', nameFa:'خرید گرام(تون)' },
];
export const telegramSubcategory = (id) => TELEGRAM_SUBCATEGORIES.find(c=>c.id===id) ?? null;
export const STARS_CUSTOM_MIN = 50;
export const starsCustomProduct = (amount) => {
  const n = Math.floor(Number(amount));
  if (!Number.isFinite(n) || n < STARS_CUSTOM_MIN || n > 10000000) return null;
  return officialPlan(`tg-stars-custom-${n}`,"telegram","tg-stars",`Telegram Stars — ${n} Stars (custom)`,`${n} استارز تلگرام (دلخواه)`,Math.round(n*1.5)/100);
};
export const GRAM_CUSTOM_MIN = 1;
export const gramCustomProduct = (amount) => {
  const n = Math.floor(Number(amount));
  if (!Number.isFinite(n) || n < GRAM_CUSTOM_MIN || n > 100000) return null;
  return { ...officialPlan(`tg-ton-custom-${n}`,"telegram","tg-ton",`Gram (TON) — ${n} (custom)`,`${n} عدد گرام(تون) (دلخواه)`,null), tonAmount:n, durationMonths:0 };
};
export const shopProduct = (id) => {
  const m = /^tg-stars-custom-(\d+)$/.exec(String(id ?? ''));
  if (m) return starsCustomProduct(Number(m[1]));
  const g = /^tg-ton-custom-(\d+)$/.exec(String(id ?? ''));
  if (g) return gramCustomProduct(Number(g[1]));
  return SHOP_PRODUCTS.find(p=>p.id===id) ?? null;
};

// ---- Search & popular ----
const normText = (v) => String(v ?? '').replace(/[۰-۹]/g,(d)=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,(d)=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).toLowerCase()
  .replace(/[ي]/g, 'ی').replace(/[ك]/g, 'ک').replace(/[‌\s_-]+/g, ' ').trim();
export function searchProducts(query, limit = 20) {
  const q = normText(query); if (!q) return [];
  const tokens = q.split(' ').filter(Boolean);
  return SHOP_PRODUCTS.filter((p) => {
    const hay = normText(`${p.nameFa} ${p.nameEn} ${p.category} ${p.subcategory ?? ''} ${p.id} ${p.subcategory==='tg-ton'?'گرام تون gram ton':p.subcategory==='tg-premium'?'پریمیوم تلگرام premium telegram':p.subcategory==='crypto'?'ارز دیجیتال کریپتو crypto '+(p.cryptoSymbol??'')+'':''}`);
    return tokens.every((tok) => hay.includes(tok));
  }).slice(0, limit);
}
export const POPULAR_PRODUCT_IDS = ['chatgpt-plus','claude-pro','tg-premium-12m','google-ai-pro','spotify-individual','netflix-standard','youtube-individual','midjourney-basic','canva-pro','perplexity-pro']; // exactly 10 (Martin, 2026-12-24)
export const popularProducts = () => POPULAR_PRODUCT_IDS.map((id) => shopProduct(id)).filter(Boolean);

// Availability is explicit per product. Anything not marked available is
// display-only and must be rejected by every order/cart entry point.
export const isProductAvailable = (product) => product?.available === true;
export const categoryHasAvailableProducts = (category, subcategory = null) =>
  shopProducts(category, subcategory).some(isProductAvailable);


// ---- Admin-managed catalog overlay (Martin, 2026-12-27) ----
// Built-in products stay in code; admin edits/additions/deletions live in
// one KV record and are merged into SHOP_PRODUCTS in place on every entry
// point (loadCatalog), so bot, Mini App, inline and checkout all see the
// same catalog. Existing orders keep their immutable snapshots.
const BASE_PRODUCTS = SHOP_PRODUCTS.map((p) => ({ ...p }));
const CATALOG_KEY = 'admin:catalog:v1';
const emptyCatalog = () => ({ custom: [], overrides: {}, deleted: [], updatedAt: null });
const cleanText = (v, max) => String(v ?? '').trim().slice(0, max);
export function sanitizeCustomProduct(input = {}) {
  const category = cleanText(input.category, 40);
  if (!shopCategory(category) || category === 'telegram' || category === 'aihub' || category.startsWith('coin-')) return null;
  const nameFa = cleanText(input.nameFa, 120), nameEn = cleanText(input.nameEn || input.nameFa, 120);
  if (!nameFa || !nameEn) return null;
  const priceUsd = Number(input.priceUsd), priceTomanOverride = Math.round(Number(input.priceTomanOverride) || 0);
  if (!(priceTomanOverride > 0) && !(priceUsd > 0 && priceUsd <= 100000)) return null;
  const id = cleanText(input.id, 48).toLowerCase().replace(/[^a-z0-9-]/g, '-');
  if (!/^cust-[a-z0-9][a-z0-9-]{2,42}$/.test(id)) return null;
  return {
    id, category, nameFa, nameEn,
    priceUsd: priceTomanOverride > 0 ? null : Math.round(priceUsd * 100) / 100,
    ...(priceTomanOverride > 0 ? { priceTomanOverride } : {}),
    sold: 0, available: input.available !== false, custom: true,
    durationMonths: Math.max(0, Math.min(60, Math.floor(Number(input.durationMonths) || 1))),
    slaHours: 24, badges: [],
    descriptionFa: cleanText(input.descriptionFa || 'اشتراک رسمی، فعال‌سازی توسط ما.', 800),
    descriptionEn: cleanText(input.descriptionEn || input.descriptionFa || 'Official subscription, activated by us.', 800),
    warrantyFa: cleanText(input.warrantyFa || 'اگه فعال نشد، مبلغ کامل برمی‌گرده.', 300),
    warrantyEn: cleanText(input.warrantyEn || 'Full refund if activation fails.', 300),
    formatFa: cleanText(input.formatFa || 'فعال‌سازی روی اکانت شما', 200),
    formatEn: cleanText(input.formatEn || 'Activation on your account', 200),
    details: [],
  };
}
const OVERRIDE_FIELDS = ['nameFa','nameEn','descriptionFa','descriptionEn','warrantyFa','warrantyEn','formatFa','formatEn','category','priceUsd','priceTomanOverride','available','durationMonths'];
export function sanitizeProductOverride(base, patch = {}) {
  if (!base || !patch || typeof patch !== 'object') return null;
  const out = {};
  for (const f of OVERRIDE_FIELDS) {
    if (!(f in patch)) continue;
    const v = patch[f];
    if (['nameFa','nameEn'].includes(f)) { const x = cleanText(v, 120); if (!x) return null; out[f] = x; }
    else if (f.startsWith('description')) out[f] = cleanText(v, 800);
    else if (f.startsWith('warranty')) out[f] = cleanText(v, 300);
    else if (f.startsWith('format')) out[f] = cleanText(v, 200);
    else if (f === 'category') {
      // Special products (Stars/Gram/Premium/crypto/API) keep their
      // category: moving them would break target/payment routing.
      if (base.subcategory) continue;
      const c = cleanText(v, 40);
      if (!shopCategory(c) || c === 'telegram' || c === 'aihub' || c.startsWith('coin-')) return null;
      out.category = c;
    }
    else if (f === 'priceUsd') { const n = Number(v); if (!(n > 0 && n <= 100000)) return null; out.priceUsd = Math.round(n * 100) / 100; out.priceTomanOverride = null; }
    else if (f === 'priceTomanOverride') { const n = Math.round(Number(v) || 0); if (!(n > 0 && n <= 1000000000)) return null; out.priceTomanOverride = n; }
    else if (f === 'available') out.available = v === true;
    else if (f === 'durationMonths') out.durationMonths = Math.max(0, Math.min(60, Math.floor(Number(v) || 0)));
  }
  return out;
}
function applyCatalog(cat) {
  const deleted = new Set(Array.isArray(cat?.deleted) ? cat.deleted : []);
  const overrides = cat?.overrides && typeof cat.overrides === 'object' ? cat.overrides : {};
  const merged = [];
  for (const base of BASE_PRODUCTS) {
    if (deleted.has(base.id)) continue;
    const patch = overrides[base.id];
    merged.push(patch ? { ...base, ...patch, id: base.id, subcategory: base.subcategory, starsAmount: base.starsAmount, tonAmount: base.tonAmount, cryptoSymbol: base.cryptoSymbol, cryptoUsdValue: base.cryptoUsdValue, apiCompany: base.apiCompany, apiInputPer1M: base.apiInputPer1M, apiOutputPer1M: base.apiOutputPer1M } : { ...base });
  }
  for (const raw of Array.isArray(cat?.custom) ? cat.custom.slice(0, 100) : []) {
    const p = sanitizeCustomProduct(raw);
    if (p && !deleted.has(p.id) && !merged.some((x) => x.id === p.id)) merged.push(p);
  }
  SHOP_PRODUCTS.splice(0, SHOP_PRODUCTS.length, ...merged);
  return merged;
}
let catalogLoadedAt = 0, catalogInflight = null, catalogEverLoaded = false;
export async function loadCatalog(force = false) {
  // Dedupe within an invocation + 5s warm cache: handlers, panel and
  // endpoint used to each re-read the same KV record per request.
  if (!force && catalogEverLoaded && Date.now() - catalogLoadedAt < 5000) return SHOP_PRODUCTS;
  if (catalogInflight) return catalogInflight;
  catalogInflight = (async () => {
    try {
      const v = await kv.get(CATALOG_KEY);
      catalogLoadedAt = Date.now(); catalogEverLoaded = true;
      return applyCatalog(v && typeof v === 'object' ? v : emptyCatalog());
    } catch {
      // A KV error is NOT an empty catalog: keep the last applied
      // catalog (custom products must not vanish on a transient read).
      return SHOP_PRODUCTS;
    } finally { catalogInflight = null; }
  })();
  return catalogInflight;
}
export async function getCatalogState() {
  try { const v = await kv.get(CATALOG_KEY); return v && typeof v === 'object' ? { ...emptyCatalog(), ...v } : emptyCatalog(); }
  catch { return emptyCatalog(); }
}
async function mutateCatalog(fn) {
  const l = await withLock('admin:catalog', async () => {
    let cur;
    try { cur = await kv.get(CATALOG_KEY); } catch { return null; }
    const cat = cur && typeof cur === 'object' ? { ...emptyCatalog(), ...cur } : emptyCatalog();
    const next = fn(cat);
    if (!next) return null;
    next.updatedAt = Date.now();
    if (JSON.stringify(next).length > 60000) return null;
    try { await kv.set(CATALOG_KEY, next); } catch { return null; }
    catalogLoadedAt = Date.now(); catalogEverLoaded = true;
    applyCatalog(next);
    return next;
  }, { retries: 25 });
  return l.ok ? l.value : null;
}
export async function adminAddProduct(input) {
  const p = sanitizeCustomProduct(input);
  if (!p) return null;
  const cat = await mutateCatalog((c) => {
    if (c.custom.length >= 100 || BASE_PRODUCTS.some((x) => x.id === p.id) || c.custom.some((x) => x.id === p.id)) return null;
    c.custom = [...c.custom, p]; c.deleted = c.deleted.filter((id) => id !== p.id);
    return c;
  });
  return cat ? shopProduct(p.id) : null;
}
export async function adminUpdateProduct(id, patch) {
  await loadCatalog();
  const current = shopProduct(id);
  if (!current) return null;
  const clean = sanitizeProductOverride(current, patch);
  if (!clean || !Object.keys(clean).length) return null;
  const cat = await mutateCatalog((c) => {
    const ci = c.custom.findIndex((x) => x.id === id);
    if (ci >= 0) {
      const merged = sanitizeCustomProduct({ ...c.custom[ci], ...clean, id });
      if (!merged) return null;
      c.custom = c.custom.map((x, i) => i === ci ? merged : x);
    } else {
      if (!BASE_PRODUCTS.some((x) => x.id === id)) return null;
      c.overrides = { ...c.overrides, [id]: { ...(c.overrides[id] ?? {}), ...clean } };
      if (c.overrides[id].priceTomanOverride === null) delete c.overrides[id].priceTomanOverride;
    }
    return c;
  });
  return cat ? shopProduct(id) : null;
}
export async function adminDeleteProduct(id) {
  const cat = await mutateCatalog((c) => {
    if (c.custom.some((x) => x.id === id)) { c.custom = c.custom.filter((x) => x.id !== id); return c; }
    if (!BASE_PRODUCTS.some((x) => x.id === id)) return null;
    if (!c.deleted.includes(id)) c.deleted = [...c.deleted, id];
    return c;
  });
  return !!cat;
}
export async function adminRestoreProduct(id) {
  const cat = await mutateCatalog((c) => {
    c.deleted = c.deleted.filter((x) => x !== id);
    if (c.overrides[id]) { const o = { ...c.overrides }; delete o[id]; c.overrides = o; }
    return c;
  });
  return !!cat;
}
export const baseProduct = (id) => BASE_PRODUCTS.find((p) => p.id === id) ?? null;
