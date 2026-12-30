"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AskLimits, AskLocale, AskResponse, AskSource } from "@/lib/ask/types";
import {
  askQuestion,
  fetchLimits,
  isRetryable,
  type AskClientErrorCode,
  type ClientOptions,
} from "./ask-client";
import { detectCannedIntent, type CannedIntent } from "./canned";
import { isExhausted } from "./limits-format";
import {
  buildFollowUpMessages,
  type ContextBlock,
  type HistoryTurn,
  type LlmChatMessage,
} from "./llm/prompt";

export type UserMessage = { id: string; role: "user"; content: string };

export type AssistantMessage = {
  id: string;
  role: "assistant";
  question: string;
  locale: AskLocale;
  status: "pending" | "done" | "error";
  response?: AskResponse;
  /**
   * `true` só enquanto a resposta recém-chegada ainda deve ser "digitada" na tela
   * (efeito de escrita). A UI avisa o fim com `finishAnimation`; depois disso,
   * re-renders, tradução e "ver original" mostram o texto completo direto.
   */
  animate?: boolean;
  error?: { code: AskClientErrorCode; limits?: AskLimits; retryable: boolean };
};

/**
 * Resposta da "IA no navegador" a uma pergunta de continuação. Não passa por
 * `/api/ask`: não consome perguntas. `sources` são as fontes numeradas que o
 * modelo recebeu como contexto (as citações [n] do texto apontam para elas).
 */
export type LlmMessage = {
  id: string;
  role: "llm";
  question: string;
  locale: AskLocale;
  status: "pending" | "streaming" | "done" | "error";
  text: string;
  sources: AskSource[];
};

/**
 * Resposta pronta sobre o próprio perguntAI (saudação, "como funciona"...). Não passa
 * por `/api/ask` nem mexe nos limites; o texto vem do i18n na hora de renderizar.
 */
export type CannedMessage = {
  id: string;
  role: "canned";
  intent: CannedIntent;
  locale: AskLocale;
  status: "done";
  /** Igual a `AssistantMessage.animate`: efeito de escrita só na mensagem recém-criada. */
  animate?: boolean;
};

export type ChatMessage = UserMessage | AssistantMessage | LlmMessage | CannedMessage;

/** O que o hook precisa do LLM local (o `LlmProvider` implementa; nos testes, um mock). */
export type LlmGenerator = {
  ready: boolean;
  /** Já há uma geração em andamento (o engine atende uma por vez). */
  busy?: boolean;
  generate: (
    messages: LlmChatMessage[],
    options: { onToken: (fullText: string) => void; signal?: AbortSignal },
  ) => Promise<string>;
};

export type UseAskOptions = ClientOptions & {
  locale: AskLocale;
  llm?: LlmGenerator;
};

const hasWebContent = (m: ChatMessage): m is AssistantMessage & { response: AskResponse } =>
  m.role === "assistant" &&
  m.status === "done" &&
  !!m.response &&
  (!!m.response.answer || m.response.sources.length > 0);

function toHistory(messages: ChatMessage[]): HistoryTurn[] {
  return messages.flatMap((m): HistoryTurn[] => {
    if (m.role === "user") return [{ role: "user", content: m.content }];
    if (m.role === "assistant") {
      const answer = m.status === "done" ? m.response?.answer : null;
      return answer ? [{ role: "assistant", content: answer }] : [];
    }
    if (m.role === "canned") return [];
    return m.status === "done" && m.text ? [{ role: "assistant", content: m.text }] : [];
  });
}

/** Maior atraso aceito por setTimeout (~24,8 dias); acima disso ele dispara na hora. */
const MAX_TIMER_MS = 24 * 60 * 60 * 1000;

/**
 * Estado da conversa (somente em memória) + chamadas à API.
 *
 * Perguntas de continuação (`askLlm`) vão só para o LLM local, com o contexto das
 * últimas respostas da web e um histórico curto. NÃO chamam `/api/ask`, não mexem
 * nos limites e não bloqueiam `ask` (mas só uma geração local roda por vez).
 */
