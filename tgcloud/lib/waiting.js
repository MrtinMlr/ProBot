import { clearSearchWaiting, clearWatchWaiting, clearStarsWaiting, clearGramWaiting } from './extras.js';
import { clearTicketWaiting, clearGiftWaiting, clearGiftCreateWaiting } from './features.js';
import { clearPromoWaiting, clearTgTargetWaiting } from './orders.js';
import { clearTopupWaiting } from './wallet.js';
import { clearInputState } from './inputstate.js';

// Every "send me a text next" prompt (search, custom Stars amount, ticket,
// gift code, top-up amount, price-watch target, promo code) stores its own
// waiting flag. They must be mutually exclusive and must never survive
// navigation: a stale flag makes the next plain text get consumed by the
// wrong prompt (e.g. a search query rejected as an invalid Stars amount).
// Handlers clear ALL flags on any command, reply-keyboard action, or menu
// callback; a prompt that needs a flag sets it again after the clear.
export async function clearLegacyWaiting(uid) {
  await Promise.all([
    clearSearchWaiting(uid),
    clearWatchWaiting(uid),
    clearStarsWaiting(uid),
    clearGramWaiting(uid),
    clearTicketWaiting(uid),
    clearGiftWaiting(uid),
    clearGiftCreateWaiting(uid),
    clearPromoWaiting(uid),
    clearTopupWaiting(uid),
    clearTgTargetWaiting(uid),
  ]);
}
export async function clearAllWaiting(uid) {
  await Promise.all([clearLegacyWaiting(uid), clearInputState(uid)]);
}
