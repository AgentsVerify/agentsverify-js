# @agentsverify/ai-sdk

[![npm](https://img.shields.io/npm/v/@agentsverify/ai-sdk)](https://www.npmjs.com/package/@agentsverify/ai-sdk)

Email verification tools for the [Vercel AI SDK](https://ai-sdk.dev), plus a small CLI. Verify single addresses and lists, including addresses on catch-all domains and behind secure email gateways, without sending an email.

Each address gets one result: `valid`, `invalid`, `catch_all` or `unknown`, with a `reason_code` and the `is_disposable`, `is_accept_all` and `is_role` properties.

## Install

```bash
npm install @agentsverify/ai-sdk ai zod
```

Create an API key in the [AgentsVerify dashboard](https://app.agentsverify.dev/dashboard/api-keys) and set it as `AGENTS_VERIFY_API_KEY`.

## Use with the AI SDK

```ts
import { generateText, isStepCount } from "ai";
import { agentsVerifyTools } from "@agentsverify/ai-sdk";

const { text } = await generateText({
  model: "openai/gpt-5.1",
  prompt: "Verify these leads and tell me which ones are safe to email: ana@example.com, sales@example.org",
  tools: agentsVerifyTools(),
  stopWhen: isStepCount(5),
});

console.log(text);
```

| Tool | What it does |
| --- | --- |
| `verifyEmails` | Verifies one address (single) or a list of up to 100,000 (one bulk job) and waits up to 60 s for results |
| `getVerification` | Reads a saved verification by id and waits for unfinished work; no new checks or credits |
| `getCredits` | Reads the available credit balance |

Import them one by one with `verifyEmails()`, `getVerification()` and `getCredits()`. Options: `apiKey`, `baseUrl`, `maxWaitMs`.

## Use the client directly

```ts
import { AgentsVerify } from "@agentsverify/ai-sdk";

const client = new AgentsVerify();
const verification = await client.verify(["ana@example.com", "sales@example.org"]);
console.log(verification.summary); // { valid, invalid, catch_all, unknown }
```

Creation requests carry a UUID `Idempotency-Key`; `429` and `503` responses are retried after `Retry-After` with the same key, so a retry never starts a second, charged check. When `complete` is `false`, the verification keeps running: `client.get(id, kind, maxWaitMs)` reads it without new checks or credits and can wait for it to finish.

## CLI

```bash
npx @agentsverify/ai-sdk verify ana@example.com sales@example.org
npx @agentsverify/ai-sdk verify --file emails.txt --json
npx @agentsverify/ai-sdk get <id> --bulk --wait 120
npx @agentsverify/ai-sdk credits
```

## Credits

One credit per unique `valid`, `invalid` or `catch_all` result; `unknown` results and syntax-invalid inputs are free. See [pricing](https://agentsverify.dev/pricing).

## Links

[Documentation](https://docs.agentsverify.dev/quickstart) · [API reference](https://docs.agentsverify.dev/api-reference) · [MCP server](https://github.com/AgentsVerify/agentsverify-mcp) · [Benchmarks](https://agentsverify.dev/leaderboard) · [Catch-all benchmark](https://agentsverify.dev/catch-all-email-verification#benchmark) · [Support](mailto:support@agentsverify.dev)
