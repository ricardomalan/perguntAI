// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countWords, durationFor, tokenize } from "./typewriter";
import { useTypewriter } from "./use-typewriter";

const TEXT = Array.from({ length: 60 }, (_, i) => `palavra${i + 1}`).join(" ");

function mockReducedMotion(reduced: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: reduced && query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  mockReducedMotion(false);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const words = (s: string) => countWords(tokenize(s));

describe("useTypewriter", () => {
  it("começa vazio, progride e termina com o texto completo + onDone uma vez", () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useTypewriter({ text: TEXT, active: true, onDone }));
    expect(result.current.typing).toBe(true);
    expect(result.current.visible).toBe("");

    act(() => void vi.advanceTimersByTime(durationFor(60) / 2));
    const half = words(result.current.visible);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(60);
    expect(result.current.typing).toBe(true);
    expect(onDone).not.toHaveBeenCalled();

    act(() => void vi.advanceTimersByTime(durationFor(60)));
    expect(result.current.visible).toBe(TEXT);
    expect(result.current.typing).toBe(false);
    expect(result.current.animated).toBe(true);
    expect(onDone).toHaveBeenCalledTimes(1);

    act(() => void vi.advanceTimersByTime(10_000));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("skip revela tudo na hora", () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useTypewriter({ text: TEXT, active: true, onDone }));
    act(() => void vi.advanceTimersByTime(300));
    expect(result.current.typing).toBe(true);
    act(() => result.current.skip());
    expect(result.current.visible).toBe(TEXT);
    expect(result.current.typing).toBe(false);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("reduced-motion: mostra tudo de imediato, sem animar", () => {
    mockReducedMotion(true);
    const onDone = vi.fn();
    const { result } = renderHook(() => useTypewriter({ text: TEXT, active: true, onDone }));
    expect(result.current.visible).toBe(TEXT);
    expect(result.current.typing).toBe(false);
    expect(result.current.animated).toBe(false);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("inativo (mensagem antiga/restaurada): texto completo, sem onDone", () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useTypewriter({ text: TEXT, active: false, onDone }));
    expect(result.current.visible).toBe(TEXT);
    expect(result.current.typing).toBe(false);
    act(() => void vi.advanceTimersByTime(5000));
    expect(result.current.visible).toBe(TEXT);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("depois de concluída não reanima (mudar o texto, ex. tradução, mostra direto)", () => {
    const { result, rerender } = renderHook(
      (p: { text: string; active: boolean }) => useTypewriter(p),
      { initialProps: { text: TEXT, active: true } },
    );
    act(() => void vi.advanceTimersByTime(5000));
    expect(result.current.typing).toBe(false);
    // O pai marca a mensagem como concluída; depois troca para a tradução.
    rerender({ text: TEXT, active: false });
    rerender({ text: "Translated text here", active: false });
    expect(result.current.visible).toBe("Translated text here");
    expect(result.current.typing).toBe(false);
    act(() => void vi.advanceTimersByTime(5000));
    expect(result.current.visible).toBe("Translated text here");
  });

  it("limpa o intervalo ao desmontar", () => {
    const { unmount } = renderHook(() => useTypewriter({ text: TEXT, active: true }));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("texto vazio não anima", () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => useTypewriter({ text: "", active: true, onDone }));
    expect(result.current.typing).toBe(false);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
