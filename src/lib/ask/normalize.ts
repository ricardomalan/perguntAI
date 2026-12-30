import { createHash } from "node:crypto";
import type { AskLocale } from "./types";

/**
 * Normaliza a pergunta para a chave de cache: NFC, minúsculas, espaços colapsados,
 * sem pontuação/espaços nas pontas ("Quem é Einstein?" == "quem é einstein").
 */
export function normalizeQuestion(question: string): string {
  return question
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[¿¡\s]+/u, "")
    .replace(/[\s?!.,;:…]+$/u, "")
    .trim();
}

/** Chave de cache: sha256(locale + "\n" + pergunta normalizada), em hex. */
export function cacheKey(locale: AskLocale, question: string): string {
  return createHash("sha256")
    .update(`${locale}\n${normalizeQuestion(question)}`)
    .digest("hex");
}
