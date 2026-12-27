import { kv } from 'sdk';

// Single authoritative "the next plain text belongs to this prompt" state.
//
// Every prompt used to keep only its own waiting flag, so a stale search
// flag (or a lost ticket flag) made plain text run as a product search
// while a prompt like "write your problem" was on screen. Now arming any
// prompt also writes this one key, and the message handler trusts it over
// every legacy flag: search runs only when no prompt is active (or the
// active prompt IS search). Legacy flags remain as the routing mechanism
// and as a fallback for prompts armed before this state existed.
const key = (uid) => `input-state:${uid}`;
export const PROMPT_KINDS = ['search', 'ticket', 'gift', 'giftCreate', 'topup', 'watch', 'promo', 'tgTarget', 'stars', 'gram', 'admin'];
// 'none' is a tombstone: navigation (/start, any callback) writes it so a
// stale legacy flag that survives the clear (eventual KV) cannot resurrect
// an old prompt. Only arming a newer prompt overwrites it.

export async function setInputState(uid, state) {
  if (!uid || !state?.kind) return false;
  try { await kv.set(key(uid), { ...state, at: Date.now() }, { ttl: 900 }); return true; }
  catch { try { await kv.set(key(uid), { ...state, at: Date.now() }); return true; } catch { return false; } }
}
export async function getInputState(uid) {
  try {
    const v = await kv.get(key(uid));
    return v && typeof v === 'object' && (PROMPT_KINDS.includes(v.kind) || v.kind === 'none') ? v : null;
  } catch { return null; }
}
export async function clearInputState(uid) {
  try { await kv.set(key(uid), { kind: 'none', at: Date.now() }, { ttl: 900 }); }
  catch { try { await kv.set(key(uid), { kind: 'none', at: Date.now() }); } catch {} }
}
