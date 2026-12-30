import "server-only";
import { getServerEnv, hasTavily, isRateLimitBypassed } from "@/lib/env";
import { getClientIp, hashIp, resolveSalt } from "./client-id";
import { isOwnerRequest } from "./owner";
import { getLimits, handleAsk, type AskDeps, type AskOutcome } from "./service";
import { getStore } from "./store";
import { searchTavily } from "./tavily";
import type { AskErrorBody, AskLimitsResponse } from "./types";
import { readAskRequest } from "./validation";

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status: number, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...NO_STORE, ...extra } });
}

function errorResponse(code: AskErrorBody["error"]["code"], status: number) {
  const body: AskErrorBody = { error: { code } };
  return json(body, status);
}

/** Header de debug com o store que atendeu. SÓ em desenvolvimento, nunca em produção. */
function debugHeaders(deps: AskDeps): Record<string, string> {
  if (process.env.NODE_ENV === "production") return {};
  const servedBy = deps.store.servedBy;
  return servedBy ? { "x-perguntai-store": servedBy } : {};
}

function toResponse(outcome: AskOutcome, debug: Record<string, string>): Response {
  if (outcome.status === 200) return json(outcome.body, 200, debug);
  const extra: Record<string, string> =
    outcome.retryAfterSeconds !== undefined
      ? { "Retry-After": String(outcome.retryAfterSeconds) }
      : {};
  return json(outcome.body, outcome.status, { ...extra, ...debug });
}

/** Monta as dependências reais a partir do ambiente e da requisição. */
async function buildDeps(req: Request): Promise<AskDeps> {
  const env = getServerEnv();
  const ip = getClientIp(req.headers);
  const ipHash = hashIp(ip, resolveSalt(env.IP_HASH_SALT));
  return {
    store: getStore(),
    search: searchTavily,
    now: () => new Date(),
    config: {
      max: env.RATE_LIMIT_MAX,
      windowHours: env.RATE_LIMIT_WINDOW_HOURS,
      dailyCap: env.DAILY_SEARCH_CAP,
      apiKey: hasTavily(env) ? env.TAVILY_API_KEY : undefined,
      bypass: isRateLimitBypassed() || (await isOwnerRequest(req)),
      ipHash,
    },
  };
}

/** `POST /api/ask`. `deps` permite injetar mocks nos testes. */
export async function handleAskRequest(
  req: Request,
  deps?: AskDeps,
): Promise<Response> {
  try {
    const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return errorResponse("invalid_input", 400);
    }
    const parsed = await readAskRequest(req);
    if (!parsed.ok) return errorResponse("invalid_input", 400);
    const d = deps ?? (await buildDeps(req));
    const outcome = await handleAsk(parsed.data, d);
    return toResponse(outcome, debugHeaders(d));
  } catch {
    return errorResponse("internal_error", 500);
  }
}

/** `GET /api/ask/limits` (não consome). */
export async function handleLimitsRequest(
  req: Request,
  deps?: AskDeps,
): Promise<Response> {
  try {
    const d = deps ?? (await buildDeps(req));
    const limits = await getLimits(d);
    const body: AskLimitsResponse = { limits };
    return json(body, 200, debugHeaders(d));
  } catch {
    return errorResponse("internal_error", 500);
  }
}
