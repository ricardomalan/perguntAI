import {
  LLM_MAX_OUTPUT_TOKENS,
  LLM_TEMPERATURE,
} from "./constants";
import type { LlmChatMessage } from "./prompt";

/**
 * Camada fina sobre o WebLLM. `@mlc-ai/web-llm` só é importado dinamicamente e só
 * no navegador (nunca no SSR/build do servidor); o engine roda num Web Worker.
 */

export type LoadProgress = { progress: number; text: string };

export type GenerateOptions = {
  onToken: (fullText: string) => void;
  signal?: AbortSignal;
  maxTokens?: number;
  temperature?: number;
};

export type LlmEngine = {
  modelId: string;
  /** Gera em streaming; devolve o texto completo (parcial se interrompido). */
  generate(messages: LlmChatMessage[], options: GenerateOptions): Promise<string>;
  /** Libera GPU/memória (termina o worker). */
  dispose(): void;
};

export class LlmLoadAbortedError extends Error {
  constructor() {
    super("LLM load aborted");
    this.name = "AbortError";
  }
}

/** O modelo já está no cache do navegador? (nenhum download é feito) */
export async function isModelCached(modelId: string): Promise<boolean> {
  try {
    const webllm = await import("@mlc-ai/web-llm");
    return await webllm.hasModelInCache(modelId);
  } catch {
    return false;
  }
}

/**
 * Baixa (se preciso) e inicializa o modelo. Cancelar (`signal`) termina o worker;
 * os arquivos já baixados ficam no cache e o download continua de onde parou.
 */
export async function loadLlmEngine(
  modelId: string,
  { onProgress, signal }: { onProgress: (p: LoadProgress) => void; signal?: AbortSignal },
): Promise<LlmEngine> {
  if (signal?.aborted) throw new LlmLoadAbortedError();
  const webllm = await import("@mlc-ai/web-llm");
  if (signal?.aborted) throw new LlmLoadAbortedError();

  const worker = new Worker(new URL("./llm.worker.ts", import.meta.url), {
    type: "module",
  });

  let abortListener: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    abortListener = () => {
      worker.terminate();
      reject(new LlmLoadAbortedError());
    };
    signal?.addEventListener("abort", abortListener, { once: true });
  });
  // Evita "unhandled rejection" se o carregamento terminar antes do cancelamento.
  aborted.catch(() => {});

  try {
    const mlc = await Promise.race([
      webllm.CreateWebWorkerMLCEngine(worker, modelId, {
        initProgressCallback: (report) =>
          onProgress({ progress: report.progress, text: report.text }),
      }),
      aborted,
    ]);

    return {
      modelId,
      async generate(messages, options) {
        const { onToken, signal: genSignal, maxTokens, temperature } = options;
        const onAbort = () => mlc.interruptGenerate();
        genSignal?.addEventListener("abort", onAbort, { once: true });
        let text = "";
        try {
          const stream = await mlc.chat.completions.create({
            messages,
            stream: true,
            temperature: temperature ?? LLM_TEMPERATURE,
            max_tokens: maxTokens ?? LLM_MAX_OUTPUT_TOKENS,
          });
          for await (const chunk of stream) {
            if (genSignal?.aborted) break;
            const delta = chunk.choices[0]?.delta?.content;
            if (delta) {
              text += delta;
              onToken(text);
            }
          }
        } finally {
          genSignal?.removeEventListener("abort", onAbort);
        }
        return text;
      },
      dispose() {
        worker.terminate();
      },
    };
  } catch (error) {
    worker.terminate();
    throw error;
  } finally {
    if (abortListener) signal?.removeEventListener("abort", abortListener);
  }
}
