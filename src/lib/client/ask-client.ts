import type {
  AskErrorBody,
  AskErrorCode,
  AskLimits,
  AskLimitsResponse,
  AskLocale,
  AskResponse,
} from "@/lib/ask/types";

/**
 * Cliente HTTP da API de perguntas. Só chama rotas relativas (`/api/...`), sem
 * segredos. `fetch` e o timeout são injetáveis para os testes.
 */

export const REQUEST_TIMEOUT_MS = 25_000;

export type AskClientErrorCode = AskErrorCode | "network" | "timeout";

export type AskResult =
  | { ok: true; data: AskResponse }
  | { ok: false; code: AskClientErrorCode; limits?: AskLimits };

export type ClientOptions = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

const ERROR_CODES: readonly AskErrorCode[] = [
  "invalid_input",
  "rate_limited",
  "daily_cap_reached",
  "search_unavailable",
  "upstream_error",
  "internal_error",
];

const RETRYABLE: readonly AskClientErrorCode[] = [
  "upstream_error",
  "internal_error",
  "network",
  "timeout",
];

/** Erros transitórios, para os quais "tentar novamente" faz sentido. */
export function isRetryable(code: AskClientErrorCode): boolean {
  return RETRYABLE.includes(code);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isAskLimits(value: unknown): value is AskLimits {
  return (
    isRecord(value) &&
    typeof value.max === "number" &&
    typeof value.remaining === "number" &&
    (value.resetAt === null || typeof value.resetAt === "string") &&
    typeof value.windowHours === "number" &&
    typeof value.bypass === "boolean"
  );
}

function isAskResponse(value: unknown): value is AskResponse {
  return (
    isRecord(value) &&
    (value.answer === null || typeof value.answer === "string") &&
    Array.isArray(value.sources) &&
    value.sources.every(
      (s) =>
        isRecord(s) &&
        typeof s.title === "string" &&
        typeof s.url === "string" &&
        typeof s.snippet === "string",
    ) &&
    typeof value.cached === "boolean" &&
    typeof value.dailyCapReached === "boolean" &&
    isAskLimits(value.limits)
  );
}

function errorCodeFromBody(body: unknown, status: number): AskErrorCode {
  const code = isRecord(body) && isRecord(body.error) ? body.error.code : undefined;
  if (typeof code === "string" && (ERROR_CODES as readonly string[]).includes(code)) {
    return code as AskErrorCode;
  }
  if (status === 400) return "invalid_input";
  if (status === 429) return "rate_limited";
  if (status === 502) return "upstream_error";
  return "internal_error";
}

type Outcome = { response: Response } | { failure: "network" | "timeout" };

async function request(
  url: string,
  init: RequestInit,
  { fetchImpl = fetch, timeoutMs = REQUEST_TIMEOUT_MS }: ClientOptions,
): Promise<Outcome> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    return { response };
  } catch {
    return { failure: timedOut ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** `POST /api/ask`. Nunca lança: erros viram `{ ok: false, code }`. */
export async function askQuestion(
  question: string,
  locale: AskLocale,
  options: ClientOptions = {},
): Promise<AskResult> {
  const outcome = await request(
    "/api/ask",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, locale }),
    },
    options,
  );
  if ("failure" in outcome) return { ok: false, code: outcome.failure };

  const { response } = outcome;
  const body = await readJson(response);
  if (response.ok) {
    return isAskResponse(body)
      ? { ok: true, data: body }
      : { ok: false, code: "internal_error" };
  }
  const limits =
    isRecord(body) && isAskLimits((body as Partial<AskErrorBody>).limits)
      ? ((body as AskErrorBody).limits as AskLimits)
      : undefined;
  return { ok: false, code: errorCodeFromBody(body, response.status), limits };
}

/** `GET /api/ask/limits`. Devolve `null` em qualquer falha (a UI segue sem o banner). */
export async function fetchLimits(
  options: ClientOptions = {},
): Promise<AskLimits | null> {
  const outcome = await request(
    "/api/ask/limits",
    { method: "GET", cache: "no-store" },
    options,
  );
  if ("failure" in outcome || !outcome.response.ok) return null;
  const body = (await readJson(outcome.response)) as Partial<AskLimitsResponse> | null;
  return body && isAskLimits(body.limits) ? body.limits : null;
}
