"use client";

import { Cpu, Square, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import type { LlmMessage as LlmMessageState } from "@/lib/client/use-ask";
import { Markdown } from "./markdown";
import { SourcesList } from "./sources-list";

/** Resposta da IA do navegador a uma pergunta de continuação (grátis, sem busca). */
export function LlmMessage({
  message,
  onStop,
}: {
  message: LlmMessageState;
  onStop: () => void;
}) {
  const t = useTranslations("Chat");
  const l = useTranslations("Llm");
  const generating = message.status === "pending" || message.status === "streaming";

  return (
    <article className="flex gap-3" aria-label={l("answerLabel")}>
      <span
        aria-hidden="true"
        className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border"
      >
        <Cpu className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-sm font-semibold">{t("assistant")}</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-xs text-muted">
            {l("badge")}
          </span>
        </div>
        <div className="text-base leading-7">
          {message.status === "error" ? (
            <p className="flex items-start gap-2 rounded-xl border border-border bg-danger-surface px-3 py-2 text-sm text-danger">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span role="alert">{l("generationError")}</span>
            </p>
          ) : (
            <>
              {/* aria-live="off": tokens em streaming não devem ser lidos um a um. */}
              <div aria-live="off" aria-busy={generating}>
                {message.text ? (
                  <Markdown>{message.text}</Markdown>
                ) : (
                  <p className="animate-pulse text-sm text-muted">{l("writing")}</p>
                )}
              </div>
              {generating ? (
                <button
                  type="button"
                  onClick={onStop}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-medium hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Square aria-hidden="true" className="size-3 fill-current" />
                  {l("stop")}
                </button>
              ) : (
                <>
                  <SourcesList sources={message.sources} />
                  <p className="mt-2 text-xs text-muted">{l("localNote")}</p>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  );
}
