import { BREAKER_COOLDOWN_MS, STORE_TIMEOUT_MS } from "./config";
import type { AskStore, DailyResult, RateResult } from "./types";
import type { AskCachePayload, AskLocale } from "../types";

export type StoreEntry = { name: string; store: AskStore };

export type FailoverOptions = {
  timeoutMs?: number;
  cooldownMs?: number;
  /** Relógio do breaker (ms). Padrão: Date.now. */
  clock?: () => number;
  /** Chamado em cada transição do breaker (padrão: console, sem segredos/IPs). */
  log?: (message: string) => void;
};

class StoreTimeoutError extends Error {
  constructor() {
    super("store operation timed out");
    this.name = "StoreTimeoutError";
  }
}

function withTimeout<T>(run: () => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new StoreTimeoutError()), ms);
  });
  // `new Promise` captura também erros síncronos de `run`.
  const op = new Promise<T>((resolve) => resolve(run()));
  return Promise.race([op, timeout]).finally(() => clearTimeout(timer));
}

type Breaker = {
  /** 0 = fechado (ok). Senão, timestamp (ms) até quando o store fica indisponível. */
  downUntil: number;
  /** Já há uma requisição testando o store (half-open)? */
  probing: boolean;
};

/**
 * Cadeia de stores com failover e circuit breaker (em memória do processo).
 *
 * - Cada operação vai ao primeiro store disponível. Se falhar (erro ou timeout),
 *   o store fica indisponível por `cooldownMs` e a MESMA operação é refeita no
 *   próximo da lista, dentro da mesma requisição.
 * - Passado o cooldown, UMA requisição testa o store de novo (half-open); se der
 *   certo ele volta a ser o preferido, senão fica mais um cooldown.
 * - Se todos estiverem "indisponíveis", tenta todos mesmo assim (última chance).
 * - Os contadores/cache NÃO migram entre stores (cada um tem os seus).
 *
 * Use `forRequest()` para obter a visão da requisição, que garante o refund no
 * mesmo store que consumiu a pergunta.
 */
export class FailoverStore {
  private breakers: Breaker[];
  private timeoutMs: number;
  private cooldownMs: number;
  private clock: () => number;
  private log: (message: string) => void;

  constructor(
    private entries: StoreEntry[],
    options: FailoverOptions = {},
  ) {
    if (!entries.length) throw new Error("FailoverStore needs at least one store");
    this.breakers = entries.map(() => ({ downUntil: 0, probing: false }));
    this.timeoutMs = options.timeoutMs ?? STORE_TIMEOUT_MS;
    this.cooldownMs = options.cooldownMs ?? BREAKER_COOLDOWN_MS;
    this.clock = options.clock ?? Date.now;
    this.log = options.log ?? ((m) => console.warn(m));
  }

  get names(): string[] {
    return this.entries.map((e) => e.name);
  }

  forRequest(): ScopedStore {
    return new ScopedStore(this);
  }

  /** O store pode ser tentado agora? (closed, ou half-open sem outro teste em andamento) */
  private canTry(i: number): boolean {
    const b = this.breakers[i];
    if (b.downUntil === 0) return true;
    if (this.clock() < b.downUntil) return false;
    if (b.probing) return false;
    b.probing = true;
    return true;
  }

  private onSuccess(i: number): void {
    const b = this.breakers[i];
    if (b.downUntil !== 0) {
      this.log(`[perguntAI] store "${this.entries[i].name}" recovered`);
    }
    b.downUntil = 0;
    b.probing = false;
  }

  private onFailure(i: number, err: unknown): void {
    const b = this.breakers[i];
    const wasOpen = b.downUntil !== 0;
    b.downUntil = this.clock() + this.cooldownMs;
    b.probing = false;
    // Um log por transição (closed -> open), nunca por requisição.
    if (!wasOpen && this.entries.length > 1) {
      const reason = err instanceof StoreTimeoutError ? "timeout" : "error";
      this.log(
        `[perguntAI] store "${this.entries[i].name}" unavailable (${reason}); ` +
          `using the next store for ${Math.round(this.cooldownMs / 1000)}s`,
      );
    }
  }

