import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/lib/env";
import { selectStores } from "./select";

const SUPA = {
  NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "k",
};
const UP = { UPSTASH_REDIS_REST_URL: "https://u.upstash.io", UPSTASH_REDIS_REST_TOKEN: "t" };
const KV = { KV_REST_API_URL: "https://u.upstash.io", KV_REST_API_TOKEN: "t" };

const sel = (env: Record<string, string>) => selectStores(parseServerEnv(env));

describe("selectStores", () => {
  it("auto: Supabase -> Upstash -> memória, só o que está configurado", () => {
    expect(sel({}).kinds).toEqual(["memory"]);
    expect(sel({ ...SUPA }).kinds).toEqual(["supabase", "memory"]);
    expect(sel({ ...UP }).kinds).toEqual(["upstash", "memory"]);
    expect(sel({ ...SUPA, ...UP }).kinds).toEqual(["supabase", "upstash", "memory"]);
    expect(sel({ ASK_STORE: "auto", ...SUPA, ...KV }).kinds).toEqual([
      "supabase",
      "upstash",
      "memory",
    ]);
  });

  it("alias KV_* conta como Upstash configurado", () => {
    expect(sel({ ...KV }).kinds).toEqual(["upstash", "memory"]);
  });

  it("forçado: usa só ele, sem failover", () => {
    expect(sel({ ASK_STORE: "supabase", ...SUPA, ...UP })).toEqual({
      kinds: ["supabase"],
      warnings: [],
    });
    expect(sel({ ASK_STORE: "upstash", ...SUPA, ...UP }).kinds).toEqual(["upstash"]);
    expect(sel({ ASK_STORE: "upstash", ...KV }).kinds).toEqual(["upstash"]);
  });

  it("forçado mas não configurado: memória + aviso (sem derrubar)", () => {
    const a = sel({ ASK_STORE: "supabase", ...UP });
    expect(a.kinds).toEqual(["memory"]);
    expect(a.warnings[0]).toContain("ASK_STORE=supabase");
    const b = sel({ ASK_STORE: "upstash", ...SUPA });
    expect(b.kinds).toEqual(["memory"]);
    expect(b.warnings).toHaveLength(1);
  });

  it("memory: só memória, mesmo com tudo configurado", () => {
    expect(sel({ ASK_STORE: "memory", ...SUPA, ...UP })).toEqual({
      kinds: ["memory"],
      warnings: [],
    });
  });
});
