import { describe, expect, it, vi } from "vitest";
import { parseServerEnv } from "@/lib/env";
import { buildRouter } from "./index";

const SUPA = {
  NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "k",
};
const KV = { KV_REST_API_URL: "https://u.upstash.io", KV_REST_API_TOKEN: "t" };

describe("buildRouter", () => {
  it("monta a cadeia conforme ASK_STORE e as credenciais", () => {
    expect(buildRouter(parseServerEnv({})).names).toEqual(["memory"]);
    expect(buildRouter(parseServerEnv({ ...SUPA, ...KV })).names).toEqual([
      "supabase",
      "upstash",
      "memory",
    ]);
    expect(buildRouter(parseServerEnv({ ASK_STORE: "upstash", ...SUPA, ...KV })).names).toEqual([
      "upstash",
    ]);
  });

  it("forçado sem credenciais: memória e erro no log (sem derrubar)", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(buildRouter(parseServerEnv({ ASK_STORE: "upstash" })).names).toEqual(["memory"]);
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });
});
