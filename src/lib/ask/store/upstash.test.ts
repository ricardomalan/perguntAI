import { LuaFactory } from "wasmoon";
import { describe, expect, it, vi } from "vitest";
import { MemoryStore } from "./memory";
import { DAILY_SCRIPT, KEY_PREFIX, RATE_SCRIPT, UpstashStore, type RedisLike } from "./upstash";

const HOUR = 3_600_000;
const WINDOW = 3 * HOUR;
const T0 = new Date("2026-06-01T10:00:00Z").getTime();

/**
 * Redis falso em memória que EXECUTA os scripts Lua de verdade (Lua 5.4 via wasmoon),
 * com `redis.call` implementado em JS para os poucos comandos que usamos. Valida a
 * lógica dos scripts, mas NÃO o Redis real (nem o RESP/REST do Upstash).
 */
class FakeRedis implements RedisLike {
  zsets = new Map<string, Map<string, number>>();
  strings = new Map<string, string>();
  ttl = new Map<string, { kind: "p" | "s"; value: number }>();
  evalCalls: { script: string; keys: string[]; args: (string | number)[] }[] = [];
  private factory = new LuaFactory();

  private z(key: string) {
    let z = this.zsets.get(key);
    if (!z) this.zsets.set(key, (z = new Map()));
    return z;
  }

  private call(cmd: string, a: (string | number)[]): unknown {
    const key = String(a[0]);
    switch (cmd) {
      case "ZREMRANGEBYSCORE": {
        const max = Number(a[2]);
        for (const [m, s] of this.z(key)) if (s <= max) this.z(key).delete(m);
        return 0;
      }
      case "ZCARD":
        return this.z(key).size;
      case "ZADD":
        this.z(key).set(String(a[2]), Number(a[1]));
        return 1;
      case "ZRANGE": {
        const first = [...this.z(key)].sort((x, y) => x[1] - y[1])[0];
        return first ? [first[0], String(first[1])] : [];
      }
      case "PEXPIRE":
        this.ttl.set(key, { kind: "p", value: Number(a[1]) });
        return 1;
      case "EXPIRE":
        this.ttl.set(key, { kind: "s", value: Number(a[1]) });
        return 1;
      case "GET":
        return this.strings.get(key) ?? false; // nil vira false no Lua
      case "INCR": {
        const n = Number(this.strings.get(key) ?? 0) + 1;
        this.strings.set(key, String(n));
        return n;
      }
      default:
        throw new Error(`comando não suportado no fake: ${cmd}`);
    }
  }

  async eval(script: string, keys: string[], args: (string | number)[]) {
    this.evalCalls.push({ script, keys, args });
    // No Redis real, KEYS/ARGV são tabelas de strings.
    const lit = (list: (string | number)[]) => `{${list.map((v) => JSON.stringify(String(v))).join(",")}}`;
    // Um engine por chamada (o wasmoon corrompe a memória se reaproveitado por muito tempo).
    const lua = await this.factory.createEngine();
    try {
      lua.global.set("jscall", (cmd: string, ...a: (string | number)[]) => this.call(cmd, a));
      return await lua.doString(
        `redis = { call = jscall }\nKEYS = ${lit(keys)}\nARGV = ${lit(args)}\n${script}`,
      );
    } finally {
      lua.global.close();
    }
  }

  async zpopmax(key: string, count: number) {
    const z = this.z(key);
    const sorted = [...z].sort((x, y) => y[1] - x[1]).slice(0, count);
    for (const [m] of sorted) z.delete(m);
    return sorted.flat();
  }

  async set(key: string, value: string, opts: { ex: number }) {
    this.strings.set(key, value);
    this.ttl.set(key, { kind: "s", value: opts.ex });
    return "OK";
  }

  async get(key: string) {
    return this.strings.get(key) ?? null;
  }
}

const redis = new FakeRedis();
let store: UpstashStore;
const fresh = () => {
  redis.zsets.clear();
  redis.strings.clear();
  redis.ttl.clear();
  redis.evalCalls = [];
  store = new UpstashStore("https://x.upstash.io", "token", redis);
};

