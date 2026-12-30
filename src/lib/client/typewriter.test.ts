import { describe, expect, it } from "vitest";
import {
  countWords,
  durationFor,
  MAX_DURATION_MS,
  MIN_DURATION_MS,
  revealPrefix,
  toPlainText,
  tokenize,
  wordsRevealedAt,
} from "./typewriter";

describe("tokenize", () => {
  it("preserva 100% do texto (espaços e quebras)", () => {
    const text = "Olá  mundo\n\n- item **um**\n  fim ";
    expect(tokenize(text).join("")).toBe(text);
  });

  it("link markdown completo é um token só", () => {
    const tokens = tokenize("veja [a página](https://x.com/a) agora");
    expect(tokens).toContain("[a página](https://x.com/a)");
    expect(countWords(tokens)).toBe(3);
  });

  it("texto vazio", () => {
    expect(tokenize("")).toEqual([]);
  });
});

describe("duração", () => {
  it("fica entre 2 e 4 s, qualquer que seja o tamanho", () => {
    expect(durationFor(1)).toBe(MIN_DURATION_MS);
    expect(durationFor(10_000)).toBe(MAX_DURATION_MS);
    for (const words of [5, 60, 90, 120, 500]) {
      expect(durationFor(words)).toBeGreaterThanOrEqual(MIN_DURATION_MS);
      expect(durationFor(words)).toBeLessThanOrEqual(MAX_DURATION_MS);
    }
  });

  it("palavras reveladas crescem com o tempo e terminam no fim", () => {
    const total = 100;
    const d = durationFor(total);
    expect(wordsRevealedAt(0, total)).toBe(0);
    const mid = wordsRevealedAt(d / 2, total);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(total);
    expect(wordsRevealedAt(d / 2 + 500, total)).toBeGreaterThan(mid);
    expect(wordsRevealedAt(d, total)).toBe(total);
    expect(wordsRevealedAt(d * 10, total)).toBe(total);
    expect(wordsRevealedAt(100, 0)).toBe(0);
  });
});

describe("revealPrefix", () => {
  const text = "Um dois três\n\n- item **negrito aqui** fim";
  const tokens = tokenize(text);

  it("0 palavras = vazio; todas = texto original", () => {
    expect(revealPrefix(tokens, 0)).toBe("");
    expect(revealPrefix(tokens, countWords(tokens))).toBe(text);
    expect(revealPrefix(tokens, 999)).toBe(text);
  });

  it("revela por palavras, sem espaço pendurado no fim", () => {
    expect(revealPrefix(tokens, 2)).toBe("Um dois");
  });

  it("não deixa marcador de lista/título sozinho no fim", () => {
    // 4ª palavra é o "-": cortar ali viraria título setext.
    expect(revealPrefix(tokens, 4)).toBe("Um dois três");
    expect(revealPrefix(tokenize("Texto\n\n## Título"), 2)).toBe("Texto");
    expect(revealPrefix(tokenize("a\n1. b"), 2)).toBe("a");
  });

  it("fecha ** e ` abertos", () => {
    expect(revealPrefix(tokens, 6)).toBe("Um dois três\n\n- item **negrito**");
    expect(revealPrefix(tokenize("use `npm run dev` já"), 2)).toBe("use `npm`");
  });

  it("nunca corta um link no meio", () => {
    const t = tokenize("veja [a página](https://x.com/a) hoje");
    expect(revealPrefix(t, 2)).toBe("veja [a página](https://x.com/a)");
    expect(revealPrefix(t, 1)).toBe("veja");
  });
});

describe("toPlainText", () => {
  it("remove a sintaxe markdown", () => {
    expect(toPlainText("# Título\n\n**negrito** e [link](https://x.com)\n- item")).toBe(
      "Título negrito e link - item",
    );
  });
});
