/** Matemática pura do auto-scroll da conversa (sem DOM). */

export type ScrollMetrics = { scrollHeight: number; scrollTop: number; clientHeight: number };

/** Distância (px) do fim a partir da qual o usuário é considerado "perto do fim". */
export const NEAR_BOTTOM_PX = 96;

export function isNearBottom(m: ScrollMetrics, threshold = NEAR_BOTTOM_PX): boolean {
  return m.scrollHeight - m.scrollTop - m.clientHeight <= threshold;
}

/**
 * `scrollTop` que deixa o topo de um elemento um pouco abaixo do topo da área
 * rolável (para o início da resposta/pergunta ficar visível). Nunca negativo.
 */
export function topAlignedScroll(args: {
  containerTop: number;
  elementTop: number;
  scrollTop: number;
  offset?: number;
}): number {
  const { containerTop, elementTop, scrollTop, offset = 12 } = args;
  return Math.max(0, Math.round(elementTop - containerTop + scrollTop - offset));
}
