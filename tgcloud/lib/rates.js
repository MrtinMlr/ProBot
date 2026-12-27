import { fetch, kv } from 'sdk';

// Internal pricing rates only (no user-facing rates section; removed
// 2026-12-26 at Martin's order): free-market USD + live TON for pricing.
// Responses are cached in the Serverless kv store for 90 seconds so taps
// don't hammer the providers. Any failure lands on a graceful message.

export const RATE_CACHE_MS = 90 * 1000;
export const RATE_MAX_STALE_MS = 15 * 60 * 1000; // pricing never uses older stale data // live USD: refresh every 1-2 minutes
const CACHE_MS = RATE_CACHE_MS;
// TGJU free-market (بازار آزاد) mirrors, no key. Values are rial strings.
const TGJU_HOSTS = ['call2', 'call3', 'call1'];
const TGJU_KEYS = { USD:'price_dollar_rl', EUR:'price_eur', GBP:'price_gbp', AED:'price_aed', TRY:'price_try' };
const TROY_OZ_GRAMS = 31.1034768;


// NOTE: Telegram Serverless has NO setTimeout/timers. The previous
// timeout race + sleep() threw ReferenceError on every rate fetch in
// production (tests stubbed timers, so they passed). Never use timers here.
export async function fetchJsonWithRetry(url, { attempts = 3 } = {}) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers: {
        accept: 'application/json',
        'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36',
      } });
      if (res && res.ok === false) {
        const err = new Error(`http ${res.status}`); err.status = res.status;
        if (res.status >= 400 && res.status < 500 && res.status !== 429) throw err;
        throw err;
      }
      return await res.json();
    } catch (e) {
      last = e;
      if (e?.status >= 400 && e?.status < 500 && e?.status !== 429) break;
    }
  }
  throw last ?? new Error('fetch failed');
}
// One attempt per source on the pricing path: redundancy comes from
// parallel sources/hosts below, not sequential retries that stack
// latency on every cache miss (90s) and make the whole bot feel slow.
const getJson = (url) => fetchJsonWithRetry(url, { attempts: 1 });
const plausible = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;

const inflight = new Map();
async function cached(key, load, force) {
  if (!force) {
    try {
      const hit = await kv.get(`rates:v3:${key}`);
      if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
    } catch { /* kv unavailable */ }
  }
  // Stampede guard: concurrent taps on a cache miss share one load
  // instead of each firing its own set of provider fetches.
  if (inflight.has(key)) return inflight.get(key);
  const run = (async () => {
    let data;
    try { data = await load(force); } catch (e) {
      try { const hit = await kv.get(`rates:v3:${key}`); if (hit?.data) return { ...hit.data, _stale: true, _at: hit.at }; } catch { /* no stale */ }
      throw e;
    }
    data = { ...data, _at: Date.now() };
    try { await kv.set(`rates:v3:${key}`, { at: Date.now(), data }, { ttl: 2592000 }); } catch {
      try { await kv.set(`rates:v3:${key}`, { at: Date.now(), data }); } catch { /* ignore */ }
    }
    return data;
  })();
  inflight.set(key, run);
  try { return await run; } finally { if (inflight.get(key) === run) inflight.delete(key); }
}


const rial = (row) => { const v = Number(String(row?.p ?? '').replace(/,/g, '')); return v > 0 ? v / 10 : null; }; // rial -> toman
// TGJU rows carry daily change percent (dp) and/or absolute change (d) when available.
const changeOf = (row) => {
  const dp = Number(String(row?.dp ?? '').replace(/,/g, ''));
  if (Number.isFinite(dp) && row?.dp != null && row.dp !== '') return dp;
  const d = Number(String(row?.d ?? '').replace(/,/g, ''));
  const p = Number(String(row?.p ?? '').replace(/,/g, ''));
  return Number.isFinite(d) && p > d && d !== 0 ? Math.round((d / (p - d)) * 10000) / 100 : null;
};
async function loadTgju() {
  // All mirrors in parallel, first valid in host order wins; sequential
  // hosts x retries was up to 9 stacked fetches on a cache miss.
  const settled = await Promise.allSettled(TGJU_HOSTS.map(async (host) => {
    const j = await getJson(`https://${host}.tgju.org/ajax.json`);
    const c = j?.current ?? {};
    const toman = {};
    for (const [code, key] of Object.entries(TGJU_KEYS)) toman[code] = rial(c[key]);
    if (!toman.USD || toman.USD < 10000) throw new Error('implausible tgju usd');
    const changes = {};
    for (const [code, key] of Object.entries(TGJU_KEYS)) changes[code] = changeOf(c[key]);
    return {
      toman, changes, gram18: rial(c.geram18), gram24: rial(c.geram24),
      gram18Change: changeOf(c.geram18), gram24Change: changeOf(c.geram24),
      sekee: rial(c.sekee), sekeeChange: changeOf(c.sekee),
      ons: Number(String(c.ons?.p ?? '').replace(/,/g, '')) || null, onsChange: changeOf(c.ons),
      date: c.price_dollar_rl?.ts ?? null, source: 'tgju.org (بازار آزاد)',
    };
  }));
  const ok = settled.find((x) => x.status === 'fulfilled');
  if (ok) return ok.value;
  throw settled[0]?.reason ?? new Error('tgju unavailable');
}
const tgju = (force) => cached('tgju', loadTgju, force);

