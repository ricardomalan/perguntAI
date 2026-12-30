import type { AskCachePayload, AskLocale } from "../types";

export type RateResult = {
  allowed: boolean;
  /** Perguntas restantes na janela (já descontada a atual, se consumida). */
  remaining: number;
  /** Quando a pergunta mais antiga da janela expira (null = nenhuma na janela). */
  resetAt: Date | null;
};

export type DailyResult = {
  allowed: boolean;
  count: number;
};

/**
 * Armazenamento de rate limit, cache e contador diário. Duas implementações:
 * memória (dev sem Supabase) e Supabase (produção, funções SQL atômicas).
 */
export interface AskStore {
  /** Conta e, se couber, registra um hit — atomicamente. */
  consumeRate(
    ipHash: string,
    max: number,
    windowMs: number,
    now: Date,
  ): Promise<RateResult>;
  /** Mesma conta, sem registrar. */
  peekRate(
    ipHash: string,
    max: number,
    windowMs: number,
    now: Date,
  ): Promise<RateResult>;
  /** Desfaz o hit mais recente do visitante (pergunta que não foi respondida). */
  refundRate(ipHash: string): Promise<void>;

  getCache(key: string, now: Date): Promise<AskCachePayload | null>;
  setCache(
    key: string,
    locale: AskLocale,
    payload: AskCachePayload,
    ttlMs: number,
    now: Date,
  ): Promise<void>;

  /** Incrementa o contador do dia UTC somente se estiver abaixo do teto. */
  incrDaily(cap: number, now: Date): Promise<DailyResult>;
  getDaily(now: Date): Promise<number>;
}
