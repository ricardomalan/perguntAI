import "server-only";
import { cacheKey } from "./normalize";
import type { AskStore, RateResult } from "./store/types";
import { UpstreamError, type SearchFn } from "./tavily";
import type {
  AskCachePayload,
  AskErrorBody,
  AskErrorCode,
  AskLimits,
  AskRequest,
  AskResponse,
} from "./types";

export const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export type AskConfig = {
  max: number;
  windowHours: number;
  dailyCap: number;
  /** undefined = sem chave do Tavily. */
  apiKey: string | undefined;
  /** Sem limite por IP (dev ou dono). O teto diário continua valendo. */
  bypass: boolean;
  ipHash: string;
};

export type AskDeps = {
  store: AskStore;
  search: SearchFn;
  now: () => Date;
  config: AskConfig;
};

export type AskOutcome =
  | { status: 200; body: AskResponse }
  | {
      status: 400 | 429 | 500 | 502 | 503;
      body: AskErrorBody;
      retryAfterSeconds?: number;
    };

export function buildLimits(config: AskConfig, rate: RateResult | null): AskLimits {
  if (config.bypass || !rate) {
    return {
      max: config.max,
      remaining: config.max,
      resetAt: null,
      windowHours: config.windowHours,
      bypass: config.bypass,
    };
  }
  return {
    max: config.max,
    remaining: rate.remaining,
    resetAt: rate.resetAt ? rate.resetAt.toISOString() : null,
    windowHours: config.windowHours,
    bypass: false,
  };
}

function fail(
  status: 400 | 429 | 500 | 502 | 503,
  code: AskErrorCode,
  extra: { limits?: AskLimits; retryAfterSeconds?: number } = {},
): AskOutcome {
  return {
    status,
    body: { error: { code }, ...(extra.limits ? { limits: extra.limits } : {}) },
    ...(extra.retryAfterSeconds !== undefined
      ? { retryAfterSeconds: extra.retryAfterSeconds }
      : {}),
  };
}

/** Consulta os limites atuais sem consumir. */
export async function getLimits(deps: AskDeps): Promise<AskLimits> {
  const { store, config, now } = deps;
  if (config.bypass) return buildLimits(config, null);
  const rate = await store.peekRate(config.ipHash, config.max, config.windowHours * HOUR_MS, now());
  return buildLimits(config, rate);
}

/**
 * Fluxo de uma pergunta (já validada):
 *   1. rate limit por visitante (consome 1; hits de cache também consomem)
 *   2. cache (hit = nenhuma chamada ao Tavily)
 *   3. teto global diário (bypass NÃO ignora: protege créditos)
 *   4. Tavily -> sanitiza -> grava no cache
 * Se a pergunta não puder ser respondida por motivo nosso/externo (sem chave,
 * teto diário sem cache, erro do Tavily, falha interna), o consumo é devolvido.
 */
export async function handleAsk(input: AskRequest, deps: AskDeps): Promise<AskOutcome> {
  const { store, search, now, config } = deps;
  const windowMs = config.windowHours * HOUR_MS;
  let consumed = false;

  const refund = async () => {
    if (!consumed) return;
    consumed = false;
    try {
      await store.refundRate(config.ipHash);
    } catch {
      // Best effort: pior caso o visitante perde 1 pergunta da janela.
    }
  };

  try {
    let rate: RateResult | null = null;
    if (!config.bypass) {
      rate = await store.consumeRate(config.ipHash, config.max, windowMs, now());
      if (!rate.allowed) {
        const limits = buildLimits(config, rate);
        const resetMs = rate.resetAt ? rate.resetAt.getTime() - now().getTime() : HOUR_MS;
        return fail(429, "rate_limited", {
          limits,
          retryAfterSeconds: Math.max(1, Math.ceil(resetMs / 1000)),
        });
      }
      consumed = true;
    }
    const limits = buildLimits(config, rate);

    const key = cacheKey(input.locale, input.question);
    const hit = await store.getCache(key, now());
    if (hit) {
      const used = await store.getDaily(now());
      return {
        status: 200,
        body: {
          answer: hit.answer,
          sources: hit.sources,
          cached: true,
          limits,
          dailyCapReached: used >= config.dailyCap,
        },
      };
    }

    if (!config.apiKey) {
      await refund();
      return fail(503, "search_unavailable");
    }

    const daily = await store.incrDaily(config.dailyCap, now());
    if (!daily.allowed) {
      await refund();
      return fail(503, "daily_cap_reached");
    }

    let payload: AskCachePayload;
    try {
      payload = await search(input.question, input.locale, config.apiKey);
    } catch (err) {
      await refund();
      if (!(err instanceof UpstreamError)) {
        console.error("[perguntAI] search failed unexpectedly");
      }
      return fail(502, "upstream_error");
    }

    // Não cacheia resultado vazio (poderia "grudar" uma falha por 7 dias).
    if (payload.answer || payload.sources.length) {
      try {
        await store.setCache(key, input.locale, payload, CACHE_TTL_MS, now());
      } catch {
        console.error("[perguntAI] cache write failed");
      }
    }

    return {
      status: 200,
      body: {
        answer: payload.answer,
        sources: payload.sources,
        cached: false,
        limits,
        dailyCapReached: false,
      },
    };
  } catch (err) {
    await refund();
    console.error(
      `[perguntAI] ask failed: ${err instanceof Error ? err.message.slice(0, 200) : "unknown"}`,
    );
    return fail(500, "internal_error");
  }
}
