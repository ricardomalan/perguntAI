// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonResponse, limitsFixture, responseFixture } from "./test-helpers";
import { useAsk } from "./use-ask";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

/** fetch falso: roteia por URL; `/api/ask/limits` devolve `limits` fixo por padrão. */
function mockFetch(opts: { limits?: ReturnType<typeof limitsFixture>; ask?: Handler }) {
  const limits = opts.limits ?? limitsFixture();
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/ask/limits") return jsonResponse({ limits });
    return (opts.ask ?? (() => jsonResponse(responseFixture())))(url, init);
  });
}

type FetchMock = ReturnType<typeof mockFetch>;

const setup = (fetchImpl: FetchMock, locale: "pt-BR" | "en" = "pt-BR", timeoutMs?: number) =>
  renderHook(() =>
    useAsk({ locale, fetchImpl: fetchImpl as unknown as typeof fetch, timeoutMs }),
  );

describe("useAsk", () => {
  it("carrega os limites ao montar", async () => {
    const f = mockFetch({ limits: limitsFixture({ remaining: 2 }) });
    const { result } = setup(f);
    await waitFor(() => expect(result.current.limits?.remaining).toBe(2));
    expect(f).toHaveBeenCalledWith("/api/ask/limits", expect.anything());
  });

  it("sucesso: adiciona pergunta + resposta, envia o locale e atualiza os limites", async () => {
    const f = mockFetch({
      ask: () =>
        jsonResponse(
          responseFixture({ limits: limitsFixture({ remaining: 3 }), cached: true }),
        ),
    });
    const { result } = setup(f, "en");
    await waitFor(() => expect(result.current.limits).not.toBeNull());

    act(() => {
      expect(result.current.ask("  o que é x?  ")).toBe(true);
    });
    expect(result.current.loading).toBe(true);
    expect(result.current.messages).toHaveLength(2);
    await waitFor(() => expect(result.current.loading).toBe(false));

    const [user, assistant] = result.current.messages;
    expect(user).toMatchObject({ role: "user", content: "o que é x?" });
    expect(assistant).toMatchObject({ role: "assistant", status: "done" });
    expect(result.current.limits?.remaining).toBe(3);
    const askCall = f.mock.calls.find(([u]) => u === "/api/ask");
    expect(JSON.parse(askCall![1]!.body as string)).toEqual({
      question: "o que é x?",
      locale: "en",
    });
  });

  it("ignora perguntas vazias e envios enquanto carrega", async () => {
    let release: (r: Response) => void = () => {};
    const f = mockFetch({
      ask: () => new Promise<Response>((resolve) => (release = resolve)),
    });
    const { result } = setup(f);
    await waitFor(() => expect(result.current.limits).not.toBeNull());
    act(() => {
      expect(result.current.ask("   ")).toBe(false);
      expect(result.current.ask("primeira")).toBe(true);
      expect(result.current.ask("segunda")).toBe(false);
    });
    expect(result.current.messages).toHaveLength(2);
    await act(async () => release(jsonResponse(responseFixture())));
    await waitFor(() => expect(result.current.loading).toBe(false));
  });

  it.each([
    ["invalid_input", 400, false],
    ["daily_cap_reached", 503, false],
    ["search_unavailable", 503, false],
    ["upstream_error", 502, true],
    ["internal_error", 500, true],
  ] as const)("erro %s vira mensagem de erro (retryable=%s)", async (code, status, retryable) => {
    const f = mockFetch({ ask: () => jsonResponse({ error: { code } }, status) });
    const { result } = setup(f);
    await waitFor(() => expect(result.current.limits).not.toBeNull());
    act(() => void result.current.ask("pergunta"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.messages[1]).toMatchObject({
      status: "error",
      error: { code, retryable },
    });
    expect(result.current.dailyCapReached).toBe(code === "daily_cap_reached");
  });

  it("rate_limited usa os limits do corpo e bloqueia novos envios", async () => {
    const blocked = limitsFixture({ remaining: 0 });
    const f = mockFetch({
      ask: () => jsonResponse({ error: { code: "rate_limited" }, limits: blocked }, 429),
    });
    const { result } = setup(f);
    await waitFor(() => expect(result.current.limits).not.toBeNull());
    act(() => void result.current.ask("pergunta"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.limits).toEqual(blocked);
    expect(result.current.exhausted).toBe(true);
    expect(result.current.canAsk).toBe(false);
    act(() => {
      expect(result.current.ask("outra")).toBe(false);
    });
    expect(result.current.messages[1]).toMatchObject({
      error: { code: "rate_limited", limits: blocked, retryable: false },
    });
  });

  it("dailyCapReached em resposta 200 (só cache) liga o aviso", async () => {
    const f = mockFetch({
      ask: () => jsonResponse(responseFixture({ dailyCapReached: true, cached: true })),
    });
    const { result } = setup(f);
    await waitFor(() => expect(result.current.limits).not.toBeNull());
    act(() => void result.current.ask("pergunta"));
    await waitFor(() => expect(result.current.dailyCapReached).toBe(true));
  });

  it("falha de rede e retry: a mesma bolha é refeita com sucesso", async () => {
    let calls = 0;
    const f = mockFetch({
      ask: () => {
        calls += 1;
        if (calls === 1) throw new TypeError("Failed to fetch");
        return jsonResponse(responseFixture());
      },
    });
    const { result } = setup(f);
    await waitFor(() => expect(result.current.limits).not.toBeNull());
    act(() => void result.current.ask("pergunta"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.messages[1]).toMatchObject({
      status: "error",
      error: { code: "network", retryable: true },
    });

    const id = result.current.messages[1].id;
    act(() => result.current.retry(id));
    expect(result.current.messages[1]).toMatchObject({ status: "pending" });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[1]).toMatchObject({ status: "done" });
  });

  it("timeout de rede vira erro 'timeout'", async () => {
    const f = mockFetch({
      ask: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    });
    const { result } = setup(f, "pt-BR", 20);
    await waitFor(() => expect(result.current.limits).not.toBeNull());
    act(() => void result.current.ask("pergunta"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.messages[1]).toMatchObject({
      status: "error",
      error: { code: "timeout", retryable: true },
    });
  });

  it("erro sem limits no corpo rebusca os limites (consumo devolvido)", async () => {
    let limitsCalls = 0;
    const f = vi.fn(async (url: string) => {
      if (url === "/api/ask/limits") {
        limitsCalls += 1;
        return jsonResponse({
          limits: limitsFixture({ remaining: limitsCalls === 1 ? 4 : 5 }),
        });
      }
      return jsonResponse({ error: { code: "upstream_error" } }, 502);
    });
    const { result } = setup(f as unknown as FetchMock);
    await waitFor(() => expect(result.current.limits?.remaining).toBe(4));
    act(() => void result.current.ask("pergunta"));
    await waitFor(() => expect(result.current.limits?.remaining).toBe(5));
  });

  it("nova conversa limpa o histórico e descarta a resposta em andamento", async () => {
    let release: (r: Response) => void = () => {};
    const f = mockFetch({
      ask: () => new Promise<Response>((resolve) => (release = resolve)),
    });
    const { result } = setup(f);
    await waitFor(() => expect(result.current.limits).not.toBeNull());
    act(() => void result.current.ask("pergunta"));
    act(() => result.current.reset());
    expect(result.current.messages).toEqual([]);
    await act(async () =>
      release(jsonResponse(responseFixture({ limits: limitsFixture({ remaining: 1 }) }))),
    );
    expect(result.current.messages).toEqual([]);
    expect(result.current.limits?.remaining).toBe(1); // limites seguem atualizados
    act(() => {
      expect(result.current.ask("outra")).toBe(true);
    });
  });

  it("rebusca os limites quando a janela vence", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));
    let calls = 0;
    const f = vi.fn(async () => {
      calls += 1;
      return jsonResponse({
        limits:
          calls === 1
            ? limitsFixture({ remaining: 0, resetAt: "2026-06-01T12:10:00Z" })
            : limitsFixture({ remaining: 5, resetAt: null }),
      });
    });
    const { result } = setup(f as unknown as FetchMock);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.exhausted).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11 * 60 * 1000);
    });
    expect(result.current.exhausted).toBe(false);
    expect(calls).toBe(2);
  });

  it("modo bypass nunca bloqueia", async () => {
    const f = mockFetch({ limits: limitsFixture({ bypass: true, remaining: 0 }) });
    const { result } = setup(f);
    await waitFor(() => expect(result.current.limits?.bypass).toBe(true));
    expect(result.current.exhausted).toBe(false);
    expect(result.current.canAsk).toBe(true);
  });

  it("resposta nova chega com animate=true; finishAnimation desliga (e é idempotente)", async () => {
    const f = mockFetch({});
    const { result } = setup(f);
    await waitFor(() => expect(result.current.limits).not.toBeNull());
    act(() => void result.current.ask("o que é x?"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const assistant = () => result.current.messages[1] as { id: string; animate?: boolean };
    expect(assistant().animate).toBe(true);
    act(() => result.current.finishAnimation(assistant().id));
    expect(assistant().animate).toBe(false);
    act(() => result.current.finishAnimation(assistant().id));
    expect(assistant().animate).toBe(false);
  });

  it("sem answer (só fontes) não anima", async () => {
    const f = mockFetch({ ask: () => jsonResponse(responseFixture({ answer: null })) });
    const { result } = setup(f);
    await waitFor(() => expect(result.current.limits).not.toBeNull());
    act(() => void result.current.ask("o que é x?"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect((result.current.messages[1] as { animate?: boolean }).animate).toBe(false);
  });
  describe("respostas prontas", () => {
    it("intent canned não chama /api/ask, não altera limites e responde na hora", async () => {
      const f = mockFetch({ limits: limitsFixture({ remaining: 4 }) });
      const { result } = setup(f);
      await waitFor(() => expect(result.current.limits?.remaining).toBe(4));
      const callsBefore = f.mock.calls.length;
      const limitsBefore = result.current.limits;

      act(() => {
        expect(result.current.ask("  Olá!  ")).toBe(true);
      });

      expect(f.mock.calls.length).toBe(callsBefore);
      expect(f.mock.calls.some(([u]) => u === "/api/ask")).toBe(false);
      expect(result.current.limits).toBe(limitsBefore);
      expect(result.current.loading).toBe(false);
      const [user, canned] = result.current.messages;
      expect(user).toMatchObject({ role: "user", content: "Olá!" });
      expect(canned).toMatchObject({
        role: "canned",
        intent: "greeting",
        status: "done",
        animate: true,
        locale: "pt-BR",
      });

      act(() => result.current.finishAnimation(canned!.id));
      expect(result.current.messages[1]).toMatchObject({ role: "canned", animate: false });
    });

    it("não segura nem bloqueia a próxima pergunta de verdade", async () => {
      const f = mockFetch({});
      const { result } = setup(f);
      await waitFor(() => expect(result.current.limits).not.toBeNull());
      act(() => {
        result.current.ask("quem é você?");
      });
      act(() => {
        expect(result.current.ask("qual a capital da França?")).toBe(true);
      });
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(f.mock.calls.filter(([u]) => u === "/api/ask")).toHaveLength(1);
      expect(result.current.messages.map((m) => m.role)).toEqual([
        "user",
        "canned",
        "user",
        "assistant",
      ]);
    });

    it("mensagem não-canned (saudação + assunto) segue o fluxo normal", async () => {
      const f = mockFetch({});
      const { result } = setup(f);
      await waitFor(() => expect(result.current.limits).not.toBeNull());
      act(() => {
        result.current.ask("oi, qual a capital da França?");
      });
      await waitFor(() => expect(result.current.loading).toBe(false));
      const askCall = f.mock.calls.find(([u]) => u === "/api/ask");
      expect(JSON.parse(askCall![1]!.body as string).question).toBe(
        "oi, qual a capital da França?",
      );
      expect(result.current.messages[1]).toMatchObject({ role: "assistant", status: "done" });
    });

    it("respostas prontas não entram no histórico do LLM", async () => {
      const f = mockFetch({});
      const generate = vi.fn(async (_m: unknown, o: { onToken: (t: string) => void }) => {
        o.onToken("ok");
        return "ok";
      });
      const { result } = renderHook(() =>
        useAsk({
          locale: "pt-BR",
          fetchImpl: f as unknown as typeof fetch,
          llm: { ready: true, generate: generate as never },
        }),
      );
      await waitFor(() => expect(result.current.limits).not.toBeNull());
      act(() => {
        result.current.ask("ajuda");
      });
      act(() => {
        result.current.ask("o que é x?");
      });
      await waitFor(() => expect(result.current.llmAvailable).toBe(true));
      act(() => {
        result.current.askLlm("e mais?");
      });
      await waitFor(() => expect(generate).toHaveBeenCalled());
      const prompt = JSON.stringify(generate.mock.calls[0]![0]);
      expect(prompt).not.toContain("Resposta do perguntAI");
    });
  });
});