  private async attempt<T>(
    i: number,
    op: (store: AskStore) => Promise<T>,
  ): Promise<T> {
    try {
      const value = await withTimeout(() => op(this.entries[i].store), this.timeoutMs);
      this.onSuccess(i);
      return value;
    } catch (err) {
      this.onFailure(i, err);
      throw err;
    }
  }

  /** Executa `op` no primeiro store que responder. Devolve também qual atendeu. */
  async run<T>(
    op: (store: AskStore) => Promise<T>,
  ): Promise<{ value: T; index: number }> {
    let lastError: unknown;
    let tried = false;
    for (let i = 0; i < this.entries.length; i++) {
      if (!this.canTry(i)) continue;
      tried = true;
      try {
        return { value: await this.attempt(i, op), index: i };
      } catch (err) {
        lastError = err;
      }
    }
    if (!tried) {
      // Todos "indisponíveis": última chance, ignora o breaker e tenta em ordem.
      for (let i = 0; i < this.entries.length; i++) {
        try {
          return { value: await this.attempt(i, op), index: i };
        } catch (err) {
          lastError = err;
        }
      }
    }
    throw lastError ?? new Error("No store available");
  }

  /** Executa `op` num store específico (sem failover): usado no refund. */
  runOn<T>(index: number, op: (store: AskStore) => Promise<T>): Promise<T> {
    return this.attempt(index, op);
  }

  nameOf(index: number): string {
    return this.entries[index].name;
  }
}

/**
 * Visão de UMA requisição sobre o `FailoverStore`.
 *
 * Consistência do refund: o `consumeRate` grava o hit num store específico. Se
 * depois o refund fosse para outro (porque o breaker mudou no meio da requisição),
 * o hit consumido ficaria preso e o refund removeria um hit alheio. Por isso o
 * scoped store lembra QUAL store atendeu o `consumeRate` e manda o `refundRate`
 * direto para ele (sem failover; se falhar, o service ignora: pior caso o visitante
 * perde 1 pergunta da janela). As demais operações (cache, teto diário, peek)
 * fazem failover livremente: não dependem umas das outras.
 */
export class ScopedStore implements AskStore {
  private consumedOn: number | null = null;
  private served = new Set<string>();

  constructor(private router: FailoverStore) {}

  /** Nomes dos stores que atenderam esta requisição (para o header de debug em dev). */
  get servedBy(): string {
    return [...this.served].join(",");
  }

  private async go<T>(op: (store: AskStore) => Promise<T>): Promise<T> {
    const { value, index } = await this.router.run(op);
    this.served.add(this.router.nameOf(index));
    return value;
  }

  async consumeRate(
    ipHash: string,
    max: number,
    windowMs: number,
    now: Date,
  ): Promise<RateResult> {
    const { value, index } = await this.router.run((s) =>
      s.consumeRate(ipHash, max, windowMs, now),
    );
    this.served.add(this.router.nameOf(index));
    // Só vale se de fato registrou um hit.
    if (value.allowed) this.consumedOn = index;
    return value;
  }

  peekRate(ipHash: string, max: number, windowMs: number, now: Date): Promise<RateResult> {
    return this.go((s) => s.peekRate(ipHash, max, windowMs, now));
  }

  async refundRate(ipHash: string): Promise<void> {
    if (this.consumedOn === null) {
      // Nada consumido nesta requisição: não há o que devolver.
      return;
    }
    const index = this.consumedOn;
    this.consumedOn = null;
    await this.router.runOn(index, (s) => s.refundRate(ipHash));
  }

  getCache(key: string, now: Date): Promise<AskCachePayload | null> {
    return this.go((s) => s.getCache(key, now));
  }

  setCache(
    key: string,
    locale: AskLocale,
    payload: AskCachePayload,
    ttlMs: number,
    now: Date,
  ): Promise<void> {
    return this.go((s) => s.setCache(key, locale, payload, ttlMs, now));
  }

  incrDaily(cap: number, now: Date): Promise<DailyResult> {
    return this.go((s) => s.incrDaily(cap, now));
  }

  getDaily(now: Date): Promise<number> {
    return this.go((s) => s.getDaily(now));
  }
}
