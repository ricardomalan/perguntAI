import { describe, expect, it, vi } from "vitest";
import { cacheKey } from "./normalize";
import { handleAsk, getLimits, type AskConfig, type AskDeps } from "./service";
import { MemoryStore } from "./store/memory";
import { UpstreamError } from "./tavily";
import type { AskCachePayload, AskRequest } from "./types";

const PAYLOAD: AskCachePayload = {
  answer: "Resposta",
  sources: [{ title: "T", url: "https://example.com", snippet: "s" }],
};

function setup(overrides: Partial<AskConfig> = {}, search?: AskDeps["search"]) {
  const store = new MemoryStore();
  const searchFn = vi.fn(search ?? (async () => PAYLOAD));
  const clock = { t: new Date("2026-06-01T10:00:00Z") };
  const deps: AskDeps = {
    store,
    search: searchFn,
    now: () => clock.t,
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
  return { deps, store, searchFn, clock };
}

const ask = (q: string, locale: AskRequest["locale"] = "pt-BR"): AskRequest => ({
  question: q,
  locale,
});

describe("handleAsk", () => {
  it("sucesso: chama o Tavily, devolve limites e grava no cache", async () => {
    const { deps, searchFn, store } = setup();
    const out = await handleAsk(ask("quem foi Einstein?"), deps);
    expect(out.status).toBe(200);
    if (out.status !== 200) return;
    expect(out.body).toMatchObject({
      answer: "Resposta",
      cached: false,
      dailyCapReached: false,
      limits: { max: 5, remaining: 4, windowHours: 3, bypass: false },
    });
    expect(out.body.limits.resetAt).toBe("2026-06-01T13:00:00.000Z");
    expect(searchFn).toHaveBeenCalledWith("quem foi Einstein?", "pt-BR", "test-key");
    expect(await store.getCache(cacheKey("pt-BR", "quem foi einstein"), deps.now())).toEqual(PAYLOAD);
  });

  it("cache hit: não chama o Tavily, não conta no teto, mas consome pergunta", async () => {
    const { deps, searchFn, store } = setup();
    await handleAsk(ask("O que é React?"), deps);
    const out = await handleAsk(ask("  o que é react "), deps);
    expect(out.status === 200 && out.body.cached).toBe(true);
    expect(out.status === 200 && out.body.limits.remaining).toBe(3);
    expect(searchFn).toHaveBeenCalledTimes(1);
    expect(await store.getDaily(deps.now())).toBe(1);
  });

  it("cache é separado por locale", async () => {
    const { deps, searchFn } = setup();
    await handleAsk(ask("hello", "en"), deps);
    await handleAsk(ask("hello", "pt-BR"), deps);
    expect(searchFn).toHaveBeenCalledTimes(2);
  });

  it("rate limit: 6ª pergunta -> 429 com limits e Retry-After (segundos)", async () => {
    const { deps, clock } = setup();
    for (let i = 0; i < 5; i++) {
      expect((await handleAsk(ask(`pergunta ${i}`), deps)).status).toBe(200);
      clock.t = new Date(clock.t.getTime() + 60_000);
    }
    const out = await handleAsk(ask("pergunta 6"), deps);
    expect(out.status).toBe(429);
    if (out.status !== 429) return;
    expect(out.body.error.code).toBe("rate_limited");
    expect(out.body.limits?.remaining).toBe(0);
    // 1ª pergunta às 10:00 -> libera às 13:00; agora são 10:05.
    expect(out.retryAfterSeconds).toBe(2 * 3600 + 55 * 60);
  });

  it("bypass: sem limite por IP e limits.bypass=true", async () => {
    const { deps } = setup({ bypass: true });
    for (let i = 0; i < 8; i++) {
      const out = await handleAsk(ask(`pergunta ${i}`), deps);
      expect(out.status).toBe(200);
      if (out.status === 200) expect(out.body.limits).toMatchObject({ bypass: true, remaining: 5, resetAt: null });
    }
  });

  it("teto diário: a 31ª busca é bloqueada (503) e devolve a pergunta consumida", async () => {
    const { deps, searchFn } = setup({ dailyCap: 30, max: 1000 });
    for (let i = 0; i < 30; i++) expect((await handleAsk(ask(`pergunta ${i}`), deps)).status).toBe(200);
    const out = await handleAsk(ask("pergunta nova"), deps);
    expect(out.status).toBe(503);
    expect(out.status === 503 && out.body.error.code).toBe("daily_cap_reached");
    expect(searchFn).toHaveBeenCalledTimes(30);
    // Hit de cache continua funcionando com o teto atingido e sinaliza dailyCapReached.
    const cached = await handleAsk(ask("pergunta 3"), deps);
    expect(cached.status).toBe(200);
    if (cached.status === 200) {
      expect(cached.body.cached).toBe(true);
      expect(cached.body.dailyCapReached).toBe(true);
    }
  });

  it("teto diário vale em bypass e a pergunta bloqueada não consome", async () => {
    const { deps, store } = setup({ dailyCap: 2, bypass: true });
    await handleAsk(ask("um"), deps);
    await handleAsk(ask("dois"), deps);
    const out = await handleAsk(ask("tres"), deps);
    expect(out.status).toBe(503);
    expect(await store.getDaily(deps.now())).toBe(2);

    const { deps: d2 } = setup({ dailyCap: 1, max: 5 });
    await handleAsk(ask("um"), d2);
    expect((await handleAsk(ask("dois"), d2)).status).toBe(503);
    expect((await getLimits(d2)).remaining).toBe(4); // só a 1ª consumiu
  });

  it("sem chave do Tavily: 503 search_unavailable, sem consumir", async () => {
    const { deps, searchFn } = setup({ apiKey: undefined });
    const out = await handleAsk(ask("qualquer coisa"), deps);
    expect(out.status).toBe(503);
    expect(out.status === 503 && out.body.error.code).toBe("search_unavailable");
    expect(searchFn).not.toHaveBeenCalled();
    expect((await getLimits(deps)).remaining).toBe(5);
  });

  it("erro do Tavily: 502 upstream_error, sem vazar detalhes e sem consumir", async () => {
    const { deps } = setup({}, async () => {
      throw new UpstreamError();
    });
    const out = await handleAsk(ask("qualquer coisa"), deps);
    expect(out.status).toBe(502);
    expect(JSON.stringify(out)).not.toContain("test-key");
    expect(out.status === 502 && out.body).toEqual({ error: { code: "upstream_error" } });
    expect((await getLimits(deps)).remaining).toBe(5);
  });

  it("resultado vazio não é cacheado", async () => {
    const { deps, searchFn } = setup({}, async () => ({ answer: null, sources: [] }));
    await handleAsk(ask("vazio"), deps);
    await handleAsk(ask("vazio"), deps);
    expect(searchFn).toHaveBeenCalledTimes(2);
  });

  it("falha inesperada do store -> 500 internal_error sem detalhes", async () => {
    const { deps, store } = setup();
    vi.spyOn(store, "consumeRate").mockRejectedValue(new Error("secret db detail"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = await handleAsk(ask("qualquer coisa"), deps);
    spy.mockRestore();
    expect(out.status).toBe(500);
    expect(JSON.stringify(out.body)).not.toContain("secret");
  });
});

describe("getLimits", () => {
  it("não consome e mostra resetAt quando há uso", async () => {
    const { deps } = setup();
    expect(await getLimits(deps)).toMatchObject({ remaining: 5, resetAt: null });
    await handleAsk(ask("primeira"), deps);
    const l = await getLimits(deps);
    expect(l.remaining).toBe(4);
    expect(l.resetAt).toBe("2026-06-01T13:00:00.000Z");
    expect((await getLimits(deps)).remaining).toBe(4);
  });
});
