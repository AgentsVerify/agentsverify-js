import { tool } from "ai";
import { z } from "zod";
import { AgentsVerify, type ClientOptions } from "./client.js";

export { AgentsVerify, AgentsVerifyError } from "./client.js";
export type { Assessment, ClientOptions, Result, Verification } from "./client.js";

const guidance = "Results: valid (passed verification; very low bounce risk), invalid (currently unable to receive mail), catch_all (unresolved on an accept-all server after additional checks), unknown (no reliable conclusion; free). reason_code and message explain each result; is_disposable, is_accept_all and is_role describe the address and do not change the result. Apply the user's own audience criteria when choosing whom to email.";

/** Verify one or more email addresses. One address uses single verification; several use one bulk job. */
export function verifyEmails(options: ClientOptions = {}) {
  let client: AgentsVerify | undefined;
  return tool({
    description: `Verify email addresses with AgentsVerify without sending an email, including addresses on catch-all domains. Submit a whole list in one call. Uses workspace credits: one per unique valid, invalid or catch_all result. If complete is false the work keeps running: call getVerification with the returned id and kind instead of submitting again. ${guidance}`,
    inputSchema: z.object({
      emails: z.array(z.string()).min(1).max(100_000).describe("Email addresses exactly as supplied by the user, including malformed ones."),
    }),
    execute: async ({ emails }) => (client ??= new AgentsVerify(options)).verify(emails),
  });
}

/** Read a saved verification by id without new checks or credits. */
export function getVerification(options: ClientOptions = {}) {
  let client: AgentsVerify | undefined;
  return tool({
    description: `Read a saved AgentsVerify verification by id, without new checks or credits. Waits for unfinished work up to the configured time. Use it when verifyEmails returned complete: false. ${guidance}`,
    inputSchema: z.object({
      id: z.string().uuid().describe("Verification id returned by verifyEmails."),
      kind: z.enum(["single", "bulk"]).describe("The kind returned by verifyEmails."),
    }),
    execute: async ({ id, kind }) => {
      client ??= new AgentsVerify(options);
      return client.get(id, kind, client.defaultWaitMs);
    },
  });
}

/** Read the available AgentsVerify credit balance. */
export function getCredits(options: ClientOptions = {}) {
  let client: AgentsVerify | undefined;
  return tool({
    description: "Read the available AgentsVerify credit balance. Free; reserves nothing.",
    inputSchema: z.object({}),
    execute: async () => ({ credits: await (client ??= new AgentsVerify(options)).credits() }),
  });
}

/** All AgentsVerify tools, ready to pass to generateText or streamText. */
export function agentsVerifyTools(options: ClientOptions = {}) {
  return { verifyEmails: verifyEmails(options), getVerification: getVerification(options), getCredits: getCredits(options) };
}
