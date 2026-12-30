import "server-only";
import { Redis } from "@upstash/redis";
import { z } from "zod";
import type { AskCachePayload, AskLocale } from "../types";
import { STORE_TIMEOUT_MS } from "./config";
import { utcDay } from "./memory";
import type { AskStore, DailyResult, RateResult } from "./types";

/** Prefixo de todas as chaves (permite compartilhar o Redis com outros projetos). */
export const KEY_PREFIX = "perguntai:";

const DAILY_TTL_SECONDS = 48 * 60 * 60;

/**
 * Rate limit com janela deslizante, atômico (um único EVAL).
 * KEYS[1] = chave do visitante (sorted set: membro único, score = timestamp ms)
 * ARGV    = now(ms), windowMs, max, membro, consume("1" registra | "0" só conta)
 * Retorno = { allowed (0|1), remaining, resetAt (ms; -1 = nenhum hit na janela) }
 * Mesma semântica de ask_consume_rate/ask_peek_rate: hit na janela se score > now - window.
 */
export const RATE_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local max = tonumber(ARGV[3])
local member = ARGV[4]
local consume = ARGV[5] == '1'

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
local allowed = count < max
if allowed and consume then
  redis.call('ZADD', key, now, member)
  redis.call('PEXPIRE', key, window)
  count = count + 1
end
local remaining = max - count
if remaining < 0 then remaining = 0 end
local resetAt = -1
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
if #oldest > 0 then resetAt = tonumber(oldest[2]) + window end
local ok = 0
if allowed then ok = 1 end
return { ok, remaining, resetAt }
`;

/**
 * Contador diário com teto, atômico: só incrementa se estiver abaixo do teto.
 * KEYS[1] = chave do dia; ARGV = cap, ttl (s). Retorno = { allowed (0|1), count }.
 */
export const DAILY_SCRIPT = `
local cap = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current >= cap then
  return { 0, current }
end
current = redis.call('INCR', KEYS[1])
redis.call('EXPIRE', KEYS[1], ttl)
return { 1, current }
`;

const cachePayloadSchema = z.object({
  answer: z.string().nullable(),
  sources: z.array(z.object({ title: z.string(), url: z.string(), snippet: z.string() })),
});

/** Subconjunto do cliente `@upstash/redis` que usamos (facilita os mocks). */
export interface RedisLike {
  eval(script: string, keys: string[], args: (string | number)[]): Promise<unknown>;
  zpopmax(key: string, count: number): Promise<unknown>;
  set(key: string, value: string, opts: { ex: number }): Promise<unknown>;
  get(key: string): Promise<unknown>;
}

function toNumbers(raw: unknown, op: string, size: number): number[] {
  if (!Array.isArray(raw) || raw.length < size) {
    throw new Error(`Upstash ${op} returned an unexpected response`);
  }
  return raw.slice(0, size).map((n) => Number(n));
}

/**
 * Store em Redis (Upstash, via REST: funciona em serverless). Mesma semântica da
 * SupabaseStore/MemoryStore. As partes que precisam ser atômicas rodam em scripts Lua.
 * O token é segredo: este módulo é `server-only`.
 */
export class UpstashStore implements AskStore {
  private redis: RedisLike;

  constructor(url: string, token: string, client?: RedisLike) {
    this.redis =
      client ??
      new Redis({
        url,
        token,
        // Sem retries (o router faz o failover) e timeout curto por requisição.
        retry: false,
        signal: () => AbortSignal.timeout(STORE_TIMEOUT_MS),
        // Guardamos strings JSON e as validamos nós mesmos.
        automaticDeserialization: false,
      });
  }

  private async rate(
    ipHash: string,
    max: number,
    windowMs: number,
    now: Date,
    consume: boolean,
  ): Promise<RateResult> {
    const t = now.getTime();
    const raw = await this.redis.eval(
      RATE_SCRIPT,
      [`${KEY_PREFIX}rate:${ipHash}`],
      [t, windowMs, max, `${t}-${crypto.randomUUID()}`, consume ? "1" : "0"],
    );
    const [allowed, remaining, resetAt] = toNumbers(raw, "rate script", 3);
    return {
      allowed: allowed === 1,
      remaining,
      resetAt: resetAt >= 0 ? new Date(resetAt) : null,
    };
  }

  consumeRate(ipHash: string, max: number, windowMs: number, now: Date): Promise<RateResult> {
    return this.rate(ipHash, max, windowMs, now, true);
  }

  peekRate(ipHash: string, max: number, windowMs: number, now: Date): Promise<RateResult> {
    return this.rate(ipHash, max, windowMs, now, false);
  }

  async refundRate(ipHash: string): Promise<void> {
    // Remove o hit de maior score (o mais recente), como ask_refund_rate.
    await this.redis.zpopmax(`${KEY_PREFIX}rate:${ipHash}`, 1);
  }

  async getCache(key: string): Promise<AskCachePayload | null> {
    const raw = await this.redis.get(`${KEY_PREFIX}cache:${key}`);
    if (typeof raw !== "string") return null;
    try {
      const parsed = cachePayloadSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null; // conteúdo inválido = miss
    } catch {
      return null;
    }
  }

  async setCache(
    key: string,
    _locale: AskLocale,
    payload: AskCachePayload,
    ttlMs: number,
  ): Promise<void> {
    await this.redis.set(`${KEY_PREFIX}cache:${key}`, JSON.stringify(payload), {
      ex: Math.max(1, Math.round(ttlMs / 1000)),
    });
  }

  async incrDaily(cap: number, now: Date): Promise<DailyResult> {
    const raw = await this.redis.eval(
      DAILY_SCRIPT,
      [`${KEY_PREFIX}daily:${utcDay(now)}`],
      [cap, DAILY_TTL_SECONDS],
    );
    const [allowed, count] = toNumbers(raw, "daily script", 2);
    return { allowed: allowed === 1, count };
  }

  async getDaily(now: Date): Promise<number> {
    const raw = await this.redis.get(`${KEY_PREFIX}daily:${utcDay(now)}`);
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
}
