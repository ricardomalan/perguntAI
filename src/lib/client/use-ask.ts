"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AskLimits, AskLocale, AskResponse } from "@/lib/ask/types";
import {
  askQuestion,
  fetchLimits,
  isRetryable,
  type AskClientErrorCode,
  type ClientOptions,
} from "./ask-client";
import { isExhausted } from "./limits-format";

export type UserMessage = { id: string; role: "user"; content: string };

export type AssistantMessage = {
  id: string;
  role: "assistant";
  question: string;
  locale: AskLocale;
  status: "pending" | "done" | "error";
  response?: AskResponse;
  error?: { code: AskClientErrorCode; limits?: AskLimits; retryable: boolean };
};

export type ChatMessage = UserMessage | AssistantMessage;

export type UseAskOptions = ClientOptions & {
  locale: AskLocale;
};

/** Maior atraso aceito por setTimeout (~24,8 dias); acima disso ele dispara na hora. */
const MAX_TIMER_MS = 24 * 60 * 60 * 1000;

/**
 * Estado da conversa (somente em memória) + chamadas à API.
 *
 * Fase 4: o histórico em `messages` (pergunta + `response.answer`/`sources`) é o
 * contexto que a "IA no navegador" pode usar para perguntas de continuação, que
 * NÃO passam por `ask` (portanto não consomem perguntas).
 */
export function useAsk({ locale, fetchImpl, timeoutMs }: UseAskOptions) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [limits, setLimits] = useState<AskLimits | null>(null);
  const [dailyCapReached, setDailyCapReached] = useState(false);

  const mounted = useRef(true);
  const busy = useRef(false);
  const generation = useRef(0);
  const counter = useRef(0);
  const clientOptions = useRef<ClientOptions>({ fetchImpl, timeoutMs });
  useEffect(() => {
    clientOptions.current = { fetchImpl, timeoutMs };
  });

  const refreshLimits = useCallback(async () => {
    const next = await fetchLimits(clientOptions.current);
    if (next && mounted.current) setLimits(next);
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refreshLimits();
    return () => {
      mounted.current = false;
    };
  }, [refreshLimits]);

  // Quando a janela vence, busca os limites de novo (senão o input ficaria
  // bloqueado até recarregar a página).
  const resetAt = limits && !limits.bypass ? limits.resetAt : null;
  useEffect(() => {
    if (!resetAt) return;
    const delay = new Date(resetAt).getTime() - Date.now() + 1000;
    if (Number.isNaN(delay) || delay > MAX_TIMER_MS) return;
    const timer = setTimeout(() => void refreshLimits(), Math.max(delay, 1000));
    return () => clearTimeout(timer);
  }, [resetAt, refreshLimits]);

  const update = useCallback(
    (id: string, patch: Partial<AssistantMessage>) =>
      setMessages((prev) =>
        prev.map((m) => (m.id === id && m.role === "assistant" ? { ...m, ...patch } : m)),
      ),
    [],
  );

  const run = useCallback(
    async (assistantId: string, question: string) => {
      busy.current = true;
      const gen = generation.current;
      const result = await askQuestion(question, locale, clientOptions.current);
      if (gen === generation.current) busy.current = false;
      if (!mounted.current) return;

      // Os limites sempre são atualizados, mesmo se a conversa foi reiniciada.
      if (result.ok) setLimits(result.data.limits);
      else if (result.limits) setLimits(result.limits);
      else void refreshLimits(); // falhas nossas devolvem o consumo

      if (result.ok) {
        if (result.data.dailyCapReached) setDailyCapReached(true);
      } else if (result.code === "daily_cap_reached") {
        setDailyCapReached(true);
      }
      if (gen !== generation.current) return;

      if (result.ok) {
        update(assistantId, { status: "done", response: result.data, error: undefined });
      } else {
        update(assistantId, {
          status: "error",
          error: {
            code: result.code,
            limits: result.limits,
            retryable: isRetryable(result.code),
          },
        });
      }
    },
    [locale, refreshLimits, update],
  );

  const loading = messages.some((m) => m.role === "assistant" && m.status === "pending");
  const exhausted = isExhausted(limits);
  const canAsk = !loading && !exhausted;

  /** Envia uma pergunta. Devolve false se foi ignorada (ocupado/sem perguntas). */
  const ask = useCallback(
    (question: string): boolean => {
      const text = question.trim();
      if (!text || busy.current || isExhausted(limits)) return false;
      const n = ++counter.current;
      const assistantId = `a${n}`;
      busy.current = true;
      setMessages((prev) => [
        ...prev,
        { id: `u${n}`, role: "user", content: text },
        {
          id: assistantId,
          role: "assistant",
          question: text,
          locale,
          status: "pending",
        },
      ]);
      void run(assistantId, text);
      return true;
    },
    [limits, locale, run],
  );

  /** Repete a pergunta de uma mensagem com erro (mesma bolha, sem duplicar). */
  const retry = useCallback(
    (assistantId: string) => {
      if (busy.current || isExhausted(limits)) return;
      const target = messages.find(
        (m): m is AssistantMessage =>
          m.id === assistantId && m.role === "assistant" && m.status === "error",
      );
      if (!target) return;
      busy.current = true;
      update(assistantId, { status: "pending", error: undefined });
      void run(assistantId, target.question);
    },
    [limits, messages, run, update],
  );

  /** Nova conversa: limpa o histórico e ignora respostas em andamento. */
  const reset = useCallback(() => {
    generation.current += 1;
    busy.current = false;
    setMessages([]);
  }, []);

  return {
    messages,
    limits,
    dailyCapReached,
    loading,
    exhausted,
    canAsk,
    ask,
    retry,
    reset,
    refreshLimits,
  };
}
