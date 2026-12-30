import { Database, Sparkles, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { getErrorDescriptor } from "@/lib/client/limits-format";
import { toPlainText } from "@/lib/client/typewriter";
import type { AutoHolding } from "@/lib/client/translate/use-message-translation";
import { useTypewriter } from "@/lib/client/use-typewriter";
import type { AssistantMessage as AssistantMessageState } from "@/lib/client/use-ask";
import { Markdown } from "./markdown";
import { SourcesList } from "./sources-list";

export type AssistantMessageProps = {
  message: AssistantMessageState;
  /** Presente só quando "tentar novamente" faz sentido (erro transitório, última mensagem). */
  onRetry?: () => void;
  /**
   * PONTO DE EXTENSÃO (Fase 4). Renderizado abaixo das fontes, só quando a resposta
   * foi concluída com sucesso. É onde entram a versão da "IA no navegador"
   * (WebLLM) e os botões de tradução. Quem preenche é `AssistantEnhancements`
   * (`./enhancements.tsx`), usado por `MessageList`.
   */
  enhancement?: ReactNode;
  /** Chamado quando o efeito de escrita termina (ou é pulado/dispensado). */
  onTypingDone?: () => void;
  /**
   * Tradução da visão geral e dos snippets (mesma ordem de `response.sources`).
   * Quando presente, substitui o texto original na tela; o original segue em `message`.
   */
  translated?: { answer: string | null; snippets: string[] };
  /**
   * Tradução automática em andamento: mantém o esqueleto de carregamento (com
   * "Traduzindo...") e só começa a escrever depois, já com o texto traduzido.
   */
  holding?: AutoHolding;
};

export function AssistantMessage({
  message,
  onRetry,
  enhancement,
  onTypingDone,
  translated,
  holding = null,
}: AssistantMessageProps) {
  const t = useTranslations("Chat");
  const tr = useTranslations("Translate");
  const a = useTranslations("Answer");
  const e = useTranslations("Errors");
  const locale = useLocale();

  const { error } = message;
  const response =
    message.response && translated
      ? {
          ...message.response,
          answer: translated.answer ?? message.response.answer,
          sources: message.response.sources.map((source, i) => ({
            ...source,
            snippet: translated.snippets[i] || source.snippet,
          })),
        }
      : message.response;
  const hasSources = (response?.sources.length ?? 0) > 0;
  const answer = response?.answer ?? "";

  // Efeito de escrita só para respostas recém-chegadas (`message.animate`).
  const typing = useTypewriter({
    text: answer,
    active: message.animate === true && message.status === "done" && answer !== "" && !holding,
    onDone: onTypingDone,
  });
  const revealing = typing.typing;
  // Fade-in leve dos extras só quando houve animação (e `motion-safe`).
  const extras = typing.animated ? "motion-safe:animate-fade-in" : undefined;

  let body: ReactNode;
  if (message.status === "pending" || holding) {
    const label = holding === "translating" ? tr("translating") : t("searching");
    body = (
      <div role="status" className="flex flex-col gap-2">
        <span className="sr-only">{label}</span>
        <p aria-hidden="true" className="animate-pulse text-sm text-muted">
          {label}
        </p>
        <div aria-hidden="true" className="flex animate-pulse flex-col gap-2">
          <div className="h-3 w-11/12 rounded bg-surface" />
          <div className="h-3 w-4/5 rounded bg-surface" />
          <div className="h-3 w-2/3 rounded bg-surface" />
        </div>
      </div>
    );
  } else if (message.status === "error" && error) {
    const { key, values } = getErrorDescriptor(error.code, error.limits, locale);
    body = (
      <div className="flex flex-col items-start gap-2 rounded-xl border border-border bg-danger-surface px-3 py-2 text-sm text-danger">
        <p className="flex items-start gap-2">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{e(key, values)}</span>
        </p>
        {onRetry && error.retryable && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-full border border-current px-3 py-1 text-xs font-medium hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
          >
            {t("retry")}
          </button>
        )}
      </div>
    );
  } else {
    body = (
      <>
        {answer ? (
          <>
            {/*
              Acessibilidade: durante a escrita o texto parcial fica `aria-hidden` e a
              seção `aria-busy`, para o leitor de tela não ler palavra por palavra.
              Ao terminar, a região `aria-live` (já montada, vazia) recebe o texto
              completo de uma vez e ele é anunciado inteiro.
            */}
            <section
              aria-label={a("overview")}
              aria-busy={revealing || undefined}
              aria-hidden={revealing || undefined}
              className={revealing ? "typewriter-caret cursor-pointer" : undefined}
              onClick={revealing ? typing.skip : undefined}
            >
              <Markdown>{typing.visible}</Markdown>
            </section>
            {typing.animated && (
              <div className="sr-only" aria-live="polite">
                {revealing ? "" : toPlainText(answer)}
              </div>
            )}
            {revealing && (
              <button
                type="button"
                onClick={typing.skip}
                aria-label={t("skipTypingLabel")}
                className="mt-2 rounded px-1 text-xs text-muted underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {t("skipTyping")}
              </button>
            )}
          </>
        ) : (
          <p className="text-muted">{hasSources ? a("noSummary") : a("noResults")}</p>
        )}
        {!revealing && (
          <div className={extras}>
            {response && <SourcesList sources={response.sources} />}
            {enhancement}
          </div>
        )}
      </>
    );
  }

  return (
    <article className="flex gap-3" aria-label={t("assistant")}>
      <span
        aria-hidden="true"
        className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border"
      >
        <Sparkles className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-sm font-semibold">{t("assistant")}</span>
          {response?.cached && message.status === "done" && !revealing && (
            <span
              title={a("cachedHint")}
              className={`inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs text-muted ${extras ?? ""}`}
            >
              <Database aria-hidden="true" className="size-3" />
              {a("cached")}
            </span>
          )}
        </div>
        <div className="text-base leading-7">{body}</div>
      </div>
    </article>
  );
}
