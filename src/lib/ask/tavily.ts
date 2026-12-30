import "server-only";
import { tavily } from "@tavily/core";
import { sanitizeAnswer, sanitizeSources } from "./sources";
import type { AskCachePayload, AskLocale } from "./types";

export const TAVILY_TIMEOUT_SECONDS = 15;

/** Idioma preferido (ISO 639-1) enviado ao Tavily conforme o idioma da UI. */
const TAVILY_LANGUAGE: Record<AskLocale, string> = {
  "pt-BR": "pt",
  en: "en",
};

/** Erro genérico: nunca carrega a resposta crua nem a chave do Tavily. */
export class UpstreamError extends Error {
  constructor() {
    super("Search provider request failed");
    this.name = "UpstreamError";
  }
}

export type SearchFn = (
  question: string,
  locale: AskLocale,
  apiKey: string,
) => Promise<AskCachePayload>;

/**
 * Consulta o Tavily Search (plano gratuito: 1 crédito por busca `basic`).
 *
 * Idioma: o SDK (`@tavily/core` 1.1) expõe `language` (ISO 639-1), que apenas
 * IMPULSIONA resultados nesse idioma (não filtra). Não alteramos o texto da
 * pergunta (prefixos pioram a busca); a resposta gerada acompanha o idioma da
 * pergunta, que já vem no idioma da UI.
 */
export const searchTavily: SearchFn = async (question, locale, apiKey) => {
  try {
    const client = tavily({ apiKey, clientName: "perguntai" });
    const res = await client.search(question, {
      searchDepth: "basic",
      includeAnswer: "basic",
      maxResults: 5,
      topic: "general",
      language: TAVILY_LANGUAGE[locale],
      timeout: TAVILY_TIMEOUT_SECONDS,
    });
    return {
      answer: sanitizeAnswer(res.answer),
      sources: sanitizeSources(res.results),
    };
  } catch {
    // Descarta o erro original de propósito (pode conter headers/chave).
    throw new UpstreamError();
  }
};
