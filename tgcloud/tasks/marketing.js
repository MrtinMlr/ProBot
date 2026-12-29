import { api } from 'sdk';
import { runMarketing } from '../lib/marketing.js';
import { recoverPendingGiftCards } from '../lib/features.js';
import { processMirrorRetry } from '../lib/sqlmirror.js';
import { processNotificationQueue } from '../lib/reliability.js';

// Daily scheduled task (10:00 Tehran): abandoned-interest discount
// nudges + 3-day promo broadcast (lib/marketing.js), plus recovery of
// user gift cards stuck in pending_funding (lib/features.js).
export default async function () {
  await recoverPendingGiftCards().catch(() => {});
  // Periodic drain (#15): a lost enqueue never strands retry/notify rows.
  await processMirrorRetry(50).catch(() => {});
  await processNotificationQueue(api, 50).catch(() => {});
  await runMarketing(api);
}
