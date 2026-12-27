/** Failed request; status 0 means that the server could not be reached. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get isOffline() {
    return this.status === 0;
  }
}

export interface Tokens {
  access_token: string;
  refresh_token: string;
}

/** Keeps the tokens between app starts. */
export interface TokenStorage {
  load(): Promise<Tokens | null>;
  save(tokens: Tokens | null): Promise<void>;
}

/** Free hosting stops idle servers, and starting them again can take over a minute. */
export const SERVER_START_MS = 150_000;

interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  timeoutMs?: number;
}

/** Sends JSON requests with the access token and renews it when it expires. */
export class ApiClient {
  /** Called when the server no longer accepts the saved session. */
  onSessionEnded: () => void = () => {};

  private tokens: Tokens | null = null;
  private refreshing: Promise<void> | null = null;

  constructor(
    private readonly apiUrl: string,
    private readonly storage: TokenStorage,
  ) {}

  async restoreSession(): Promise<boolean> {
    this.tokens = await this.storage.load();
    return this.tokens !== null;
  }

  async setTokens(tokens: Tokens | null): Promise<void> {
    this.tokens = tokens;
    await this.storage.save(tokens);
  }

  get refreshToken(): string | null {
    return this.tokens?.refresh_token ?? null;
  }

  async request<T>(url: string, options: RequestOptions = {}): Promise<T> {
    const used = this.tokens;
    let response = await this.send(url, options, used);
    if (response.status === 401 && used) {
      // Another request may have renewed the tokens in the meantime.
      if (this.tokens === used) await this.refresh();
      // Never repeat a request as a different user who has signed in since.
      if (!this.tokens) throw new ApiError('Please sign in again.', 401);
      response = await this.send(url, options, this.tokens);
    }
    return parse<T>(response);
  }

  private refresh(): Promise<void> {
    // The server accepts each refresh token once, so requests share one renewal.
    this.refreshing ??= this.renewTokens().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async renewTokens(): Promise<void> {
    const old = this.tokens;
    if (!old) return;
    const response = await this.send(
      `${this.apiUrl}/api/v1/auth/refresh`,
      { method: 'POST', body: { refresh_token: old.refresh_token } },
      null,
    );
    if (this.tokens !== old) return;
    if (response.status === 401) {
      await this.setTokens(null);
      this.onSessionEnded();
      return;
    }
    await this.setTokens(await parse<Tokens>(response));
  }

  private async send(
    url: string,
    { method = 'GET', body, timeoutMs = SERVER_START_MS }: RequestOptions,
    tokens: Tokens | null,
  ): Promise<Response> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      return await fetch(url, {
        method,
        signal: abort.signal,
        headers: {
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...(tokens && { Authorization: `Bearer ${tokens.access_token}` }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError('Cannot reach FitPulse. Check your connection.', 0);
    } finally {
      clearTimeout(timer);
    }
  }
}

async function parse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(errorMessage(data, response.status), response.status);
  return data as T;
}

/** FastAPI sends a text or a list of field errors; Spring Boot sends a message. */
function errorMessage(data: any, status: number): string {
  if (typeof data?.detail === 'string') return data.detail;
  const field = data?.detail?.[0];
  if (field?.msg) return `${field.loc?.at(-1) ?? 'Request'}: ${field.msg}`;
  return data?.message || `The server answered with an error (${status}).`;
}
