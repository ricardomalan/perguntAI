import "server-only";
import { getServerEnv, getUpstashCredentials, type ServerEnv } from "@/lib/env";
import { MemoryStore } from "./memory";
import { FailoverStore, type ScopedStore, type StoreEntry } from "./router";
import { selectStores, type StoreKind } from "./select";
import { SupabaseStore } from "./supabase";
import { UpstashStore } from "./upstash";
import type { AskStore } from "./types";

const g = globalThis as unknown as { __perguntaiRouter?: FailoverStore };

function createStore(kind: StoreKind, env: ServerEnv): AskStore {
  if (kind === "supabase") {
    return new SupabaseStore(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!);
  }
  if (kind === "upstash") {
    const { url, token } = getUpstashCredentials(env)!;
    return new UpstashStore(url, token);
  }
  return new MemoryStore();
}

/** Monta a cadeia (com failover) conforme `ASK_STORE` e as credenciais presentes. */
export function buildRouter(env: ServerEnv): FailoverStore {
  const { kinds, warnings } = selectStores(env);
  for (const w of warnings) console.error(w);
  const entries: StoreEntry[] = kinds.map((kind) => ({ name: kind, store: createStore(kind, env) }));
  return new FailoverStore(entries);
}

/**
 * Store da requisição atual. O router fica em `globalThis` para sobreviver ao HMR do
 * `next dev` (senão o MemoryStore e o estado do breaker zerariam a cada edição).
 * Cada chamada devolve uma visão nova (`ScopedStore`) que lembra qual store consumiu
 * a pergunta, para o refund ir ao mesmo lugar (veja router.ts).
 */
export function getStore(): ScopedStore {
  g.__perguntaiRouter ??= buildRouter(getServerEnv());
  return g.__perguntaiRouter.forRequest();
}
