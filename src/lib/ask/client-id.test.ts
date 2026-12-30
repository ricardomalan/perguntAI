import { describe, expect, it } from "vitest";
import { getClientIp, hashIp, resolveSalt } from "./client-id";

const h = (init: Record<string, string>) => new Headers(init);

describe("getClientIp", () => {
  it("usa o primeiro valor de x-forwarded-for", () => {
    expect(getClientIp(h({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" }))).toBe("203.0.113.5");
  });
  it("fallback x-real-ip e depois unknown", () => {
    expect(getClientIp(h({ "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
    expect(getClientIp(h({}))).toBe("unknown");
    expect(getClientIp(h({ "x-forwarded-for": " " }))).toBe("unknown");
  });
});

describe("hashIp", () => {
  it("devolve sha256 hex, nunca o IP em claro", () => {
    const out = hashIp("203.0.113.5", "salt");
    expect(out).toMatch(/^[0-9a-f]{64}$/);
    expect(out).not.toContain("203.0.113.5");
  });
  it("muda com o sal e é determinístico", () => {
    expect(hashIp("1.2.3.4", "a")).toBe(hashIp("1.2.3.4", "a"));
    expect(hashIp("1.2.3.4", "a")).not.toBe(hashIp("1.2.3.4", "b"));
  });
});

describe("resolveSalt", () => {
  it("usa o configurado; senão sal aleatório estável no processo", () => {
    expect(resolveSalt("abc")).toBe("abc");
    const a = resolveSalt(undefined);
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(resolveSalt(undefined)).toBe(a);
  });
});
