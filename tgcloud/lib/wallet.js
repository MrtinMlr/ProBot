import { kv } from 'sdk';
import { setInputState } from './inputstate.js';
import { pruneToBytes, KV_BYTE_BUDGET, kvBytes, withLock } from './reliability.js';
import { mirrorWalletOp } from './sqlmirror.js';

// Wallet: balance (toman) + top-up records, one kv entry per user.
const key = (uid) => `wallet:${uid}`;
const MAX_TOPUPS = 200;
const MAX_LEDGER = 1000;
export const TOPUP_PRESETS = [200000, 500000, 1000000, 2000000, 5000000, 10000000];
// Wallet top-up paid with Stars uses the shop's fixed Stars price:
// 1 Star = 5,000 toman (same as tg-stars products), never the USD rate.
export const TOPUP_STAR_TOMAN = 5000;
export const starsForTopupToman = (amountToman) => Math.max(1, Math.ceil((Number(amountToman) || 0) / TOPUP_STAR_TOMAN));
export const TOPUP_MIN = 100000;
export const TOPUP_MAX = 100000000;
// Daily financial guardrails (Tehran calendar day). Pending top-ups count
// toward the top-up cap so repeated unpaid requests cannot bypass it.
export const DAILY_TOPUP_LIMIT_TOMAN = 20000000;
export const DAILY_DEBIT_LIMIT_TOMAN = 20000000;
const TEHRAN_OFFSET_MS = 3.5 * 60 * 60 * 1000;
export const tehranDayStart = (now = Date.now()) =>
  Math.floor((now + TEHRAN_OFFSET_MS) / 86400000) * 86400000 - TEHRAN_OFFSET_MS;
export function dailyWalletUsage(wallet, now = Date.now()) {
  const start = tehranDayStart(now);
  // Expired pending top-ups no longer count: an abandoned request must
  // not lock the user out of topping up for the rest of the day.
  const topupToman = (wallet?.topups ?? [])
    .filter((x) => x.createdAt >= start && (x.status === 'paid'
      || (x.status === 'pending_payment' && now - (x.createdAt ?? 0) <= PENDING_TTL_MS)))
    .reduce((sum, x) => sum + (Number(x.amountToman) || 0), 0);
  const debitToman = (wallet?.ledger ?? [])
    .filter((x) => x.at >= start && x.type === 'purchase')
    .reduce((sum, x) => sum + Math.abs(Number(x.amountToman) || 0), 0);
  return { topupToman, debitToman, dayStart: start };
}

