import { baseLang, isAbortError, TranslateError } from "./errors";

/**
 * MyMemory (https://mymemory.translated.net): API pública, sem chave, chamada
 * direto do navegador. SEM parâmetro de e-mail (o e-mail aumentaria a cota, mas
 * exporia dados pessoais). Limites: ~500 bytes por pedido e cota diária por IP
 * (~5000 caracteres/dia no modo anônimo).
 */

const ENDPOINT = "https://api.mymemory.translated.net/get";
/** Margem sobre os 500 bytes documentados. */
export const MYMEMORY_MAX_BYTES = 480;
export const MYMEMORY_INTERVAL_MS = 150;

const encoder = new TextEncoder();
const byteLength = (s: string): number => encoder.encode(s).length;

export type Piece = {
  /** Trecho a traduzir (sem espaços nas pontas). */
  text: string;
  /** Espaços/quebras de linha que vêm depois do trecho, preservados como estão. */
  sep: string;
};

/** Parte `text` em fragmentos de no máximo `max` bytes, quebrando em palavras. */
function splitWords(text: string, max: number): string[] {
  const out: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    const candidate = current ? `${current} ${word}` : word;
    if (byteLength(candidate) <= max) {
      current = candidate;
      continue;
    }
    if (current) out.push(current);
    if (byteLength(word) <= max) {
      current = word;
      continue;
    }
    // Palavra maior que o limite: corta por caractere (code points).
    current = "";
    for (const char of word) {
      if (byteLength(current + char) > max) {
        out.push(current);
        current = "";
      }
      current += char;
    }
  }
  if (current) out.push(current);
  return out;
}

/** Parte uma linha longa em frases, juntando-as em pedaços de no máximo `max` bytes. */
function splitLine(line: string, max: number): string[] {
  if (byteLength(line) <= max) return [line];
  const sentences = line.split(/(?<=[.!?…。！？])\s+/u);
  const chunks: string[] = [];
  let current = "";
  const flush = () => {
    if (current) chunks.push(current);
    current = "";
  };
  for (const sentence of sentences) {
    if (byteLength(sentence) > max) {
      flush();
      chunks.push(...splitWords(sentence, max));
      continue;
    }
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (byteLength(candidate) <= max) current = candidate;
    else {
      flush();
      current = sentence;
    }
  }
  flush();
  return chunks;
}

/**
 * Divide o texto em pedaços de no máximo `maxBytes` bytes (UTF-8), por linhas e
 * depois por frases/palavras. Quebras de linha e espaços entre os pedaços ficam em
 * `sep`, então `pieces.map(p => p.text + p.sep).join("")` reconstrói o original
 * (com os espaços das pontas movidos para o `sep`).
 */
export function splitForTranslation(text: string, maxBytes = MYMEMORY_MAX_BYTES): Piece[] {
  const pieces: Piece[] = [];
  const addSep = (sep: string) => {
    const last = pieces.at(-1);
    if (last) last.sep += sep;
    else pieces.push({ text: "", sep });
  };

  // Alterna conteúdo e blocos de quebras de linha.
  const parts = text.split(/(\n+)/);
  for (const part of parts) {
    if (part === "") continue;
    if (/^\n+$/.test(part)) {
      addSep(part);
      continue;
    }
    const [, lead = "", body = "", tail = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(part) ?? [];
    if (lead) addSep(lead);
    if (!body) {
      if (tail) addSep(tail);
      continue;
    }
    const chunks = splitLine(body, maxBytes);
    chunks.forEach((chunk, i) => {
      pieces.push({ text: chunk, sep: i < chunks.length - 1 ? " " : tail });
    });
  }
  return pieces;
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
};

/** O MyMemory às vezes devolve entidades HTML; o texto é exibido como texto puro. */
function decodeEntities(text: string): string {
  return text
    .replace(/&(?:amp|lt|gt|quot|apos|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d{1,6});/g, (m, n: string) => {
      const code = Number(n);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function translateChunk(
  chunk: string,
  from: string,
  to: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<string> {
  const url = `${ENDPOINT}?q=${encodeURIComponent(chunk)}&langpair=${encodeURIComponent(
    `${from}|${to}`,
  )}`;
  let response: Response;
  try {
    response = await fetchImpl(url, { signal, cache: "no-store" });
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) throw new TranslateError("aborted");
    throw new TranslateError("network");
  }
  if (response.status === 429) throw new TranslateError("quota");
  if (!response.ok) throw new TranslateError("failed", `http ${response.status}`);

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new TranslateError("failed", "invalid json");
  }
  if (!isRecord(body)) throw new TranslateError("failed", "invalid body");

  const status = Number(body.responseStatus);
  const data = isRecord(body.responseData) ? body.responseData : {};
  const translated = typeof data.translatedText === "string" ? data.translatedText : "";
  if (
    status === 429 ||
    body.quotaFinished === true ||
    /MYMEMORY WARNING/i.test(translated) ||
    /MYMEMORY WARNING/i.test(String(body.responseDetails ?? ""))
  ) {
    throw new TranslateError("quota");
  }
  if (status !== 200 || !translated) throw new TranslateError("failed", `status ${status}`);
  return decodeEntities(translated);
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new TranslateError("aborted"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new TranslateError("aborted"));
      },
      { once: true },
    );
  });

export type MyMemoryOptions = {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Pausa entre pedidos sequenciais (padrão 150 ms). */
  intervalMs?: number;
  maxBytes?: number;
};

/** Traduz com o MyMemory, em pedaços sequenciais. Lança `TranslateError`. */
export async function translateWithMyMemory(
  text: string,
  from: string,
  to: string,
  { signal, fetchImpl = fetch, intervalMs = MYMEMORY_INTERVAL_MS, maxBytes }: MyMemoryOptions = {},
): Promise<string> {
  const source = baseLang(from);
  const target = baseLang(to);
  const pieces = splitForTranslation(text, maxBytes);
  let out = "";
  let requests = 0;
  for (const piece of pieces) {
    let translated = piece.text;
    // Pedaços sem letras (números, "---", "[1]") não precisam de tradução.
    if (/\p{L}/u.test(piece.text)) {
      if (requests > 0 && intervalMs > 0) await sleep(intervalMs, signal);
      requests += 1;
      translated = await translateChunk(piece.text, source, target, fetchImpl, signal);
    }
    out += translated + piece.sep;
  }
  return out;
}
