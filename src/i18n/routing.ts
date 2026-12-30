import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["pt-BR", "en"],
  defaultLocale: "pt-BR",
  // Sempre com prefixo (/pt-BR, /en). A detecção por Accept-Language redireciona
  // quem chega em "/" para o idioma preferido.
  localePrefix: "always",
});

export type Locale = (typeof routing.locales)[number];
