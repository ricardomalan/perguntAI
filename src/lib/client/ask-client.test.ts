import { describe, expect, it, vi } from "vitest";
import { askQuestion, fetchLimits, isRetryable } from "./ask-client";
import { jsonResponse, limitsFixture, responseFixture } from "./test-helpers";

describe("askQuestion", () => {
  it("envia question/locale por POST em rota relativa e devolve os dados", async () => {
    const data = responseFixture();
    const fetchImpl = vi.fn(async () => jsonResponse(data));
    const result = await askQuestion("o que é x?", "pt-BR", { fetchImpl });
    expect(result).toEqual({ ok: true, data });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/ask");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      question: "o que é x?",
      locale: "pt-BR",
    });
  });

  it.each([
    ["invalid_input", 400],
    ["rate_limited", 429],
    ["daily_cap_reached", 503],
    ["search_unavailable", 503],
    ["upstream_error", 502],
    ["internal_error", 500],
  ] as const)("mapeia o código %s (HTTP %i)", async (code, status) => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { code } }, status));
    const result = await askQuestion("pergunta", "en", { fetchImpl });
    expect(result).toEqual({ ok: false, code, limits: undefined });
  });

  it("rate_limited devolve os limits do corpo", async () => {
    const limits = limitsFixture({ remaining: 0 });
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: { code: "rate_limited" }, limits }, 429),
    );
    const result = await askQuestion("pergunta", "en", { fetchImpl });
    expect(result).toEqual({ ok: false, code: "rate_limited", limits });
  });

  it("corpo de erro desconhecido cai no status HTTP", async () => {
    const f = (status: number) => vi.fn(async () => new Response("<html>", { status }));
    expect(await askQuestion("q q q", "en", { fetchImpl: f(502) })).toMatchObject({
      code: "upstream_error",
    });
    expect(await askQuestion("q q q", "en", { fetchImpl: f(500) })).toMatchObject({
      code: "internal_error",
    });
  });

  it("200 com corpo malformado vira internal_error", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ foo: 1 }));
    expect(await askQuestion("q q q", "en", { fetchImpl })).toMatchObject({
      ok: false,
      code: "internal_error",
    });
  });

  it("falha de rede vira network", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await askQuestion("q q q", "en", { fetchImpl })).toMatchObject({
      ok: false,
      code: "network",
    });
  });

  it("aborta após o timeout e devolve timeout", async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl = vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      );
      const promise = askQuestion("q q q", "en", {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        timeoutMs: 25_000,
      });
      await vi.advanceTimersByTimeAsync(25_000);
      expect(await promise).toMatchObject({ ok: false, code: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("fetchLimits", () => {
  it("lê GET /api/ask/limits", async () => {
    const limits = limitsFixture();
    const fetchImpl = vi.fn(async () => jsonResponse({ limits }));
    expect(await fetchLimits({ fetchImpl })).toEqual(limits);
    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe("/api/ask/limits");
  });

  it("devolve null em erro, rede ou corpo inválido", async () => {
    expect(
      await fetchLimits({ fetchImpl: vi.fn(async () => jsonResponse({}, 500)) }),
    ).toBeNull();
    expect(
      await fetchLimits({ fetchImpl: vi.fn(async () => jsonResponse({ limits: 1 })) }),
    ).toBeNull();
    expect(
      await fetchLimits({
        fetchImpl: vi.fn(async () => {
          throw new TypeError("x");
        }),
      }),
    ).toBeNull();
  });
});

describe("isRetryable", () => {
  it("só erros transitórios permitem tentar de novo", () => {
    expect(isRetryable("upstream_error")).toBe(true);
    expect(isRetryable("internal_error")).toBe(true);
    expect(isRetryable("network")).toBe(true);
    expect(isRetryable("timeout")).toBe(true);
    expect(isRetryable("rate_limited")).toBe(false);
    expect(isRetryable("invalid_input")).toBe(false);
    expect(isRetryable("daily_cap_reached")).toBe(false);
    expect(isRetryable("search_unavailable")).toBe(false);
  });
});
