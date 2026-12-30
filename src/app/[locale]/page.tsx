import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Chat } from "@/components/chat/chat";
import { Header } from "@/components/header";
import { routing } from "@/i18n/routing";

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  // `key={locale}`: trocar de idioma começa uma conversa nova.
  return (
    <div className="flex h-dvh flex-col">
      <Header />
      <Chat key={locale} />
    </div>
  );
}
