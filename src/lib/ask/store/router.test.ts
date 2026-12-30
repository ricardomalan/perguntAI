import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStore } from "./memory";
import { FailoverStore } from "./router";
import type { AskStore } from "./types";

const HOUR = 3_600_000;
const NOW = new Date("2026-06-01T10:00:00Z");

/** Store que delega a um MemoryStore, mas pode ser "derrubado" (erro) ou "travado" (timeout). */
class FlakyStore extends MemoryStore {
  mode: "ok" | "down" | "hang" = "ok";
  calls = 0;
  private gate<T>(run: () => Promise<T>): Promise<T> {
    this.calls++;
    if (this.mode === "down") return Promise.reject(new Error("Supabase down (secret-detail)"));
    if (this.mode === "hang") return new Promise<T>(() => {});
    return run();
  }
  consumeRate: AskStore["consumeRate"] = (...a) => this.gate(() => super.consumeRate(...a));
  peekRate: AskStore["peekRate"] = (...a) => this.gate(() => super.peekRate(...a));
  refundRate: AskStore["refundRate"] = (...a) => this.gate(() => super.refundRate(...a));
  getCache: AskStore["getCache"] = (...a) => this.gate(() => super.getCache(...a));
  setCache: AskStore["setCache"] = (...a) => this.gate(() => super.setCache(...a));
  incrDaily: AskStore["incrDaily"] = (...a) => this.gate(() => super.incrDaily(...a));
  getDaily: AskStore["getDaily"] = (...a) => this.gate(() => super.getDaily(...a));
}

function setup() {
  const primary = new FlakyStore();
  const secondary = new FlakyStore();
  const logs: string[] = [];
  const router = new FailoverStore(
    [
      { name: "primary", store: primary },
      { name: "secondary", store: secondary },
    ],
    { log: (m) => logs.push(m) },
  );
  return { primary, secondary, router, logs };
}

