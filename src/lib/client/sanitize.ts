/** Só aceita http/https absoluta; `javascript:`, `data:`, URLs relativas etc. viram `null`. */
export function sanitizeHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Texto apenas: nunca carregamos favicons de terceiros. */
export function getDomain(rawUrl: string): string {
  const href = sanitizeHref(rawUrl);
  if (!href) return "";
  return new URL(href).hostname.replace(/^www\./, "");
}

export function truncateSnippet(text: string, max = 220): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
