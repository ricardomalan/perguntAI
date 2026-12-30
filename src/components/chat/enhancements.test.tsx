import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import ptBR from "../../../messages/pt-BR.json";
import type { useMessageTranslation } from "@/lib/client/translate/use-message-translation";
import { AssistantEnhancements } from "./enhancements";

type Translation = ReturnType<typeof useMessageTranslation>;

const base: Translation = {
  state: { phase: "original" },
  target: "pt",
  foreign: true,
  translate: async () => {},
  showOriginal: () => {},
  autoHolding: null,
  autoFailed: false,
};

function render(translation: Partial<Translation>, locale: "pt-BR" | "en" = "pt-BR") {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : ptBR}>
      <AssistantEnhancements ai={{} as never} translation={{ ...base, ...translation }} />
    </NextIntlClientProvider>,
  );
}

const content = { answer: "x", snippets: [], ai: null, aiSource: null };

describe("AssistantEnhancements: tradução automática", () => {
  it("rótulo 'Traduzido automaticamente · Ver original' com o motor", () => {
    const html = render({
      state: { phase: "translated", target: "pt", engine: "chrome", content, auto: true },
    });
    expect(html).toContain("Traduzido automaticamente");
    expect(html).toContain("Ver original");
    expect(html).toContain("Traduzido no dispositivo (Chrome)");
  });

  it("em inglês", () => {
    const html = render(
      { state: { phase: "translated", target: "en", engine: "mymemory", content, auto: true } },
      "en",
    );
    expect(html).toContain("Automatically translated");
    expect(html).toContain("Show original");
  });

  it("tradução manual não mostra o rótulo automático", () => {
    const html = render({
      state: { phase: "translated", target: "en", engine: "chrome", content },
    });
    expect(html).not.toContain("Traduzido automaticamente");
    expect(html).toContain("Ver original");
  });

  it("falha automática: aviso discreto e o botão manual segue disponível", () => {
    const html = render({ autoFailed: true });
    expect(html).toContain("Não foi possível traduzir automaticamente");
    expect(html).toContain("Traduzir para Português");
    expect(html).not.toContain('role="alert"');
  });
});
