import { z } from "zod";

const tokenSchema = z.object({ accessToken: z.string().regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/) });
const loopbackHosts = new Set(["127.0.0.1", "[::1]"]);

export class FakturtoError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

type Session = { accessToken: string; refreshCookie: string; renewAt: number };

export function readConfig(env: NodeJS.ProcessEnv) {
  const { FAKTURTO_API_URL, FAKTURTO_EMAIL, FAKTURTO_PASSWORD } = env;
  const url = URL.parse(FAKTURTO_API_URL ?? "");
  if (!url || !["http:", "https:"].includes(url.protocol) || !loopbackHosts.has(url.hostname)
    || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new FakturtoError("FAKTURTO_API_URL mora biti izvor HTTP(S) na 127.0.0.1 ali [::1].");
  }
  const email = z.email().safeParse(FAKTURTO_EMAIL?.trim());
  if (!email.success || !FAKTURTO_PASSWORD) {
    throw new FakturtoError("Nastavite veljaven FAKTURTO_EMAIL in FAKTURTO_PASSWORD.");
  }
  return { origin: url.origin, email: email.data, password: FAKTURTO_PASSWORD };
}

const httpMessages: Record<number, string> = {
  400: "Fakturto je zavrnil vhodne podatke.",
  401: "Prijava v Fakturto ni uspela ali je seja potekla.",
  403: "Uporabnik nima dovoljenja za to dejanje.",
  404: "Zapis ne obstaja ali uporabniku ni dostopen.",
  409: "Status računa ne dovoljuje spremembe ali se je medtem spremenil.",
};

function httpError(status: number) {
  return new FakturtoError(httpMessages[status] ?? "Fakturto je zahtevo zavrnil.", status);
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new FakturtoError("Fakturto je vrnil neveljaven odziv.");
  }
}

export class FakturtoApi {
  readonly #config: ReturnType<typeof readConfig>;
  #session?: Session;
  #pendingSession?: Promise<Session>;

  constructor(env: NodeJS.ProcessEnv) {
    this.#config = readConfig(env);
  }

  async #request(path: string, init: RequestInit) {
    const url = new URL(path, this.#config.origin);
    if (url.origin !== this.#config.origin) {
      throw new FakturtoError("Zahteva mora uporabiti nastavljeni izvor API-ja.");
    }
    try {
      return await fetch(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      throw new FakturtoError("Povezava z lokalnim API-jem Fakturto ni uspela.");
    }
  }

  async #authenticate(previous?: Session): Promise<Session> {
    const startedAt = Date.now();
    const response = previous
      ? await this.#request("/api/auth/refresh", {
        method: "POST",
        headers: { Cookie: previous.refreshCookie },
      })
      : await this.#request("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: this.#config.email, password: this.#config.password }),
      });

    if (previous && response.status === 401) {
      await response.body?.cancel();
      this.#session = undefined;
      return this.#authenticate();
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw httpError(response.status);
    }
    const parsed = tokenSchema.safeParse(await readJson(response));
    const refreshCookie = response.headers.getSetCookie()
      .map((cookie) => /^refresh_token=[A-Za-z0-9_-]+(?=;|$)/.exec(cookie)?.[0])
      .find(Boolean);
    if (!parsed.success || !refreshCookie) {
      throw new FakturtoError("Fakturto je vrnil neveljavno prijavno sejo.");
    }
    return { accessToken: parsed.data.accessToken, refreshCookie, renewAt: startedAt + 14 * 60_000 };
  }

  async #getSession(rejected?: Session): Promise<Session> {
    if (this.#pendingSession) return this.#pendingSession;
    if (this.#session && this.#session !== rejected && Date.now() < this.#session.renewAt) {
      return this.#session;
    }
    this.#pendingSession = this.#authenticate(this.#session);
    try {
      this.#session = await this.#pendingSession;
      return this.#session;
    } finally {
      this.#pendingSession = undefined;
    }
  }

  async call(path: string, body?: { paidOn: string }): Promise<unknown> {
    const send = (session: Session) => this.#request(path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
    });

    const session = await this.#getSession();
    try {
      let response = await send(session);
      if (response.status === 401 && !body) {
        await response.body?.cancel();
        response = await send(await this.#getSession(session));
      }
      if (!response.ok) {
        if (body && response.status === 401 && this.#session === session) {
          session.renewAt = 0;
        }
        await response.body?.cancel();
        throw httpError(response.status);
      }
      return await readJson(response);
    } catch (error) {
      if (body && (!(error instanceof FakturtoError) || !error.status || error.status === 408 || error.status >= 500)) {
        throw new FakturtoError(
          "Izid zapisa ni potrjen. Pred ponovitvijo preverite status in datum z get_invoice.",
          error instanceof FakturtoError ? error.status : undefined,
        );
      }
      throw error;
    }
  }
}
