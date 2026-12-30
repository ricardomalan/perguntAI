import { createHash } from "node:crypto";
import type { AskLocale } from "./types";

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

export function cacheKey(locale: AskLocale, question: string): string {
  return createHash("sha256")
    .update(`${locale}\n${normalizeQuestion(question)}`)
    .digest("hex");
}
