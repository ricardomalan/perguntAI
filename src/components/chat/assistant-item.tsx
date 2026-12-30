"use client";

import { useLocale } from "next-intl";
import { useAiSummary } from "@/lib/client/llm/use-ai-summary";
import { useMessageTranslation } from "@/lib/client/translate/use-message-translation";
import type { AssistantMessage as AssistantMessageState } from "@/lib/client/use-ask";
import { AssistantMessage } from "./assistant-message";
import { AssistantEnhancements } from "./enhancements";

const EMPTY_SOURCES: never[] = [];

/** Uma resposta da web com seus extras: tradução e "Resposta com IA no navegador". */
export function AssistantItem({
  message,
  onRetry,
  onAnimationDone,
}: {
  message: AssistantMessageState;
  onRetry?: () => void;
  onAnimationDone?: () => void;
}) {
  const locale = useLocale();
  const ai = useAiSummary(message);
  const translation = useMessageTranslation({
    answer: message.response?.answer ?? null,
    sources: message.response?.sources ?? EMPTY_SOURCES,
    aiText: ai.phase === "done" ? ai.text : null,
    uiLocale: locale,
  });

  const done = message.status === "done" && message.response;
  const hasContent = !!message.response && (!!message.response.answer || message.response.sources.length > 0);
  const translated =
    translation.state.phase === "translated"
      ? {
          answer: translation.state.content.answer,
          snippets: translation.state.content.snippets,
        }
      : undefined;

  return (
    <AssistantMessage
      message={message}
      onRetry={onRetry}
      onTypingDone={onAnimationDone}
      translated={translated}
      enhancement={
        done && hasContent ? <AssistantEnhancements ai={ai} translation={translation} /> : undefined
      }
    />
  );
}
