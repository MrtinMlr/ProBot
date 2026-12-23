import { api } from 'sdk';
import {
  t, mainMenu, profileView, inviteView, channelsView, supportView,
  helpView, settingsView, shopView, shopCategoryView, shopAiHubView, shopProductListView, shopProductView, replyKeyboard,
  addFundsView, purchasesView, invoiceView, promoPromptView, paymentInstructionsView, starsInvoiceView, starsStatusView, starsForUsd, topupsView, promoView, preorderView,
  apiKeyView, infoView,
} from '../lib/menu.js';
import { getLang, setLang, getBotUsername } from '../lib/user.js';
import { referralCount } from '../lib/referral.js';
import { ratesView, rateCategoryView, RATE_CATEGORIES } from '../lib/rates.js';
import { shopCategory, aiSubcategory, shopProducts, shopProduct, isNotified, toggleNotify } from '../lib/shop.js';
import { createOrder, listOrders, setPromoWaiting, getOrder, updateOrder } from '../lib/orders.js';
import { getUsdToman } from '../lib/rates.js';

export default async function (payload) {
  const data = payload?.data;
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
    addfunds: () => addFundsView(lang),
    credit: () => addFundsView(lang),
    purchases: async () => purchasesView(await listOrders(user.id), lang),
    topups: () => topupsView(lang),
    promo: () => promoView(lang),
    preorder: () => preorderView(lang),
    apikey: () => apiKeyView(lang),
    info: () => infoView(lang),
    profile: () => profileView(user, lang),
    invite: async () => inviteView(await getBotUsername(), user.id, lang, await referralCount(user.id)),
    channels: () => channelsView(lang),
    support: () => supportView(lang),
    help: () => helpView(lang),
    settings: () => settingsView(lang),
    'lang:toggle': () => settingsView(lang),
  };
  const make = views[data];
  if (make) {
    // Refresh can re-render identical content; Telegram rejects that edit.
    try { await api.editMessageText({ chat_id: chatId, message_id: messageId, ...(await make()) }); } catch { /* unchanged */ }
    if (data === 'lang:toggle') {
      // Editing the inline message cannot replace the persistent reply
      // keyboard; Telegram only swaps it on a newly sent message.
      await api.sendMessage({ chat_id: chatId, text: t(lang).langChanged, reply_markup: replyKeyboard(lang) });
    }
    return;
  }
  const rm = /^rates:(refresh:)?([a-z]+)$/.exec(data ?? '');
  if (rm && RATE_CATEGORIES.includes(rm[2])) {
    try { await api.editMessageText({ chat_id: chatId, message_id: messageId, ...(await rateCategoryView(rm[2], lang, !!rm[1])) }); } catch { /* unchanged */ }
    return;
  }
  // Shop category screens: shop:cat:<id> opens, shop:notify:<id> toggles notify-me.
  let view=null;
  const starsAct=/^shop:stars:(pay|status|cancel):([A-Za-z0-9-]+)$/.exec(data??'');
  if(starsAct){
    const order=await getOrder(user.id,starsAct[2]);
    if(starsAct[1]==='pay' && order && order.status==='pending_payment'){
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
  const pay=/^shop:pay:(card|wallet|stars|usdt|ton|trx):([a-z0-9_-]+)(?::([0-9]+))?$/.exec(data??'');
  if(pay && shopProduct(pay[2])){
    const order=await createOrder(user,shopProduct(pay[2]),await getUsdToman(),{paymentMethod:pay[1],discount:Number(pay[3]??0)});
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
    view=await invoiceView(shopProduct(ord[1]),lang);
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
