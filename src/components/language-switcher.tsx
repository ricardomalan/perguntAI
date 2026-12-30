"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

export function LanguageSwitcher() {
  const t = useTranslations("Header");
  const locale = useLocale();
  const pathname = usePathname();

  return (
    <nav aria-label={t("language")} className="flex gap-1 text-sm">
      {routing.locales.map((l) => (
        <Link
          key={l}
          href={pathname}
          locale={l}
          hrefLang={l}
          lang={l}
          aria-current={l === locale ? "true" : undefined}
          title={t(`languageNames.${l}`)}
          className={`rounded-full px-3 py-1 ${
            l === locale
              ? "bg-accent text-accent-foreground"
              : "text-muted hover:bg-surface"
          }`}
        >
          {l}
        </Link>
      ))}
    </nav>
  );
}
