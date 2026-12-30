/// <reference lib="webworker" />
import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

/**
 * Web Worker do WebLLM: o engine (download, WebGPU, geração) roda aqui para não
 * travar a interface. Criado por `engine.ts` com
 * `new Worker(new URL("./llm.worker.ts", import.meta.url), { type: "module" })`.
 */
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (event: MessageEvent) => {
  handler.onmessage(event);
};
