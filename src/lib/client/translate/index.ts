import { translateWithChrome } from "./chrome";
import { baseLang, TranslateError } from "./errors";
import { translateWithMyMemory } from "./mymemory";

export { detectLanguage, detectLanguageHeuristic } from "./detect";
export { TranslateError, type TranslateErrorCode } from "./errors";

/** `none`: origem == destino, nada foi traduzido nem chamado. */
export type TranslateEngine = "chrome" | "mymemory" | "none";

export type TranslateOptions = {
  from: string;
  to: string;
  signal?: AbortSignal;
  /** Injetáveis para os testes. */
  fetchImpl?: typeof fetch;
  intervalMs?: number;
  chromeTimeoutMs?: number;
};

export type TranslateResult = { text: string; engine: TranslateEngine };

const CACHE_LIMIT = 200;
const cache = new Map<string, TranslateResult>();

export function clearTranslationCache(): void {
  cache.clear();
}

/**
 * Traduz `text`. Ordem: Chrome Translator (no dispositivo) -> MyMemory (rede).
 * Lança `TranslateError` se ambos falharem (`quota` quando a cota do MyMemory
 * acabou). Resultados ficam em cache na memória por (texto, de, para).
 */
export async function translateText(
  text: string,
  { from, to, signal, fetchImpl, intervalMs, chromeTimeoutMs }: TranslateOptions,
): Promise<TranslateResult> {
  const source = baseLang(from);
  const target = baseLang(to);
  if (!text.trim() || source === target) return { text, engine: "none" };
  if (signal?.aborted) throw new TranslateError("aborted");

  const key = `${source}|${target}|${text}`;
  const hit = cache.get(key);
  if (hit) return hit;

  let result: TranslateResult | null = null;

  const viaChrome = await translateWithChrome(text, source, target, {
    signal,
    timeoutMs: chromeTimeoutMs,
  });
  if (viaChrome !== null) result = { text: viaChrome, engine: "chrome" };

  if (!result) {
    const viaMyMemory = await translateWithMyMemory(text, source, target, {
      signal,
      fetchImpl,
      intervalMs,
    });
    result = { text: viaMyMemory, engine: "mymemory" };
  }

  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, result);
  return result;
}