describe("UpstashStore: rate limit (scripts Lua reais)", () => {
  it("5 passam, a 6ª bloqueia com resetAt = mais antiga + janela", async () => {
    fresh();
    for (let i = 0; i < 5; i++) {
      const r = await store.consumeRate("v", 5, WINDOW, new Date(T0 + (i + 1) * 60_000));
      expect(r.allowed).toBe(true);
      expect(r.remaining).toBe(4 - i);
      expect(r.resetAt?.getTime()).toBe(T0 + 60_000 + WINDOW);
    }
    const blocked = await store.consumeRate("v", 5, WINDOW, new Date(T0 + 6 * 60_000));
    expect(blocked).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: new Date(T0 + 60_000 + WINDOW),
    });
  });

  it("janela deslizante: libera uma vaga quando a mais antiga expira", async () => {
    fresh();
    for (let i = 0; i < 5; i++) await store.consumeRate("v", 5, WINDOW, new Date(T0 + i * 60_000));
    const r = await store.consumeRate("v", 5, WINDOW, new Date(T0 + WINDOW));
    expect(r.allowed).toBe(true);
    expect(r.remaining).toBe(0);
    expect(r.resetAt?.getTime()).toBe(T0 + 60_000 + WINDOW);
  });

  it("peek não registra; visitantes são independentes; sem hits = resetAt null", async () => {
    fresh();
    const empty = await store.peekRate("a", 5, WINDOW, new Date(T0));
    expect(empty).toEqual({ allowed: true, remaining: 5, resetAt: null });
    await store.consumeRate("a", 5, WINDOW, new Date(T0));
    expect((await store.peekRate("a", 5, WINDOW, new Date(T0))).remaining).toBe(4);
    expect((await store.peekRate("a", 5, WINDOW, new Date(T0))).remaining).toBe(4);
    expect((await store.peekRate("b", 5, WINDOW, new Date(T0))).remaining).toBe(5);
  });

  it("bloqueado não registra hit nem estende a janela", async () => {
    fresh();
    for (let i = 0; i < 2; i++) await store.consumeRate("v", 2, WINDOW, new Date(T0));
    await store.consumeRate("v", 2, WINDOW, new Date(T0 + 1000));
    expect(redis.zsets.get(`${KEY_PREFIX}rate:v`)?.size).toBe(2);
  });

  it("refund remove o hit mais recente", async () => {
    fresh();
    await store.consumeRate("v", 5, WINDOW, new Date(T0));
    await store.consumeRate("v", 5, WINDOW, new Date(T0 + 1000));
    await store.refundRate("v");
    const p = await store.peekRate("v", 5, WINDOW, new Date(T0 + 2000));
    expect(p.remaining).toBe(4);
    expect(p.resetAt?.getTime()).toBe(T0 + WINDOW); // o mais antigo ficou
    await store.refundRate("v");
    await store.refundRate("v"); // sem hits: não quebra
    expect((await store.peekRate("v", 5, WINDOW, new Date(T0))).remaining).toBe(5);
  });

  it("usa a chave com prefixo e define o TTL da chave = janela", async () => {
    fresh();
    await store.consumeRate("abc", 5, WINDOW, new Date(T0));
    expect(redis.evalCalls[0].keys).toEqual(["perguntai:rate:abc"]);
    expect(redis.evalCalls[0].script).toBe(RATE_SCRIPT);
    expect(redis.ttl.get("perguntai:rate:abc")).toEqual({ kind: "p", value: WINDOW });
  });

  it("hits no mesmo milissegundo ainda contam (membros únicos)", async () => {
    fresh();
    for (let i = 0; i < 3; i++) await store.consumeRate("v", 5, WINDOW, new Date(T0));
    expect(redis.zsets.get(`${KEY_PREFIX}rate:v`)?.size).toBe(3);
  });
});

describe("UpstashStore: teto diário (script Lua real)", () => {
  it("incrementa até o teto e para; get lê o contador; dias separados", async () => {
    fresh();
    const day = new Date("2026-06-01T23:59:00Z");
    for (let i = 1; i <= 3; i++) expect(await store.incrDaily(3, day)).toEqual({ allowed: true, count: i });
    expect(await store.incrDaily(3, day)).toEqual({ allowed: false, count: 3 });
    expect(await store.getDaily(day)).toBe(3);
    expect(await store.getDaily(new Date("2026-06-02T00:00:00Z"))).toBe(0);
    expect(await store.incrDaily(3, new Date("2026-06-02T00:00:01Z"))).toEqual({
      allowed: true,
      count: 1,
    });
  });

  it("chave por dia UTC com expiração de ~48h", async () => {
    fresh();
    await store.incrDaily(30, new Date("2026-06-01T10:00:00Z"));
    expect(redis.evalCalls[0].keys).toEqual(["perguntai:daily:2026-06-01"]);
    expect(redis.evalCalls[0].script).toBe(DAILY_SCRIPT);
    expect(redis.ttl.get("perguntai:daily:2026-06-01")).toEqual({ kind: "s", value: 172_800 });
  });

  it("getDaily com valor ausente ou inválido = 0", async () => {
    fresh();
    expect(await store.getDaily(new Date(T0))).toBe(0);
    redis.strings.set("perguntai:daily:2026-06-01", "lixo");
    expect(await store.getDaily(new Date(T0))).toBe(0);
  });
});

