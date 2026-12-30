"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { AskLocale } from "@/lib/ask/types";
import { LlmProvider, useLlm } from "@/lib/client/llm/llm-provider";
import { useAsk, type LlmGenerator } from "@/lib/client/use-ask";
import { useChatScroll } from "@/lib/client/use-chat-scroll";
import { Composer, type ComposerMode } from "./composer";
import { EmptyState } from "./empty-state";
import { LimitsBanner } from "./limits-banner";
import { LlmProgress } from "./llm-progress";
import { MessageList } from "./message-list";

/** O `LlmProvider` mantém um único engine de IA no navegador para toda a conversa. */
export function Chat() {
  return (
    <LlmProvider>
      <ChatView />
    </LlmProvider>
  );
}

function ChatView() {
  const t = useTranslations("Chat");
  const footer = useTranslations("Footer");
  const locale = useLocale() as AskLocale;
  const llm = useLlm();
  const generator = useMemo<LlmGenerator>(
    () => ({ ready: llm.status === "ready", busy: llm.busy, generate: llm.generate }),
    [llm.status, llm.busy, llm.generate],
  );
  const chat = useAsk({ locale, llm: generator });
  const [preferredMode, setPreferredMode] = useState<ComposerMode>("web");
  // O modo "IA" só existe com a IA pronta e ao menos uma resposta da web.
  const mode: ComposerMode = chat.llmAvailable ? preferredMode : "web";
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const bannerId = useId();

  // Auto-scroll: início da resposta visível; acompanha a escrita só se estiver perto do fim.
  useChatScroll(scrollRef, contentRef, chat.messages);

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
          <div ref={contentRef} role="log" aria-live="polite" aria-relevant="additions text">
            <MessageList
              messages={chat.messages}
              onRetry={chat.retry}
              onStopLlm={chat.stopLlm}
              onAnimationDone={chat.finishAnimation}
              limits={chat.limits}
            />
          </div>
        </div>
      </main>

      <div className="shrink-0 border-t border-transparent bg-background pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-1 px-4">
          <LlmProgress />
          <Composer
            onSubmit={mode === "llm" ? chat.askLlm : chat.ask}
            canSend={mode === "llm" ? chat.canAskLlm : chat.canAsk}
            exhausted={mode === "web" && chat.exhausted}
            describedBy={bannerId}
            mode={mode}
            onModeChange={setPreferredMode}
            showModeToggle={chat.llmAvailable}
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
