import { useTranslations } from "next-intl";
import type { AskLimits } from "@/lib/ask/types";
import type { ChatMessage } from "@/lib/client/use-ask";
import { AssistantItem } from "./assistant-item";
import { CannedMessage } from "./canned-message";
import { LlmMessage } from "./llm-message";

type Props = {
  messages: ChatMessage[];
  onRetry: (assistantId: string) => void;
  onStopLlm: () => void;
  onAnimationDone: (assistantId: string) => void;
  /** Limites atuais (as respostas prontas citam os números da API). */
  limits?: AskLimits | null;
};

export function MessageList({ messages, onRetry, onStopLlm, onAnimationDone, limits = null }: Props) {
  const t = useTranslations("Chat");
  const lastId = messages.at(-1)?.id;

  return (
    <ol className="flex flex-col gap-6 py-6">
      {messages.map((message) => (
        <li key={message.id} data-message-id={message.id}>
          {message.role === "user" ? (
            <div className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-3xl bg-surface px-4 py-2.5">
                <span className="sr-only">{t("you")}: </span>
                {message.content}
              </p>
            </div>
          ) : message.role === "llm" ? (
            <LlmMessage message={message} onStop={onStopLlm} />
          ) : message.role === "canned" ? (
            <CannedMessage
              message={message}
              limits={limits}
              onTypingDone={() => onAnimationDone(message.id)}
            />
          ) : (
            <AssistantItem
              message={message}
              onRetry={message.id === lastId ? () => onRetry(message.id) : undefined}
              onAnimationDone={() => onAnimationDone(message.id)}
            />
          )}
        </li>
      ))}
    </ol>
  );
}