export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
export const isExpired = (x) => x?.status === 'pending_payment' && Date.now() - (x.createdAt ?? 0) > PENDING_TTL_MS;
export function randomId(prefix) {
  let rand;
  try { rand = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(36).padStart(2, '0')).join(''); }
  catch { rand = Math.random().toString(36).slice(2, 12); }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${rand.toUpperCase()}`;
}
// Fail-closed: a KV error is flagged, never silently turned into a real
// zero balance for financial operations (display may still show 0).
export async function getWallet(uid, opts = {}) {
  try {
    // Financial read-modify-write paths pass {consistent:true}: an
    // ordinary KV read may lag the last write (SDK docs), and the lock
    // alone does not guarantee the value read after it is the latest.
    // Consistent reads are rate-limited, so display paths stay ordinary.
    const v = opts.consistent ? await kv.get(key(uid), { consistent: true }) : await kv.get(key(uid));
    if (v == null) return { balance: 0, topups: [], ledger: [], locked: false };
    if (typeof v === 'object' && Number.isFinite(Number(v.balance)) && Array.isArray(v.topups))
      return { balance: Number(v.balance), topups: v.topups, ledger: Array.isArray(v.ledger) ? v.ledger : [], locked: v.locked === true };
    return { balance: 0, topups: [], ledger: [], locked: false, error: true };
  } catch { return { balance: 0, topups: [], ledger: [], locked: false, error: true }; }
}

// Wallet lock delegates to reliability.withLock: atomic kv.add acquire,
// CAS steal/release, owner-token fallback only on old runtimes. Retries
// let a concurrent legitimate op wait instead of losing its update.
async function withWalletLock(name,fn){
 const r=await withLock(name,fn,{ttlMs:15000,retries:25});
 return r.ok?r.value:null;
}

// Durable wallet idempotency: one small KV record per financial op,
// independent of the prunable display ledger. Deleting old ledger rows
// can therefore never resurrect a debit/refund/credit for re-execution.
// Written AFTER saveWallet succeeds (a crash before it still leaves the
// ledger ref as fallback; writing it first could mark an op done whose
// balance change never saved).
const opHash=(v)=>{let h1=2166136261,h2=424242;for(const c of String(v)){h1=Math.imul(h1^c.charCodeAt(0),16777619)>>>0;h2=Math.imul(h2^c.charCodeAt(0),31)>>>0}return h1.toString(36)+h2.toString(36)};
export const walletOpKey=(uid,type,ref)=>`wallet-op:${uid}:${String(type).replace(/[^A-Za-z0-9-]/g,'-')}:${opHash(ref)}`;
export async function getWalletOp(uid,type,ref){
 if(!ref)return null;
 try{const v=await kv.get(walletOpKey(uid,type,ref),{consistent:true});return v&&typeof v==='object'?v:null}catch{return null}
}
export async function recordWalletOp(uid,type,ref,amountToman,balanceAfter){
 if(!ref)return false;
 const rec={type,ref:String(ref).slice(0,120),amountToman,balanceAfter,at:Date.now()};
 try{
  if(typeof kv.add==='function'){if(await kv.add(walletOpKey(uid,type,ref),rec))return true;return !!(await getWalletOp(uid,type,ref))}
  await kv.set(walletOpKey(uid,type,ref),rec);return true;
 }catch{return false}
}
// Daily limits from atomic incr counters keyed by Tehran day, not from
// prunable topup/ledger history. TTL 48h garbage-collects old days.
export const dailyKey=(uid,kind,now=Date.now())=>`wallet-daily:${uid}:${kind}:${tehranDayStart(now)}`;
export async function dailyCounter(uid,kind,now=Date.now()){
 try{const v=await kv.get(dailyKey(uid,kind,now),{consistent:true});return Number.isFinite(Number(v))?Number(v):0}catch{return null}
}
export async function bumpDaily(uid,kind,amount,now=Date.now()){
 if(!amount)return true;
 try{
  if(typeof kv.incr==='function'){await kv.incr(dailyKey(uid,kind,now),amount,{ttl:172800});return true}
  const cur=await dailyCounter(uid,kind,now);if(cur==null)return false;
  await kv.set(dailyKey(uid,kind,now),cur+amount,{ttl:172800});return true;
 }catch{return false}
}
// Combined usage: atomic counter when present, legacy history as floor
// (migration: ops before counters existed still count today).
export async function dailyUsageAtomic(uid,wallet,now=Date.now()){
 const legacy=dailyWalletUsage(wallet,now);
 const [topup,debit]=await Promise.all([dailyCounter(uid,'topup',now),dailyCounter(uid,'debit',now)]);
 return{topupToman:Math.max(legacy.topupToman,topup??0),debitToman:Math.max(legacy.debitToman,debit??0),dayStart:legacy.dayStart,counterError:topup==null||debit==null};
}

// Global charge-id registry: one Telegram charge can credit exactly one record.
export async function claimChargeId(chargeId, ref) { if(!chargeId||typeof chargeId!=='string')return false; const r=await withWalletLock(`charge:${chargeId}`,()=>claimChargeIdInner(chargeId, ref)); return r===true; }
async function claimChargeIdInner(chargeId, ref) {
  if (!chargeId || typeof chargeId !== 'string') return false; // real Stars payment must carry a charge id
  try {
    // Atomic claim: add() only writes when absent, so one charge id can
    // never be claimed by two records even across runtimes.
    if (typeof kv.add === 'function') {
      if (await kv.add(`charge:${chargeId}`, ref)) return true;
      return (await kv.get(`charge:${chargeId}`)) === ref;
    }
    const existing = await kv.get(`charge:${chargeId}`);
    if (existing && existing !== ref) return false;
    if (!existing) await kv.set(`charge:${chargeId}`, ref);
    return true;
  } catch { return false; }
}
// Ledger: every balance change with before/after, reason and reference.
export function addLedger(w, type, amountToman, ref = null, note = null) {
  w.ledger = w.ledger ?? [];
  w.ledger.unshift({ id: randomId('TX'), type, amountToman, balanceBefore: w.balance - amountToman, balanceAfter: w.balance, ref, note, at: Date.now() });
  w.ledger = w.ledger.slice(0, MAX_LEDGER);
}
async function saveWallet(uid, w) {
  w.topups = w.topups.slice(0, MAX_TOPUPS);
  w.ledger = (w.ledger ?? []).slice(0, MAX_LEDGER);
  // Byte cap (KV 64KB): shed oldest ledger first, then oldest settled
  // top-ups; pending top-ups are never pruned (money in flight).
  const size = () => kvBytes(w); // UTF-8 bytes, not UTF-16 code units (Persian text)
  while (size() > KV_BYTE_BUDGET && w.ledger.length > 1) w.ledger.pop();
  while (size() > KV_BYTE_BUDGET && w.topups.length > 1) {
    const i = [...w.topups].map((x, j) => [x, j]).reverse().find(([x]) => x.status !== 'pending_payment')?.[1];
    if (i == null) break;
    w.topups.splice(i, 1);
  }
  if (size() > KV_BYTE_BUDGET) {
    // Protected records alone overflow: shed ledger entirely, then fail
    // closed rather than write a value KV will reject/corrupt.
    w.ledger = [];
    if (size() > KV_BYTE_BUDGET) throw new Error('WALLET_TOO_LARGE');
  }
  await kv.set(key(uid), w);
  return w;
}
// null (not 0) when the wallet could not be read: display must say so.
export const getBalance = async (uid) => { const w = await getWallet(uid); return w.error ? null : w.balance; };

// Displayed numbers are English digits; typed input may use Persian/Arabic digits.
export const normalizeDigits = (v) => String(v ?? '')
  .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/٫/g, '.');
// Parse a user-typed amount: Persian/Arabic digits, separators, تومان suffix.
export function parseAmount(text) {
  const norm = normalizeDigits(text)
    .replace(/[,,\s]/g, '')
    .replace(/تومان|toman/gi, '');
  if (!/^\d+$/.test(norm)) return null;
  const n = Number(norm);
  return n >= TOPUP_MIN && n <= TOPUP_MAX ? n : null;
}

export async function createTopup(user, amountToman, usdTomanRate, stars) { return withWalletLock(`wallet:${user.id}`,()=>createTopupInner(user, amountToman, usdTomanRate, stars)); }
async function createTopupInner(user, amountToman, usdTomanRate, stars) {
  if (!Number.isInteger(amountToman) || amountToman < TOPUP_MIN || amountToman > TOPUP_MAX) return null;
  const w = await getWallet(user.id,{consistent:true});
  if (w.error || w.locked) return null;
  if ((await dailyUsageAtomic(user.id,w)).topupToman + amountToman > DAILY_TOPUP_LIMIT_TOMAN) return null;
  const now = Date.now();
  // Persist expiry of stale pending top-ups so they stop counting/displaying as pending.
  for (const x of w.topups) if (isExpired(x)) { x.status = 'expired'; x.expiredAt = now; }
  if (w.topups.filter((x) => x.status === 'pending_payment' && !isExpired(x)).length >= 20) return null; // cap protected records
  const dup = w.topups.find((x) => x.amountToman === amountToman && x.status === 'pending_payment' && now - x.createdAt < 60000);
  if (dup) return dup;
  const topup = {
    id: randomId('TU'),
    userId: user.id, username: user.username ?? null,
    amountToman,
    amountUsd: usdTomanRate ? Math.round((amountToman / usdTomanRate) * 100) / 100 : null,
    stars: stars ?? null,
    paymentMethod: null, status: 'pending_payment', createdAt: now, expiresAt: now + PENDING_TTL_MS,
  };
  w.topups.unshift(topup);
  await saveWallet(user.id, w);
  await bumpDaily(user.id,'topup',amountToman);
  return topup;
}
export async function getTopup(uid, id) {
  return (await getWallet(uid)).topups.find((x) => x.id === id) ?? null;
}
const TOPUP_TRANSITIONS = { pending_payment: ['pending_payment', 'paid', 'cancelled', 'expired'], paid: ['paid', 'refunded'], cancelled: ['cancelled'], expired: ['expired'], refunded: ['refunded'] };
export async function updateTopup(uid, id, patch) { return withWalletLock(`wallet:${uid}`,()=>updateTopupInner(uid, id, patch)); }
async function updateTopupInner(uid, id, patch) {
  const w = await getWallet(uid,{consistent:true});
  if (w.error) return null;
  const i = w.topups.findIndex((x) => x.id === id);
  if (i < 0) return null;
  if (patch.status && !(TOPUP_TRANSITIONS[w.topups[i].status] ?? []).includes(patch.status)) return w.topups[i];
  const { amountToman, stars, userId, ...safe } = patch; // immutable fields
  const wasPending=w.topups[i].status==='pending_payment';
  w.topups[i] = { ...w.topups[i], ...safe };
  await saveWallet(uid, w);
  // A cancelled/expired pending top-up frees today's atomic counter.
  if(wasPending&&['cancelled','expired'].includes(w.topups[i].status)&&w.topups[i].createdAt>=tehranDayStart())
    await bumpDaily(uid,'topup',-w.topups[i].amountToman);
  return w.topups[i];
}
// Credit a paid top-up exactly once. Returns {topup, balance, credited}.
export async function creditTopup(uid, id, patch = {}) { const r=await withWalletLock(`wallet:${uid}`,()=>creditTopupInner(uid, id, patch));return r??{topup:null,balance:0,credited:false,locked:true}; }
async function creditTopupInner(uid, id, patch = {}) {
  const w = await getWallet(uid,{consistent:true});
  if (w.error) return { topup: null, balance: w.balance, credited: false, error: true };
  const i = w.topups.findIndex((x) => x.id === id);
  if (i < 0) return { topup: null, balance: w.balance, credited: false };
  if (w.topups[i].status === 'paid') return { topup: w.topups[i], balance: w.balance, credited: false };
  if (w.topups[i].status !== 'pending_payment' || isExpired(w.topups[i]))
    return { topup: w.topups[i], balance: w.balance, credited: false, rejected: true };
  if (patch.telegramPaymentChargeId && w.topups.some((x) => x.id !== id && x.telegramPaymentChargeId === patch.telegramPaymentChargeId))
    return { topup: w.topups[i], balance: w.balance, credited: false, rejected: true };
  if(await getWalletOp(uid,'topup',id))return{topup:w.topups[i],balance:w.balance,credited:false};
  w.topups[i] = { ...w.topups[i], ...patch, status: 'paid', paidAt: Date.now() };
  w.balance += w.topups[i].amountToman;
  addLedger(w, 'topup', w.topups[i].amountToman, id, patch.paymentMethod ?? null);
  await saveWallet(uid, w);
  await recordWalletOp(uid,'topup',id,w.topups[i].amountToman,w.balance);
  return { topup: w.topups[i], balance: w.balance, credited: true };
}
// Deduct for a wallet purchase. Returns new balance or null if insufficient.
export async function debitWallet(uid, amountToman, ref = null) { return withWalletLock(`wallet:${uid}`,()=>debitWalletInner(uid, amountToman, ref)); }
async function debitWalletInner(uid, amountToman, ref = null) {
  if (!Number.isInteger(amountToman) || amountToman <= 0) return null;
  const w = await getWallet(uid,{consistent:true});
  if (w.error) return null;
  // Idempotent by ref via durable op record (ledger is only fallback):
  // a retried debit must never charge twice, even after ledger pruning.
  if (ref) {
    const op = await getWalletOp(uid,'purchase',ref);
    if (op) return Math.abs(op.amountToman) === amountToman ? w.balance : null;
    const prior = (w.ledger ?? []).find((x) => x.type === 'purchase' && x.ref === ref);
    if (prior) { await recordWalletOp(uid,'purchase',ref,amountToman,w.balance); return Math.abs(prior.amountToman) === amountToman ? w.balance : null; }
  }
  if (w.locked || w.balance < amountToman) return null;
  if ((await dailyUsageAtomic(uid,w)).debitToman + amountToman > DAILY_DEBIT_LIMIT_TOMAN) return null;
  w.balance -= amountToman;
  addLedger(w, 'purchase', -amountToman, ref);
  await saveWallet(uid, w);
  await recordWalletOp(uid,'purchase',ref,amountToman,w.balance);
  await bumpDaily(uid,'debit',amountToman);
  return w.balance;
}

export async function refundWallet(uid, amountToman, ref = null) { return withWalletLock(`wallet:${uid}`,()=>refundWalletInner(uid, amountToman, ref)); }
async function refundWalletInner(uid, amountToman, ref = null) {
  if (!Number.isInteger(amountToman) || amountToman <= 0) return null;
  const w = await getWallet(uid,{consistent:true});
  if (w.error) return null;
  if (ref && await getWalletOp(uid,'refund',ref)) return w.balance;
  if (ref && (w.ledger ?? []).some((x) => x.type === 'refund' && x.ref === ref)) { await recordWalletOp(uid,'refund',ref,amountToman,w.balance); return w.balance; }
  w.balance += amountToman;
  addLedger(w, 'refund', amountToman, ref);
  await saveWallet(uid, w);
  await recordWalletOp(uid,'refund',ref,amountToman,w.balance);
  return w.balance;
}

// Clawback of previously granted rewards on refund: idempotent by ref,
// may take balance negative (spending then blocks until topped up), and
// is not stopped by wallet lock/daily cap because it reverses our credit.
export async function debitWalletClawback(uid, amountToman, ref, type='clawback') { return withWalletLock(`wallet:${uid}`,()=>debitWalletClawbackInner(uid, amountToman, ref, type)); }
async function debitWalletClawbackInner(uid, amountToman, ref, type) {
  if (!Number.isInteger(amountToman) || amountToman <= 0 || !ref) return null;
  const w = await getWallet(uid,{consistent:true}); if (w.error) return null;
  if (await getWalletOp(uid,type,ref)) return w.balance;
  if ((w.ledger ?? []).some((x) => x.type === type && x.ref === ref)) { await recordWalletOp(uid,type,ref,amountToman,w.balance); return w.balance; }
  w.balance -= amountToman; addLedger(w, type, -amountToman, ref);
  try { await saveWallet(uid, w); } catch { return null; }
  await recordWalletOp(uid,type,ref,amountToman,w.balance);
  return w.balance;
}
// Generic idempotent credit (cashback / referral reward). Ref is required
// so a retry can never credit twice; locked wallets still receive rewards.
export async function creditWallet(uid, amountToman, ref, type = 'credit') { return withWalletLock(`wallet:${uid}`,()=>creditWalletInner(uid, amountToman, ref, type)); }
async function creditWalletInner(uid, amountToman, ref, type = 'credit') {
  if (!Number.isInteger(amountToman) || amountToman <= 0 || !ref) return null;
  const w = await getWallet(uid,{consistent:true});
  if (w.error) return null;
  if (await getWalletOp(uid,type,ref)) return w.balance;
  if ((w.ledger ?? []).some((x) => x.type === type && x.ref === ref)) { await recordWalletOp(uid,type,ref,amountToman,w.balance); return w.balance; }
  w.balance += amountToman;
  addLedger(w, type, amountToman, ref);
  try { await saveWallet(uid, w); } catch { return null; }
  await recordWalletOp(uid,type,ref,amountToman,w.balance);
  return w.balance;
}

// Custom-amount entry state (next message is the amount).
const waitKey = (uid) => `topup-wait:${uid}`;
export async function setTopupWaiting(uid) { await setInputState(uid, { kind: 'topup' }); try { await kv.set(waitKey(uid), 1, { ttl: 600 }); } catch { try { await kv.set(waitKey(uid), 1); } catch {} } }
export async function getTopupWaiting(uid) { try { return await kv.get(waitKey(uid)); } catch { return null; } }
export async function clearTopupWaiting(uid) { try { await kv.delete(waitKey(uid)); } catch {} } // KV cannot store null

// Admin wallet lock: blocks new top-ups and wallet spending. Refunds and
// crediting an already-paid Stars top-up remain possible so paid money is
// never trapped by the lock.
export async function setWalletLocked(uid, locked) { return withWalletLock(`wallet:${uid}`,()=>setWalletLockedInner(uid, locked)); }
async function setWalletLockedInner(uid, locked) {
  const w = await getWallet(uid,{consistent:true});
  if (w.error) return null;
  w.locked = locked === true;
  try { await saveWallet(uid, w); } catch { return null; }
  return w;
}
export const isWalletLocked = async (uid) => {
  const w = await getWallet(uid);
  return w.error ? null : w.locked === true;
};
