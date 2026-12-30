import { describe, expect, it } from "vitest";
import { MAX_SNIPPET_LENGTH, safeHttpUrl, sanitizeAnswer, sanitizeSources } from "./sources";

describe("sanitizeSources", () => {
  it("descarta URLs que não são http/https", () => {
    const out = sanitizeSources([
      { title: "x", url: "javascript:alert(1)", content: "a" },
      { title: "x", url: "data:text/html,<script>", content: "a" },
      { title: "x", url: "ftp://example.com/a", content: "a" },
      { title: "x", url: "//evil.com", content: "a" },
      { title: "x", url: "https://user:pw@example.com/", content: "a" },
      { title: "ok", url: "https://example.com/a", content: "a" },
    ]);
    expect(out).toEqual([{ title: "ok", url: "https://example.com/a", snippet: "a" }]);
  });

  it("trunca o snippet e colapsa espaços", () => {
    const [s] = sanitizeSources([
      { title: "t", url: "https://example.com", content: `${"palavra ".repeat(100)}` },
    ]);
    expect(s.snippet.length).toBeLessThanOrEqual(MAX_SNIPPET_LENGTH);
    expect(s.snippet.endsWith("…")).toBe(true);
  });

  it("limita a 5 fontes e tolera lixo", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({
      title: `t${i}`,
      url: `https://example.com/${i}`,
      content: "c",
    }));
    expect(sanitizeSources(many)).toHaveLength(5);
    expect(sanitizeSources(undefined)).toEqual([]);
    expect(sanitizeSources([null, 1, "x", {}])).toEqual([]);
  });

  it("usa o host quando não há título", () => {
    const [s] = sanitizeSources([{ url: "https://example.com/a", content: 5 }]);
    expect(s).toEqual({ title: "example.com", url: "https://example.com/a", snippet: "" });
  });
});

describe("safeHttpUrl / sanitizeAnswer", () => {
  it("valida URL", () => {
    expect(safeHttpUrl("http://example.com")).toBe("http://example.com/");
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl(42)).toBeNull();
  });
  it("limpa a resposta", () => {
    expect(sanitizeAnswer("  oi ")).toBe("oi");
    expect(sanitizeAnswer("   ")).toBeNull();
    expect(sanitizeAnswer(undefined)).toBeNull();
    expect(sanitizeAnswer("a".repeat(5000))).toHaveLength(4000);
  });
});
