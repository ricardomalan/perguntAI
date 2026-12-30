import { baseLang } from "./errors";

/**
 * Detecção do idioma de origem.
 *
 * 1. `LanguageDetector` do Chrome (no dispositivo), só se o modelo já estiver
 *    disponível (nunca dispara download só para detectar) e com confiança >= 0.6.
 * 2. Heurística simples pt x en por stopwords (abaixo). Devolve `null` quando o
 *    texto é curto demais ou ambíguo; aí o chamador assume o idioma da interface.
 *
 * A heurística só distingue português e inglês, que são os idiomas do app: um
 * texto em outra língua tende a dar `null` (poucas stopwords de qualquer lado).
 */

const PT_STOPWORDS = new Set(
  (
    "o os as um uma uns umas de da das dos em na nas nos para por com sem sobre entre " +
    "que se ao aos mais mas ou como quando onde porque também já foi são está estão ser " +
    "tem têm há não sim muito isso este esta esse essa seu sua seus suas pelo pela " +
    "pelos pelas ele ela eles elas você nós mesmo ainda depois antes pode podem " +
    "qual quais então assim"
  ).split(" "),
);

const EN_STOPWORDS = new Set(
  (
    "the of and to in is are was were be been it that this these those with for on at " +
    "by from as an or not but have has had will would can could should which who what " +
    "when where why how their there they them his her its our your you we he she " +
    "than then also into about more most other some such only over very just"
  ).split(" "),
);

const PT_CHARS = /[ãõçâêôáéíóúà]/giu;

export type DetectedLanguage = "pt" | "en";

/** Heurística síncrona. `null` se não houver evidência suficiente. */
export function detectLanguageHeuristic(text: string): DetectedLanguage | null {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 4) return null;
  let pt = 0;
  let en = 0;
  for (const word of words) {
    if (PT_STOPWORDS.has(word)) pt += 1;
    if (EN_STOPWORDS.has(word)) en += 1;
  }
  // Acentos/cedilha típicos do português reforçam o placar (peso menor).
  pt += (text.match(PT_CHARS)?.length ?? 0) * 0.3;
  const hits = pt + en;
  if (hits < 3) return null;
  if (pt >= en * 1.5) return "pt";
  if (en >= pt * 1.5) return "en";
  return null;
}

type DetectorInstance = {
  detect(text: string): Promise<{ detectedLanguage?: string; confidence?: number }[]>;
};
type DetectorStatic = {
  availability(): Promise<string>;
  create(): Promise<DetectorInstance>;
};

async function detectWithChrome(text: string): Promise<string | null> {
  const api = (globalThis as { LanguageDetector?: DetectorStatic }).LanguageDetector;
  if (!api || typeof api.create !== "function" || typeof api.availability !== "function") {
    return null;
  }
  try {
    if ((await api.availability()) !== "available") return null;
    const detector = await api.create();
    const [best] = await detector.detect(text);
    if (best?.detectedLanguage && (best.confidence ?? 0) >= 0.6) {
      const lang = baseLang(best.detectedLanguage);
      return lang && lang !== "und" ? lang : null;
    }
  } catch {
    // cai para a heurística
  }
  return null;
}

/** Idioma (código base, ex.: "pt") do texto, ou `null` se não foi possível saber. */
export async function detectLanguage(text: string): Promise<string | null> {
  const sample = text.slice(0, 1000);
  return (await detectWithChrome(sample)) ?? detectLanguageHeuristic(sample);
}
