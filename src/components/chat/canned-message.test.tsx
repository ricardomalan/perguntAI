import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import ptBR from "../../../messages/pt-BR.json";
import type { CannedIntent } from "@/lib/client/canned";
import { limitsFixture } from "@/lib/client/test-helpers";
import type { CannedMessage as Msg } from "@/lib/client/use-ask";
import { CannedMessage } from "./canned-message";

function render(
  intent: CannedIntent,
  opts: { locale?: "pt-BR" | "en"; limits?: ReturnType<typeof limitsFixture> | null } = {},
) {
  const locale = opts.locale ?? "pt-BR";
  const message: Msg = { id: "c1", role: "canned", intent, locale, status: "done" };
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : ptBR}>
      <CannedMessage
        message={message}
        limits={opts.limits === undefined ? limitsFixture() : opts.limits}
      />
    </NextIntlClientProvider>,
  );
}

describe("CannedMessage", () => {
  it("mostra o selo 'não gasta perguntas' e não tem fontes nem extras", () => {
    const html = render("greeting");
    expect(html).toContain("Resposta do perguntAI (não gasta perguntas)");
    expect(html).not.toContain("Fontes");
    expect(html).not.toContain("Traduzir");
    expect(html).not.toContain("<a ");
    expect(render("greeting", { locale: "en" })).toContain("perguntAI reply (free)");
  });

  it("capabilities cita os limites vindos da API (pt-BR)", () => {
    const html = render("capabilities", { limits: limitsFixture({ max: 7, windowHours: 2 }) });
    expect(html).toContain("7 perguntas a cada 2 horas");
    expect(html).toContain("<li>");
    expect(html).toContain("IA no navegador");
    expect(html).toContain("Qual a capital da Austrália?");
    expect(html).toContain("O que é fotossíntese?");
  });

  it("capabilities em inglês, com 1 hora no singular", () => {
    const html = render("capabilities", {
      locale: "en",
      limits: limitsFixture({ max: 5, windowHours: 1 }),
    });
    expect(html).toContain("5 questions every 1 hour.");
    expect(html).toContain("What is the capital of Australia?");
  });

  it("sem limites carregados: texto sem números", () => {
    const html = render("capabilities", { limits: null });
    expect(html).toContain("número limitado de perguntas");
    expect(html).not.toMatch(/\d+ perguntas a cada/);
    expect(html).not.toContain("{max}");
  });

  it("about e thanks têm texto curto no idioma da interface", () => {
    expect(render("about")).toContain("perguntAI");
    expect(render("thanks")).toContain("De nada");
    expect(render("thanks", { locale: "en" })).toContain("You&#x27;re welcome");
  });

  it("creator mostra o nome e os 3 links seguros", () => {
    for (const locale of ["pt-BR", "en"] as const) {
      const html = render("creator", { locale });
      expect(html).toContain("<strong>Ricardo Malan</strong>");
      for (const href of [
        "https://github.com/ricardomalan",
        "https://www.linkedin.com/in/ricardomalanjc/",
        "https://www.youtube.com/@ricardomalan",
      ]) {
        expect(html).toMatch(
          new RegExp(
            `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow"`,
          ),
        );
      }
    }
  });
});
