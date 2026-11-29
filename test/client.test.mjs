import test from "node:test";
import assert from "node:assert/strict";
import { AgentsVerify, agentsVerifyTools } from "../dist/index.js";

const assessment = (email, result = "valid") => ({ email, normalized_email: email, result, reason_code: "verified", message: "", checked_at: null, is_disposable: false, is_accept_all: false, is_role: false });
const reply = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function mock(routes) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, headers: init.headers, body: init.body });
    const handler = routes.shift();
    assert.ok(handler, `unexpected request ${init.method} ${url}`);
    return handler(String(url), init);
  };
  return { fetch, calls };
}

test("single verification returns the finished assessment from creation", async () => {
  const { fetch, calls } = mock([() => reply(201, { id: "s1", status: "completed", assessment: assessment("a@example.com") })]);
  const result = await new AgentsVerify({ apiKey: "k", fetch }).verify(["a@example.com"]);
  assert.equal(result.complete, true);
  assert.equal(result.summary.valid, 1);
  assert.equal(calls[0].headers["X-API-Key"], "k");
  assert.match(calls[0].headers["Idempotency-Key"], /^[0-9a-f-]{36}$/);
});

test("429 retries reuse the same creation key, then polling finishes a single check", async () => {
  const { fetch, calls } = mock([
    () => reply(429, { issue: { code: "rate_limited", message: "slow down" } }, { "retry-after": "0.01" }),
    () => reply(201, { id: "s2", status: "processing", assessment: null }),
    () => reply(200, { id: "s2", status: "processing", assessment: null }, { "retry-after": "0.01" }),
    () => reply(200, { id: "s2", status: "completed", assessment: assessment("b@example.com", "catch_all") }),
  ]);
  const result = await new AgentsVerify({ apiKey: "k", fetch }).verify(["b@example.com"]);
  assert.equal(calls[0].headers["Idempotency-Key"], calls[1].headers["Idempotency-Key"]);
  assert.equal(result.summary.catch_all, 1);
  assert.equal(calls[3].url, "https://api.agentsverify.dev/v1/verifications/single/s2");
});

test("bulk verification follows result pages in input order", async () => {
  const { fetch, calls } = mock([
    () => reply(201, { id: "b1", status: "processing" }),
    () => reply(200, { id: "b1", status: "completed" }),
    () => reply(200, { results: [{ input_index: 1, assessment: assessment("y@example.com", "invalid") }], next_cursor: "c2" }),
    () => reply(200, { results: [{ input_index: 0, assessment: assessment("x@example.com") }], next_cursor: null }),
  ]);
  const result = await new AgentsVerify({ apiKey: "k", fetch }).verify(["x@example.com", "y@example.com"]);
  assert.deepEqual(result.results.map(item => item.email), ["x@example.com", "y@example.com"]);
  assert.deepEqual(JSON.parse(calls[0].body), { emails: ["x@example.com", "y@example.com"] });
  assert.match(calls[3].url, /cursor=c2$/);
  assert.equal(result.complete, true);
});

test("an unfinished bulk job returns its id after the wait limit", async () => {
  const { fetch } = mock([
    () => reply(201, { id: "b2", status: "processing" }),
    () => reply(200, { id: "b2", status: "processing" }, { "retry-after": "5" }),
  ]);
  const result = await new AgentsVerify({ apiKey: "k", fetch, maxWaitMs: 10 }).verify(["x@example.com", "y@example.com"]);
  assert.equal(result.id, "b2");
  assert.equal(result.complete, false);
});

test("errors carry the API issue code", async () => {
  const { fetch } = mock([() => reply(402, { issue: { code: "insufficient_credits", message: "Add credits" }, request_id: "r1" })]);
  await assert.rejects(new AgentsVerify({ apiKey: "k", fetch }).verify(["a@example.com"]), { status: 402, code: "insufficient_credits", requestId: "r1" });
});

test("tools expose descriptions and input schemas", () => {
  const tools = agentsVerifyTools({ apiKey: "k" });
  assert.deepEqual(Object.keys(tools), ["verifyEmails", "getVerification", "getCredits"]);
  assert.match(tools.verifyEmails.description, /catch-all/);
  assert.ok(tools.verifyEmails.inputSchema);
});

test("getVerification tool waits for unfinished work using the configured wait", async () => {
  const { fetch, calls } = mock([
    () => reply(200, { id: "b9", status: "processing" }, { "retry-after": "0.01" }),
    () => reply(200, { id: "b9", status: "completed" }),
    () => reply(200, { results: [{ input_index: 0, assessment: assessment("x@example.com") }], next_cursor: null }),
  ]);
  const tools = agentsVerifyTools({ apiKey: "k", fetch, maxWaitMs: 5000 });
  const out = await tools.getVerification.execute({ id: "00000000-0000-4000-8000-000000000009", kind: "bulk" }, { toolCallId: "t", messages: [] });
  assert.equal(out.complete, true);
  assert.equal(calls.length, 3);
});

test("client.get without a wait returns the current state immediately", async () => {
  const { fetch, calls } = mock([() => reply(200, { id: "b8", status: "processing" }, { "retry-after": "0.01" })]);
  const out = await new AgentsVerify({ apiKey: "k", fetch }).get("b8", "bulk");
  assert.equal(out.complete, false);
  assert.equal(calls.length, 1);
});
