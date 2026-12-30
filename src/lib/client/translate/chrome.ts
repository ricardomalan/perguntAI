import { baseLang, isAbortError, TranslateError } from "./errors";

/**
 * Tradução no dispositivo com a Translator API do Chrome (Chrome 138+ desktop).
 * Tipos mínimos locais: a API ainda não está nos tipos do TypeScript. Tudo é
 * feature-detectado; qualquer problema devolve `null` e o chamador usa o MyMemory.
 */

type Availability = "unavailable" | "downloadable" | "downloading" | "available";

type ChromeTranslator = {
  translate(text: string, options?: { signal?: AbortSignal }): Promise<string>;
  destroy?: () => void;
};

type ChromeTranslatorStatic = {
  availability(options: {
    sourceLanguage: string;
    targetLanguage: string;
  }): Promise<Availability>;
  create(options: {
    sourceLanguage: string;
    targetLanguage: string;
  }): Promise<ChromeTranslator>;
};

export const CHROME_DOWNLOAD_TIMEOUT_MS = 45_000;

function getTranslatorApi(): ChromeTranslatorStatic | null {
  const api = (globalThis as { Translator?: ChromeTranslatorStatic }).Translator;
  return api && typeof api.create === "function" && typeof api.availability === "function"
    ? api
    : null;
}

/** Instâncias por par de idiomas (criar é caro e pode baixar o pacote de idioma). */
const translators = new Map<string, Promise<ChromeTranslator>>();

/** Só para testes. */
export function resetChromeTranslators(): void {
  translators.clear();
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Traduz com o Chrome. Devolve `null` se a API não existe, o par de idiomas não é
 * suportado, o pacote demorou demais para baixar ou a tradução falhou.
 * Só propaga o cancelamento (`aborted`).
 */
export async function translateWithChrome(
  text: string,
  from: string,
  to: string,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<string | null> {
  const api = getTranslatorApi();
  if (!api) return null;
  const { signal, timeoutMs = CHROME_DOWNLOAD_TIMEOUT_MS } = options;
  const sourceLanguage = baseLang(from);
  const targetLanguage = baseLang(to);

  try {
    const availability = await api.availability({ sourceLanguage, targetLanguage });
    if (availability === "unavailable") return null;

    const key = `${sourceLanguage}|${targetLanguage}`;
    let pending = translators.get(key);
    if (!pending) {
      // Se o pacote precisa ser baixado, o Chrome faz o download dentro de create().
      pending = api.create({ sourceLanguage, targetLanguage });
      translators.set(key, pending);
      pending.catch(() => translators.delete(key));
    }
    const translator = await withTimeout(pending, timeoutMs);
    if (signal?.aborted) throw new TranslateError("aborted");
    const result = await translator.translate(text, { signal });
    return typeof result === "string" && result.trim() ? result : null;
  } catch (error) {
    if (error instanceof TranslateError) throw error;
    if (signal?.aborted || isAbortError(error)) throw new TranslateError("aborted");
    return null;
  }
}
