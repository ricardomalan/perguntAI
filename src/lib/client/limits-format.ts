import type { AskLimits, AskLocale } from "@/lib/ask/types";
import type { AskClientErrorCode } from "./ask-client";

// Devolve chaves de mensagem + valores; a tradução é feita pelo componente (lógica testável sem React).
export function formatResetTime(
  resetAt: string | null | undefined,
  locale: AskLocale,
  timeZone?: string,
): string | null {
  if (!resetAt) return null;
  const date = new Date(resetAt);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

export function isExhausted(limits: AskLimits | null): boolean {
  return limits !== null && !limits.bypass && limits.remaining <= 0;
}

export type LimitsStatusKey =
  | "bypass"
  | "status"
  | "statusNoReset"
  | "exhausted"
  | "exhaustedNoReset";

export type LimitsStatus = {
  key: LimitsStatusKey;
  values: { remaining: number; max: number; time: string };
};

export function getLimitsStatus(
  limits: AskLimits,
  locale: AskLocale,
  timeZone?: string,
): LimitsStatus {
  const time = formatResetTime(limits.resetAt, locale, timeZone);
  const values = {
    remaining: Math.max(0, limits.remaining),
    max: limits.max,
    time: time ?? "",
  };
  if (limits.bypass) return { key: "bypass", values };
  if (isExhausted(limits)) {
    return { key: time ? "exhausted" : "exhaustedNoReset", values };
  }
  return { key: time ? "status" : "statusNoReset", values };
}

export type ErrorKey = AskClientErrorCode | "rate_limitedNoTime";

export type ErrorDescriptor = {
  key: ErrorKey;
  values: { max: number; time: string };
};

/** `rate_limited` usa os `limits` do corpo da resposta. */
export function getErrorDescriptor(
  code: AskClientErrorCode,
  limits: AskLimits | undefined,
  locale: AskLocale,
  timeZone?: string,
): ErrorDescriptor {
  const time = formatResetTime(limits?.resetAt, locale, timeZone);
  const values = { max: limits?.max ?? 0, time: time ?? "" };
  if (code === "rate_limited" && !time) {
    return { key: "rate_limitedNoTime", values };
  }
  return { key: code, values };
}
