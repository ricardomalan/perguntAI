import { describe, expect, it } from "vitest";
import { MAX_BODY_BYTES, parseAskRequest, readAskRequest } from "./validation";

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/ask", {
    method: "POST",
    body,
    headers: { "content-type": "application/json", ...headers },
  });

describe("parseAskRequest", () => {
  it("aceita pergunta válida e faz trim", () => {
    expect(parseAskRequest({ question: "  quem é Einstein?  ", locale: "pt-BR" })).toEqual({
      ok: true,
      data: { question: "quem é Einstein?", locale: "pt-BR" },
    });
  });

  it("limites de tamanho (3–500, após trim)", () => {
    expect(parseAskRequest({ question: "ab", locale: "en" }).ok).toBe(false);
    expect(parseAskRequest({ question: "  ab  ", locale: "en" }).ok).toBe(false);
    expect(parseAskRequest({ question: "abc", locale: "en" }).ok).toBe(true);
    expect(parseAskRequest({ question: "a".repeat(500), locale: "en" }).ok).toBe(true);
    expect(parseAskRequest({ question: "a".repeat(501), locale: "en" }).ok).toBe(false);
  });

  it("rejeita locale inválido, ausente e tipos errados", () => {
    expect(parseAskRequest({ question: "olá mundo", locale: "fr" }).ok).toBe(false);
    expect(parseAskRequest({ question: "olá mundo" }).ok).toBe(false);
    expect(parseAskRequest({ question: 123, locale: "en" }).ok).toBe(false);
    expect(parseAskRequest(null).ok).toBe(false);
    expect(parseAskRequest("x").ok).toBe(false);
  });
});

describe("readAskRequest", () => {
  it("lê JSON válido", async () => {
    const r = await readAskRequest(post(JSON.stringify({ question: "olá mundo", locale: "en" })));
    expect(r.ok).toBe(true);
  });

  it("rejeita JSON inválido", async () => {
    expect((await readAskRequest(post("{not json"))).ok).toBe(false);
    expect((await readAskRequest(post(""))).ok).toBe(false);
  });

  it("rejeita corpo grande demais", async () => {
    const big = JSON.stringify({ question: "a".repeat(MAX_BODY_BYTES), locale: "en" });
    expect((await readAskRequest(post(big))).ok).toBe(false);
  });
});
