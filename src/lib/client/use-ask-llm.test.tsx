// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonResponse, limitsFixture, responseFixture } from "./test-helpers";
import { useAsk, type LlmGenerator } from "./use-ask";

afterEach(cleanup);

function mockFetch() {
  return vi.fn(async (url: string) => {
    if (url === "/api/ask/limits") return jsonResponse({ limits: limitsFixture({ remaining: 3 }) });
    return jsonResponse(responseFixture({ limits: limitsFixture({ remaining: 2 }) }));
  });
}

function mockLlm(over: Partial<LlmGenerator> = {}) {
  const generate = vi.fn<LlmGenerator["generate"]>(async (_messages, { onToken }) => {
    onToken("Olá");
    onToken("Olá [1]");
    return "Olá [1]";
  });
  const llm: LlmGenerator = { ready: true, generate, ...over };
  return { llm, generate };
}

function setup(fetchImpl: ReturnType<typeof mockFetch>, llm?: LlmGenerator, locale: "pt-BR" | "en" = "pt-BR") {
  return renderHook(
    (props: { llm?: LlmGenerator }) =>
      useAsk({ locale, fetchImpl: fetchImpl as unknown as typeof fetch, llm: props.llm }),
    { initialProps: { llm } },
  );
}

async function withWebAnswer(result: ReturnType<typeof setup>["result"], f: ReturnType<typeof mockFetch>) {
  await waitFor(() => expect(result.current.limits).not.toBeNull());
  act(() => void result.current.ask("o que é x?"));
  await waitFor(() => expect(result.current.loading).toBe(false));
  f.mockClear();
}

