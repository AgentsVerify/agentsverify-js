import { randomUUID } from "node:crypto";

export type Result = "valid" | "invalid" | "catch_all" | "unknown";
export interface Assessment {
  email: string;
  normalized_email: string;
  result: Result;
  reason_code: string;
  message: string;
  checked_at: string | null;
  is_disposable: boolean | null;
  is_accept_all: boolean | null;
  is_role: boolean | null;
}
export interface Verification {
  id: string;
  kind: "single" | "bulk";
  status: string;
  /** Finished assessments in input order; null where an address has no result yet. */
  results: (Assessment | null)[];
  /** True when every submitted address has a final result. */
  complete: boolean;
  summary: Record<Result, number>;
}
export interface ClientOptions {
  /** Defaults to the AGENTS_VERIFY_API_KEY environment variable. */
  apiKey?: string;
  baseUrl?: string;
  /** How long to wait for results before returning the saved id (default 60 s). */
  maxWaitMs?: number;
  fetch?: typeof fetch;
}

export class AgentsVerifyError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly requestId?: string) {
    super(message);
    this.name = "AgentsVerifyError";
  }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const TERMINAL = new Set(["completed", "cancelled", "failed"]);

export class AgentsVerify {
  private readonly key: string;
  private readonly base: string;
  private readonly maxWaitMs: number;
  private readonly http: typeof fetch;

  constructor(options: ClientOptions = {}) {
    const key = options.apiKey ?? process.env.AGENTS_VERIFY_API_KEY;
    if (!key) throw new Error("Set AGENTS_VERIFY_API_KEY or pass apiKey. Create a key at https://app.agentsverify.dev/dashboard/api-keys");
    this.key = key;
    this.base = (options.baseUrl ?? process.env.AGENTS_VERIFY_BASE_URL ?? "https://api.agentsverify.dev").replace(/\/$/, "");
    this.maxWaitMs = options.maxWaitMs ?? 60_000;
    this.http = options.fetch ?? fetch;
  }

  /** Sends one request; retries 429/503 with Retry-After, reusing the same creation key. */
  private async request<T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<{ status: number; data: T; retryAfter: number }> {
    for (let attempt = 0; ; attempt++) {
      const response = await this.http(this.base + path, {
        method,
        headers: {
          "X-API-Key": this.key,
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const retryAfter = Number(response.headers.get("retry-after")) || 5;
      if ((response.status === 429 || response.status === 503) && attempt < 4) {
        await sleep(retryAfter * 1000);
        continue;
      }
      const data = await response.json().catch(() => ({})) as T & { issue?: { code?: string; message?: string }; request_id?: string };
      if (!response.ok) {
        throw new AgentsVerifyError(data.issue?.message ?? `HTTP ${response.status}`, response.status, data.issue?.code, data.request_id);
      }
      return { status: response.status, data, retryAfter };
    }
  }

  async credits(): Promise<number> {
    return (await this.request<{ credits: number }>("GET", "/v1/credits")).data.credits;
  }

  /** Verifies one address (single) or several (one bulk job) and waits up to maxWaitMs. */
  async verify(emails: string[]): Promise<Verification> {
    if (emails.length === 0) throw new Error("Provide at least one email address.");
    const key = randomUUID();
    if (emails.length === 1) {
      const created = await this.request<{ id: string; status: string; assessment: Assessment | null }>("POST", "/v1/verifications/single", { email: emails[0] }, key);
      if (created.data.assessment || TERMINAL.has(created.data.status)) return build(created.data.id, "single", created.data.status, [created.data.assessment]);
      return this.waitSingle(created.data.id);
    }
    const created = await this.request<{ id: string }>("POST", "/v1/verifications/bulk", { emails }, key);
    return this.waitBulk(created.data.id);
  }

  /** Reads a saved verification by id (no new checks, no credits). Pass maxWaitMs to wait for unfinished work. */
  async get(id: string, kind: "single" | "bulk", maxWaitMs = 0): Promise<Verification> {
    return kind === "single" ? this.waitSingle(id, maxWaitMs) : this.waitBulk(id, maxWaitMs);
  }

  /** The configured wait, used by tools that read saved work. */
  get defaultWaitMs(): number {
    return this.maxWaitMs;
  }

  private async waitSingle(id: string, maxWaitMs = this.maxWaitMs): Promise<Verification> {
    const deadline = Date.now() + maxWaitMs;
    for (;;) {
      const { data, retryAfter } = await this.request<{ status: string; assessment: Assessment | null }>("GET", `/v1/verifications/single/${id}`);
      if (data.assessment || TERMINAL.has(data.status) || Date.now() + retryAfter * 1000 > deadline) {
        return build(id, "single", data.status, [data.assessment]);
      }
      await sleep(retryAfter * 1000);
    }
  }

  private async waitBulk(id: string, maxWaitMs = this.maxWaitMs): Promise<Verification> {
    const deadline = Date.now() + maxWaitMs;
    for (;;) {
      const { data, retryAfter } = await this.request<{ status: string }>("GET", `/v1/verifications/bulk/${id}`);
      if (TERMINAL.has(data.status)) {
        const results: (Assessment | null)[] = [];
        let cursor: string | null = null;
        do {
          const page: { data: { results: { input_index: number; assessment: Assessment | null }[]; next_cursor: string | null } } =
            await this.request("GET", `/v1/verifications/bulk/${id}/results${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
          for (const item of page.data.results) results[item.input_index] = item.assessment;
          cursor = page.data.next_cursor;
        } while (cursor);
        return build(id, "bulk", data.status, Array.from(results, item => item ?? null));
      }
      if (Date.now() + retryAfter * 1000 > deadline) return build(id, "bulk", data.status, []);
      await sleep(retryAfter * 1000);
    }
  }
}

function build(id: string, kind: "single" | "bulk", status: string, results: (Assessment | null)[]): Verification {
  const summary: Record<Result, number> = { valid: 0, invalid: 0, catch_all: 0, unknown: 0 };
  for (const item of results) if (item) summary[item.result] += 1;
  return { id, kind, status, results, complete: results.length > 0 && results.every(Boolean), summary };
}
