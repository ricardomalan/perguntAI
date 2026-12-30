/**
 * Utilitários de segurança para links vindos da API/markdown. Sem dependências de
 * React: usados pelo renderizador de markdown e pela lista de fontes.
 */

/**
 * Devolve a URL normalizada se (e somente se) for http/https absoluta.
 * `javascript:`, `data:`, `vbscript:`, URLs relativas etc. viram `null`.
 */
export function sanitizeHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Domínio para exibição (sem "www."). Texto apenas: nunca carregamos favicons. */
export function getDomain(rawUrl: string): string {
  const href = sanitizeHref(rawUrl);
  if (!href) return "";
  return new URL(href).hostname.replace(/^www\./, "");
}

/** Corta o snippet em `max` caracteres, sem quebrar no meio de uma palavra. */
export function truncateSnippet(text: string, max = 220): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
