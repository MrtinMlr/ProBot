import { api } from 'sdk';
import { runMarketing } from '../lib/marketing.js';
import { recoverPendingGiftCards } from '../lib/features.js';

// Daily scheduled task (10:00 Tehran): abandoned-interest discount
// nudges + 3-day promo broadcast (lib/marketing.js), plus recovery of
// user gift cards stuck in pending_funding (lib/features.js).
export default async function () {
  await recoverPendingGiftCards().catch(() => {});
  await runMarketing(api);
}
