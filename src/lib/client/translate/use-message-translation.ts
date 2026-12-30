"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AskSource } from "@/lib/ask/types";
import { baseLang } from "./errors";
import {
  detectLanguage,
  translateText,
  TranslateError,
  type TranslateEngine,
  type TranslateErrorCode,
} from "./index";

export type TranslatedContent = {
  answer: string | null;
  snippets: string[];
  /** Tradução do texto da IA do navegador (se havia). */
  ai: string | null;
  /** Texto da IA no momento da tradução (se o texto mudar, a tradução não vale mais). */
  aiSource: string | null;
};

type State =
  | { phase: "original" }
  | { phase: "translating"; target: string }
  | { phase: "translated"; target: string; engine: TranslateEngine; content: TranslatedContent }
  | { phase: "error"; target: string; code: TranslateErrorCode };

export type MessageTranslationInput = {
  answer: string | null;
  sources: AskSource[];
  /** Texto da resposta da IA do navegador (idioma da interface), se houver. */
  aiText: string | null;
  /** Locale da interface ("pt-BR" | "en"). */
  uiLocale: string;
};

const LANGS = ["pt", "en"] as const;

/**
 * Tradução sob demanda da visão geral, dos snippets das fontes e da resposta da
 * IA. Destino = o outro idioma da interface, ou o idioma da interface quando o
 * conteúdo detectado está em outro idioma. Veja `translateText`.
 */
export function useMessageTranslation({ answer, sources, aiText, uiLocale }: MessageTranslationInput) {
  const uiLang = baseLang(uiLocale);
  const otherLang = LANGS.find((l) => l !== uiLang) ?? "en";
  const [state, setState] = useState<State>({ phase: "original" });
  const [detected, setDetected] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const sample = useMemo(
    () => [answer ?? "", ...sources.map((s) => s.snippet)].join("\n").trim(),
    [answer, sources],
  );

  useEffect(() => {
    let cancelled = false;
    if (!sample) return;
    void detectLanguage(sample).then((lang) => {
      if (!cancelled) setDetected(lang);
    });
    return () => {
      cancelled = true;
    };
  }, [sample]);

  useEffect(() => () => abort.current?.abort(), []);

  /** O conteúdo está em outro idioma que não o da interface. */
  const foreign = detected !== null && detected !== uiLang;
  /** Destino do botão de tradução: o idioma da interface se o conteúdo é de fora. */
  const target = foreign ? uiLang : otherLang;

  const translate = useCallback(async () => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setState({ phase: "translating", target });
    const sourceLang = detected ?? (target === uiLang ? otherLang : uiLang);
    const run = (text: string, from: string) =>
      translateText(text, { from, to: target, signal: controller.signal });
    try {
      const engines: TranslateEngine[] = [];
      const track = (engine: TranslateEngine) => {
        if (engine !== "none") engines.push(engine);
      };
      let translatedAnswer: string | null = null;
      if (answer) {
        const r = await run(answer, sourceLang);
        track(r.engine);
        translatedAnswer = r.text;
      }
      const snippets: string[] = [];
      for (const source of sources) {
        if (!source.snippet) {
          snippets.push("");
          continue;
        }
        const r = await run(source.snippet, sourceLang);
        track(r.engine);
        snippets.push(r.text);
      }
      let ai: string | null = null;
      if (aiText) {
        // A IA responde no idioma da interface.
        const r = await run(aiText, uiLang);
        track(r.engine);
        ai = r.text;
      }
      const engine: TranslateEngine = engines.includes("mymemory")
        ? "mymemory"
        : engines.length > 0
          ? "chrome"
          : "none";
      setState({
        phase: "translated",
        target,
        engine,
        content: { answer: translatedAnswer, snippets, ai, aiSource: aiText },
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      setState({
        phase: "error",
        target,
        code: error instanceof TranslateError ? error.code : "failed",
      });
    } finally {
      if (abort.current === controller) abort.current = null;
    }
  }, [target, detected, uiLang, otherLang, answer, sources, aiText]);

  const showOriginal = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setState({ phase: "original" });
  }, []);

  return { state, target, foreign, translate, showOriginal };
}
