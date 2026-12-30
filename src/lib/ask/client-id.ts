import "server-only";
import { createHash, randomBytes } from "node:crypto";

/**
 * IP do visitante. Na Vercel, o primeiro valor de `x-forwarded-for` é o cliente
 * (a plataforma sobrescreve o header, então não é forjável pelo visitante).
 * Fallback: `x-real-ip`; senão "unknown".
 */
export function getClientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  return "unknown";
}

let processSalt: string | undefined;
let warned = false;

/**
 * Sal do hash. Sem `IP_HASH_SALT` usa um sal aleatório por processo (os hashes
 * deixam de ser comparáveis entre instâncias/reinícios, o que enfraquece o limite
 * mas não quebra o app) e loga um aviso uma única vez.
 */
export function resolveSalt(configured: string | undefined): string {
  if (configured) return configured;
  processSalt ??= randomBytes(32).toString("hex");
  if (!warned && process.env.NODE_ENV === "production") {
    warned = true;
    console.warn(
      "[perguntAI] IP_HASH_SALT is not set: using a random per-process salt. " +
        "Rate limits will not be consistent across instances. Set IP_HASH_SALT.",
    );
  }
  return processSalt;
}

/** sha256(salt + ip) em hex. O IP em claro nunca é armazenado nem logado. */
export function hashIp(ip: string, salt: string): string {
  return createHash("sha256").update(`${salt}${ip}`).digest("hex");
}
