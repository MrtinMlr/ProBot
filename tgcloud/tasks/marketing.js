import { api } from 'sdk';
import { runMarketing } from '../lib/marketing.js';

// Daily scheduled task (10:00 Tehran): abandoned-interest discount
// nudges + 3-day promo broadcast. See lib/marketing.js.
export default async function () {
  await runMarketing(api);
}