export function useAsk({ locale, fetchImpl, timeoutMs, llm }: UseAskOptions) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [limits, setLimits] = useState<AskLimits | null>(null);
  const [dailyCapReached, setDailyCapReached] = useState(false);

  const mounted = useRef(true);
  const busy = useRef(false);
  const generation = useRef(0);
  const counter = useRef(0);
  const clientOptions = useRef<ClientOptions>({ fetchImpl, timeoutMs });
  const llmRef = useRef<LlmGenerator | undefined>(llm);
  const llmAbort = useRef<AbortController | null>(null);
  const llmBusy = useRef(false);
  useEffect(() => {
    clientOptions.current = { fetchImpl, timeoutMs };
    llmRef.current = llm;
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
      llmAbort.current?.abort();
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
        update(assistantId, {
          status: "done",
          response: result.data,
          error: undefined,
          animate: !!result.data.answer,
        });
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
      if (!text || busy.current) return false;

      // Respostas prontas ("oi", "como funciona"...): sem rede, sem gastar pergunta.
      const intent = detectCannedIntent(text);
      if (intent) {
        const n = ++counter.current;
        setMessages((prev) => [
          ...prev,
          { id: `u${n}`, role: "user", content: text },
          { id: `c${n}`, role: "canned", intent, locale, status: "done", animate: true },
        ]);
        return true;
      }

      if (isExhausted(limits)) return false;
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

  const llmGenerating = messages.some(
    (m) => m.role === "llm" && (m.status === "pending" || m.status === "streaming"),
  );
  /** IA pronta e já existe uma resposta da web para servir de contexto. */
  const llmAvailable = !!llm?.ready && messages.some(hasWebContent);
  const canAskLlm = llmAvailable && !llm?.busy && !llmGenerating;

  /** Atualiza uma mensagem do LLM por id. */
  const updateLlm = useCallback(
    (id: string, patch: Partial<LlmMessage>) =>
      setMessages((prev) =>
        prev.map((m) => (m.id === id && m.role === "llm" ? { ...m, ...patch } : m)),
      ),
    [],
  );

  /**
   * Pergunta de continuação para a IA do navegador (grátis: não chama `/api/ask`).
   * Devolve false se foi ignorada (IA não pronta, sem resposta da web, ocupada).
   */
  const askLlm = useCallback(
    (question: string): boolean => {
      const text = question.trim();
      const generator = llmRef.current;
      if (!text || !generator?.ready || generator.busy || llmBusy.current) return false;
      const webBlocks: ContextBlock[] = messages.filter(hasWebContent).map((m) => ({
        question: m.question,
        answer: m.response.answer,
        sources: m.response.sources,
      }));
      if (webBlocks.length === 0) return false;

      const { messages: prompt, sources } = buildFollowUpMessages({
        locale,
        question: text,
        webBlocks,
        history: toHistory(messages),
      });
      const n = ++counter.current;
      const id = `l${n}`;
      const gen = generation.current;
      const controller = new AbortController();
      llmAbort.current = controller;
      llmBusy.current = true;
      setMessages((prev) => [
        ...prev,
        { id: `u${n}`, role: "user", content: text },
        { id, role: "llm", question: text, locale, status: "pending", text: "", sources },
      ]);

      void (async () => {
        try {
          const full = await generator.generate(prompt, {
            signal: controller.signal,
            onToken: (partial) => {
              if (gen === generation.current && mounted.current) {
                updateLlm(id, { status: "streaming", text: partial });
              }
            },
          });
          if (gen === generation.current && mounted.current) {
            updateLlm(id, { status: "done", text: full });
          }
        } catch {
          if (gen === generation.current && mounted.current) updateLlm(id, { status: "error" });
        } finally {
          if (llmAbort.current === controller) llmAbort.current = null;
          if (gen === generation.current) llmBusy.current = false;
        }
      })();
      return true;
    },
    [locale, messages, updateLlm],
  );

  /** Interrompe a geração local em andamento (o texto parcial é mantido). */
  const stopLlm = useCallback(() => llmAbort.current?.abort(), []);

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
      update(assistantId, { status: "pending", error: undefined, animate: false });
      void run(assistantId, target.question);
    },
    [limits, messages, run, update],
  );

  /** A UI terminou (ou pulou) o efeito de escrita desta resposta. */
  const finishAnimation = useCallback((assistantId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === assistantId && (m.role === "assistant" || m.role === "canned") && m.animate
          ? { ...m, animate: false }
          : m,
      ),
    );
  }, []);

  /** Nova conversa: limpa o histórico e ignora respostas em andamento. */
  const reset = useCallback(() => {
    generation.current += 1;
    busy.current = false;
    llmAbort.current?.abort();
    llmAbort.current = null;
    llmBusy.current = false;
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
    askLlm,
    stopLlm,
    llmAvailable,
    canAskLlm,
    llmGenerating,
    retry,
    finishAnimation,
    reset,
    refreshLimits,
  };
}
