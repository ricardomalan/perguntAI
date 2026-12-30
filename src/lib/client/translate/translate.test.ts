import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetChromeTranslators } from "./chrome";
import { clearTranslationCache, TranslateError, translateText } from "./index";
import { MYMEMORY_MAX_BYTES, splitForTranslation } from "./mymemory";

const bytes = (s: string) => new TextEncoder().encode(s).length;

beforeEach(() => {
  clearTranslationCache();
  resetChromeTranslators();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** MyMemory falso: devolve o texto em maiúsculas com prefixo do par de idiomas. */
function myMemoryFetch(
  reply: (q: string, langpair: string) => unknown = (q, pair) => ({
    responseData: { translatedText: `[${pair}] ${q}` },
    responseStatus: 200,
  }),
) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const body = reply(url.searchParams.get("q") ?? "", url.searchParams.get("langpair") ?? "");
    return new Response(JSON.stringify(body), { status: 200 });
  });
}

function stubChrome(over: Partial<{ availability: string; translate: () => Promise<string> }> = {}) {
  const translate = vi.fn(over.translate ?? (async () => "olá do chrome"));
  const api = {
    availability: vi.fn(async () => over.availability ?? "available"),
    create: vi.fn(async () => ({ translate })),
  };
  vi.stubGlobal("Translator", api);
  return { api, translate };
}

