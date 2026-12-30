import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import ptBR from "../../../messages/pt-BR.json";
import {
  formatResetTime,
  getErrorDescriptor,
  getLimitsStatus,
  isExhausted,
} from "./limits-format";
import { limitsFixture } from "./test-helpers";

const RESET = "2026-06-01T13:30:00.000Z";
const tz = "UTC";

const limitsT = (locale: "pt-BR" | "en") =>
  createTranslator({
    locale,
    messages: locale === "en" ? en : ptBR,
    namespace: "Limits",
  });
const errorsT = (locale: "pt-BR" | "en") =>
  createTranslator({
    locale,
    messages: locale === "en" ? en : ptBR,
    namespace: "Errors",
  });

describe("formatResetTime", () => {
  it("formata no locale (24h em pt-BR, 12h em en) e no fuso informado", () => {
    expect(formatResetTime(RESET, "pt-BR", tz)).toBe("13:30");
    expect(formatResetTime(RESET, "en", tz)).toMatch(/^1:30\sPM$/);
    expect(formatResetTime(RESET, "pt-BR", "America/Sao_Paulo")).toBe("10:30");
  });

  it("devolve null sem data ou com data inválida", () => {
    expect(formatResetTime(null, "en")).toBeNull();
    expect(formatResetTime("nope", "en")).toBeNull();
  });
});

describe("getLimitsStatus", () => {
  it("pt-BR: 'Você tem X de 5 perguntas. Renova às HH:MM.'", () => {
    const s = getLimitsStatus(limitsFixture({ remaining: 3, resetAt: RESET }), "pt-BR", tz);
    expect(limitsT("pt-BR")(s.key, s.values)).toBe(
      "Você tem 3 de 5 perguntas. Renova às 13:30.",
    );
  });

  it("en: 'You have X of 5 questions. Renews at ...'", () => {
    const s = getLimitsStatus(limitsFixture({ remaining: 3, resetAt: RESET }), "en", tz);
    expect(limitsT("en")(s.key, s.values)).toMatch(
      /^You have 3 of 5 questions\. Renews at 1:30\sPM\.$/,
    );
  });

  it("sem uso (resetAt nulo) não menciona horário", () => {
    const s = getLimitsStatus(limitsFixture({ remaining: 5, resetAt: null }), "pt-BR", tz);
    expect(s.key).toBe("statusNoReset");
    expect(limitsT("pt-BR")(s.key, s.values)).toBe("Você tem 5 de 5 perguntas.");
  });

  it("bypass mostra o modo desenvolvedor", () => {
    const s = getLimitsStatus(limitsFixture({ bypass: true, remaining: 5 }), "pt-BR");
    expect(limitsT("pt-BR")(s.key, s.values)).toBe("Modo desenvolvedor: sem limite");
    expect(limitsT("en")(s.key, s.values)).toBe("Developer mode: no limit");
  });

  it("zero restantes: mensagem de esgotado com horário de renovação", () => {
    const s = getLimitsStatus(limitsFixture({ remaining: 0, resetAt: RESET }), "pt-BR", tz);
    expect(s.key).toBe("exhausted");
    expect(limitsT("pt-BR")(s.key, s.values)).toBe(
      "Você usou suas 5 perguntas. Renova às 13:30.",
    );
    const e = getLimitsStatus(limitsFixture({ remaining: 0, resetAt: RESET }), "en", tz);
    expect(limitsT("en")(e.key, e.values)).toContain("You used all 5 questions.");
  });

  it("explica o limite com valores vindos da API (singular/plural de horas)", () => {
    const t = limitsT("pt-BR");
    expect(t("explain", { max: 5, hours: 3 })).toBe(
      "Para manter o serviço gratuito, cada visitante pode fazer 5 perguntas a cada 3 horas.",
    );
    expect(limitsT("en")("explain", { max: 10, hours: 1 })).toBe(
      "To keep the service free, each visitor can ask 10 questions every 1 hour.",
    );
  });
});

describe("isExhausted", () => {
  it("só é verdadeiro sem bypass e com 0 restantes", () => {
    expect(isExhausted(null)).toBe(false);
    expect(isExhausted(limitsFixture({ remaining: 0 }))).toBe(true);
    expect(isExhausted(limitsFixture({ remaining: 0, bypass: true }))).toBe(false);
    expect(isExhausted(limitsFixture({ remaining: 1 }))).toBe(false);
  });
});

describe("getErrorDescriptor", () => {
  it("rate_limited usa os limits do corpo", () => {
    const d = getErrorDescriptor(
      "rate_limited",
      limitsFixture({ remaining: 0, resetAt: RESET }),
      "pt-BR",
      tz,
    );
    expect(errorsT("pt-BR")(d.key, d.values)).toBe(
      "Você atingiu o limite de 5 perguntas. Renova às 13:30.",
    );
  });

  it("rate_limited sem limits usa a mensagem sem horário", () => {
    const d = getErrorDescriptor("rate_limited", undefined, "en");
    expect(d.key).toBe("rate_limitedNoTime");
  });

  it("todo código tem mensagem nos dois idiomas", () => {
    const codes = [
      "invalid_input",
      "rate_limited",
      "daily_cap_reached",
      "search_unavailable",
      "upstream_error",
      "internal_error",
      "network",
      "timeout",
    ] as const;
    for (const locale of ["pt-BR", "en"] as const) {
      for (const code of codes) {
        const d = getErrorDescriptor(code, limitsFixture(), locale, tz);
        expect(errorsT(locale)(d.key, d.values).length).toBeGreaterThan(5);
      }
    }
  });
});
