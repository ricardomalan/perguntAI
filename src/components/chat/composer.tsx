"use client";

import { ArrowUp } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { QUESTION_MAX_LENGTH, QUESTION_MIN_LENGTH } from "@/lib/ask/types";

type Props = {
  /** Envia a pergunta; devolve false se foi ignorada (o texto é mantido). */
  onSubmit: (question: string) => boolean;
  /** false quando carregando ou sem perguntas restantes (bloqueia o envio). */
  canSend: boolean;
  /** true quando sem perguntas restantes (desabilita o textarea). */
  exhausted: boolean;
  /** Id do elemento que explica os limites (aria-describedby). */
  describedBy?: string;
};

const MAX_HEIGHT_PX = 160;

export function Composer({ onSubmit, canSend, exhausted, describedBy }: Props) {
  const t = useTranslations("Chat");
  const [value, setValue] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const counterId = useId();

  // Auto-resize: mede o conteúdo e limita a altura.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [value]);

  const trimmed = value.trim();
  const sendable = canSend && !exhausted && trimmed.length >= QUESTION_MIN_LENGTH;

  function submit() {
    if (!sendable) return;
    if (onSubmit(trimmed)) setValue("");
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    submit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter envia; Shift+Enter quebra linha; ignora Enter de IME (composição).
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  const nearLimit = value.length >= QUESTION_MAX_LENGTH * 0.9;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-1">
      <div className="flex items-end gap-2 rounded-3xl border border-border bg-surface px-4 py-2 shadow-sm focus-within:ring-2 focus-within:ring-accent">
        <label htmlFor="question" className="sr-only">
          {t("inputLabel")}
        </label>
        <textarea
          ref={ref}
          id="question"
          name="question"
          rows={1}
          value={value}
          maxLength={QUESTION_MAX_LENGTH}
          disabled={exhausted}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={exhausted ? t("inputPlaceholderExhausted") : t("inputPlaceholder")}
          aria-describedby={[describedBy, counterId].filter(Boolean).join(" ")}
          enterKeyHint="send"
          className="max-h-40 min-h-10 flex-1 resize-none bg-transparent py-2 text-base outline-none placeholder:text-muted disabled:cursor-not-allowed disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={!sendable}
          aria-label={t("send")}
          title={t("send")}
          className="mb-1 flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowUp aria-hidden="true" className="size-5" />
        </button>
      </div>
      <p
        id={counterId}
        className={`px-3 text-right text-xs ${nearLimit ? "text-warning" : "text-muted"}`}
      >
        {t("counter", { count: value.length, max: QUESTION_MAX_LENGTH })}
      </p>
    </form>
  );
}
