import { describe, expect, it } from "vitest";
import { cacheKey, normalizeQuestion } from "./normalize";

describe("normalizeQuestion", () => {
  it("minúsculas, espaços colapsados, sem pontuação final", () => {
    expect(normalizeQuestion("  Quem  é   Einstein?? ")).toBe("quem é einstein");
    expect(normalizeQuestion("¿Qué es React?")).toBe("qué es react");
    expect(normalizeQuestion("What is Next.js ...")).toBe("what is next.js");
  });

  it("unifica Unicode (NFC)", () => {
    expect(normalizeQuestion("cafe\u0301")).toBe(normalizeQuestion("café"));
  });
});

describe("cacheKey", () => {
  it("é estável e hex sha256", () => {
    const k = cacheKey("en", "Hello World?");
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(cacheKey("en", "  hello   world ")).toBe(k);
  });

  it("depende do locale e da pergunta", () => {
    expect(cacheKey("en", "oi")).not.toBe(cacheKey("pt-BR", "oi"));
    expect(cacheKey("en", "oi a")).not.toBe(cacheKey("en", "oi b"));
  });
});
