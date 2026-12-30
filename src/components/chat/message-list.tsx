import { useTranslations } from "next-intl";
import type { ChatMessage } from "@/lib/client/use-ask";
import { AssistantMessage } from "./assistant-message";
import { AssistantEnhancements } from "./enhancements";

type Props = {
  messages: ChatMessage[];
  onRetry: (assistantId: string) => void;
};

export function MessageList({ messages, onRetry }: Props) {
  const t = useTranslations("Chat");
  const lastId = messages.at(-1)?.id;

  return (
    <ol className="flex flex-col gap-6 py-6">
      {messages.map((message) => (
        <li key={message.id}>
          {message.role === "user" ? (
            <div className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-3xl bg-surface px-4 py-2.5">
                <span className="sr-only">{t("you")}: </span>
                {message.content}
              </p>
            </div>
          ) : (
            <AssistantMessage
              message={message}
              onRetry={message.id === lastId ? () => onRetry(message.id) : undefined}
              enhancement={
                message.status === "done" ? (
                  <AssistantEnhancements message={message} />
                ) : undefined
              }
            />
          )}
        </li>
      ))}
    </ol>
  );
}
