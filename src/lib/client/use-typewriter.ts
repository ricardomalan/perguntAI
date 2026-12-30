"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { countWords, revealPrefix, tokenize, TICK_MS, wordsRevealedAt } from "./typewriter";

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export type UseTypewriterOptions = {
  text: string;
  /**
   * Só anima quando `true` (mensagem recém-chegada). Com `false` o texto sai
   * completo na hora: mensagens antigas, re-renders e traduções não reanimam.
   */
  active: boolean;
  /** Chamado uma única vez quando a revelação termina (ou é pulada/instantânea). */
  onDone?: () => void;
};

export type Typewriter = {
  /** Texto (markdown) a exibir agora. */
  visible: string;
  /** Escrevendo neste momento (cursor, "Pular", `aria-busy`). */
  typing: boolean;
  /** Houve animação nesta montagem (usada para o fade-in dos extras). */
  animated: boolean;
  /** Revela tudo imediatamente. */
  skip: () => void;
};

/**
 * Revela `text` por palavras em ~2–4 s, com base no relógio (robusto a abas em
 * segundo plano). `prefers-reduced-motion: reduce` ou `active=false` → tudo de uma vez.
 */
export function useTypewriter({ text, active, onDone }: UseTypewriterOptions): Typewriter {
  const [reduced] = useState(prefersReducedMotion);
  const [words, setWords] = useState(0);
  const [finished, setFinished] = useState(false);
  const [animated, setAnimated] = useState(false);
  const onDoneRef = useRef(onDone);
  const doneCalled = useRef(false);
  useEffect(() => {
    onDoneRef.current = onDone;
  });

  const tokens = useMemo(() => tokenize(text), [text]);
  const total = useMemo(() => countWords(tokens), [tokens]);
  const instant = !active || reduced || total === 0;
  const typing = active && !instant && !finished;

  const notifyDone = useCallback(() => {
    if (!doneCalled.current) {
      doneCalled.current = true;
      onDoneRef.current?.();
    }
  }, []);
  const finish = useCallback(() => {
    setFinished(true);
    notifyDone();
  }, [notifyDone]);

  // Sem animação (reduced-motion, texto vazio): conclui já, para a mensagem sair do estado "nova".
  useEffect(() => {
    if (active && instant) notifyDone();
  }, [active, instant, notifyDone]);

  useEffect(() => {
    if (!typing) return;
    const start = Date.now();
    const timer = setInterval(() => {
      const revealed = wordsRevealedAt(Date.now() - start, total);
      setWords(revealed);
      if (revealed >= total) {
        clearInterval(timer);
        finish();
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [typing, total, finish]);

  // Lembra que houve animação (ajuste de estado durante o render, padrão do React).
  if (typing && !animated) setAnimated(true);

  const visible = typing ? revealPrefix(tokens, words) : text;
  return { visible, typing, animated, skip: finish };
}
