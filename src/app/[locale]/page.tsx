import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Header } from "@/components/header";
import { routing } from "@/i18n/routing";

// Fase 1: layout estático, sem lógica. A UI real do chat vem na Fase 3.
export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const t = await getTranslations("Home");
  const chat = await getTranslations("Chat");
  const footer = await getTranslations("Footer");

  return (
    <div className="flex min-h-dvh flex-col">
      <Header />

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4">
        <div
          className="flex flex-1 flex-col items-center justify-center gap-2 py-16 text-center"
          aria-live="polite"
        >
          <h1 className="text-4xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="text-muted">{t("subtitle")}</p>
          <p className="mt-6 text-sm text-muted">{t("emptyHint")}</p>
        </div>
      </main>

      <div className="sticky bottom-0 bg-background/90 backdrop-blur">
        <form
          className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pt-3"
          // Estático nesta fase: o envio é ligado na Fase 3.
        >
          <div className="flex items-end gap-2 rounded-3xl border border-border bg-surface px-4 py-2 shadow-sm focus-within:ring-2 focus-within:ring-accent">
            <label htmlFor="question" className="sr-only">
              {chat("inputLabel")}
            </label>
            <textarea
              id="question"
              name="question"
              rows={1}
              maxLength={500}
              placeholder={chat("inputPlaceholder")}
              className="max-h-40 min-h-10 flex-1 resize-none bg-transparent py-2 outline-none placeholder:text-muted"
            />
            <button
              type="submit"
              disabled
              className="mb-1 rounded-full bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {chat("send")}
            </button>
          </div>
          <p className="text-center text-xs text-muted">{chat("limitNotice")}</p>
        </form>
        <footer className="mx-auto w-full max-w-3xl px-4 pb-4 pt-2 text-center text-xs text-muted">
          {footer("text")}
        </footer>
      </div>
    </div>
  );
}
