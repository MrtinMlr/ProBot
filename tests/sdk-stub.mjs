// In-memory Telegram Serverless SDK stub for local tests only.
export const __test = {
  store: new Map(),
  failKvGet: false,
  failDb: false,
  failKvSet: false,
  failKvSetKeys: new Set(),
  failEditMessageText: false,
  kvMaxBytes: 0,
  fetchHandler: null,
  fetchCalls: [],
  apiCalls: [],
  reset() {
    this.store.clear();
    this.failKvGet = false;
    this.failDb = false;
    this.failKvSet = false;
    this.failKvSetKeys = new Set();
    this.failEditMessageText = false;
    this.kvMaxBytes = 0;
    this.fetchHandler = null;
    this.fetchCalls = [];
    this.apiCalls = [];
    this.dbRows = [];
    this.dbTables = new Map();
  },
};
const clone = (v) => v == null ? v : JSON.parse(JSON.stringify(v));
export const kv = {
  async add(key, value, opts) { if (__test.store.has(key)) return false; return this.set(key, value, opts); },
  async delete(key) { return __test.store.delete(key); },
  async incr(key, delta = 1, opts = {}) {
    const cur = __test.store.get(key);
    if (cur == null && opts.create === false) return null;
    if (cur != null && !Number.isInteger(cur)) throw new Error('NOT_A_NUMBER');
    const next = (cur ?? 0) + delta; __test.store.set(key, next); return next;
  },
  async decr(key, delta = 1) { return this.incr(key, -delta, { create: false }); },
  async compareAndSwap(key, expected, value) {
    const cur = clone(__test.store.get(key) ?? null);
    if (JSON.stringify(cur) !== JSON.stringify(expected ?? null)) return { ok: false, value: cur };
    __test.store.set(key, clone(value)); return { ok: true, value: clone(value) };
  },
  async getMany(keys) { return Promise.all(keys.map((k) => this.get(k))); },
  async get(key) {
    if (__test.failKvGet) throw new Error('kv get failed');
    return clone(__test.store.get(key) ?? null);
  },
  async set(key, value) {
    if (__test.failKvSet || __test.failKvSetKeys?.has(key)) throw new Error('kv set failed');
    // Real KV caps values at 64KB; opt-in per test via kvMaxBytes.
    if (__test.kvMaxBytes && Buffer.byteLength(JSON.stringify(value)) > __test.kvMaxBytes)
      throw new Error('kv value too large');
    __test.store.set(key, clone(value));
    return true;
  },
};
export async function fetch(url, options) {
  __test.fetchCalls.push(String(url));
  if (!__test.fetchHandler) throw new Error('no fetch handler in test');
  return __test.fetchHandler(String(url), options);
}
// Mirror the runtime body helpers: JSON posts must go through fetch.body.json.
fetch.body = {
  json: (value) => ({ __sdkJsonBody: value }),
  form: (value) => ({ __sdkFormBody: value }),
  text: (value) => ({ __sdkTextBody: value }),
};
const record = (name) => async (payload) => {
  __test.apiCalls.push({ name, payload });
  if (name === 'editMessageText' && __test.failEditMessageText) throw new Error('message is not modified');
  if (name === 'createInvoiceLink') return 'https://t.me/invoice/test';
  if (name === 'getMe') return { username: 'ProBotTest' };
  return { ok: true };
};
export const api = new Proxy({}, { get: (_, name) => record(String(name)) });
// In-memory DB stub with real per-table rows (audit 2026-12-28): insert /
// upsert / unique / select / $count actually store and return data, so
// mirror tests verify rows exist instead of trusting a success flag.
// Legacy __test.dbRows seeding still works for the users table.
__test.dbRows = [];
__test.dbTables = new Map();
const tableRows=(t)=>{if(!__test.dbTables.has(t.name))__test.dbTables.set(t.name,[]);return __test.dbTables.get(t.name)};
const seedRows=(t)=>t.name==='users'?(__test.dbRows??[]):[];
const matchCond=(row,cond)=>!cond||(cond.__op==='gt'?row[cond.__key]>cond.value:String(row[cond.__key])===String(cond.value));
export const tasks = { enqueue: async (name, payload, opts) => { (__test.enqueuedTasks ??= []).push({ name, payload, opts }); return { id: 'task-1' }; } };
function selectChain(){const c={_t:null,_cond:null,_limit:null,_offset:0,_order:null,
 from(t){c._t=t;return c},where(cond){c._cond=cond;return c},
 orderBy(o){c._order=o;return c},limit(n){c._limit=n;return c},offset(n){c._offset=n;return c},
 groupBy(){return c},having(){return c},distinct(){return c},
 async all(){if(__test.failDb)throw new Error('db down');
   let rows=[...seedRows(c._t),...tableRows(c._t)].filter(r=>matchCond(r,c._cond)).map(r=>({...r}));
   if(c._order?.asc)rows.sort((a,b)=>a[c._order.asc.__key]<b[c._order.asc.__key]?-1:1);
   if(c._order?.desc)rows.sort((a,b)=>a[c._order.desc.__key]>b[c._order.desc.__key]?-1:1);
   if(c._offset)rows=rows.slice(c._offset);
   if(c._limit!=null)rows=rows.slice(0,c._limit);
   return rows},
 async get(){const rows=await c.all();return rows[0]??null}};return c}
function insertChain(t){const c={_vals:null,_conflict:null,
 values(v){c._vals=v;return c},
 onConflictDoNothing(){c._conflict={nothing:true};return c},
 onConflictDoUpdate(o){c._conflict=o;return c},
 returning(){return c},
 async run(){if(__test.failDb)throw new Error('db down');
   const rows=tableRows(t);const v={...c._vals};
   const uniques=Object.keys(t).filter(k=>t[k]?.__unique);
   const dup=rows.find(r=>uniques.some(k=>v[k]!=null&&String(r[k])===String(v[k])));
   if(dup){
     if(c._conflict?.nothing)return{rowsAffected:0};
     if(c._conflict?.set){Object.assign(dup,c._conflict.set);return{rowsAffected:1}}
     throw new Error('UNIQUE constraint failed: '+t.name);
   }
   rows.push(v);return{rowsAffected:1}}};return c}
export const db = { select: () => selectChain(), insert: (t) => insertChain(t),
 update: () => selectChain(), delete: () => selectChain(),
 prepare() { throw new Error('db not stubbed'); },
 $count: async (t, cond) => { if (__test.failDb) throw new Error('db down');
   return [...seedRows(t),...tableRows(t)].filter(r=>matchCond(r,cond)).length; } };
export const eq = (col, value) => ({ __key: col?.__key, value });
export const gt = (col, value) => ({ __key: col?.__key, value, __op:'gt' });
export const desc = (a) => ({ desc: a });
export const asc = (a) => ({ asc: a });
export const index = (name) => ({ on: (...cols) => ({ name, cols }) });
export const table = (name, cols, extra) => { const t = { name, ...cols };
  for (const k of Object.keys(cols)) if (cols[k] && typeof cols[k] === 'object') cols[k].__key = k;
  if (extra) t.__indexes = extra(t); return t; };
const col = (name) => { const c = { __col: name, __unique: false,
  primaryKey: () => c, notNull: () => c, default: () => c,
  unique: () => { c.__unique = true; return c; } }; return c; };
export const integer = col; export const text = col; export const sql = () => ({});
export class InputFile { constructor(bytes, filename, opts={}) { this.bytes=bytes; this.filename=filename; this.type=opts.type; } }
export class EndpointError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.code = options.code ?? null;
  }
}
