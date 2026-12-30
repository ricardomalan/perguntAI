import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStore } from "./memory";

const HOUR = 3_600_000;
const WINDOW = 3 * HOUR;

describe("MemoryStore rate limit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("5 passam, a 6ª bloqueia com resetAt = mais antiga + janela", async () => {
    const s = new MemoryStore();
    const first = new Date();
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(60_000);
      const r = await s.consumeRate("v", 5, WINDOW, new Date());
      expect(r.allowed).toBe(true);
      expect(r.remaining).toBe(4 - i);
    }
    const blocked = await s.consumeRate("v", 5, WINDOW, new Date());
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.resetAt?.getTime()).toBe(first.getTime() + 60_000 + WINDOW);
  });

  it("janela deslizante: libera uma vaga quando a mais antiga expira", async () => {
    const s = new MemoryStore();
    for (let i = 0; i < 5; i++) {
      await s.consumeRate("v", 5, WINDOW, new Date());
      vi.advanceTimersByTime(10 * 60_000);
    }
    expect((await s.consumeRate("v", 5, WINDOW, new Date())).allowed).toBe(false);
    // 1ª pergunta foi há 50 min; avança até passar 3h desde ela.
    vi.advanceTimersByTime(WINDOW - 50 * 60_000 + 1000);
    const r = await s.consumeRate("v", 5, WINDOW, new Date());
    expect(r.allowed).toBe(true);
    expect(r.remaining).toBe(0);
  });

  it("peek não consome e visitantes são independentes", async () => {
    const s = new MemoryStore();
    await s.consumeRate("a", 5, WINDOW, new Date());
    expect((await s.peekRate("a", 5, WINDOW, new Date())).remaining).toBe(4);
    expect((await s.peekRate("a", 5, WINDOW, new Date())).remaining).toBe(4);
    const fresh = await s.peekRate("b", 5, WINDOW, new Date());
    expect(fresh).toEqual({ allowed: true, remaining: 5, resetAt: null });
  });

  it("refund devolve o último hit", async () => {
    const s = new MemoryStore();
    await s.consumeRate("a", 5, WINDOW, new Date());
    await s.refundRate("a");
    expect((await s.peekRate("a", 5, WINDOW, new Date())).remaining).toBe(5);
    await s.refundRate("a"); // sem hits: não quebra
  });
});

describe("MemoryStore cache e teto diário", () => {
  it("cache respeita o TTL", async () => {
    const s = new MemoryStore();
    const t0 = new Date("2026-06-01T10:00:00Z");
    await s.setCache("k", "en", { answer: "a", sources: [] }, 1000, t0);
    expect(await s.getCache("k", new Date(t0.getTime() + 999))).toEqual({ answer: "a", sources: [] });
    expect(await s.getCache("k", new Date(t0.getTime() + 1000))).toBeNull();
    expect(await s.getCache("nope", t0)).toBeNull();
  });

  it("teto diário bloqueia acima do cap e zera no dia UTC seguinte", async () => {
    const s = new MemoryStore();
    const day1 = new Date("2026-06-01T23:59:00Z");
    for (let i = 1; i <= 3; i++) expect(await s.incrDaily(3, day1)).toEqual({ allowed: true, count: i });
    expect(await s.incrDaily(3, day1)).toEqual({ allowed: false, count: 3 });
    expect(await s.getDaily(day1)).toBe(3);
    const day2 = new Date("2026-06-02T00:00:00Z");
    expect(await s.getDaily(day2)).toBe(0);
    expect(await s.incrDaily(3, day2)).toEqual({ allowed: true, count: 1 });
  });
});
