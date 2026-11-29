import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const run = promisify(execFile);
const assessment = (email, result) => ({ email, normalized_email: email, result, reason_code: "verified", message: "", checked_at: null, is_disposable: false, is_accept_all: false, is_role: false });

async function withServer(handler, fn) {
  const seen = [];
  const server = createServer(async (req, res) => {
    let body = ""; for await (const chunk of req) body += chunk;
    seen.push({ method: req.method, url: req.url, body, key: req.headers["x-api-key"] });
    const [status, payload] = handler(req, body);
    res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(payload));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const env = { ...process.env, AGENTS_VERIFY_API_KEY: "test-key", AGENTS_VERIFY_BASE_URL: `http://127.0.0.1:${server.address().port}` };
  try { return await fn(env, seen); } finally { server.close(); }
}

test("cli credits runs the command", () => withServer(() => [200, { credits: 42 }], async (env, seen) => {
  const { stdout } = await run("node", ["dist/cli.js", "credits"], { env });
  assert.equal(stdout.trim(), "42 credits available");
  assert.equal(seen[0].url, "/v1/credits");
  assert.equal(seen[0].key, "test-key");
}));

test("cli verify with --json and --wait keeps the command and addresses", () => withServer(
  () => [201, { id: "s1", status: "completed", assessment: assessment("a@example.com", "valid") }],
  async (env, seen) => {
    const { stdout } = await run("node", ["dist/cli.js", "verify", "a@example.com", "--wait", "5", "--json"], { env });
    assert.equal(JSON.parse(stdout).summary.valid, 1);
    assert.deepEqual(JSON.parse(seen[0].body), { email: "a@example.com" });
  }));

test("cli verify --file sends one bulk job", () => withServer((req) => {
  if (req.method === "POST") return [202, { id: "b1", status: "processing" }];
  if (req.url === "/v1/verifications/bulk/b1") return [200, { id: "b1", status: "completed" }];
  return [200, { results: [{ input_index: 0, assessment: assessment("a@example.com", "valid") }, { input_index: 1, assessment: assessment("b@example.com", "invalid") }], next_cursor: null }];
}, async (env, seen) => {
  const dir = mkdtempSync(join(tmpdir(), "av-cli-"));
  writeFileSync(join(dir, "list.txt"), "a@example.com\n\nb@example.com\n");
  const { stdout } = await run("node", ["dist/cli.js", "verify", "--file", join(dir, "list.txt")], { env });
  assert.deepEqual(JSON.parse(seen[0].body), { emails: ["a@example.com", "b@example.com"] });
  assert.match(stdout, /valid 1, invalid 1/);
}));
