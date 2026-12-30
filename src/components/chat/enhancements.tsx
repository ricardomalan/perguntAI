"use client";

import type { AssistantMessage } from "@/lib/client/use-ask";

/**
 * PONTO DE EXTENSÃO DA FASE 4.
 *
 * Renderizado por `MessageList` no slot `enhancement` de `AssistantMessage`,
 * abaixo das fontes de cada resposta concluída. A Fase 4 deve implementar aqui:
 *  - a versão da "IA no navegador" (WebLLM, opt-in) usando `message.question`,
 *    `message.response.answer` e `message.response.sources` como contexto;
 *  - os botões de tradução (Chrome Translator + reserva MyMemory).
 * Perguntas de continuação respondidas pelo LLM local NÃO chamam `/api/ask` e,
 * portanto, não consomem perguntas do limite.
 *
 * Hoje não renderiza nada.
 */
export function AssistantEnhancements(props: { message: AssistantMessage }) {
  void props;
  return null;
}
