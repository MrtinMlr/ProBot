import { api } from 'sdk';
import {
  t, mainMenu, profileView, inviteView, channelsView, supportView,
  helpView, settingsView, shopView, shopCategoryView, shopAiHubView, shopProductListView, shopProductView, replyKeyboard,
  addFundsView, purchasesView, invoiceView, promoPromptView, paymentInstructionsView, starsInvoiceView, starsStatusView, starsForUsd, topupsView, promoView, preorderView,
  apiKeyView, infoView, topupCustomView, topupInvoiceView, topupStarsView, topupStatusView, topupInstructionsView,
} from '../lib/menu.js';
import { getLang, setLang, getBotUsername } from '../lib/user.js';
import { referralCount } from '../lib/referral.js';
import { ratesView, rateCategoryView, RATE_CATEGORIES } from '../lib/rates.js';
import { shopCategory, aiSubcategory, shopProducts, shopProduct, isNotified, toggleNotify } from '../lib/shop.js';
import { createOrder, listOrders, setPromoWaiting, getOrder, updateOrder, getPromoApplied } from '../lib/orders.js';
import { getUsdToman } from '../lib/rates.js';
import { getWallet, getBalance, createTopup, getTopup, updateTopup, debitWallet, refundWallet, setTopupWaiting, clearTopupWaiting, TOPUP_PRESETS, isExpired } from '../lib/wallet.js';

async function profileStats(user) {
  const [w, orders] = await Promise.all([getWallet(user.id), listOrders(user.id)]);
  return { balance: w.balance, orders: orders.length,
    spent: orders.filter((o) => o.status === 'paid').reduce((a, o) => a + (o.priceToman ?? 0), 0) };
}
async function makeTopup(user, amount) {
  const rate = await getUsdToman();
  const stars = rate ? starsForUsd(amount / rate) : null;
  return createTopup(user, amount, rate, stars);
}

