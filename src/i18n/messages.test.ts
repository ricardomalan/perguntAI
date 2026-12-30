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

  it("o aviso de limite menciona 5 perguntas e 3 horas", () => {
    expect(ptBR.Chat.limitNotice).toContain("5 perguntas a cada 3 horas");
    expect(en.Chat.limitNotice).toContain("5 questions every 3 hours");
  });

  it("o roteamento tem pt-BR como padrão e en como alternativa", () => {
    expect(routing.defaultLocale).toBe("pt-BR");
    expect([...routing.locales].sort()).toEqual(["en", "pt-BR"]);
  });
});
