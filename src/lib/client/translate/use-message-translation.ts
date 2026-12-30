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
  | {
      phase: "translated";
      target: string;
      engine: TranslateEngine;
      content: TranslatedContent;
      /** Veio da tradução automática da visão geral (não de um clique no botão). */
      auto?: boolean;
    }
  | { phase: "error"; target: string; code: TranslateErrorCode };

export type MessageTranslationInput = {
  answer: string | null;
  sources: AskSource[];
  /** Texto da resposta da IA do navegador (idioma da interface), se houver. */
  aiText: string | null;
  /** Locale da interface ("pt-BR" | "en"). */
  uiLocale: string;
  /**
   * Liga a tradução AUTOMÁTICA da visão geral. Passe a resposta (objeto) recém-chegada
   * enquanto ela deve ser tentada (ex.: `message.animate`); `null` desliga. Se o idioma
   * da visão geral for diferente do da interface, traduz só a visão geral (snippets não)
   * ANTES de a UI começar a escrevê-la; enquanto isso `autoHolding` não é `null`.
   * Falha ou estouro do tempo → segue com o original e `autoFailed` fica `true`.
   */
  autoFor?: object | null;
  /** Tempo máximo (ms) da detecção + tradução automática. */
  autoTimeoutMs?: number;
};

export const AUTO_TRANSLATE_TIMEOUT_MS = 8000;

/** Em que ponto está a tradução automática (a UI segura a escrita enquanto não for `null`). */
export type AutoHolding = "checking" | "translating" | null;

type AutoState = { for: object | null; phase: "checking" | "translating" | "settled"; failed: boolean };

function combineEngines(engines: TranslateEngine[]): TranslateEngine {
  return engines.includes("mymemory") ? "mymemory" : engines.length > 0 ? "chrome" : "none";
}

const LANGS = ["pt", "en"] as const;

/**
 * Tradução sob demanda da visão geral, dos snippets das fontes e da resposta da
 * IA. Destino = o outro idioma da interface, ou o idioma da interface quando o
 * conteúdo detectado está em outro idioma. Veja `translateText`.
 */
export function useMessageTranslation({
  answer,
  sources,
  aiText,
  uiLocale,
  autoFor = null,
  autoTimeoutMs = AUTO_TRANSLATE_TIMEOUT_MS,
}: MessageTranslationInput) {
  const uiLang = baseLang(uiLocale);
  const otherLang = LANGS.find((l) => l !== uiLang) ?? "en";
  const [state, setState] = useState<State>({ phase: "original" });
  const [detected, setDetected] = useState<string | null>(null);
  const [auto, setAuto] = useState<AutoState>({ for: null, phase: "checking", failed: false });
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
      setState({
        phase: "translated",
        target,
        engine: combineEngines(engines),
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

  // Tradução automática da visão geral de uma resposta recém-chegada.
  useEffect(() => {
    if (!autoFor || !answer) return;
    const owner = autoFor;
    const controller = new AbortController();
    let finished = false;
    const settle = (failed: boolean, next?: State) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (next) setState(next);
      setAuto({ for: owner, phase: "settled", failed });
    };
    const timer = setTimeout(() => {
      controller.abort();
      settle(true);
    }, autoTimeoutMs);

    void (async () => {
      try {
        const lang = await detectLanguage(answer);
        if (finished) return;
        // Sem certeza do idioma, ou já está no da interface: não mexe.
        if (!lang || lang === uiLang) return settle(false);
        setAuto({ for: owner, phase: "translating", failed: false });
        const result = await translateText(answer, {
          from: lang,
          to: uiLang,
          signal: controller.signal,
        });
        if (result.engine === "none") return settle(false);
        settle(false, {
          phase: "translated",
          target: uiLang,
          engine: result.engine,
          auto: true,
          content: { answer: result.text, snippets: [], ai: null, aiSource: null },
        });
      } catch {
        settle(true);
      }
    })();

    return () => {
      finished = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [autoFor, answer, uiLang, autoTimeoutMs]);

  const autoHolding: AutoHolding =
    autoFor && answer
      ? auto.for !== autoFor
        ? "checking"
        : auto.phase === "settled"
          ? null
          : auto.phase
      : null;
  const autoFailed = auto.failed && state.phase === "original";

  const showOriginal = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setState({ phase: "original" });
  }, []);

  return { state, target, foreign, translate, showOriginal, autoHolding, autoFailed };
}
