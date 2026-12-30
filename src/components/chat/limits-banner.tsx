"use client";

import { Clock, Info, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { AskLimits } from "@/lib/ask/types";
import { getLimitsStatus } from "@/lib/client/limits-format";

type Props = {
  limits: AskLimits | null;
  dailyCapReached: boolean;
  canReset: boolean;
  onNewConversation: () => void;
};

/** Indicador sempre visível perto do input: perguntas restantes e horário de renovação. */
export function LimitsBanner({
  limits,
  dailyCapReached,
  canReset,
  onNewConversation,
}: Props) {
  const t = useTranslations("Limits");
  const c = useTranslations("Chat");
  const locale = useLocale();
  const status = limits ? getLimitsStatus(limits, locale) : null;
  const exhausted = status?.key === "exhausted" || status?.key === "exhaustedNoReset";

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <p
          role="status"
          className={`flex min-h-6 items-center gap-1.5 text-xs ${
            exhausted ? "font-medium text-warning" : "text-muted"
          }`}
        >
          {status && (
            <>
              <Clock aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{t(status.key, status.values)}</span>
            </>
          )}
        </p>
        {canReset && (
          <button
            type="button"
            onClick={onNewConversation}
            className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs text-muted hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Plus aria-hidden="true" className="size-3.5" />
            {c("newConversation")}
          </button>
        )}
      </div>
      {dailyCapReached && (
        <p
          role="status"
          className="flex items-start gap-1.5 rounded-lg bg-warning-surface px-2.5 py-1.5 text-xs text-warning"
        >
          <Info aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          {t("dailyCap")}
        </p>
      )}
    </div>
  );
}