describe("FailoverStore", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("usa o primário enquanto ele funciona", async () => {
    const { primary, secondary, router } = setup();
    const s = router.forRequest();
    const r = await s.consumeRate("v", 5, 3 * HOUR, NOW);
    expect(r.allowed).toBe(true);
    expect(primary.calls).toBe(1);
    expect(secondary.calls).toBe(0);
    expect(s.servedBy).toBe("primary");
  });

  it("primário falha: a mesma operação é refeita no secundário", async () => {
    const { primary, secondary, router } = setup();
    primary.mode = "down";
    const s = router.forRequest();
    const r = await s.consumeRate("v", 5, 3 * HOUR, NOW);
    expect(r).toMatchObject({ allowed: true, remaining: 4 });
    expect(secondary.calls).toBe(1);
    expect(s.servedBy).toBe("secondary");
    // O hit foi registrado no secundário (não no primário).
    expect((await secondary.peekRate("v", 5, 3 * HOUR, NOW)).remaining).toBe(4);
  });

  it("loga uma vez por transição, sem detalhes do erro", async () => {
    const { primary, router, logs } = setup();
    primary.mode = "down";
    for (let i = 0; i < 5; i++) await router.forRequest().getDaily(NOW);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('"primary"');
    expect(logs[0]).not.toContain("secret-detail");
  });

  it("breaker: não tenta o primário por 60s; depois testa de novo e volta", async () => {
    const { primary, secondary, router, logs } = setup();
    primary.mode = "down";
    await router.forRequest().getDaily(NOW);
    expect(primary.calls).toBe(1);

    primary.mode = "ok"; // voltou, mas o breaker ainda está aberto
    vi.advanceTimersByTime(59_000);
    const during = router.forRequest();
    await during.getDaily(NOW);
    expect(primary.calls).toBe(1);
    expect(during.servedBy).toBe("secondary");

    vi.advanceTimersByTime(1_001);
    const after = router.forRequest();
    await after.getDaily(NOW);
    expect(primary.calls).toBe(2);
    expect(after.servedBy).toBe("primary");
    expect(secondary.calls).toBe(2);
    expect(logs.some((l) => l.includes("recovered"))).toBe(true);

    // Fechado de novo: continua no primário.
    await router.forRequest().getDaily(NOW);
    expect(primary.calls).toBe(3);
  });

  it("half-open que falha reabre o breaker por mais 60s (sem novo log)", async () => {
    const { primary, router, logs } = setup();
    primary.mode = "down";
    await router.forRequest().getDaily(NOW);
    vi.advanceTimersByTime(60_001);
    await router.forRequest().getDaily(NOW); // teste falha
    expect(primary.calls).toBe(2);
    vi.advanceTimersByTime(30_000);
    await router.forRequest().getDaily(NOW);
    expect(primary.calls).toBe(2); // ainda aberto
    expect(logs).toHaveLength(1);
  });

  it("half-open: só UMA requisição testa o primário (as outras seguem no secundário)", async () => {
    const { primary, secondary, router } = setup();
    primary.mode = "down";
    await router.forRequest().getDaily(NOW);
    vi.advanceTimersByTime(60_001);
    primary.mode = "hang";
    const probe = router.forRequest().getDaily(NOW);
    const other = router.forRequest();
    await other.getDaily(NOW);
    expect(other.servedBy).toBe("secondary");
    expect(primary.calls).toBe(2);
    await vi.advanceTimersByTimeAsync(2_001);
    await probe;
    expect(secondary.calls).toBe(3);
  });

  it("timeout do primário (travado) conta como falha e cai no secundário", async () => {
    const { primary, secondary, router, logs } = setup();
    primary.mode = "hang";
    const s = router.forRequest();
    const p = s.incrDaily(30, NOW);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(secondary.calls).toBe(0); // ainda esperando o primário
    await vi.advanceTimersByTimeAsync(2);
    expect(await p).toEqual({ allowed: true, count: 1 });
    expect(s.servedBy).toBe("secondary");
    expect(logs[0]).toContain("timeout");
    // E o breaker abriu: a próxima nem espera o timeout.
    const t = router.forRequest();
    await t.incrDaily(30, NOW);
    expect(primary.calls).toBe(1);
  });

  it("todos falham: propaga o erro; todos indisponíveis: tenta de novo mesmo assim", async () => {
    const { primary, secondary, router } = setup();
    primary.mode = "down";
    secondary.mode = "down";
    await expect(router.forRequest().getDaily(NOW)).rejects.toThrow();
    expect(primary.calls + secondary.calls).toBe(2);
    // Breakers abertos nos dois; a 2ª requisição ignora o breaker (última chance).
    secondary.mode = "ok";
    expect(await router.forRequest().getDaily(NOW)).toBe(0);
    expect(primary.calls).toBe(2);
  });

  it("um único store: sem failover, erro propaga e não loga troca", async () => {
    const only = new FlakyStore();
    const logs: string[] = [];
    const router = new FailoverStore([{ name: "only", store: only }], { log: (m) => logs.push(m) });
    only.mode = "down";
    await expect(router.forRequest().getDaily(NOW)).rejects.toThrow();
    only.mode = "ok";
    expect(await router.forRequest().getDaily(NOW)).toBe(0); // sem breaker com 1 store
    expect(logs.filter((l) => l.includes("unavailable"))).toHaveLength(0);
  });

  describe("refund vai para o store que consumiu", () => {
    it("consumiu no primário, que caiu depois: refund tenta o primário (não o secundário)", async () => {
      const { primary, secondary, router } = setup();
      const s = router.forRequest();
      await s.consumeRate("v", 5, 3 * HOUR, NOW);
      primary.mode = "down";
      await s.getDaily(NOW); // abre o breaker no meio da requisição
      await expect(s.refundRate("v")).rejects.toThrow(); // service ignora esta falha
      expect(secondary.calls).toBe(1); // só o getDaily
      expect(await secondary.peekRate("v", 5, 3 * HOUR, NOW)).toMatchObject({ remaining: 5 });
    });

    it("consumiu no secundário (primário fora): refund remove do secundário", async () => {
      const { primary, secondary, router } = setup();
      primary.mode = "down";
      const s = router.forRequest();
      await s.consumeRate("v", 5, 3 * HOUR, NOW);
      // primário "volta" e o breaker expira antes do refund
      primary.mode = "ok";
      vi.advanceTimersByTime(61_000);
      await s.refundRate("v");
      expect((await secondary.peekRate("v", 5, 3 * HOUR, NOW)).remaining).toBe(5);
      expect(primary.calls).toBe(1); // só a tentativa inicial do consume
    });

    it("refund funciona normalmente no primário e só uma vez", async () => {
      const { primary, router } = setup();
      const s = router.forRequest();
      await s.consumeRate("v", 5, 3 * HOUR, NOW);
      await s.refundRate("v");
      await s.refundRate("v"); // 2ª vez: nada consumido, não chama o store
      expect(primary.calls).toBe(2);
      expect((await primary.peekRate("v", 5, 3 * HOUR, NOW)).remaining).toBe(5);
    });

    it("consumo negado (limite) não conta como consumido; refund sem consumo é no-op", async () => {
      const { primary, router } = setup();
      for (let i = 0; i < 2; i++) await router.forRequest().consumeRate("v", 2, 3 * HOUR, NOW);
      const s = router.forRequest();
      expect((await s.consumeRate("v", 2, 3 * HOUR, NOW)).allowed).toBe(false);
      await s.refundRate("v");
      expect((await primary.peekRate("v", 2, 3 * HOUR, NOW)).remaining).toBe(0);
    });

    it("requisições concorrentes não misturam o store consumidor", async () => {
      const { primary, secondary, router } = setup();
      const a = router.forRequest();
      await a.consumeRate("va", 5, 3 * HOUR, NOW); // primário
      primary.mode = "down";
      const b = router.forRequest();
      await b.consumeRate("vb", 5, 3 * HOUR, NOW); // secundário
      primary.mode = "ok";
      vi.advanceTimersByTime(61_000);
      await b.refundRate("vb");
      await a.refundRate("va");
      expect((await primary.peekRate("va", 5, 3 * HOUR, NOW)).remaining).toBe(5);
      expect((await secondary.peekRate("vb", 5, 3 * HOUR, NOW)).remaining).toBe(5);
    });
  });
});
