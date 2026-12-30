import { afterEach, describe, expect, it, vi } from "vitest";
import { detectLanguage, detectLanguageHeuristic } from "./detect";

afterEach(() => vi.unstubAllGlobals());

describe("detectLanguageHeuristic", () => {
  it("reconhece português", () => {
    expect(
      detectLanguageHeuristic("A fotossíntese é o processo pelo qual as plantas produzem energia a partir da luz."),
    ).toBe("pt");
  });

  it("reconhece inglês", () => {
    expect(
      detectLanguageHeuristic("Photosynthesis is the process by which plants convert light into energy for their growth."),
    ).toBe("en");
  });

  it("texto curto, vazio ou de outro idioma dá null", () => {
    expect(detectLanguageHeuristic("")).toBeNull();
    expect(detectLanguageHeuristic("Next.js 16")).toBeNull();
    expect(detectLanguageHeuristic("Die Photosynthese ist ein biochemischer Vorgang der Pflanzen")).toBeNull();
  });
});

describe("detectLanguage", () => {
  const text = "The quick brown fox is one of the most famous sentences that people use for typing.";

  it("usa a heurística quando não há LanguageDetector", async () => {
    expect(await detectLanguage(text)).toBe("en");
  });

  it("usa o LanguageDetector do Chrome quando disponível", async () => {
    vi.stubGlobal("LanguageDetector", {
      availability: async () => "available",
      create: async () => ({
        detect: async () => [{ detectedLanguage: "es", confidence: 0.9 }],
      }),
    });
    expect(await detectLanguage(text)).toBe("es");
  });

  it("não baixa o modelo: 'downloadable' cai na heurística", async () => {
    const create = vi.fn();
    vi.stubGlobal("LanguageDetector", { availability: async () => "downloadable", create });
    expect(await detectLanguage(text)).toBe("en");
    expect(create).not.toHaveBeenCalled();
  });

  it("confiança baixa cai na heurística", async () => {
    vi.stubGlobal("LanguageDetector", {
      availability: async () => "available",
      create: async () => ({ detect: async () => [{ detectedLanguage: "fr", confidence: 0.2 }] }),
    });
    expect(await detectLanguage(text)).toBe("en");
  });
});
