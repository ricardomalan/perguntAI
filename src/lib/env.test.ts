import { describe, expect, it, vi } from "vitest";
import {
  getUpstashCredentials,
  hasSupabase,
  hasTavily,
  hasUpstash,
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

describe("ASK_STORE e Upstash", () => {
  it("ASK_STORE padrão é auto e aceita os 4 modos (case/espaços ignorados)", () => {
    expect(parseServerEnv({}).ASK_STORE).toBe("auto");
    expect(parseServerEnv({ ASK_STORE: "" }).ASK_STORE).toBe("auto");
    for (const m of ["auto", "supabase", "upstash", "memory"]) {
      expect(parseServerEnv({ ASK_STORE: m }).ASK_STORE).toBe(m);
    }
    expect(parseServerEnv({ ASK_STORE: " Upstash " }).ASK_STORE).toBe("upstash");
  });

  it("ASK_STORE inválido não derruba: loga e usa auto", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(parseServerEnv({ ASK_STORE: "redis" }).ASK_STORE).toBe("auto");
    expect(spy).toHaveBeenCalled();
    expect(String(spy.mock.calls[0][0])).not.toContain("redis");
    spy.mockRestore();
  });

  it("aceita UPSTASH_REDIS_REST_* e o alias KV_REST_API_*", () => {
    expect(hasUpstash(parseServerEnv({}))).toBe(false);
    const a = parseServerEnv({
      UPSTASH_REDIS_REST_URL: "https://a.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "ta",
    });
    expect(getUpstashCredentials(a)).toEqual({ url: "https://a.upstash.io", token: "ta" });
    const b = parseServerEnv({ KV_REST_API_URL: "https://b.upstash.io", KV_REST_API_TOKEN: "tb" });
    expect(getUpstashCredentials(b)).toEqual({ url: "https://b.upstash.io", token: "tb" });
    expect(hasUpstash(b)).toBe(true);
  });

  it("UPSTASH_* tem prioridade; URL sem token (ou vice-versa) não conta", () => {
    const both = parseServerEnv({
      UPSTASH_REDIS_REST_URL: "https://a.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "ta",
      KV_REST_API_URL: "https://b.upstash.io",
      KV_REST_API_TOKEN: "tb",
    });
    expect(getUpstashCredentials(both)?.token).toBe("ta");
    expect(hasUpstash(parseServerEnv({ KV_REST_API_URL: "https://b.upstash.io" }))).toBe(false);
    expect(hasUpstash(parseServerEnv({ UPSTASH_REDIS_REST_TOKEN: "t" }))).toBe(false);
  });
});
