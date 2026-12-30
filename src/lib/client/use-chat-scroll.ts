"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { isNearBottom, topAlignedScroll } from "./scroll";
import type { ChatMessage } from "./use-ask";

type Snapshot = { length: number; lastId?: string; lastPending: boolean };

const snapshotOf = (messages: ChatMessage[]): Snapshot => {
  const last = messages.at(-1);
  return {
    length: messages.length,
    lastId: last?.id,
    lastPending: !!last && last.role !== "user" && last.status === "pending",
  };
};

/**
 * Auto-scroll da conversa:
 *  - nova pergunta enviada → a pergunta vai para o topo da área visível;
 *  - resposta da web chegou → o INÍCIO da resposta (pergunta perto do topo) fica
 *    visível, em vez de saltar para o fim; só se o usuário não tinha rolado para cima;
 *  - durante a escrita/streaming, o fim é acompanhado apenas se o usuário está
 *    perto do fim (se rolou para cima, a tela não é "puxada").
 * Rolagem sempre instantânea (sem smooth): respeita `prefers-reduced-motion` e não
 * briga com o acompanhamento do texto.
 */
export function useChatScroll(
  scrollRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  messages: ChatMessage[],
) {
  const stick = useRef(true);
  const lastSet = useRef<number | null>(null);
  const previous = useRef<Snapshot>({ length: 0, lastPending: false });

  const setTop = (el: HTMLElement, top: number) => {
    el.scrollTop = top;
    lastSet.current = el.scrollTop;
  };

  // Rolagens do próprio usuário atualizam "perto do fim"; as nossas são ignoradas.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      if (lastSet.current !== null && Math.abs(el.scrollTop - lastSet.current) <= 1) return;
      lastSet.current = null;
      stick.current = isNearBottom(el);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [scrollRef]);

  // Texto crescendo (efeito de escrita, fontes, tradução...): segue o fim se "grudado".
  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (stick.current) setTop(el, el.scrollHeight);
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [scrollRef, contentRef]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    const before = previous.current;
    const now = snapshotOf(messages);
    previous.current = now;
    if (!el) return;

    const last = messages.at(-1);
    const appended = now.length > before.length;
    const arrived =
      !appended &&
      last?.role === "assistant" &&
      last.status === "done" &&
      before.lastId === last.id &&
      before.lastPending;

    if (appended || (arrived && stick.current)) {
      // Pergunta correspondente: a mensagem do usuário logo antes da resposta.
      const question = messages.at(-2);
      const target = question?.role === "user" ? findMessage(el, question.id) : null;
      if (target) {
        setTop(
          el,
          topAlignedScroll({
            containerTop: el.getBoundingClientRect().top,
            elementTop: target.getBoundingClientRect().top,
            scrollTop: el.scrollTop,
          }),
        );
        stick.current = isNearBottom(el);
        return;
      }
    }
    if (stick.current) setTop(el, el.scrollHeight);
  }, [messages, scrollRef]);
}

function findMessage(root: HTMLElement, id: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`);
}
