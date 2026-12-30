"use client";

import { useTranslations } from "next-intl";
import type { AskLimits } from "@/lib/ask/types";

type Props = {
  limits: AskLimits | null;
  disabled: boolean;
  onPick: (question: string) => void;
};

export function EmptyState({ limits, disabled, onPick }: Props) {
  const home = useTranslations("Home");
  const chat = useTranslations("Chat");
  const l = useTranslations("Limits");
  const suggestions = [
    chat("suggestion1"),
    chat("suggestion2"),
    chat("suggestion3"),
    chat("suggestion4"),
  ];

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-center">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        {home("title")}
      </h1>
      <p className="text-muted">{home("subtitle")}</p>
      {limits && !limits.bypass && (
        <p className="mt-2 max-w-md text-sm text-muted">
          {l("explain", { max: limits.max, hours: limits.windowHours })}
        </p>
      )}
      <div className="mt-6 w-full max-w-xl">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
          {chat("suggestionsTitle")}
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {suggestions.map((text) => (
            <li key={text}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onPick(text)}
                className="h-full w-full rounded-2xl border border-border px-4 py-3 text-left text-sm hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                {text}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
