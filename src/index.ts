import { tool } from "ai";
import { z } from "zod";
import { AgentsVerify, type ClientOptions } from "./client.js";

export { AgentsVerify, AgentsVerifyError } from "./client.js";
export type { Assessment, ClientOptions, Result, Verification } from "./client.js";

const guidance = "Results: valid (very low bounce risk; include in send lists), invalid (cannot currently receive; exclude), catch_all (unresolved on an accept-all domain; exclude by default), unknown (no conclusion; free; verify again later). is_accept_all and is_role alone never exclude a valid address.";

/** Verify one or more email addresses. One address uses single verification; several use one bulk job. */
export function verifyEmails(options: ClientOptions = {}) {
  let client: AgentsVerify | undefined;
  return tool({
    description: `Verify email addresses with AgentsVerify without sending an email, including addresses on catch-all domains. Submit a whole list in one call. Uses workspace credits: one per unique valid, invalid or catch_all result. If complete is false, call getVerification later with the returned id instead of submitting again. ${guidance}`,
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
    description: `Read a saved AgentsVerify verification by id, without new checks or credits. Use it when verifyEmails returned complete: false. ${guidance}`,
    inputSchema: z.object({
      id: z.string().uuid().describe("Verification id returned by verifyEmails."),
      kind: z.enum(["single", "bulk"]).describe("The kind returned by verifyEmails."),
    }),
    execute: async ({ id, kind }) => (client ??= new AgentsVerify(options)).get(id, kind),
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
