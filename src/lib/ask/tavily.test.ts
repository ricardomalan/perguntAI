import { beforeEach, describe, expect, it, vi } from "vitest";

const search = vi.fn();
const tavilyFactory = vi.fn<(opts: unknown) => { search: typeof search }>(() => ({ search }));
vi.mock("@tavily/core", () => ({ tavily: (opts: unknown) => tavilyFactory(opts) }));

import { UpstreamError, searchTavily } from "./tavily";

describe("searchTavily", () => {
  beforeEach(() => {
    search.mockReset();
    tavilyFactory.mockClear();
  });

  it("envia os parâmetros esperados e sanitiza o retorno", async () => {
    search.mockResolvedValue({
      answer: "  visão geral ",
      results: [
        { title: "A", url: "https://a.com", content: "x".repeat(1000) },
        { title: "B", url: "javascript:alert(1)", content: "y" },
      ],
    });
    const out = await searchTavily("pergunta", "pt-BR", "k");
    expect(tavilyFactory).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "k" }));
    expect(search).toHaveBeenCalledWith("pergunta", {
      searchDepth: "basic",
      includeAnswer: "basic",
      maxResults: 5,
      topic: "general",
      language: "pt",
      timeout: 15,
    });
    expect(out.answer).toBe("visão geral");
    expect(out.sources).toHaveLength(1);
    expect(out.sources[0].snippet.length).toBeLessThanOrEqual(300);
  });

  it("usa language=en para o locale en", async () => {
    search.mockResolvedValue({ results: [] });
    await searchTavily("q", "en", "k");
    expect(search.mock.calls[0][1].language).toBe("en");
  });

  it("converte qualquer falha em UpstreamError sem a mensagem original", async () => {
    search.mockRejectedValue(new Error("401 Authorization: Bearer k"));
    const err = await searchTavily("q", "en", "k").catch((e) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect(String(err.message)).not.toContain("Bearer");
  });
});
