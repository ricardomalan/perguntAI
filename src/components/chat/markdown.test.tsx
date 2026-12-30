import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getDomain, sanitizeHref, truncateSnippet } from "@/lib/client/sanitize";
import { Markdown, markdownUrlTransform } from "./markdown";

const render = (md: string) => renderToStaticMarkup(<Markdown>{md}</Markdown>);

describe("sanitizeHref", () => {
  it("aceita somente http/https", () => {
    expect(sanitizeHref("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(sanitizeHref("http://example.com")).toBe("http://example.com/");
    for (const bad of [
      "javascript:alert(1)",
      " JavaScript:alert(1)",
      "java\nscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:x",
      "//example.com",
      "/relativo",
      "mailto:a@b.c",
      "",
      null,
      undefined,
    ]) {
      expect(sanitizeHref(bad), String(bad)).toBeNull();
    }
    expect(markdownUrlTransform("javascript:alert(1)")).toBeNull();
  });
});

describe("getDomain / truncateSnippet", () => {
  it("mostra só o domínio, sem www", () => {
    expect(getDomain("https://www.example.com/a/b")).toBe("example.com");
    expect(getDomain("javascript:alert(1)")).toBe("");
  });

  it("trunca snippets longos", () => {
    const out = truncateSnippet("palavra ".repeat(100), 50);
    expect(out.length).toBeLessThanOrEqual(51);
    expect(out.endsWith("…")).toBe(true);
    expect(truncateSnippet("curto")).toBe("curto");
  });
});

describe("Markdown", () => {
  it("renderiza links http(s) com target e rel seguros", () => {
    const html = render("veja [site](https://example.com/x)");
    expect(html).toContain('href="https://example.com/x"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it("javascript: não vira link", () => {
    const html = render("[clique](javascript:alert(1)) e [x](JAVASCRIPT:alert(2))");
    expect(html).not.toContain("<a");
    expect(html).not.toContain("href");
    expect(html).toContain("clique");
  });

  it("links relativos e data: também não viram link", () => {
    const html = render("[a](/interno) [b](data:text/html;base64,AAAA)");
    expect(html).not.toContain("<a");
  });

  it("HTML bruto é descartado", () => {
    const html = render(
      'oi <script>alert(1)</script><img src=x onerror="alert(1)"><b onclick="x()">n</b>',
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("onclick");
  });

  it("imagens markdown não são renderizadas (sem requisições externas)", () => {
    expect(render("![x](https://evil.example/p.png)")).not.toContain("<img");
  });

  it("autolinks respeitam as mesmas regras", () => {
    const html = render("<https://example.com> e <javascript:alert(1)>");
    expect(html).toContain('href="https://example.com/"');
    expect(html).not.toContain('href="javascript');
    expect(html.match(/<a /g)).toHaveLength(1);
  });

  it("formata listas e ênfase", () => {
    const html = render("**a**\n\n- x\n- y");
    expect(html).toContain("<strong>a</strong>");
    expect(html).toContain("<li>x</li>");
  });
});
