/** Motivos de falha da tradução (ambos os motores falharam, ou o pedido foi cancelado). */
export type TranslateErrorCode = "failed" | "quota" | "network" | "aborted";

export class TranslateError extends Error {
  readonly code: TranslateErrorCode;

  constructor(code: TranslateErrorCode, message?: string) {
    super(message ?? code);
    this.name = "TranslateError";
    this.code = code;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/** Código de idioma base: "pt-BR" -> "pt", "EN" -> "en". */
export function baseLang(code: string): string {
  return code.trim().toLowerCase().split(/[-_]/)[0] ?? "";
}
