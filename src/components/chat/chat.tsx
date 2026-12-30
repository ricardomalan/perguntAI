"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { AskLocale } from "@/lib/ask/types";
import { useAsk } from "@/lib/client/use-ask";
import { Composer } from "./composer";
import { EmptyState } from "./empty-state";
import { LimitsBanner } from "./limits-banner";
import { MessageList } from "./message-list";

export function Chat() {
  const t = useTranslations("Chat");
  const footer = useTranslations("Footer");
  const locale = useLocale() as AskLocale;
  const chat = useAsk({ locale });
  const scrollRef = useRef<HTMLDivElement>(null);
  const bannerId = useId();

  // Auto-scroll para a última mensagem a cada mudança na conversa.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.messages]);

  const empty = chat.messages.length === 0;

  return (
    <>
      <main className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
        <div
          ref={scrollRef}
          // Focável para rolar com o teclado.
          tabIndex={0}
          aria-label={t("conversationLabel")}
          className="flex flex-1 flex-col overflow-y-auto px-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          {empty && (
            <EmptyState
              limits={chat.limits}
              disabled={!chat.canAsk}
              onPick={(q) => chat.ask(q)}
            />
          )}
          <div role="log" aria-live="polite" aria-relevant="additions text">
            <MessageList messages={chat.messages} onRetry={chat.retry} />
          </div>
        </div>
      </main>

      <div className="shrink-0 border-t border-transparent bg-background pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-1 px-4">
          <Composer
            onSubmit={chat.ask}
            canSend={chat.canAsk}
            exhausted={chat.exhausted}
            describedBy={bannerId}
          />
          <div id={bannerId}>
            <LimitsBanner
              limits={chat.limits}
              dailyCapReached={chat.dailyCapReached}
              canReset={!empty}
              onNewConversation={chat.reset}
            />
          </div>
          <footer className="pt-1 text-center text-xs text-muted">{footer("text")}</footer>
        </div>
      </div>
    </>
  );
}
