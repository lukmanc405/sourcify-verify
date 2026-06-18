// Sourcify Server API client.
// Public endpoint, no API key. Spec: https://docs.sourcify.dev/docs/api/

const DEFAULT_SERVER = "https://sourcify.dev/server";

export type MatchType = "exact_match" | "match" | null;

export interface ContractLookupResult {
  match: MatchType;
  creationMatch: MatchType;
  runtimeMatch: MatchType;
  matchId?: string;
  verifiedAt?: string;
  chainId: string;
  address: string;
  abi?: unknown[];
  metadata?: Record<string, unknown>;
  sources?: Record<string, { content?: string }>;
  compilation?: Record<string, unknown>;
  proxyResolution?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface ChainInfo {
  chainId: number;
  name: string;
  title?: string;
  shortName?: string;
  supported?: boolean;
}

export interface VerifyTicket {
  verificationId: string;
}

export interface VerifyStatus {
  verificationId: string;
  status?: string;
  match?: MatchType;
  creationMatch?: MatchType;
  runtimeMatch?: MatchType;
  error?: { customCode?: string; message?: string };
  [key: string]: unknown;
}

export interface ApiError {
  customCode?: string;
  message: string;
  errorId?: string;
}

export class SourcifyApiError extends Error {
  constructor(public status: number, public payload: ApiError) {
    super(payload.message ?? `Sourcify API error (${status})`);
    this.name = "SourcifyApiError";
  }
}

export class SourcifyClient {
  constructor(private server: string = DEFAULT_SERVER) {
    if (server.endsWith("/")) this.server = server.slice(0, -1);
  }

  private async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.server}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
    const text = await res.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      throw new Error(`Sourcify returned non-JSON (${res.status}): ${text.slice(0, 200)}`);
    }
    if (!res.ok) throw new SourcifyApiError(res.status, body as ApiError);
    return body as T;
  }

  /** Look up a contract. Returns nulls in match fields if unverified. */
  async lookup(chainId: number | string, address: string, fields: string = "all"): Promise<ContractLookupResult> {
    const q = fields ? `?fields=${encodeURIComponent(fields)}` : "";
    try {
      return await this.req<ContractLookupResult>(`/v2/contract/${chainId}/${address}${q}`);
    } catch (e) {
      // Sourcify returns HTTP 404 with a valid {match:null,...} body for
      // contracts it simply hasn't verified. That's a normal answer, not an error.
      if (e instanceof SourcifyApiError && e.status === 404) {
        const p = e.payload as unknown as Partial<ContractLookupResult>;
        if (p && "match" in p) {
          return {
            match: p.match ?? null,
            creationMatch: p.creationMatch ?? null,
            runtimeMatch: p.runtimeMatch ?? null,
            chainId: String(chainId),
            address,
            ...p,
          };
        }
      }
      throw e;
    }
  }

  /** Submit a verification job. Returns a verificationId you poll on. */
  verify(
    chainId: number | string,
    address: string,
    body: {
      stdJsonInput: Record<string, unknown>;
      compilerVersion: string;
      contractIdentifier: string;
      creationTransactionHash?: string;
    }
  ): Promise<VerifyTicket> {
    return this.req<VerifyTicket>(`/v2/verify/${chainId}/${address}`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  /** Poll a verification job by id. */
  verifyStatus(verificationId: string): Promise<VerifyStatus> {
    return this.req<VerifyStatus>(`/v2/verify/${verificationId}`);
  }

  /** Wait until a verification job settles. */
  async waitForVerify(
    verificationId: string,
    opts: { timeoutMs?: number; pollMs?: number } = {}
  ): Promise<VerifyStatus> {
    const timeout = opts.timeoutMs ?? 120_000;
    const poll = opts.pollMs ?? 2_000;
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const s = await this.verifyStatus(verificationId);
      const settled = s.match || s.error || (s.status && s.status !== "pending" && s.status !== "queued");
      if (settled) return s;
      await new Promise((r) => setTimeout(r, poll));
    }
    throw new Error(`Verification ${verificationId} did not settle in ${timeout}ms`);
  }

  /** List supported chains. */
  chains(): Promise<ChainInfo[]> {
    return this.req<ChainInfo[]>(`/chains`);
  }
}
