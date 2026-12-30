// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslateError } from "./errors";
import { detectLanguage, translateText } from "./index";
import { useMessageTranslation } from "./use-message-translation";

vi.mock("./index", async () => {
  const actual = await vi.importActual<typeof import("./index")>("./index");
  return { ...actual, detectLanguage: vi.fn(), translateText: vi.fn() };
});

const detect = vi.mocked(detectLanguage);
const translate = vi.mocked(translateText);

beforeEach(() => {
  detect.mockReset().mockResolvedValue(null);
  translate.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const response = { id: "response-object" };
const sources = [{ title: "T", url: "https://a.com", snippet: "snippet in english" }];

function setup(
  over: { answer?: string; autoFor?: object | null; uiLocale?: string; autoTimeoutMs?: number } = {},
) {
  return renderHook((props: typeof over) =>
    useMessageTranslation({
      answer: props.answer ?? "Photosynthesis is the process by which plants make energy.",
      sources,
      aiText: null,
      uiLocale: props.uiLocale ?? "pt-BR",
      autoFor: "autoFor" in props ? props.autoFor : response,
      autoTimeoutMs: props.autoTimeoutMs,
    }),
    { initialProps: over },
  );
}

describe("useMessageTranslation: tradução automática", () => {
  it("answer em en com UI pt-BR: segura a escrita, traduz só a visão geral e marca como automática", async () => {
    detect.mockResolvedValue("en");
    let release: (v: { text: string; engine: "chrome" }) => void = () => {};
    translate.mockImplementation(
      () => new Promise((resolve) => (release = resolve as typeof release)),
    );
    const { result } = setup();

    // Antes de detectar/traduzir, já segura (sem frame com o texto original sendo escrito).
    expect(result.current.autoHolding).toBe("checking");
    await waitFor(() => expect(result.current.autoHolding).toBe("translating"));
    expect(translate).toHaveBeenCalledTimes(1);
    expect(translate.mock.calls[0]![0]).toContain("Photosynthesis");
    expect(translate.mock.calls[0]![1]).toMatchObject({ from: "en", to: "pt" });

    await act(async () => release({ text: "A fotossíntese é o processo...", engine: "chrome" }));
    expect(result.current.autoHolding).toBeNull();
    expect(result.current.autoFailed).toBe(false);
    expect(result.current.state).toMatchObject({
      phase: "translated",
      auto: true,
      engine: "chrome",
      target: "pt",
      content: { answer: "A fotossíntese é o processo...", snippets: [] },
    });
    // snippets das fontes não são traduzidos sozinhos
    expect(translate).toHaveBeenCalledTimes(1);
  });

  it("answer já em pt: não traduz", async () => {
    detect.mockResolvedValue("pt");
    const { result } = setup({ answer: "A fotossíntese é o processo pelo qual as plantas vivem." });
    await waitFor(() => expect(result.current.autoHolding).toBeNull());
    expect(translate).not.toHaveBeenCalled();
    expect(result.current.state.phase).toBe("original");
    expect(result.current.autoFailed).toBe(false);
  });

  it("idioma incerto: mantém o original, sem aviso", async () => {
    detect.mockResolvedValue(null);
    const { result } = setup();
    await waitFor(() => expect(result.current.autoHolding).toBeNull());
    expect(translate).not.toHaveBeenCalled();
    expect(result.current.autoFailed).toBe(false);
  });

  it("UI em inglês: answer em pt é traduzida para en", async () => {
    detect.mockResolvedValue("pt");
    translate.mockResolvedValue({ text: "Photosynthesis is...", engine: "mymemory" });
    const { result } = setup({ answer: "A fotossíntese é o processo.", uiLocale: "en" });
    await waitFor(() => expect(result.current.state.phase).toBe("translated"));
    expect(translate.mock.calls[0]![1]).toMatchObject({ from: "pt", to: "en" });
    expect(result.current.state).toMatchObject({ engine: "mymemory", auto: true });
  });

  it("falha: mostra o original e avisa", async () => {
    detect.mockResolvedValue("en");
    translate.mockRejectedValue(new TranslateError("quota"));
    const { result } = setup();
    await waitFor(() => expect(result.current.autoHolding).toBeNull());
    expect(result.current.state.phase).toBe("original");
    expect(result.current.autoFailed).toBe(true);
  });

  it("estouro do tempo: libera a escrita com o original e avisa", async () => {
    vi.useFakeTimers();
    detect.mockResolvedValue("en");
    translate.mockImplementation(
      (_t, opts) =>
        new Promise((_resolve, reject) => {
          opts.signal?.addEventListener("abort", () => reject(new TranslateError("aborted")));
        }),
    );
    const { result } = setup({ autoTimeoutMs: 8000 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(result.current.autoHolding).toBe("translating");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });
    expect(result.current.autoHolding).toBeNull();
    expect(result.current.autoFailed).toBe(true);
    expect(result.current.state.phase).toBe("original");
  });

  it("'Ver original' alterna sem nova tradução automática; o botão manual continua funcionando", async () => {
    detect.mockResolvedValue("en");
    translate.mockResolvedValue({ text: "traduzido", engine: "chrome" });
    const { result, rerender } = setup();
    await waitFor(() => expect(result.current.state.phase).toBe("translated"));

    act(() => result.current.showOriginal());
    expect(result.current.state.phase).toBe("original");
    expect(result.current.autoFailed).toBe(false);

    // A animação termina (autoFor some): nada é refeito.
    rerender({ autoFor: null });
    expect(result.current.autoHolding).toBeNull();
    expect(result.current.state.phase).toBe("original");
    expect(translate).toHaveBeenCalledTimes(1);

    // Tradução manual: destino = idioma da interface (conteúdo estrangeiro), com snippets.
    await waitFor(() => expect(result.current.foreign).toBe(true));
    await act(async () => {
      await result.current.translate();
    });
    expect(result.current.state).toMatchObject({ phase: "translated", target: "pt" });
    expect(result.current.state.phase === "translated" && result.current.state.auto).toBeFalsy();
    expect(translate).toHaveBeenCalledTimes(3); // visão geral + 1 snippet
  });

  it("sem autoFor (mensagem antiga ou desligada) nada acontece", async () => {
    detect.mockResolvedValue("en");
    const { result } = setup({ autoFor: null });
    await waitFor(() => expect(result.current.foreign).toBe(true));
    expect(result.current.autoHolding).toBeNull();
    expect(translate).not.toHaveBeenCalled();
  });
});
