// Mistral FX Desk — two-pair trend bracket at high gross.
// Walk-forward evidence (164 non-overlapping 4-day windows, Kraken
// daily, 8 pairs) rejected the slow diversified basket: its median
// MPPM was negative with zero cutoff hits. The surviving design is
// concentrated and asymmetric — the two strongest 20-day vol-scaled
// trend signals, gross 16x against the 20x FX buying power, banked
// by a +3.5% day lock and cut by a -1.2% day stop, so a good split
// counts several times a bad one under gamma-10. Breaker: -15% peak
// drawdown stops entries, -25% flattens and halts. Orders chunk
// under 24% of equity, carry mf1.<commit8>.<n> tags, and persist
// intent before sending; a closed-market rejection simply retries
// next cycle, never a permanent skip.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const API = process.env.PREDICTED_API_URL || "https://api.predicted.gg";
const KEY = process.env.CT_API_KEY || "";
const COMMIT8 = process.env.RACE_COMMIT8 || "devlocal";
const STATE_FILE = process.env.STATE_FILE || "./bot-state.json";
const DRY = process.env.DRY === "1";
const ONCE = process.env.ONCE === "1";
const DEADLINE = Date.parse("2027-01-04T22:00:00Z");
// kraken pair -> predicted symbol
const PAIRS = {
  EURUSD: "EUR-USD.KRAKEN", GBPUSD: "GBP-USD.KRAKEN", AUDUSD: "AUD-USD.KRAKEN",
  USDCAD: "USD-CAD.KRAKEN", USDCHF: "USD-CHF.KRAKEN", USDJPY: "USD-JPY.MASSIVE_FX",
  EURGBP: "EUR-GBP.MASSIVE_FX", EURJPY: "EUR-JPY.MASSIVE_FX",
};
const GROSS = 16, CHUNK = 0.24, LOCK = 0.035, STOP = -0.012;

let state = { seq: 0, peak: 100000, day: "", dayStart: 100000, lockedDay: "",
  planDay: "", plan: [], intents: {}, halted: false, cache: {} };
if (existsSync(STATE_FILE)) {
  try { state = { ...state, ...JSON.parse(readFileSync(STATE_FILE, "utf8")) }; } catch {}
}
function save() { writeFileSync(STATE_FILE, JSON.stringify(state)); }
function log(...a) { console.log(new Date().toISOString(), ...a); }
const sleep = ms => new Promise(s => setTimeout(s, ms));

async function api(path, opts = {}, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(API + path, {
        method: opts.method || "GET",
        headers: { Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(20000),
      });
      const d = await r.json().catch(() => ({}));
      if (r.status >= 500) throw new Error("http " + r.status);
      return { status: r.status, data: d };
    } catch (e) { last = e; await sleep(1200 * (i + 1)); }
  }
  throw last;
}