describe("UpstashStore: cache", () => {
  const payload = {
    answer: "Resposta",
    sources: [{ title: "T", url: "https://example.com/", snippet: "s" }],
  };

  it("grava JSON com EX em segundos e lê de volta", async () => {
    fresh();
    const setSpy = vi.spyOn(redis, "set");
    await store.setCache("k1", "pt-BR", payload, 7 * 24 * HOUR);
    expect(setSpy).toHaveBeenCalledWith("perguntai:cache:k1", JSON.stringify(payload), {
      ex: 604_800,
    });
    expect(await store.getCache("k1")).toEqual(payload);
    expect(await store.getCache("outra")).toBeNull();
  });

  it("conteúdo inválido (JSON quebrado, formato errado, tipo errado) = miss", async () => {
    fresh();
    for (const bad of ["{nao-json", '{"answer":1,"sources":[]}', '{"answer":null}', "[]", "null"]) {
      redis.strings.set("perguntai:cache:bad", bad);
      expect(await store.getCache("bad")).toBeNull();
    }
    // Cliente com auto-deserialização devolveria objeto: também é miss (esperamos string).
    vi.spyOn(redis, "get").mockResolvedValueOnce({ answer: "x", sources: [] } as never);
    expect(await store.getCache("bad")).toBeNull();
  });

  it("aceita answer null com fontes", async () => {
    fresh();
    const p = { answer: null, sources: payload.sources };
    await store.setCache("k", "en", p, 1000);
    expect(await store.getCache("k")).toEqual(p);
  });
});

describe("UpstashStore: erros e mapeamento", () => {
  it("resposta inesperada do script vira erro (para o router fazer failover)", async () => {
    const bad: RedisLike = {
      eval: async () => "oops",
      zpopmax: async () => [],
      set: async () => "OK",
      get: async () => null,
    };
    const s = new UpstashStore("https://x.upstash.io", "t", bad);
    await expect(s.consumeRate("v", 5, WINDOW, new Date(T0))).rejects.toThrow(/unexpected/);
    await expect(s.incrDaily(30, new Date(T0))).rejects.toThrow(/unexpected/);
  });

  it("erros do cliente (rede/timeout) propagam", async () => {
    const down: RedisLike = {
      eval: async () => {
        throw new Error("fetch failed");
      },
      zpopmax: async () => {
        throw new Error("fetch failed");
      },
      set: async () => {
        throw new Error("fetch failed");
      },
      get: async () => {
        throw new Error("fetch failed");
      },
    };
    const s = new UpstashStore("https://x.upstash.io", "t", down);
    await expect(s.getCache("k")).rejects.toThrow("fetch failed");
    await expect(s.refundRate("v")).rejects.toThrow("fetch failed");
  });

  it("mesma semântica do MemoryStore numa sequência mista", async () => {
    fresh();
    const mem = new MemoryStore();
    const steps: [string, number][] = [
      ["a", 0], ["a", 1000], ["b", 2000], ["a", 3000], ["a", 4000], ["a", 5000], ["a", 6000],
      ["a", WINDOW + 500], ["b", WINDOW + 2500],
    ];
    for (const [v, dt] of steps) {
      const now = new Date(T0 + dt);
      expect(await store.consumeRate(v, 4, WINDOW, now)).toEqual(await mem.consumeRate(v, 4, WINDOW, now));
      expect(await store.peekRate(v, 4, WINDOW, now)).toEqual(await mem.peekRate(v, 4, WINDOW, now));
    }
    await store.refundRate("a");
    await mem.refundRate("a");
    const now = new Date(T0 + WINDOW + 3000);
    expect(await store.peekRate("a", 4, WINDOW, now)).toEqual(await mem.peekRate("a", 4, WINDOW, now));
    for (let i = 0; i < 4; i++) {
      expect(await store.incrDaily(3, now)).toEqual(await mem.incrDaily(3, now));
    }
    expect(await store.getDaily(now)).toBe(await mem.getDaily(now));
  });
});
