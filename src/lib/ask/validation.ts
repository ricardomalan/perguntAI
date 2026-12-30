import { z } from "zod";
import {
  ASK_LOCALES,
  QUESTION_MAX_LENGTH,
  QUESTION_MIN_LENGTH,
  type AskRequest,
} from "./types";

export const askRequestSchema = z.object({
  question: z
    .string()
    .trim()
    .min(QUESTION_MIN_LENGTH)
    .max(QUESTION_MAX_LENGTH),
  locale: z.enum(ASK_LOCALES),
});

/** Tamanho máximo do corpo bruto (500 chars em UTF-8 + JSON cabem folgados). */
export const MAX_BODY_BYTES = 8 * 1024;

export type ParseResult =
  | { ok: true; data: AskRequest }
  | { ok: false };

/** Valida um valor já decodificado de JSON. */
export function parseAskRequest(input: unknown): ParseResult {
  const result = askRequestSchema.safeParse(input);
  return result.success ? { ok: true, data: result.data } : { ok: false };
}

/** Lê e valida o corpo de um Request (limite de tamanho, JSON válido, schema). */
export async function readAskRequest(req: Request): Promise<ParseResult> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { ok: false };

  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false };
  }
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return { ok: false };

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false };
  }
  return parseAskRequest(json);
}
