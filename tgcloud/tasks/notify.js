import { api, tasks } from 'sdk';
import { processNotificationQueue } from '../lib/reliability.js';

// Background queue worker (audit 2026-12-28): broadcasts enqueue durable
// notification rows, then this task drains them in bounded batches and
// re-enqueues itself while pending rows remain (cursor = the queue
// itself; claim/owner logic in reliability.js prevents double-claims).
// At-most-once task delivery: a lost run leaves rows pending for the
// next broadcast/admin queue-process tap, never lost messages.
export default async function () {
  const r = await processNotificationQueue(api, 30).catch(() => ({ pending: 0, error: true }));
  if ((r.pending ?? 0) > 0 && !r.locked) {
    try { await tasks.enqueue('notify', {}, { delay: 30 }); } catch { /* next trigger drains */ }
  }
  return r;
}
