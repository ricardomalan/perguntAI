import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import ptBR from "../../messages/pt-BR.json";
import { routing } from "./routing";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string"
      ? [`${prefix}${key}`]
      : flatten(value, `${prefix}${key}.`),
  );
}

function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string"
      ? [[`${prefix}${key}`, value] as [string, string]]
      : leaves(value, `${prefix}${key}.`),
  );
}

describe("mensagens i18n", () => {
  it("pt-BR e en têm exatamente as mesmas chaves", () => {
    expect(flatten(en).sort()).toEqual(flatten(ptBR).sort());
  });

  it("nenhuma mensagem está vazia", () => {
    for (const messages of [ptBR, en]) {
      for (const [key, value] of leaves(messages)) {
        expect(value.trim(), key).not.toBe("");
      }
    }
  });

  it("os limites vêm da API: nada de números fixos nas mensagens", () => {
    for (const m of [ptBR, en]) {
      expect(m.Limits.explain).toContain("{max}");
      expect(m.Limits.explain).toContain("{hours");
      expect(m.Limits.status).toContain("{remaining}");
      expect(m.Limits.status).toContain("{max}");
      expect(m.Limits.status).toContain("{time}");
    }
  });

  it("respostas prontas: limites por placeholder e versão sem números, nada fixo", () => {
    for (const m of [ptBR, en]) {
      expect(m.Canned.limitBullet).toContain("{max}");
      expect(m.Canned.limitBullet).toContain("{hours");
      expect(m.Canned.limitBulletNoNumbers).not.toMatch(/\d|\{/);
      expect(m.Canned.badge).toContain("perguntAI");
    }
  });

  it("o roteamento tem pt-BR como padrão e en como alternativa", () => {
    expect(routing.defaultLocale).toBe("pt-BR");
    expect([...routing.locales].sort()).toEqual(["en", "pt-BR"]);
  });
});