export default async function (payload) {
  const data = typeof payload?.data === 'string' && payload.data.length <= 64 ? payload.data : null;
  if (!data || !payload?.from?.id) { if (payload?.id) await api.answerCallbackQuery({ callback_query_id: payload.id }); return; }
  const chatId = payload?.message?.chat?.id;
  const messageId = payload?.message?.message_id;
  const toast = data?.startsWith('shop:refresh') ? t(await getLang(payload.from ?? {})).shopRefreshed : undefined;
  if (payload?.id) await api.answerCallbackQuery({ callback_query_id: payload.id, ...(toast ? { text: toast } : {}) });
  if (!chatId || !messageId) return;
  const user = payload.from ?? {};
  let lang = await getLang(user);
  if (data === 'lang:toggle') lang = await setLang(user.id, lang === 'fa' ? 'en' : 'fa');

  const views = {
    rates: () => ratesView(lang),
    menu: () => ({ text: t(lang).welcome(user.first_name ?? ''), reply_markup: mainMenu(lang) }),
    shop: () => shopView(lang),
    'shop:refresh': () => shopView(lang),
    addfunds: async () => addFundsView(lang, await getBalance(user.id)),
    credit: async () => addFundsView(lang, await getBalance(user.id)),
    purchases: async () => purchasesView(await listOrders(user.id), lang),
    topups: async () => { const w = await getWallet(user.id); return topupsView(w.topups, lang, w.balance); },
    promo: () => promoView(lang),
    preorder: () => preorderView(lang),
    apikey: () => apiKeyView(lang),
    info: () => infoView(lang),
    profile: async () => profileView(user, lang, await profileStats(user)),
    invite: async () => inviteView(await getBotUsername(), user.id, lang, await referralCount(user.id)),
    channels: () => channelsView(lang),
    support: () => supportView(lang),
    help: () => helpView(lang),
    settings: () => settingsView(lang),
    'lang:toggle': () => settingsView(lang),
  };
  const make = views[data];
  if (make) {
    await clearTopupWaiting(user.id);
    // Refresh can re-render identical content; Telegram rejects that edit.
    try { await api.editMessageText({ chat_id: chatId, message_id: messageId, ...(await make()) }); } catch { /* unchanged */ }
    if (data === 'lang:toggle') {
      // Editing the inline message cannot replace the persistent reply
      // keyboard; Telegram only swaps it on a newly sent message.
      await api.sendMessage({ chat_id: chatId, text: t(lang).langChanged, reply_markup: replyKeyboard(lang) });
    }
    return;
  }
  let view=null;
  const rm = /^rates:(refresh:)?([a-z]+)$/.exec(data ?? '');
  if (rm && RATE_CATEGORIES.includes(rm[2])) {
    try { await api.editMessageText({ chat_id: chatId, message_id: messageId, ...(await rateCategoryView(rm[2], lang, !!rm[1])) }); } catch { /* unchanged */ }
    return;
  }
  const tuAmt=/^topup:amount:(\d+)$/.exec(data??'');
  if(tuAmt || data==='topup:custom'){
    if(data==='topup:custom'){ await setTopupWaiting(user.id); view=topupCustomView(lang); }
    else if (!TOPUP_PRESETS.includes(Number(tuAmt[1]))) { view=addFundsView(lang,await getBalance(user.id)); }
    else { const topup=await makeTopup(user,Number(tuAmt[1])); view=topup?topupInvoiceView(topup,lang,await getBalance(user.id)):addFundsView(lang,await getBalance(user.id)); }
    try{await api.editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const tuStars=/^topup:stars:(pay|status|cancel):([A-Za-z0-9-]+)$/.exec(data??'');
  if(tuStars){
    let topup=await getTopup(user.id,tuStars[2]);
    if(tuStars[1]==='pay' && topup && topup.status==='pending_payment' && !isExpired(topup) && topup.stars){
      await api.sendInvoice({ chat_id: chatId,
        title: lang==='fa'?'افزایش اعتبار با استارز':'Wallet top-up with Stars',
        description: `${lang==='fa'?'شارژ کیف پول':'Wallet top-up'} · ${topup.id}`,
        payload: topup.id, provider_token: '', currency: 'XTR',
        prices: [{ label: lang==='fa'?'استارز تلگرام':'Telegram Stars', amount: topup.stars }] });
      return;
    }
    if(tuStars[1]==='cancel' && topup && topup.status==='pending_payment')
      topup=await updateTopup(user.id,topup.id,{status:'cancelled',cancelledAt:Date.now()});
    view=topupStatusView(topup,lang,await getBalance(user.id));
    try{await api.editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const tuPay=/^topup:pay:(card|stars|usdt|ton|trx):([A-Za-z0-9-]+)$/.exec(data??'');
  if(tuPay){
    let topup=await getTopup(user.id,tuPay[2]);
    if(!topup) return;
    if(topup.status!=='pending_payment' || isExpired(topup)) return;
    topup=await updateTopup(user.id,topup.id,{paymentMethod:tuPay[1]});
    if(!topup) return;
    view=tuPay[1]==='stars' ? topupStarsView(topup,lang) : topupInstructionsView(topup,tuPay[1],lang);
    try{await api.editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  // Shop category screens: shop:cat:<id> opens, shop:notify:<id> toggles notify-me.
  const starsAct=/^shop:stars:(pay|status|cancel):([A-Za-z0-9-]+)$/.exec(data??'');
  if(starsAct){
    const order=await getOrder(user.id,starsAct[2]);
    if(starsAct[1]==='pay' && order && order.status==='pending_payment' && !isExpired(order)){
      const stars=starsForUsd(order.priceUsd);
      await updateOrder(user.id,order.id,{stars});
      await api.sendInvoice({
        chat_id: chatId,
        title: lang==='fa' ? 'پرداخت با استارز تلگرام' : 'Telegram Stars payment',
        description: `${lang==='fa'?order.nameFa:order.nameEn} · ${order.id}`,
        payload: order.id,
        provider_token: '',
        currency: 'XTR',
        prices: [{ label: lang==='fa'?'استارز تلگرام':'Telegram Stars', amount: stars }],
      });
      return;
    }
    if(starsAct[1]==='cancel' && order && order.status==='pending_payment'){
      const cancelled=await updateOrder(user.id,order.id,{status:'cancelled',cancelledAt:Date.now()});
      view=starsStatusView(cancelled,lang);
    } else {
      view=starsStatusView(order,lang);
    }
    try{await api.editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const pay=/^shop:pay:(card|wallet|stars|usdt|ton|trx):([a-z0-9_-]+)$/.exec(data??'');
  if(pay && shopProduct(pay[2])){
    let order=await createOrder(user,shopProduct(pay[2]),await getUsdToman(),{paymentMethod:pay[1],discount:await getPromoApplied(user.id,pay[2])});
    if(!order) return;
    if(pay[1]==='wallet' && order.status==='pending_payment' && order.priceToman){
      const bal=await debitWallet(user.id,order.priceToman);
      if(bal!==null){ const paid=await updateOrder(user.id,order.id,{status:'paid',paidAt:Date.now()});
        if(paid?.status==='paid') order=paid; else await refundWallet(user.id,order.priceToman); }
    }
    view=pay[1]==='stars' ? starsInvoiceView(order,lang) : paymentInstructionsView(order,pay[1],lang);
    try{await api.editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const promo=/^shop:promo:([a-z0-9_-]+)$/.exec(data??'');
  if(promo && shopProduct(promo[1])){
    await setPromoWaiting(user.id,promo[1]);
    view=promoPromptView(shopProduct(promo[1]),lang);
    try{await api.editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const ord=/^shop:order:([a-z0-9_-]+)$/.exec(data??'');
  if(ord && shopProduct(ord[1])){
    view=await invoiceView(shopProduct(ord[1]),lang,0,await getBalance(user.id));
    try{await api.editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
    return;
  }
  const sub=/^shop:(?:refresh:)?sub:([a-z0-9]+)$/.exec(data??'');
  const prod=/^shop:(?:refresh:)?product:([a-z0-9_-]+)$/.exec(data??'');
  if(data==='shop:refresh:aihub') view=await shopAiHubView(lang);
  else if(sub && aiSubcategory(sub[1])) view=await shopProductListView(`🧩 API ${aiSubcategory(sub[1]).name}`,shopProducts('aihub',sub[1]),lang,'shop:cat:aihub',`shop:refresh:sub:${sub[1]}`);
  else if(prod && shopProduct(prod[1])) view=await shopProductView(shopProduct(prod[1]),lang);
  else {
    const m = /^shop:(cat|notify):([a-z0-9]+)$/.exec(data ?? '');
    const category = m ? shopCategory(m[2]) : null;
    if (!category) return;
    if(category.id==='aihub' && m[1]==='cat') view=await shopAiHubView(lang);
    else if(m[1]==='cat' && shopProducts(category.id).length) view=await shopProductListView(`${category.icon} ${category.name}`,shopProducts(category.id),lang,'shop',`shop:refresh:cat:${category.id}`);
    else {
      const notified = m[1] === 'notify' ? await toggleNotify(category.id, user.id) : await isNotified(category.id, user.id);
      view=shopCategoryView(category, lang, notified);
    }
  }
  try{await api.editMessageText({ chat_id: chatId, message_id: messageId, ...view });}catch{}
}
