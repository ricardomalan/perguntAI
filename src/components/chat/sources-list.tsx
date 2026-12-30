"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import type { AskSource } from "@/lib/ask/types";
import { getDomain, sanitizeHref, truncateSnippet } from "@/lib/client/sanitize";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * Fontes em chips compactos `[n] dominio.com` (em linha, com quebra). O número é a
 * posição na lista original, a mesma das citações [n] do texto (inclusive na IA do
 * navegador). Título e trecho ficam atrás de "Ver detalhes". Só texto (domínio):
 * sem favicons/imagens externas (CSP).
 */
export function SourcesList({ sources }: { sources: AskSource[] }) {
  const t = useTranslations("Answer");
  const headingId = useId();
  const detailsId = useId();
  const [expanded, setExpanded] = useState(false);
  const items = sources.flatMap((source, index) => {
    const href = sanitizeHref(source.url);
    return href ? [{ source, href, n: index + 1, domain: getDomain(href) }] : [];
  });
  if (items.length === 0) return null;

  const hasDetails = items.some(({ source }) => source.title || source.snippet);

  return (
    <section aria-labelledby={headingId} className="mt-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <h3 id={headingId} className="text-xs font-semibold text-muted">
          {t("sources")}
        </h3>
        <ul className="contents">
          {items.map(({ source, href, n, domain }) => (
            <li key={href + n} className="min-w-0">
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                title={source.title || domain}
                aria-label={t("sourceLabel", { n, title: source.title || domain, domain })}
                className={`inline-flex max-w-full items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-xs hover:bg-surface ${focusRing}`}
              >
                <span aria-hidden="true" className="font-medium text-muted">
                  {n}
                </span>
                <span aria-hidden="true" className="truncate">
                  {domain}
                </span>
              </a>
            </li>
          ))}
        </ul>
        {hasDetails && (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            aria-controls={expanded ? detailsId : undefined}
            className={`inline-flex items-center gap-0.5 rounded px-1 text-xs text-muted underline-offset-2 hover:underline ${focusRing}`}
          >
            {expanded ? t("hideDetails") : t("showDetails")}
            <ChevronDown
              aria-hidden="true"
              className={`size-3 transition-transform ${expanded ? "rotate-180" : ""}`}
            />
          </button>
        )}
      </div>
      {expanded && (
        <ol id={detailsId} className="mt-3 flex flex-col gap-2">
          {items.map(({ source, href, n, domain }) => (
            <li key={href + n} className="flex gap-3">
              <span
                aria-hidden="true"
                className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-medium"
              >
                {n}
              </span>
              <div className="min-w-0 flex-1">
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className={`block break-words text-sm font-medium underline-offset-2 hover:underline ${focusRing}`}
                >
                  {source.title || domain}
                  <span className="sr-only"> ({t("opensInNewTab")})</span>
                </a>
                <p className="truncate text-xs text-muted">{domain}</p>
                {source.snippet && (
                  <p className="mt-1 line-clamp-3 break-words text-sm text-muted">
                    {truncateSnippet(source.snippet)}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
