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
 * Armazenamento de rate limit, cache e contador diário. Implementações: memória
 * (dev / último recurso), Supabase (funções SQL atômicas) e Upstash Redis (scripts
 * Lua atômicos). Em produção elas ficam atrás de um `FailoverStore` (router.ts).
 */
export interface AskStore {
  /** Só diagnóstico (header de debug em dev): store(s) que atenderam a requisição. */
  readonly servedBy?: string;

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