describe("useAsk: perguntas de continuação com a IA do navegador", () => {
  it("não é possível sem resposta da web na conversa", async () => {
    const f = mockFetch();
    const { llm, generate } = mockLlm();
    const { result } = setup(f, llm);
    await waitFor(() => expect(result.current.limits).not.toBeNull());
    expect(result.current.llmAvailable).toBe(false);
    act(() => {
      expect(result.current.askLlm("e depois?")).toBe(false);
    });
    expect(generate).not.toHaveBeenCalled();
    expect(result.current.messages).toHaveLength(0);
  });

  it("não é possível com a IA não pronta (ou sem IA)", async () => {
    const f = mockFetch();
    const { result, rerender } = setup(f, mockLlm({ ready: false }).llm);
    await withWebAnswer(result, f);
    expect(result.current.llmAvailable).toBe(false);
    act(() => {
      expect(result.current.askLlm("e depois?")).toBe(false);
    });
    rerender({ llm: undefined });
    expect(result.current.canAskLlm).toBe(false);
    expect(result.current.messages).toHaveLength(2);
  });

  it("responde só com o LLM local: não chama /api/ask e não altera os limites", async () => {
    const f = mockFetch();
    const { llm } = mockLlm();
    const { result } = setup(f, llm);
    await withWebAnswer(result, f);
    expect(result.current.limits?.remaining).toBe(2);
    expect(result.current.canAskLlm).toBe(true);

    act(() => {
      expect(result.current.askLlm("  e a fonte 1?  ")).toBe(true);
    });
    await waitFor(() => expect(result.current.llmGenerating).toBe(false));

    expect(f).not.toHaveBeenCalled(); // nem /api/ask nem /api/ask/limits
    expect(result.current.limits?.remaining).toBe(2);
    const [, , user, reply] = result.current.messages;
    expect(user).toMatchObject({ role: "user", content: "e a fonte 1?" });
    expect(reply).toMatchObject({ role: "llm", status: "done", text: "Olá [1]" });
    expect(reply.role === "llm" && reply.sources).toHaveLength(1);
    expect(result.current.exhausted).toBe(false);
  });

  it("envia ao engine o prompt no idioma, com o contexto da web e o histórico", async () => {
    const f = mockFetch();
    const { llm, generate } = mockLlm();
    const { result } = setup(f, llm, "en");
    await withWebAnswer(result, f);
    act(() => void result.current.askLlm("and then?"));
    await waitFor(() => expect(result.current.llmGenerating).toBe(false));

    const [prompt] = generate.mock.calls[0]!;
    expect(prompt[0]!.role).toBe("system");
    expect(prompt[0]!.content).toContain("Answer in English");
    expect(prompt[0]!.content).toContain("Visão geral");
    expect(prompt[0]!.content).toContain("https://www.example.com/a");
    // histórico: pergunta da web + resposta da web; por fim a pergunta atual
    expect(prompt.slice(1).map((m) => [m.role, m.content])).toEqual([
      ["user", "o que é x?"],
      ["assistant", "Visão geral"],
      ["user", "and then?"],
    ]);
  });

  it("mostra o streaming token a token e permite parar mantendo o texto parcial", async () => {
    const f = mockFetch();
    let emit: (t: string) => void = () => {};
    const generate = vi.fn<LlmGenerator["generate"]>(
      (_m, { onToken, signal }) =>
        new Promise<string>((resolve) => {
          let text = "";
          emit = (t) => {
            text += t;
            onToken(text);
          };
          signal?.addEventListener("abort", () => resolve(text));
        }),
    );
    const { result } = setup(f, { ready: true, generate });
    await withWebAnswer(result, f);
    act(() => void result.current.askLlm("continue"));
    expect(result.current.messages.at(-1)).toMatchObject({ role: "llm", status: "pending" });
    expect(result.current.canAskLlm).toBe(false);

    act(() => emit("Par"));
    expect(result.current.messages.at(-1)).toMatchObject({ status: "streaming", text: "Par" });
    act(() => emit("cial"));
    act(() => result.current.stopLlm());
    await waitFor(() => expect(result.current.llmGenerating).toBe(false));
    expect(result.current.messages.at(-1)).toMatchObject({ status: "done", text: "Parcial" });
  });

  it("erro do engine vira mensagem de erro, sem tocar nos limites", async () => {
    const f = mockFetch();
    const generate = vi.fn<LlmGenerator["generate"]>(async () => {
      throw new Error("GPU lost");
    });
    const { result } = setup(f, { ready: true, generate });
    await withWebAnswer(result, f);
    act(() => void result.current.askLlm("continue"));
    await waitFor(() => expect(result.current.messages.at(-1)).toMatchObject({ status: "error" }));
    expect(f).not.toHaveBeenCalled();
    expect(result.current.limits?.remaining).toBe(2);
    expect(result.current.canAskLlm).toBe(true);
  });

  it("com limite esgotado, a IA local continua disponível; perguntas na web seguem bloqueadas", async () => {
    const f = vi.fn(async (url: string) =>
      url === "/api/ask/limits"
        ? jsonResponse({ limits: limitsFixture({ remaining: 1 }) })
        : jsonResponse(responseFixture({ limits: limitsFixture({ remaining: 0 }) })),
    );
    const { llm } = mockLlm();
    const { result } = setup(f as unknown as ReturnType<typeof mockFetch>, llm);
    await waitFor(() => expect(result.current.limits).not.toBeNull());
    act(() => void result.current.ask("pergunta"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.exhausted).toBe(true);
    expect(result.current.canAsk).toBe(false);
    expect(result.current.canAskLlm).toBe(true);
    f.mockClear();
    act(() => {
      expect(result.current.askLlm("e mais?")).toBe(true);
    });
    await waitFor(() => expect(result.current.llmGenerating).toBe(false));
    expect(f).not.toHaveBeenCalled();
  });

  it("nova conversa descarta a geração em andamento", async () => {
    const f = mockFetch();
    const generate = vi.fn<LlmGenerator["generate"]>(
      (_m, { signal }) =>
        new Promise<string>((resolve) => signal?.addEventListener("abort", () => resolve("x"))),
    );
    const { result } = setup(f, { ready: true, generate });
    await withWebAnswer(result, f);
    act(() => void result.current.askLlm("continue"));
    act(() => result.current.reset());
    expect(result.current.messages).toEqual([]);
    await act(async () => {});
    expect(result.current.messages).toEqual([]);
    expect(result.current.llmGenerating).toBe(false);
  });
});
