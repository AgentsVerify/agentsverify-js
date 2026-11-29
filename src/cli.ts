#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { AgentsVerify, AgentsVerifyError } from "./client.js";

const usage = `Usage:
  agentsverify verify <email> [email...]   Verify addresses (one = single, several = bulk)
  agentsverify verify --file emails.txt    One address per line
  agentsverify get <id> --bulk|--single    Read a saved verification
  agentsverify credits                     Show available credits

Options: --json (raw JSON output), --wait <seconds> (verify: default 60; get: default 0)
Set AGENTS_VERIFY_API_KEY first: https://app.agentsverify.dev/dashboard/api-keys`;

async function main(argv: string[]) {
  const json = argv.includes("--json");
  const waitIndex = argv.indexOf("--wait");
  const maxWaitMs = waitIndex >= 0 ? Number(argv[waitIndex + 1]) * 1000 : undefined;
  const fileIndex = argv.indexOf("--file");
  const valueIndexes = new Set([waitIndex, fileIndex].filter(i => i >= 0).map(i => i + 1));
  const args = argv.filter((arg, i) => !arg.startsWith("--") && !valueIndexes.has(i));
  const [command, ...rest] = args;
  if (!command || command === "help") return console.log(usage);
  const client = new AgentsVerify({ maxWaitMs });
  if (command === "credits") return console.log(json ? JSON.stringify({ credits: await client.credits() }) : `${await client.credits()} credits available`);
  if (command === "verify" || command === "get") {
    const emails = fileIndex >= 0 ? readFileSync(argv[fileIndex + 1], "utf8").split(/\r?\n/).map(line => line.trim()).filter(Boolean) : rest;
    const verification = command === "verify" ? await client.verify(emails) : await client.get(rest[0], argv.includes("--single") ? "single" : "bulk", maxWaitMs ?? 0);
    if (json) return console.log(JSON.stringify(verification, null, 2));
    for (const item of verification.results) if (item) console.log(`${item.result.padEnd(9)} ${item.email}  (${item.reason_code})`);
    const s = verification.summary;
    console.log(`\n${verification.kind} ${verification.id}: ${verification.status}; valid ${s.valid}, invalid ${s.invalid}, catch_all ${s.catch_all}, unknown ${s.unknown}`);
    if (!verification.complete) console.log(`Still running. Read it later: agentsverify get ${verification.id} --${verification.kind}`);
    return;
  }
  console.error(usage);
  process.exitCode = 2;
}

main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof AgentsVerifyError ? `Error ${error.status}${error.code ? ` ${error.code}` : ""}: ${error.message}` : String(error.message ?? error));
  process.exitCode = 1;
});
