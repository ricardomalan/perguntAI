import { describe, expect, it } from "vitest";
import {
  hasSupabase,
  hasTavily,
  isRateLimitBypassed,
  parseServerEnv,
} from "./env";

describe("parseServerEnv", () => {
  it("aceita ambiente vazio e aplica os padrões", () => {
    const env = parseServerEnv({});
    expect(env.TAVILY_API_KEY).toBeUndefined();
    expect(env.DAILY_SEARCH_CAP).toBe(30);
    expect(env.RATE_LIMIT_MAX).toBe(5);
    expect(env.RATE_LIMIT_WINDOW_HOURS).toBe(3);
  });

  it("trata strings vazias (.env.example) como não definidas", () => {
    const env = parseServerEnv({
      TAVILY_API_KEY: "",
      NEXT_PUBLIC_SUPABASE_URL: "",
      DAILY_SEARCH_CAP: "",
    });
    expect(env.TAVILY_API_KEY).toBeUndefined();
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBeUndefined();
    expect(env.DAILY_SEARCH_CAP).toBe(30);
  });

  it("converte limites numéricos", () => {
    const env = parseServerEnv({
      DAILY_SEARCH_CAP: "50",
      RATE_LIMIT_MAX: "10",
      RATE_LIMIT_WINDOW_HOURS: "1",
    });
    expect(env.DAILY_SEARCH_CAP).toBe(50);
    expect(env.RATE_LIMIT_MAX).toBe(10);
    expect(env.RATE_LIMIT_WINDOW_HOURS).toBe(1);
  });

  it.each(["abc", "0", "-1", "1.5"])("rejeita limite inválido %s", (value) => {
    expect(() => parseServerEnv({ RATE_LIMIT_MAX: value })).toThrow(
      /RATE_LIMIT_MAX/,
    );
  });

  it("rejeita URL inválida do Supabase", () => {
    expect(() =>
      parseServerEnv({ NEXT_PUBLIC_SUPABASE_URL: "not-a-url" }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("não vaza valores na mensagem de erro", () => {
    try {
      parseServerEnv({ NEXT_PUBLIC_SUPABASE_URL: "super-secret-value" });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain("super-secret-value");
    }
  });
});

describe("helpers", () => {
  it("hasTavily reflete a presença da chave", () => {
    expect(hasTavily(parseServerEnv({}))).toBe(false);
    expect(hasTavily(parseServerEnv({ TAVILY_API_KEY: "x" }))).toBe(true);
  });

  it("hasSupabase exige URL e service role", () => {
    expect(
      hasSupabase(
        parseServerEnv({ NEXT_PUBLIC_SUPABASE_URL: "https://example.test" }),
      ),
    ).toBe(false);
    expect(
      hasSupabase(
        parseServerEnv({
          NEXT_PUBLIC_SUPABASE_URL: "https://example.test",
          SUPABASE_SERVICE_ROLE_KEY: "k",
        }),
      ),
    ).toBe(true);
  });

  it("limite por IP é ignorado fora de produção", () => {
    expect(isRateLimitBypassed("development")).toBe(true);
    expect(isRateLimitBypassed("test")).toBe(true);
    expect(isRateLimitBypassed("production")).toBe(false);
  });
});
