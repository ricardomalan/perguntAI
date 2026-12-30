"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AssistantMessage } from "../use-ask";
import { useLlm } from "./llm-provider";
import { buildSummaryMessages } from "./prompt";

/**
 * "Resposta com IA no navegador" de UMA resposta da web (usa a visão geral e as
 * fontes como contexto). Fases:
 *  idle       nada pedido
 *  consent    pedindo consentimento para baixar o modelo
 *  waiting    consentido; esperando o modelo carregar (progresso na barra do chat)
 *  generating streaming
 *  done       texto completo (ou parcial, se o visitante parou)
 *  error      falha ao carregar ou gerar
 */
export type AiSummaryPhase = "idle" | "consent" | "waiting" | "generating" | "done" | "error";

export function useAiSummary(message: AssistantMessage) {
  const llm = useLlm();
  const [phase, setPhase] = useState<AiSummaryPhase>("idle");
  const [text, setText] = useState("");
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const start = useCallback(async () => {
    const response = message.response;
    if (!response) return;
    const { messages } = buildSummaryMessages({
      locale: message.locale,
      question: message.question,
      answer: response.answer,
      sources: response.sources,
    });
    const controller = new AbortController();
    abort.current = controller;
    setText("");
    setPhase("generating");
    try {
      const full = await llm.generate(messages, {
        signal: controller.signal,
        onToken: (partial) => setText(partial),
      });
      setText(full);
      setPhase("done");
    } catch {
      setPhase("error");
    } finally {
      if (abort.current === controller) abort.current = null;
    }
  }, [llm, message]);

  // Espera o modelo ficar pronto (um só carregamento, compartilhado) e gera.
  const whenReady = useCallback(async () => {
    setPhase("waiting");
    const result = await llm.enable();
    if (result === "ready") await start();
    else setPhase(result === "error" ? "error" : "idle");
  }, [llm, start]);

  const request = useCallback(() => {
    if (llm.status === "ready") void start();
    else if (llm.status === "loading") void whenReady();
    else if (llm.status === "idle" || llm.status === "error") setPhase("consent");
  }, [llm.status, start, whenReady]);

  /** Consentimento explícito: só agora o modelo é baixado. */
  const accept = useCallback(() => void whenReady(), [whenReady]);

  const decline = useCallback(() => setPhase("idle"), []);
  const stop = useCallback(() => abort.current?.abort(), []);
  const clear = useCallback(() => {
    setText("");
    setPhase("idle");
  }, []);

  return { phase, text, request, accept, decline, stop, clear };
}
