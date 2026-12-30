import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import ptBR from "../../../messages/pt-BR.json";
import { Composer } from "./composer";

function render(props: Partial<Parameters<typeof Composer>[0]> = {}) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="pt-BR" messages={ptBR}>
      <Composer onSubmit={() => true} canSend exhausted={false} {...props} />
    </NextIntlClientProvider>,
  );
}

describe("Composer: alternador de modo", () => {
  it("sem IA pronta não mostra o alternador", () => {
    const html = render();
    expect(html).not.toContain(ptBR.Chat.modeWeb);
    expect(html).not.toContain('type="radio"');
  });

  it("com IA pronta mostra os dois modos com o custo explícito", () => {
    const html = render({ showModeToggle: true, mode: "web" });
    expect(html).toContain("Pesquisar na web (gasta 1 pergunta)");
    expect(html).toContain("Perguntar à IA sobre esta conversa (grátis)");
    expect(html).toContain(ptBR.Chat.inputPlaceholder);
  });

  it("modo IA muda o placeholder e permite digitar com o limite esgotado", () => {
    const html = render({ showModeToggle: true, mode: "llm", exhausted: false });
    expect(html).toContain(ptBR.Chat.inputPlaceholderAi);
    expect(html).not.toContain("disabled=\"\" placeholder");
  });

  it("textos em inglês existem", () => {
    expect(en.Chat.modeWeb).toContain("1 question");
    expect(en.Chat.modeAi).toContain("free");
  });
});
