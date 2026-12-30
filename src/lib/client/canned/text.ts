import type messages from "../../../../messages/pt-BR.json";
import type { CannedIntent } from "./intents";

/** Chaves de `Canned.*` que formam o corpo (markdown) de uma resposta pronta. */
export type CannedBodyKey = Exclude<keyof (typeof messages)["Canned"], "badge" | "label">;

/**
 * Parágrafos/itens (na ordem) de cada resposta pronta. Os limites só entram com
 * números quando já vieram da API; antes disso, usa a versão sem números.
 */
export function cannedBodyKeys(intent: CannedIntent, limitsKnown: boolean): CannedBodyKey[] {
  const limit: CannedBodyKey = limitsKnown ? "limitBullet" : "limitBulletNoNumbers";
  switch (intent) {
    case "greeting":
      return ["greeting"];
    case "thanks":
      return ["thanks"];
    case "about":
      return ["about", "aboutMore"];
    case "capabilities":
      return ["howItWorks", limit, "aiBullet", "translateBullet", "tipsBullet"];
  }
}

/** Monta o markdown: parágrafos separados por linha em branco; itens "**Rótulo:**" viram lista. */
export function joinCannedMarkdown(intent: CannedIntent, parts: string[]): string {
  if (intent !== "capabilities") return parts.join("\n\n");
  const [intro, ...bullets] = parts;
  return `${intro}\n\n${bullets.map((b) => `- ${b}`).join("\n")}`;
}
