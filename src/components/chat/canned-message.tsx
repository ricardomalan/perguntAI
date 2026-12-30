"use client";

import { Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { cannedBodyKeys, joinCannedMarkdown } from "@/lib/client/canned";
import { toPlainText } from "@/lib/client/typewriter";
import type { AskLimits } from "@/lib/ask/types";
import type { CannedMessage as CannedMessageState } from "@/lib/client/use-ask";
import { useTypewriter } from "@/lib/client/use-typewriter";
import { Markdown } from "./markdown";

/**
 * Resposta pronta do perguntAI (saudação, "como funciona"...): sem busca, sem fontes,
 * sem extras de tradução e sem gastar pergunta. Os números do limite vêm da API
 * (`limits`); enquanto não carregaram, o texto sai sem números.
 */
export function CannedMessage({
  message,
  limits,
  onTypingDone,
}: {
  message: CannedMessageState;
  limits: AskLimits | null;
  onTypingDone?: () => void;
}) {
  const t = useTranslations("Chat");
  const c = useTranslations("Canned");

  const parts = cannedBodyKeys(message.intent, !!limits).map((key) =>
    key === "limitBullet" && limits
      ? c(key, { max: limits.max, hours: limits.windowHours })
      : c(key),
  );
  const text = joinCannedMarkdown(message.intent, parts);

  const typing = useTypewriter({
    text,
    active: message.animate === true,
    onDone: onTypingDone,
  });
  const revealing = typing.typing;

  return (
    <article className="flex gap-3" aria-label={c("label")}>
      <span
        aria-hidden="true"
        className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border"
      >
        <Sparkles className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{t("assistant")}</span>
          <span className="inline-flex items-center rounded-full bg-surface px-2 py-0.5 text-xs text-muted">
            {c("badge")}
          </span>
        </div>
        <div className="text-base leading-7">
          <section
            aria-busy={revealing || undefined}
            aria-hidden={revealing || undefined}
            className={revealing ? "typewriter-caret cursor-pointer" : undefined}
            onClick={revealing ? typing.skip : undefined}
          >
            <Markdown>{typing.visible}</Markdown>
          </section>
          {typing.animated && (
            <div className="sr-only" aria-live="polite">
              {revealing ? "" : toPlainText(text)}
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
        </div>
      </div>
    </article>
  );
}
