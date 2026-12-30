import { describe, expect, it, vi } from "vitest";
import { handleAskRequest, handleLimitsRequest } from "./handler";
import type { AskDeps } from "./service";
import { MemoryStore } from "./store/memory";
import { UpstreamError } from "./tavily";

function makeDeps(overrides: Partial<AskDeps["config"]> = {}, search?: AskDeps["search"]): AskDeps {
  return {
    store: new MemoryStore(),
    search:
      search ??
      (async () => ({
        answer: "Visão geral",
        sources: [{ title: "T", url: "https://example.com", snippet: "s" }],
      })),
    now: () => new Date("2026-06-01T10:00:00Z"),
    config: {
      max: 5,
      windowHours: 3,
      dailyCap: 30,
      apiKey: "test-key",
      bypass: false,
      ipHash: "visitor",
      ...overrides,
    },
  };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/ask", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json", ...headers },
  });

const valid = { question: "o que é TypeScript?", locale: "pt-BR" };

describe("POST /api/ask handler", () => {
  it("200 com o contrato e Cache-Control: no-store", async () => {
    const res = await handleAskRequest(post(valid), makeDeps());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["answer", "cached", "dailyCapReached", "limits", "sources"]);
    expect(body.answer).toBe("Visão geral");
    expect(body.limits).toMatchObject({ max: 5, remaining: 4, windowHours: 3, bypass: false });
  });

  it("segunda chamada igual vem do cache", async () => {
    const deps = makeDeps();
    await handleAskRequest(post(valid), deps);
    const body = await (await handleAskRequest(post(valid), deps)).json();
    expect(body.cached).toBe(true);
  });

  it("400 invalid_input (JSON inválido, schema, content-type)", async () => {
    const deps = makeDeps();
    for (const req of [
      post("{oops"),
      post({ question: "a", locale: "pt-BR" }),
      post({ question: "olá mundo", locale: "es" }),
      post(JSON.stringify(valid), { "content-type": "text/plain" }),
    ]) {
      const res = await handleAskRequest(req, deps);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: "invalid_input" } });
    }
    expect((await handleLimitsRequest(new Request("http://x/api/ask/limits"), deps)).status).toBe(200);
    const lim = await (await handleLimitsRequest(new Request("http://x/api/ask/limits"), deps)).json();
    expect(lim.limits.remaining).toBe(5); // entradas inválidas não consomem
  });

  it("429 rate_limited com Retry-After e limits", async () => {
    const deps = makeDeps({ max: 1 });
    await handleAskRequest(post(valid), deps);
    const res = await handleAskRequest(post({ ...valid, question: "outra pergunta" }), deps);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe(String(3 * 3600));
    const body = await res.json();
    expect(body.error.code).toBe("rate_limited");
    expect(body.limits.remaining).toBe(0);
  });

  it("503 search_unavailable sem chave", async () => {
    const res = await handleAskRequest(post(valid), makeDeps({ apiKey: undefined }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "search_unavailable" } });
  });

  it("503 daily_cap_reached sem cache", async () => {
    const deps = makeDeps({ dailyCap: 1 });
    await handleAskRequest(post(valid), deps);
    const res = await handleAskRequest(post({ ...valid, question: "outra pergunta" }), deps);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("daily_cap_reached");
  });

  it("502 upstream_error não vaza detalhes nem a chave", async () => {
    const deps = makeDeps({}, async () => {
      throw new UpstreamError();
    });
    const res = await handleAskRequest(post(valid), deps);
    const text = await res.text();
    expect(res.status).toBe(502);
    expect(JSON.parse(text)).toEqual({ error: { code: "upstream_error" } });
    expect(text).not.toContain("test-key");
  });

  it("500 internal_error quando algo inesperado quebra, sem stack", async () => {
    const deps = makeDeps();
    vi.spyOn(deps.store, "consumeRate").mockRejectedValue(new Error("boom with secret"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await handleAskRequest(post(valid), deps);
    spy.mockRestore();
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(text).not.toContain("secret");
    expect(text).not.toContain("boom");
  });
});

describe("GET /api/ask/limits handler", () => {
  it("devolve limits sem consumir", async () => {
    const deps = makeDeps();
    const req = () => new Request("http://x/api/ask/limits");
    const a = await (await handleLimitsRequest(req(), deps)).json();
    const b = await (await handleLimitsRequest(req(), deps)).json();
    expect(a).toEqual({
      limits: { max: 5, remaining: 5, resetAt: null, windowHours: 3, bypass: false },
    });
    expect(b).toEqual(a);
  });

  it("bypass é refletido", async () => {
    const res = await handleLimitsRequest(new Request("http://x"), makeDeps({ bypass: true }));
    expect((await res.json()).limits.bypass).toBe(true);
  });
});

describe("header de debug x-perguntai-store", () => {
  const scoped = () => {
    const deps = makeDeps();
    return { ...deps, store: Object.assign(deps.store, { servedBy: "upstash" }) } as AskDeps;
  };
  const body = JSON.stringify({ question: "Qual a capital da França?", locale: "pt-BR" });
  const req = () =>
    new Request("http://localhost/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });

  it("aparece fora de produção", async () => {
    const res = await handleAskRequest(req(), scoped());
    expect(res.headers.get("x-perguntai-store")).toBe("upstash");
  });

  it("NUNCA aparece em produção", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      const res = await handleAskRequest(req(), scoped());
      expect(res.status).toBe(200);
      expect(res.headers.get("x-perguntai-store")).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
