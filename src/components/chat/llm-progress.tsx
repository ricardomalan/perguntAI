"use client";

import { useTranslations } from "next-intl";
import { useLlm } from "@/lib/client/llm/llm-provider";

/** Barra de progresso do download/inicialização da IA (visível perto do composer). */
export function LlmProgress() {
  const t = useTranslations("Llm");
  const { status, progress, cancel } = useLlm();
  if (status !== "loading") return null;

  const percent = Math.round(Math.min(Math.max(progress?.progress ?? 0, 0), 1) * 100);

  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface px-3 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium">
          {t("loadingTitle")} <span className="text-muted">{percent}%</span>
        </p>
        <button
          type="button"
          onClick={cancel}
          className="rounded-full border border-border px-3 py-0.5 font-medium hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {t("cancel")}
        </button>
      </div>
      <div
        role="progressbar"
        aria-label={t("progressLabel")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 overflow-hidden rounded-full bg-border"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width]"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="line-clamp-2 break-words text-muted">
        {progress?.text || t("loadingHint")}
      </p>
    </div>
  );
}
