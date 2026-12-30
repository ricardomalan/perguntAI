/**
 * Contrato público de `POST /api/ask` e `GET /api/ask/limits`.
 * Este módulo só tem tipos/constantes (sem `server-only`): a UI (Fase 3) importa daqui.
 */

export const ASK_LOCALES = ["pt-BR", "en"] as const;
export type AskLocale = (typeof ASK_LOCALES)[number];

export const QUESTION_MIN_LENGTH = 3;
export const QUESTION_MAX_LENGTH = 500;

export type AskRequest = {
  question: string;
  locale: AskLocale;
};

export type AskSource = {
  title: string;
  url: string;
  snippet: string;
};

export type AskLimits = {
  /** Máximo de perguntas por janela. */
  max: number;
  /** Perguntas restantes na janela atual. */
  remaining: number;
  /** ISO 8601: quando a pergunta mais antiga da janela expira (null = sem uso). */
  resetAt: string | null;
  windowHours: number;
  /** true = sem limite por IP (dev / dono). */
  bypass: boolean;
};

export type AskResponse = {
  /** Visão geral do Tavily (`include_answer`). */
  answer: string | null;
  /** Até 5 fontes (somente http/https). */
  sources: AskSource[];
  cached: boolean;
  limits: AskLimits;
  /**
   * true = o teto global diário de buscas foi atingido (a resposta veio só do
   * cache). Em 503 `daily_cap_reached` o corpo de erro tem este mesmo significado.
   */
  dailyCapReached: boolean;
};

export type AskErrorCode =
  | "invalid_input" // 400
  | "rate_limited" // 429 (+ Retry-After, limits)
  | "daily_cap_reached" // 503 (sem cache)
  | "search_unavailable" // 503 (sem TAVILY_API_KEY)
  | "upstream_error" // 502
  | "internal_error"; // 500 (falha inesperada, ex.: banco indisponível)

export type AskErrorBody = {
  error: { code: AskErrorCode; message?: string };
  limits?: AskLimits;
};

export type AskLimitsResponse = { limits: AskLimits };

/** Payload guardado no cache (somente o conteúdo, sem dados do usuário). */
export type AskCachePayload = {
  answer: string | null;
  sources: AskSource[];
};