// Fallback when TGJU blocks the serverless egress IP: Wallex public API,
// USDT/TMN last price tracks free-market USD closely. No key needed.
async function loadWallex() {
  const j = await getJson('https://api.wallex.ir/v1/depth?symbol=USDTTMN');
  const ask = Number(j?.result?.ask?.[0]?.price), bid = Number(j?.result?.bid?.[0]?.price);
  const usd = ask && bid ? Math.round((ask + bid) / 2) : (ask || bid);
  if (!plausible(usd, 10000, 5000000)) throw new Error('implausible wallex usdt');
  return { toman: { USD: usd }, changes: {},
    gram18: null, gram24: null, sekee: null, ons: null,
    date: new Date().toISOString(), source: 'wallex.ir (تتر، نزدیک دلار آزاد)' };
}
const wallex = (force) => cached('wallex', loadWallex, force);
async function loadTabdeal() {
  const j = await getJson('https://api.tabdeal.org/r/api/v1/depth?symbol=USDTIRT');
  const ask = Number(j?.asks?.[0]?.[0]), bid = Number(j?.bids?.[0]?.[0]);
  const usd = ask && bid ? Math.round((ask + bid) / 2) : (ask || bid);
  if (!plausible(usd, 10000, 5000000)) throw new Error('implausible tabdeal usdt');
  return { toman: { USD: usd }, changes: {},
    gram18: null, gram24: null, sekee: null, ons: null,
    date: new Date().toISOString(), source: 'tabdeal.org (تتر، نزدیک دلار آزاد)' };
}
const tabdeal = (force) => cached('tabdeal', loadTabdeal, force);
async function freeMarket(force) {
  // Cross-check independent free-market sources when more than one is
  // reachable: a manipulated/broken single source must not price the shop.
  // Resolve as soon as two fresh sources agree within 5% instead of
  // waiting for the slowest third source; cross-check is preserved.
  const settled=await new Promise((resolve)=>{
    const src=[tgju(force),wallex(force),tabdeal(force)],out=new Array(src.length);let done=0;
    src.forEach((pr,i)=>pr.then(v=>{out[i]={status:'fulfilled',value:v};},e=>{out[i]={status:'rejected',reason:e};}).then(()=>{
      done++;
      const vals=out.filter(x=>x?.status==='fulfilled'&&x.value?.toman?.USD&&(!x.value._stale||Date.now()-(x.value._at??0)<=RATE_MAX_STALE_MS)).map(x=>x.value.toman.USD);
      const agree=vals.some(a=>vals.some(b=>b!==a&&Math.max(a,b)/Math.min(a,b)<=1.05));
      if(agree||done===src.length)resolve(out);
    }));
  });
  let ok=settled.filter(x=>x?.status==='fulfilled'&&x.value?.toman?.USD).map(x=>x.value);
  if(!ok.length)throw settled[0]?.reason??new Error('free market unavailable');
  // A stale cached source must never poison fresh ones: drop stale
  // entries older than the pricing cap when any fresher source exists.
  const fresh=ok.filter(x=>!x._stale||Date.now()-(x._at??0)<=RATE_MAX_STALE_MS);
  if(fresh.length)ok=fresh;
  // Pick the largest cluster of sources agreeing within 5%; a lone
  // broken/manipulated source is ignored instead of hiding the shop.
  // Two fresh sources disagreeing with no majority still fail closed.
  const sorted=[...ok].sort((a,b)=>a.toman.USD-b.toman.USD);
  let cluster=[sorted[0]];
  for(const x of sorted){const c=sorted.filter(y=>y.toman.USD>=x.toman.USD&&y.toman.USD<=x.toman.USD*1.05);if(c.length>cluster.length)cluster=c;}
  if(ok.length>1&&cluster.length<2)throw new Error('free-market sources disagree');
  const values=cluster.map(x=>x.toman.USD).sort((a,b)=>a-b);
  const median=values[Math.floor(values.length/2)];
  const primary=cluster[0];
  return {...primary,toman:{...primary.toman,USD:median},_sources:cluster.length,_stale:cluster.every(x=>x._stale),_at:Math.max(...cluster.map(x=>x._at??0))||primary._at};
}