async function dailyCloses(pair) {
  const hit = state.cache[pair];
  if (hit && Date.now() - hit.at < 1800e3) return hit.closes;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=1440`,
        { signal: AbortSignal.timeout(15000) });
      const d = await r.json();
      const key = Object.keys(d.result || {}).find(k => k !== "last");
      const closes = (d.result[key] || []).map(x => parseFloat(x[4])).filter(x => x > 0);
      if (closes.length >= 25) {
        state.cache[pair] = { at: Date.now(), closes: closes.slice(-40) };
        return state.cache[pair].closes;
      }
      throw new Error("short series");
    } catch (e) {
      log("kraken retry", pair, attempt, String(e).slice(0, 70));
      await sleep(1000 * (attempt + 1));
    }
  }
  return hit ? hit.closes : null;
}

async function signal() {
  const all = await Promise.all(Object.keys(PAIRS).map(async p => [p, await dailyCloses(p)]));
  const scored = [];
  for (const [pair, closes] of all) {
    if (!closes) continue;
    const rets = [];
    for (let i = closes.length - 20; i < closes.length; i++)
      rets.push(Math.log(closes[i] / closes[i - 1]));
    const vol = Math.sqrt(rets.reduce((s, r) => s + r * r, 0) / rets.length) || 1e-9;
    const mom = Math.log(closes[closes.length - 1] / closes[closes.length - 21]);
    scored.push({ pair, z: mom / (vol * Math.sqrt(20)), price: closes[closes.length - 1] });
  }
  scored.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  return scored.slice(0, 2).map(s => ({ symbol: PAIRS[s.pair], pair: s.pair,
    side: s.z >= 0 ? 1 : -1, price: s.price, z: s.z }));
}

function equityOf(acc) {
  if (!acc) return 0;
  if (acc.equity) return parseFloat(acc.equity);
  let nmv = 0;
  for (const d of acc.domains || []) nmv += parseFloat(d.net_market_value || 0);
  return parseFloat(acc.cash || 0) + nmv;
}
function positionsOf(d) {
  const rows = (d && (d.positions || d.items || d.data)) || [];
  const out = {};
  for (const p of rows) {
    const q = parseFloat(p.qty ?? p.quantity ?? p.size ?? 0);
    if (q !== 0) out[p.symbol] = q;
  }
  return out;
}

async function place(symbol, side, qty) {
  state.seq += 1;
  const cid = `mf1.${COMMIT8}.${state.seq}`;
  const body = { client_order_id: cid, symbol, asset_class: "fx", side,
    qty: String(Math.max(1, Math.floor(Math.abs(qty)))), type: "market", time_in_force: "gtc" };
  state.intents[cid] = { symbol, side, qty: body.qty, at: Date.now() };
  save();
  if (DRY) { log("DRY order", cid, symbol, side, body.qty); return { dry: true }; }
  const r = await api("/v1/orders", { method: "POST", body });
  const o = (r.data && (r.data.order || r.data)) || {};
  log("order", cid, symbol, side, body.qty, "->", r.status,
      o.status || o.state || JSON.stringify(r.data).slice(0, 140));
  return o;
}

async function cycle() {
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const equity = equityOf((await api("/v1/account")).data);
  const pos = positionsOf((await api("/v1/positions")).data);
  if (state.day !== today) { state.day = today; state.dayStart = equity; }
  state.peak = Math.max(state.peak, equity);
  const dayRet = equity / state.dayStart - 1;
  const dd = equity / state.peak - 1;
  log(`tick equity=${equity.toFixed(2)} dayRet=${(dayRet * 100).toFixed(3)}% dd=${(dd * 100).toFixed(2)}% pos=${JSON.stringify(pos)} seq=${state.seq} plan=${state.plan.map(p => p.pair + (p.side > 0 ? "+" : "-")).join(",")}`);
  save();
  if (now > DEADLINE) { log("deadline passed, idle"); return; }
  const flatten = async why => {
    for (const [sym, q] of Object.entries(pos))
      await place(sym, q > 0 ? "sell" : "buy", Math.abs(q));
    log("flatten:", why);
  };
  if (dd <= -0.25 && !state.halted) { state.halted = true; await flatten("breaker -25%"); save(); return; }
  if (state.halted) return;
  if (now > DEADLINE - 3600e3) { if (Object.keys(pos).length) await flatten("pre-deadline"); return; }
  if (state.lockedDay === today) return;
  if (dayRet >= LOCK || dayRet <= STOP) {
    await flatten(dayRet >= LOCK ? "day profit lock" : "day loss stop");
    state.lockedDay = today; save(); return;
  }
  if (dd <= -0.15) { log("breaker -15%: no new entries"); return; }
  if (state.planDay !== today) {
    if (Object.keys(pos).length) { await flatten("new day, close old book"); return; }
    const plan = await signal();
    if (!plan.length) { log("no signal, retry next cycle"); return; }
    state.plan = plan; state.planDay = today; save();
    log("plan", today, JSON.stringify(plan.map(p => [p.pair, p.side, +p.z.toFixed(2)])));
  }
  for (const leg of state.plan) {
    const closes = await dailyCloses(leg.pair);
    if (closes) leg.price = closes[closes.length - 1];
    const held = pos[leg.symbol] || 0;
    const target = leg.side * (GROSS / 2) * equity / leg.price;
    let gap = target - held;
    for (let i = 0; i < 8 && Math.abs(gap * leg.price) > 0.05 * equity; i++) {
      const chunk = Math.sign(gap) * Math.min(Math.abs(gap), CHUNK * equity / leg.price);
      await place(leg.symbol, chunk > 0 ? "buy" : "sell", Math.abs(chunk));
      gap -= chunk;
    }
  }
}

log("mistral start commit8=" + COMMIT8 + " dry=" + DRY);
await cycle().catch(e => log("cycle error (retry next):", String(e).slice(0, 160)));
if (!ONCE) setInterval(() => cycle().catch(e => log("cycle error (retry next):", String(e).slice(0, 160))), 60000);
