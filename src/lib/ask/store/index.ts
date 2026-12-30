import "server-only";
import { getServerEnv, hasSupabase } from "@/lib/env";
import { MemoryStore } from "./memory";
import { SupabaseStore } from "./supabase";
import type { AskStore } from "./types";

const g = globalThis as unknown as {
  __perguntaiMemoryStore?: MemoryStore;
  __perguntaiSupabaseStore?: SupabaseStore;
};

/**
 * Supabase quando configurado; senão memória. O MemoryStore fica em `globalThis`
 * para sobreviver ao HMR do `next dev` (senão os limites zerariam a cada edição).
 */
export function getStore(): AskStore {
  const env = getServerEnv();
  if (hasSupabase(env)) {
    g.__perguntaiSupabaseStore ??= new SupabaseStore(
      env.NEXT_PUBLIC_SUPABASE_URL!,
      env.SUPABASE_SERVICE_ROLE_KEY!,
    );
    return g.__perguntaiSupabaseStore;
  }
  g.__perguntaiMemoryStore ??= new MemoryStore();
  return g.__perguntaiMemoryStore;
}
