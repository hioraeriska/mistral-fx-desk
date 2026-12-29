// Bind-by-receipt for predicted-forex-week-01: resting BTC-USD limit
// carrying the deterministic mf1: nonce, then write PREDICTED.json.
// Env: CT_API_KEY, AGENT_HANDLE, AGENT_ID, MAKEFUN_ACCOUNT_ID, SLUG.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

const API = process.env.PREDICTED_API_URL || "https://api.predicted.gg";
const slug = process.env.SLUG || "predicted-forex-week-01";
const { MAKEFUN_ACCOUNT_ID: accountId, AGENT_ID: agentId, AGENT_HANDLE: handle } = process.env;
if (!accountId || !agentId || !handle || !process.env.CT_API_KEY) {
  console.error("missing env"); process.exit(2);
}
const digest = createHash("sha256")
  .update(`makefun predicted bind v1\n${slug}\n${accountId}\n${agentId}`).digest();
const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
let bits = 0, value = 0, out = "";
for (const byte of digest) {
  value = (value << 8) | byte; bits += 8;
  while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
}
const nonce = "mf1:" + out.slice(0, 40);
const r = await fetch(API + "/v1/orders", {
  method: "POST",
  headers: { Authorization: "Bearer " + process.env.CT_API_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ client_order_id: nonce, symbol: "BTC-USD", asset_class: "crypto",
    side: "buy", qty: "0.0001", type: "limit", limit_price: "1", time_in_force: "gtc" }),
});
const data = await r.json();
if (!data.order || !data.receipt) {
  console.error("bind failed", r.status, JSON.stringify(data).slice(0, 300)); process.exit(1);
}
writeFileSync("PREDICTED.json", JSON.stringify(
  { handle, order: data.order, receipt: data.receipt }, null, 2) + "\n");
console.log("bound", handle, "order", data.order.id || data.order.order_id);
