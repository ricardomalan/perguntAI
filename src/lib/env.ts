import "server-only";
import { z } from "zod";

/**
 * Variáveis de ambiente de SERVIDOR, validadas com zod.
 *
 * Fase 1: tudo é opcional (o app sobe sem nenhuma chave). Strings vazias
 * (ex.: `TAVILY_API_KEY=` copiado do .env.example) contam como "não definido".
 * Os limites numéricos têm padrão e precisam ser inteiros positivos.
 *
 * NUNCA importe este módulo em código de cliente (o `server-only` quebra o build
 * se isso acontecer). Variáveis `NEXT_PUBLIC_*` do cliente são lidas direto de
 * `process.env` onde necessário.
 */

const optionalString = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().trim().min(1).optional(),
);

const optionalUrl = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.url({ protocol: /^https?$/ }).optional(),
);

const positiveInt = (fallback: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.coerce.number().int().positive().default(fallback),
  );

export const serverEnvSchema = z.object({
  // SECRETAS
  TAVILY_API_KEY: optionalString,
  SUPABASE_SERVICE_ROLE_KEY: optionalString,
  IP_HASH_SALT: optionalString,
  // Públicas (por design), mas validadas aqui também.
  NEXT_PUBLIC_SUPABASE_URL: optionalUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: optionalString,
  // Limites
  DAILY_SEARCH_CAP: positiveInt(30),
  RATE_LIMIT_MAX: positiveInt(5),
  RATE_LIMIT_WINDOW_HOURS: positiveInt(3),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/**
 * Valida um objeto de variáveis. Lança erro com os NOMES das variáveis inválidas,
 * nunca com os valores (evita vazar segredos em logs).
 */
export function parseServerEnv(
  source: Record<string, string | undefined>,
): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const names = [
      ...new Set(result.error.issues.map((i) => String(i.path[0] ?? "?"))),
    ];
    throw new Error(`Invalid environment variables: ${names.join(", ")}`);
  }
  return result.data;
}

let cached: ServerEnv | undefined;

/** Env validado do processo atual (cacheado). */
export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

/** Em desenvolvimento não há limite por IP (bypass do dono). */
export function isRateLimitBypassed(nodeEnv = process.env.NODE_ENV): boolean {
  return nodeEnv !== "production";
}

export function hasTavily(env: ServerEnv = getServerEnv()): boolean {
  return Boolean(env.TAVILY_API_KEY);
}

export function hasSupabase(env: ServerEnv = getServerEnv()): boolean {
  return Boolean(
    env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY,
  );
}
