import type { AskSource } from "./types";

export const MAX_SOURCES = 5;
export const MAX_SNIPPET_LENGTH = 300;
const MAX_TITLE_LENGTH = 200;
const MAX_URL_LENGTH = 2048;

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Aceita somente URLs http/https absolutas; devolve a forma canônica. */
export function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > MAX_URL_LENGTH) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * Converte os resultados crus do Tavily em fontes seguras: descarta URLs que não
 * sejam http/https (ex.: `javascript:`), trunca título e snippet, limita a 5.
 * Não confia em nenhum campo (a resposta do Tavily é "dado não confiável").
 */
export function sanitizeSources(results: unknown): AskSource[] {
  if (!Array.isArray(results)) return [];
  const out: AskSource[] = [];
  for (const item of results) {
    if (out.length >= MAX_SOURCES) break;
    if (typeof item !== "object" || item === null) continue;
    const r = item as Record<string, unknown>;
    const url = safeHttpUrl(r.url);
    if (!url) continue;
    const title = typeof r.title === "string" ? truncate(r.title, MAX_TITLE_LENGTH) : "";
    const content = typeof r.content === "string" ? r.content : "";
    out.push({
      title: title || new URL(url).hostname,
      url,
      snippet: truncate(content, MAX_SNIPPET_LENGTH),
    });
  }
  return out;
}

/** Limpa a visão geral (string não vazia, tamanho limitado) ou devolve null. */
export function sanitizeAnswer(answer: unknown): string | null {
  if (typeof answer !== "string") return null;
  const clean = answer.trim();
  if (!clean) return null;
  return clean.slice(0, 4000);
}
