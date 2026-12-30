import type { AskCachePayload, AskLocale } from "../types";
import type { AskStore, DailyResult, RateResult } from "./types";

const MAX_CACHE_ENTRIES = 500;
const MAX_TRACKED_VISITORS = 5000;

export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Store em memória (dev local sem Supabase). Não é compartilhado entre processos
 * nem sobrevive a reinícios; por isso NÃO serve para produção multi-instância.
 * Tudo roda de forma síncrona entre `await`s, então as operações são atômicas.
 */
export class MemoryStore implements AskStore {
  private hits = new Map<string, number[]>();
  private cache = new Map<string, { payload: AskCachePayload; expiresAt: number }>();
  private daily = new Map<string, number>();

  private windowHits(ipHash: string, windowMs: number, now: number): number[] {
    const list = (this.hits.get(ipHash) ?? []).filter((t) => t > now - windowMs);
    if (list.length) this.hits.set(ipHash, list);
    else this.hits.delete(ipHash);
    return list;
  }

  private result(list: number[], max: number, windowMs: number, allowed: boolean): RateResult {
    return {
      allowed,
      remaining: Math.max(0, max - list.length),
      resetAt: list.length ? new Date(list[0] + windowMs) : null,
    };
  }

  async consumeRate(ipHash: string, max: number, windowMs: number, now: Date): Promise<RateResult> {
    const t = now.getTime();
    const list = this.windowHits(ipHash, windowMs, t);
    if (list.length >= max) return this.result(list, max, windowMs, false);
    list.push(t);
    this.hits.set(ipHash, list);
    if (this.hits.size > MAX_TRACKED_VISITORS) {
      // Evita crescimento sem limite: remove o visitante mais antigo inserido.
      const oldest = this.hits.keys().next().value;
      if (oldest !== undefined && oldest !== ipHash) this.hits.delete(oldest);
    }
    return this.result(list, max, windowMs, true);
  }

  async peekRate(ipHash: string, max: number, windowMs: number, now: Date): Promise<RateResult> {
    const list = this.windowHits(ipHash, windowMs, now.getTime());
    return this.result(list, max, windowMs, list.length < max);
  }

  async refundRate(ipHash: string): Promise<void> {
    const list = this.hits.get(ipHash);
    if (!list) return;
    list.pop();
    if (!list.length) this.hits.delete(ipHash);
  }

  async getCache(key: string, now: Date): Promise<AskCachePayload | null> {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now.getTime()) {
      this.cache.delete(key);
      return null;
    }
    return entry.payload;
  }

  async setCache(
    key: string,
    _locale: AskLocale,
    payload: AskCachePayload,
    ttlMs: number,
    now: Date,
  ): Promise<void> {
    this.cache.delete(key);
    this.cache.set(key, { payload, expiresAt: now.getTime() + ttlMs });
    while (this.cache.size > MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  async incrDaily(cap: number, now: Date): Promise<DailyResult> {
    const day = utcDay(now);
    const count = this.daily.get(day) ?? 0;
    // Mantém só o dia atual.
    for (const d of this.daily.keys()) if (d !== day) this.daily.delete(d);
    if (count >= cap) return { allowed: false, count };
    this.daily.set(day, count + 1);
    return { allowed: true, count: count + 1 };
  }

  async getDaily(now: Date): Promise<number> {
    return this.daily.get(utcDay(now)) ?? 0;
  }
}
