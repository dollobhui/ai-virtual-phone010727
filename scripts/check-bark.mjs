// Node 24. Exercise real gateway and generator against in-memory services only.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";

const host = "https://private.invalid";
const token = "test-only";
const device = "fakeDeviceKey123";
const config = { payload_key: "local", cron_secret: "test", site_origin: "https://demo.invalid" };
const notifications = [];
let subscription, job, outcome, outbox, fail = false;
function load(name) {
  const ts = readFileSync(new URL("../supabase/functions/" + name + "/index.ts", import.meta.url), "utf8");
  let handler;
  const encrypt = Function("Deno", "fetch", stripTypeScriptTypes(ts) + "\nreturn typeof encryptPayload==='function'?encryptPayload:null;")({
    env: { get: k => ({ SUPABASE_URL: host, SUPABASE_SERVICE_ROLE_KEY: token })[k] },
    serve: fn => { handler = fn; },
  }, mock);
  return { handler, encrypt };
}
const gateway = load("ai-phone-push").handler;
const generator = load("push-generate");
load("push-bridge");
async function mock(url, init = {}) {
  const { pathname, search } = new URL(url);
  const data = init.body && JSON.parse(init.body);
  if (url === "https://api.day.app/push") {
    assert.equal(init.redirect, "error");
    assert.equal(data.device_key, device);
    notifications.push(data);
    return Response.json({ code: fail ? 400 : 200 });
  }
  if (url === "https://model.invalid") return Response.json({ choices: [{ message: { content: "Secret message" } }] });
  assert.equal(new URL(url).origin, host);
  if (pathname.startsWith("/functions/")) return gateway(new Request(url, init));
  if (pathname.endsWith("/push_server_config")) return Response.json([config]);
  if (pathname.endsWith("/push_subscriptions")) {
    if (init.method === "POST") subscription = data[0];
    if (init.method === "DELETE") subscription = undefined;
    return Response.json(subscription ? [subscription] : []);
  }
  if (pathname.endsWith("/push_jobs")) {
    if (search.includes("status=eq.pending")) return Response.json([job]);
    if (data.status) outcome = data;
    return Response.json([]);
  }
  if (pathname.endsWith("/push_outbox")) {
    if (init.method === "POST") outbox = data[0];
    return Response.json([]);
  }
  throw Error("unexpected request: " + pathname);
}
async function request(method, body, auth = true) {
  return gateway(new Request(host + "/?action=bark", {
    method, body: JSON.stringify(body), headers: auth ? { "x-ai-phone-service-key": token } : {},
  }));
}
async function generate() {
  outcome = outbox = null;
  job = { id: "test", user_id: "owner", kind: "timed_task", payload: await generator.encrypt(JSON.stringify({
    request: { url: "https://model.invalid", providerKind: "openai-compatible", body: {} },
    notify: { title: "Example" }, merge: { sessionId: "one" },
  }), config.payload_key) };
  await generator.handler(new Request(host, { method: "POST", body: JSON.stringify({ jobId: job.id, token: config.cron_secret }) }));
  assert.equal(outcome.status, "done", outcome.result_note);
}
assert.equal((await request("GET", undefined, false)).status, 401);
assert.equal((await request("POST", { save: true, key: "https://untrusted.invalid/key" })).status, 400);
assert.equal(notifications.length, 0);
await generate();
assert.equal(outcome.result_note, "no_subscription");
assert.equal((await request("POST", { save: true, key: "https://api.day.app/" + device + "/test" })).status, 200);
assert.ok(!JSON.stringify(subscription).includes(device));
assert.deepEqual(await (await request("GET")).json(), { ok: true, enabled: true, preview: false });
await generate();
assert.equal(outbox.raw_text, "Secret message");
assert.equal(notifications.length, 2);
assert.equal(notifications.at(-1).body, "收到一条新消息");
assert.equal(notifications.at(-1).title, "float");
assert.equal((await request("POST", { save: true, preview: true })).status, 200);
await generate();
assert.equal(notifications.at(-1).title, "Example");
assert.equal(notifications.at(-1).body, "Secret message");
fail = true;
const before = subscription;
assert.equal((await request("POST", { save: true, preview: false })).status, 502);
assert.equal(before, subscription);
await generate();
assert.equal(outbox.raw_text, "Secret message");
assert.match(outcome.result_note, /Bark delivery failed/);
assert.equal((await request("DELETE")).status, 200);
assert.equal(subscription, undefined);
console.log("Bark gateway / offline generation checks passed");
