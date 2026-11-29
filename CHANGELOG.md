# Changelog

## 0.1.1

- CLI: commands run again (0.1.0 printed the help text instead of running `verify`, `get` or `credits`)
- CLI: `get --wait <seconds>` waits for unfinished work; `AGENTS_VERIFY_BASE_URL` overrides the API address
- `getVerification` waits for unfinished work up to `maxWaitMs`; `client.get(id, kind, maxWaitMs)`
- Tool descriptions state what each result means and leave audience choices to the user
- Tested live against the production API: single, bulk, duplicates, malformed input, idempotent retries, errors and an AI SDK `generateText` run

## 0.1.0

- AI SDK tools verifyEmails, getVerification and getCredits; AgentsVerify client; CLI