describe("translateText: Chrome Translator", () => {
  it("usa o Chrome quando disponível e não chama o MyMemory", async () => {
    const { api, translate } = stubChrome();
    const fetchImpl = myMemoryFetch();
    const result = await translateText("hello", { from: "en", to: "pt-BR", fetchImpl: fetchImpl as never });
    expect(result).toEqual({ text: "olá do chrome", engine: "chrome" });
    expect(api.availability).toHaveBeenCalledWith({ sourceLanguage: "en", targetLanguage: "pt" });
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(translate).toHaveBeenCalledWith("hello", expect.anything());
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reaproveita o tradutor do mesmo par de idiomas", async () => {
    const { api } = stubChrome();
    await translateText("one", { from: "en", to: "pt" });
    await translateText("two", { from: "en", to: "pt" });
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it("par 'unavailable' cai no MyMemory", async () => {
    stubChrome({ availability: "unavailable" });
    const fetchImpl = myMemoryFetch();
    const result = await translateText("hello", { from: "en", to: "pt", fetchImpl: fetchImpl as never });
    expect(result.engine).toBe("mymemory");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("erro do Chrome cai no MyMemory", async () => {
    stubChrome({
      translate: async () => {
        throw new Error("boom");
      },
    });
    const result = await translateText("hello", {
      from: "en",
      to: "pt",
      fetchImpl: myMemoryFetch() as never,
    });
    expect(result.engine).toBe("mymemory");
  });

  it("download do pacote que demora demais cai no MyMemory (timeout)", async () => {
    vi.stubGlobal("Translator", {
      availability: async () => "downloadable",
      create: () => new Promise(() => {}),
    });
    const result = await translateText("hello", {
      from: "en",
      to: "pt",
      chromeTimeoutMs: 10,
      fetchImpl: myMemoryFetch() as never,
    });
    expect(result.engine).toBe("mymemory");
  });

  it("sem a API do Chrome usa o MyMemory", async () => {
    const result = await translateText("hello", {
      from: "en",
      to: "pt",
      fetchImpl: myMemoryFetch() as never,
    });
    expect(result).toEqual({ text: "[en|pt] hello", engine: "mymemory" });
  });
});

describe("translateText: MyMemory", () => {
  it("origem == destino não chama nada", async () => {
    const { api } = stubChrome();
    const fetchImpl = myMemoryFetch();
    const result = await translateText("olá", { from: "pt-BR", to: "pt", fetchImpl: fetchImpl as never });
    expect(result).toEqual({ text: "olá", engine: "none" });
    expect(api.availability).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("chama o endpoint sem e-mail e com langpair", async () => {
    const fetchImpl = myMemoryFetch();
    await translateText("a casa é azul", { from: "pt", to: "en", fetchImpl: fetchImpl as never });
    const url = new URL(String(fetchImpl.mock.calls[0]![0]));
    expect(url.origin + url.pathname).toBe("https://api.mymemory.translated.net/get");
    expect(url.searchParams.get("langpair")).toBe("pt|en");
    expect(url.searchParams.get("q")).toBe("a casa é azul");
    expect(url.searchParams.has("de")).toBe(false);
  });

  it("divide em pedaços <= 500 bytes e preserva as quebras de linha", async () => {
    const sentence = "Esta é uma frase de exemplo com acentuação e ção. ";
    const text = `Título\n\n${sentence.repeat(30).trim()}\nlinha final`;
    const fetchImpl = myMemoryFetch((q) => {
      expect(bytes(q)).toBeLessThanOrEqual(500);
      return { responseData: { translatedText: q.toUpperCase() }, responseStatus: 200 };
    });
    const result = await translateText(text, {
      from: "pt",
      to: "en",
      fetchImpl: fetchImpl as never,
      intervalMs: 0,
    });
    expect(fetchImpl.mock.calls.length).toBeGreaterThan(3);
    // O "tradutor" só põe em maiúsculas, então o formato original se mantém.
    expect(result.text).toBe(text.toUpperCase());
    expect(result.text.startsWith("TÍTULO\n\n")).toBe(true);
    expect(result.text.endsWith("\nLINHA FINAL")).toBe(true);
  });

  it("decodifica entidades HTML devolvidas pelo MyMemory", async () => {
    const fetchImpl = myMemoryFetch(() => ({
      responseData: { translatedText: "it&#39;s &quot;ok&quot; &amp; fine" },
      responseStatus: "200",
    }));
    const result = await translateText("hello", { from: "pt", to: "en", fetchImpl: fetchImpl as never });
    expect(result.text).toBe('it\'s "ok" & fine');
  });

  it("cota esgotada (aviso no texto) vira erro 'quota'", async () => {
    const fetchImpl = myMemoryFetch(() => ({
      responseData: { translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY." },
      responseStatus: 200,
    }));
    await expect(
      translateText("hello", { from: "en", to: "pt", fetchImpl: fetchImpl as never }),
    ).rejects.toMatchObject({ name: "TranslateError", code: "quota" });
  });

  it("HTTP 429 e responseStatus 429 viram 'quota'", async () => {
    const http429 = vi.fn(async () => new Response("{}", { status: 429 }));
    await expect(
      translateText("hello", { from: "en", to: "pt", fetchImpl: http429 as never }),
    ).rejects.toMatchObject({ code: "quota" });
    const body429 = myMemoryFetch(() => ({ responseData: { translatedText: "" }, responseStatus: 429 }));
    await expect(
      translateText("hello2", { from: "en", to: "pt", fetchImpl: body429 as never }),
    ).rejects.toMatchObject({ code: "quota" });
  });

  it("erro quando ambos falham (Chrome indisponível + MyMemory com erro)", async () => {
    stubChrome({ availability: "unavailable" });
    const failing = myMemoryFetch(() => ({ responseData: { translatedText: "x" }, responseStatus: 403 }));
    await expect(
      translateText("hello", { from: "en", to: "pt", fetchImpl: failing as never }),
    ).rejects.toBeInstanceOf(TranslateError);
    const offline = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(
      translateText("hello again", { from: "en", to: "pt", fetchImpl: offline as never }),
    ).rejects.toMatchObject({ code: "network" });
  });

  it("cache em memória por (texto, de, para)", async () => {
    const fetchImpl = myMemoryFetch();
    const opts = { from: "en", to: "pt", fetchImpl: fetchImpl as never };
    await translateText("cached text", opts);
    await translateText("cached text", opts);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await translateText("cached text", { ...opts, from: "es" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("sinal já cancelado lança 'aborted'", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      translateText("hello", { from: "en", to: "pt", signal: controller.signal }),
    ).rejects.toMatchObject({ code: "aborted" });
  });
});

describe("splitForTranslation", () => {
  const rebuild = (pieces: { text: string; sep: string }[]) =>
    pieces.map((p) => p.text + p.sep).join("");

  it("reconstrói o texto e respeita o limite de bytes", () => {
    const text = `Par 1 com várias palavras.\n\n${"palavra ".repeat(200)}\n\nFim.`;
    const pieces = splitForTranslation(text);
    expect(pieces.every((p) => bytes(p.text) <= MYMEMORY_MAX_BYTES)).toBe(true);
    expect(rebuild(pieces).replace(/ +\n/g, "\n")).toBe(text.replace(/ +\n/g, "\n"));
    expect(rebuild(pieces)).toContain("\n\n");
  });

  it("corta palavras gigantes e emoji sem quebrar caracteres", () => {
    const text = "ã".repeat(900) + " " + "😀".repeat(300);
    const pieces = splitForTranslation(text);
    expect(pieces.length).toBeGreaterThan(2);
    for (const p of pieces) {
      expect(bytes(p.text)).toBeLessThanOrEqual(MYMEMORY_MAX_BYTES);
      expect(p.text).not.toContain("\uFFFD");
    }
    expect(rebuild(pieces).replace(/ /g, "")).toBe(text.replace(/ /g, ""));
  });

  it("texto curto com quebras de linha nas pontas", () => {
    const pieces = splitForTranslation("\nolá\nmundo\n");
    expect(rebuild(pieces)).toBe("\nolá\nmundo\n");
  });
});
