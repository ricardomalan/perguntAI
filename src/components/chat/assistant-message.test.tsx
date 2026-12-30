import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import ptBR from "../../../messages/pt-BR.json";
import { limitsFixture, responseFixture } from "@/lib/client/test-helpers";
import type { AssistantMessage as Msg } from "@/lib/client/use-ask";
import { AssistantMessage } from "./assistant-message";

const base: Msg = {
  id: "a1",
  role: "assistant",
  question: "q",
  locale: "pt-BR",
  status: "done",
  response: responseFixture(),
};

function render(
  message: Msg,
  opts: {
    locale?: "pt-BR" | "en";
    onRetry?: () => void;
    enhancement?: string;
    translated?: { answer: string | null; snippets: string[] };
    holding?: "checking" | "translating" | null;
  } = {},
) {
  const locale = opts.locale ?? "pt-BR";
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : ptBR}>
      <AssistantMessage
        message={message}
        onRetry={opts.onRetry}
        enhancement={opts.enhancement}
        translated={opts.translated}
        holding={opts.holding}
      />
    </NextIntlClientProvider>,
  );
}

describe("AssistantMessage", () => {
  it("mostra visão geral, fontes em chips e links seguros (sem snippets por padrão)", () => {
    const html = render(base);
    expect(html).toContain("Visão geral");
    expect(html).toContain("example.com");
    expect(html).not.toContain("trecho");
    expect(html).toContain("Ver detalhes");
    expect(html).toContain('href="https://www.example.com/a"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain('target="_blank"');
    expect(html).not.toContain("Do cache");
    expect(html).not.toContain("<img");
  });

  it("selo 'do cache' quando cached", () => {
    expect(render({ ...base, response: responseFixture({ cached: true }) })).toContain("Do cache");
  });

  it("sem answer mas com fontes: avisa que não gerou resumo", () => {
    const html = render({ ...base, response: responseFixture({ answer: null }) });
    expect(html).toContain("Não gerei um resumo, veja as fontes.");
  });

  it("sem nada: não encontrei resultados", () => {
    const html = render({ ...base, response: responseFixture({ answer: null, sources: [] }) });
    expect(html).toContain("Não encontrei resultados.");
  });

  it("descarta fontes com URL não http(s)", () => {
    const html = render({
      ...base,
      response: responseFixture({
        sources: [{ title: "Ruim", url: "javascript:alert(1)", snippet: "x" }],
      }),
    });
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("Ruim");
  });

  it("renderiza o slot de extensão da Fase 4", () => {
    expect(render(base, { enhancement: "SLOT-FASE-4" })).toContain("SLOT-FASE-4");
  });

  it("tradução substitui a visão geral; o título e a URL ficam", () => {
    const html = render(base, {
      translated: { answer: "Overview (translated)", snippets: ["snippet traduzido"] },
    });
    expect(html).toContain("Overview (translated)");
    expect(html).not.toContain("trecho");
    expect(html).toContain("Exemplo");
    expect(html).toContain('href="https://www.example.com/a"');
  });

  it("resposta recém-chegada (animate) começa vazia: sem fontes nem selo até terminar", () => {
    const html = render({ ...base, animate: true, response: responseFixture({ cached: true }) });
    expect(html).toContain("Pular");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("Fontes");
    expect(html).not.toContain("Do cache");
    expect(html).not.toContain("SLOT");
    expect(render({ ...base, animate: true }, { enhancement: "SLOT" })).not.toContain("SLOT");
  });

  it("texto traduzido nunca vira HTML", () => {
    const html = render(base, {
      translated: { answer: '<img src=x onerror="alert(1)"> **ok**', snippets: ["<script>x</script>"] },
    });
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script>");
    expect(html).toContain("<strong>ok</strong>");
  });

  it("erro retryable mostra 'Tentar novamente'; rate_limited não", () => {
    const err = (code: "upstream_error" | "rate_limited", retryable: boolean): Msg => ({
      ...base,
      status: "error",
      response: undefined,
      error: { code, retryable, limits: limitsFixture({ remaining: 0 }) },
    });
    expect(render(err("upstream_error", true), { onRetry: () => {} })).toContain("Tentar novamente");
    const limited = render(err("rate_limited", false), { onRetry: () => {} });
    expect(limited).not.toContain("Tentar novamente");
    expect(limited).toContain("limite de 5 perguntas");
  });

  it("estado pendente anuncia a pesquisa", () => {
    const html = render({ ...base, status: "pending", response: undefined }, { locale: "en" });
    expect(html).toContain("Searching the web...");
  });
  it("tradução automática em andamento: esqueleto 'Traduzindo...', sem escrever nem mostrar extras", () => {
    const fresh = { ...base, animate: true };
    const translating = render(fresh, { holding: "translating", enhancement: "SLOT" });
    expect(translating).toContain("Traduzindo...");
    expect(translating).not.toContain("Pular");
    expect(translating).not.toContain("Visão geral");
    expect(translating).not.toContain("SLOT");
    const checking = render(fresh, { holding: "checking" });
    expect(checking).toContain("Pesquisando na web...");
    expect(checking).not.toContain("Pular");
  });

  it("liberada a tradução, a escrita começa (com o texto traduzido)", () => {
    const html = render(
      { ...base, animate: true },
      { holding: null, translated: { answer: "Texto traduzido", snippets: [] } },
    );
    expect(html).toContain("Pular");
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain("Traduzindo...");
  });
});
