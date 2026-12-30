import { useTranslations } from "next-intl";
import { useId } from "react";
import type { AskSource } from "@/lib/ask/types";
import { getDomain, sanitizeHref, truncateSnippet } from "@/lib/client/sanitize";

/** Fontes numeradas. Só texto (domínio): sem favicons/imagens externas (CSP). */
export function SourcesList({ sources }: { sources: AskSource[] }) {
  const t = useTranslations("Answer");
  const headingId = useId();
  const items = sources.flatMap((source) => {
    const href = sanitizeHref(source.url);
    return href ? [{ source, href }] : [];
  });
  if (items.length === 0) return null;

  return (
    <section aria-labelledby={headingId} className="mt-4">
      <h3
        id={headingId}
        className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted"
      >
        {t("sources")}
      </h3>
      <ol className="flex flex-col gap-2">
        {items.map(({ source, href }, i) => (
          <li key={href + i} className="flex gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-medium"
            >
              {i + 1}
            </span>
            <div className="min-w-0 flex-1 rounded-xl border border-border px-3 py-2">
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="block break-words text-sm font-medium underline-offset-2 hover:underline focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {source.title || getDomain(href)}
                <span className="sr-only"> ({t("opensInNewTab")})</span>
              </a>
              <p className="truncate text-xs text-muted">{getDomain(href)}</p>
              {source.snippet && (
                <p className="mt-1 line-clamp-3 break-words text-sm text-muted">
                  {truncateSnippet(source.snippet)}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
