// @vitest-environment jsdom
import { fireEvent, render as rtlRender, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import type { AskSource } from "@/lib/ask/types";
import { SourcesList } from "./sources-list";

afterEach(cleanup);

const sources: AskSource[] = [
  { title: "Primeira página", url: "https://www.example.com/a", snippet: "trecho um" },
  { title: "Perigosa", url: "javascript:alert(1)", snippet: "x" },
  { title: "Terceira", url: "http://sub.site.org/b?x=1", snippet: "" },
];

function render(list: AskSource[] = sources) {
  return rtlRender(
    <NextIntlClientProvider locale="en" messages={en}>
      <SourcesList sources={list} />
    </NextIntlClientProvider>,
  );
}

describe("SourcesList", () => {
  it("chips com domínio sem www, numerados pela posição original", () => {
    render();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0].textContent).toBe("1example.com");
    // A fonte 2 (inválida) é descartada, mas a 3ª continua sendo [3].
    expect(links[1].textContent).toBe("3sub.site.org");
  });

  it("links seguros: _blank + rel, só http/https", () => {
    const { container } = render();
    for (const a of container.querySelectorAll("a")) {
      expect(a.getAttribute("target")).toBe("_blank");
      expect(a.getAttribute("rel")).toBe("noopener noreferrer nofollow");
      expect(a.getAttribute("href")).toMatch(/^https?:\/\//);
    }
    expect(container.innerHTML).not.toContain("javascript:");
    expect(container.textContent).not.toContain("Perigosa");
  });

  it("título no title e no aria-label", () => {
    render();
    const link = screen.getAllByRole("link")[0];
    expect(link.getAttribute("title")).toBe("Primeira página");
    expect(link.getAttribute("aria-label")).toContain("Primeira página");
    expect(link.getAttribute("aria-label")).toContain("example.com");
  });

  it("snippets só aparecem em 'Show details' (acessível, com aria-expanded)", () => {
    render();
    expect(screen.queryByText("trecho um")).toBeNull();
    const toggle = screen.getByRole("button", { name: /show details/i });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(screen.getByText("trecho um")).toBeTruthy();
    expect(screen.getByRole("button", { name: /hide details/i }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /hide details/i }));
    expect(screen.queryByText("trecho um")).toBeNull();
  });

  it("sem fontes válidas não renderiza nada", () => {
    const { container } = render([{ title: "x", url: "javascript:1", snippet: "" }]);
    expect(container.innerHTML).toBe("");
  });
});
