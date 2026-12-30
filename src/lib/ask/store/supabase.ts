import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AskCachePayload, AskLocale } from "../types";
import { STORE_TIMEOUT_MS } from "./config";
import type { AskStore, DailyResult, RateResult } from "./types";

type RateRow = { allowed: boolean; remaining: number; reset_at: string | null };

function toRate(row: RateRow | undefined): RateResult {
  if (!row) throw new Error("Unexpected empty response from rate limit function");
  return {
    allowed: row.allowed,
    remaining: row.remaining,
    resetAt: row.reset_at ? new Date(row.reset_at) : null,
  };
}

function fail(op: string, error: { message: string } | null): never {
  // Só o nome da operação e a mensagem do banco (sem chaves nem dados do usuário).
  throw new Error(`Supabase ${op} failed: ${error?.message ?? "unknown"}`);
}

/** `fetch` com timeout: projeto pausado/fora do ar não pode travar a requisição. */
function timeoutFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(STORE_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal });
}

/**
 * Store em Postgres (Supabase). Usa a chave **service_role** (ignora RLS), por
 * isso este módulo é `server-only` e a chave nunca tem prefixo NEXT_PUBLIC_.
 * Toda a lógica atômica fica em funções SQL (veja supabase/migrations).
 */
export class SupabaseStore implements AskStore {
  private client: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: timeoutFetch },
    });
  }

  private async rate(
    fn: "ask_consume_rate" | "ask_peek_rate",
    ipHash: string,
    max: number,
    windowMs: number,
  ): Promise<RateResult> {
    const { data, error } = await this.client.rpc(fn, {
      p_ip_hash: ipHash,
      p_max: max,
      p_window_hours: Math.max(1, Math.round(windowMs / 3_600_000)),
    });
    if (error) fail(fn, error);
    return toRate((data as RateRow[] | null)?.[0]);
  }

  consumeRate(ipHash: string, max: number, windowMs: number): Promise<RateResult> {
    return this.rate("ask_consume_rate", ipHash, max, windowMs);
  }

  peekRate(ipHash: string, max: number, windowMs: number): Promise<RateResult> {
    return this.rate("ask_peek_rate", ipHash, max, windowMs);
  }

  async refundRate(ipHash: string): Promise<void> {
    const { error } = await this.client.rpc("ask_refund_rate", { p_ip_hash: ipHash });
    if (error) fail("ask_refund_rate", error);
  }

  async getCache(key: string): Promise<AskCachePayload | null> {
    const { data, error } = await this.client.rpc("ask_get_cache", { p_key: key });
    if (error) fail("ask_get_cache", error);
    if (!data || typeof data !== "object") return null;
    return data as AskCachePayload;
  }

  async setCache(
    key: string,
    locale: AskLocale,
    payload: AskCachePayload,
    ttlMs: number,
  ): Promise<void> {
    const { error } = await this.client.rpc("ask_set_cache", {
      p_key: key,
      p_locale: locale,
      p_payload: payload,
      p_ttl_seconds: Math.round(ttlMs / 1000),
    });
    if (error) fail("ask_set_cache", error);
  }

  async incrDaily(cap: number): Promise<DailyResult> {
    const { data, error } = await this.client.rpc("ask_incr_daily", { p_cap: cap });
    if (error) fail("ask_incr_daily", error);
    const row = (data as { allowed: boolean; used: number }[] | null)?.[0];
    if (!row) throw new Error("Unexpected empty response from ask_incr_daily");
    return { allowed: row.allowed, count: row.used };
  }

  async getDaily(): Promise<number> {
    const { data, error } = await this.client.rpc("ask_get_daily");
    if (error) fail("ask_get_daily", error);
    return typeof data === "number" ? data : 0;
  }
}