const LOADERS = {
  // کریپتو: CoinGecko simple price with 24h change.
  crypto: async () => {
    try {
      const [j, cb] = await Promise.all([
        getJson('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,the-open-network,tether,tron,binancecoin,solana,dogecoin,ripple,litecoin&vs_currencies=usd&include_24hr_change=true'),
        getJson('https://api.coinbase.com/v2/prices/TON-USD/spot').catch(() => null),
      ]);
      if (!plausible(j?.bitcoin?.usd, 100, 10000000) || !plausible(j?.tether?.usd, 0.5, 2) || !plausible(j?.['the-open-network']?.usd, 0.01, 100)) throw new Error('implausible crypto price');
      // Cross-check TON against Coinbase (fetched in parallel above).
      const ton2=Number(cb?.data?.amount);
      if(plausible(ton2,0.01,100)){const ton=j['the-open-network'].usd;
        if(Math.max(ton,ton2)/Math.min(ton,ton2)>1.05)throw new Error('ton sources disagree');
        j['the-open-network']={...j['the-open-network'],usd:(ton+ton2)/2};}
      return { ...j, _source: 'CoinGecko+Coinbase' };
    } catch (e) { if(e?.message==='ton sources disagree')throw e; /* CoinGecko rate-limits shared IPs: Coinbase spot fallback */ }
    const spot = async (pair) => { try { const j = await getJson(`https://api.coinbase.com/v2/prices/${pair}/spot`); return Number(j?.data?.amount) || null; } catch { return null; } };
    const [btc, eth, ton, usdt, trx, bnb, sol, doge, xrp, ltc] = await Promise.all(['BTC','ETH','TON','USDT','TRX','BNB','SOL','DOGE','XRP','LTC'].map((x)=>spot(x+'-USD')));
    if (!plausible(btc, 100, 10000000)) throw new Error('crypto unavailable');
    if (!plausible(ton, 0.01, 100)) throw new Error('ton price unavailable');
    const m=(v)=>Number(v)>0?{usd:Number(v)}:null;
    return { bitcoin: { usd: btc }, ethereum: m(eth), 'the-open-network': { usd: ton },
      tether: m(usdt) ?? { usd: 1 }, tron: m(trx), binancecoin: m(bnb), solana: m(sol),
      dogecoin: m(doge), ripple: m(xrp), litecoin: m(ltc), _source: 'Coinbase' };
  },
};

export async function getUsdToman() {
  // Pricing rate: free-market only, fail closed. The official IRR rate
  // (a few thousand Toman) must never price the shop.
  try { const f=await freeMarket(false);
    if (f?._stale && Date.now()-(f._at??0)>RATE_MAX_STALE_MS) return null;
    if (f?.toman?.USD) return f.toman.USD; } catch { /* no rate */ }
  return null;
}
// Live TON/USD (CoinGecko, Coinbase spot fallback), 90s cache like USD.
// Exact market rate, never a hardcoded constant.
export async function getTonUsd() {
  try { const c = await cached('crypto', LOADERS.crypto, false);
    if(c?._stale&&Date.now()-(c._at??0)>RATE_MAX_STALE_MS)return null;
    const v = c?.['the-open-network']?.usd; return plausible(v, 0.01, 100) ? v : null; } catch { return null; }
}
const COIN_IDS = { TON:'the-open-network', USDT:'tether', BTC:'bitcoin', ETH:'ethereum', TRX:'tron', BNB:'binancecoin', SOL:'solana', DOGE:'dogecoin', XRP:'ripple', LTC:'litecoin' };
// Live USD price per famous coin for the crypto section; missing coin =
// null entry and that pack fails closed at order time.
export async function getCryptoUsd() {
  try { const c = await cached('crypto', LOADERS.crypto, false);
    if(c?._stale&&Date.now()-(c._at??0)>RATE_MAX_STALE_MS)return null;
    const out = {}; for (const [sym,id] of Object.entries(COIN_IDS)) { const v=Number(c?.[id]?.usd); out[sym]=v>0?v:null; }
    return out; } catch { return null; }
}
export async function getPricingRates() {
  const [usdToman, tonUsd, cryptoUsd] = await Promise.all([
    getUsdToman().catch(() => null), getTonUsd().catch(() => null), getCryptoUsd().catch(() => null)]);
  return { usdToman, tonUsd, tonToman: usdToman && tonUsd ? tonUsd * usdToman : null, cryptoUsd };
}
export async function currentPrices() {
  const out = { USD: null, GOLD18: null, BTC: null, ETH: null, TON: null };
  try { const f = await freeMarket(false); out.USD = f?.toman?.USD ?? null; out.GOLD18 = f?.gram18 ?? null; } catch { /* optional */ }
  try { const c = await cached('crypto', LOADERS.crypto, false);
    out.BTC = c?.bitcoin?.usd ?? null; out.ETH = c?.ethereum?.usd ?? null; out.TON = c?.['the-open-network']?.usd ?? null; } catch { /* optional */ }
  return out;
}
