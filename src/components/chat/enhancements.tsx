"use client";

import { Languages, Sparkles, Square } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { LLM_DOWNLOAD_SIZE_LABEL } from "@/lib/client/llm/constants";
import { useLlm } from "@/lib/client/llm/llm-provider";
import type { useAiSummary } from "@/lib/client/llm/use-ai-summary";
import type { useMessageTranslation } from "@/lib/client/translate/use-message-translation";
import { Markdown } from "./markdown";

/**
 * Extras de uma resposta da web, renderizados no slot `enhancement` de
 * `AssistantMessage` (abaixo das fontes):
 *  - tradução (Chrome Translator no dispositivo, reserva MyMemory);
 *  - "Resposta com IA no navegador" (WebLLM, opt-in com consentimento).
 * O estado vive em `AssistantItem` (hooks `useMessageTranslation` e `useAiSummary`).
 */
export type EnhancementsProps = {
  ai: ReturnType<typeof useAiSummary>;
  translation: ReturnType<typeof useMessageTranslation>;
};

const pill =
  "inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-medium hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

export function AssistantEnhancements({ ai, translation }: EnhancementsProps) {
  return (
    <div className="mt-4 flex flex-col gap-3">
      <TranslateControls translation={translation} />
      <AiSummary ai={ai} translation={translation} />
    </div>
  );
}

function TranslateControls({
  translation,
}: {
  translation: EnhancementsProps["translation"];
}) {
  const t = useTranslations("Translate");
  const { state, target, translate, showOriginal, autoFailed } = translation;
  const language = t(`languages.${target === "pt" ? "pt" : "en"}`);
  const translating = state.phase === "translating";

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex flex-wrap items-center gap-2">
        {state.phase === "translated" && state.auto && (
          <span className="inline-flex items-center gap-1 text-xs text-muted">
            <Languages aria-hidden="true" className="size-3.5" />
            {t("autoTranslated")}
            <span aria-hidden="true">·</span>
          </span>
        )}
        {state.phase === "translated" ? (
          <button type="button" onClick={showOriginal} className={pill}>
            {t("showOriginal")}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void translate()}
            disabled={translating}
            className={pill}
          >
            <Languages aria-hidden="true" className="size-3.5" />
            {translating ? t("translating") : t("to", { language })}
          </button>
        )}
        {state.phase === "translated" && state.engine !== "none" && (
          <span className="text-xs text-muted">
            {state.engine === "chrome" ? t("engineChrome") : t("engineMyMemory")}
          </span>
        )}
      </div>
      {autoFailed && state.phase === "original" && (
        <p role="status" className="text-xs text-muted">
          {t("autoFailed")}
        </p>
      )}
      {state.phase === "error" && (
        <p role="alert" className="text-xs text-danger">
          {state.code === "quota"
            ? t("errorQuota")
            : state.code === "network"
              ? t("errorNetwork")
              : t("errorGeneric")}
        </p>
      )}
    </div>
  );
}

function AiSummary({
  ai,
  translation,
}: {
  ai: EnhancementsProps["ai"];
  translation: EnhancementsProps["translation"];
}) {
  const t = useTranslations("Llm");
  const llm = useLlm();
  const titleId = useId();

  // Sem WebGPU (ou ainda detectando) a UI simplesmente não oferece a IA.
  if (llm.status === "checking" || llm.status === "unsupported") return null;

  const { phase, text } = ai;
  const shown =
    translation.state.phase === "translated" &&
    translation.state.content.ai !== null &&
    translation.state.content.aiSource === text
      ? translation.state.content.ai
      : text;

  if (phase === "idle") {
    return (
      <div>
        <button type="button" onClick={ai.request} disabled={llm.busy} className={pill}>
          <Sparkles aria-hidden="true" className="size-3.5" />
          {t("button")}
        </button>
      </div>
    );
  }

  if (phase === "consent") {
    return (
      <section
        aria-labelledby={titleId}
        className="flex flex-col items-start gap-2 rounded-xl border border-border bg-surface px-3 py-3 text-sm"
      >
        <h3 id={titleId} className="font-semibold">
          {t("consentTitle")}
        </h3>
        <p>{t("consentBody", { size: LLM_DOWNLOAD_SIZE_LABEL })}</p>
        {llm.saveData && <p className="text-warning">{t("consentSaveData")}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={ai.accept}
            className="rounded-full bg-accent px-4 py-1.5 text-xs font-medium text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {t("consentEnable")}
          </button>
          <button type="button" onClick={ai.decline} className={pill}>
            {t("consentDecline")}
          </button>
        </div>
      </section>
    );
  }

  if (phase === "waiting") {
    return (
      <p role="status" className="text-sm text-muted">
        {t("waiting")}
      </p>
    );
  }

  if (phase === "error") {
    return (
      <div className="flex flex-col items-start gap-2 rounded-xl border border-border bg-danger-surface px-3 py-2 text-sm text-danger">
        <p role="alert">{llm.status === "error" ? t("loadError") : t("generationError")}</p>
        <button type="button" onClick={ai.request} className={pill}>
          {t("regenerate")}
        </button>
      </div>
    );
  }

  const generating = phase === "generating";
  return (
    <section
      aria-label={t("answerLabel")}
      className="flex flex-col gap-2 rounded-xl border border-border px-3 py-2"
    >
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
        <Sparkles aria-hidden="true" className="size-3.5" />
        {t("badge")}
      </p>
      {/* aria-live="off": tokens em streaming não devem ser lidos um a um. */}
      <div aria-live="off" aria-busy={generating}>
        {shown ? (
          <Markdown>{shown}</Markdown>
        ) : (
          <p className="animate-pulse text-sm text-muted">{t("writing")}</p>
        )}
      </div>
      {generating ? (
        <div>
          <button type="button" onClick={ai.stop} className={pill}>
            <Square aria-hidden="true" className="size-3 fill-current" />
            {t("stop")}
          </button>
        </div>
      ) : (
        <>
          <p className="text-xs text-muted">{t("localNote")}</p>
          <div className="flex gap-2">
            <button type="button" onClick={ai.request} disabled={llm.busy} className={pill}>
              {t("regenerate")}
            </button>
            <button type="button" onClick={ai.clear} className={pill}>
              {t("close")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
