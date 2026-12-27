import { processMirrorRetry } from '../lib/sqlmirror.js';
// Drains the SQLite mirror retry queue in bounded batches; re-enqueues itself while pending.
export default async function(){ return processMirrorRetry(20); }
