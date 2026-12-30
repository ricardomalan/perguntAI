/** Tempo máximo de cada operação de store (rede). Passou disso = falha. */
export const STORE_TIMEOUT_MS = 2000;

/** Quanto tempo um store que falhou fica "indisponível" (circuit breaker). */
export const BREAKER_COOLDOWN_MS = 60_000;
