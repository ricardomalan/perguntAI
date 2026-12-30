import { hasSupabase, hasUpstash, type ServerEnv } from "@/lib/env";

export type StoreKind = "supabase" | "upstash" | "memory";

export type StoreSelection = {
  /** Ordem de preferência (o primeiro é o primário; os demais são failover). */
  kinds: StoreKind[];
  /** Avisos (sem segredos) para logar na montagem. */
  warnings: string[];
};

/**
 * Decide a cadeia de stores a partir de `ASK_STORE` e das credenciais presentes.
 * - auto: Supabase (se configurado) -> Upstash (se configurado) -> memória (sempre por último).
 * - supabase/upstash: só ele; se não estiver configurado, cai para memória com aviso.
 * - memory: só memória.
 */
export function selectStores(env: ServerEnv): StoreSelection {
  const configured: Record<StoreKind, boolean> = {
    supabase: hasSupabase(env),
    upstash: hasUpstash(env),
    memory: true,
  };
  const mode = env.ASK_STORE;

  if (mode === "auto") {
    const kinds = (["supabase", "upstash", "memory"] as const).filter((k) => configured[k]);
    return { kinds, warnings: [] };
  }
  if (mode === "memory") return { kinds: ["memory"], warnings: [] };
  if (configured[mode]) return { kinds: [mode], warnings: [] };
  return {
    kinds: ["memory"],
    warnings: [
      `[perguntAI] ASK_STORE=${mode} but ${mode} is not configured; falling back to the in-memory store (not reliable on Vercel)`,
    ],
  };
}
