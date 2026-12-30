/**
 * Modelo do WebLLM (ids de `prebuiltAppConfig.model_list` em @mlc-ai/web-llm 0.2.89).
 * Qwen2.5 1.5B Instruct: bom em português e inglês, ~1 GB de download (pesos q4).
 * Contexto de 4096 tokens; VRAM estimada pelo WebLLM: ~1,6 GB (f16) / ~1,9 GB (f32).
 */
export const LLM_MODEL_ID = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";
/** Equivalente para GPUs sem a extensão WebGPU `shader-f16`. */
export const LLM_MODEL_ID_NO_F16 = "Qwen2.5-1.5B-Instruct-q4f32_1-MLC";
export const LLM_DOWNLOAD_SIZE_LABEL = "~1 GB";

export const LLM_MAX_OUTPUT_TOKENS = 512;
export const LLM_TEMPERATURE = 0.3;

/** localStorage: "1" quando o visitante ativou a IA no navegador. */
export const LLM_ENABLED_STORAGE_KEY = "perguntai.llm.enabled";

/** Escolhe o id do modelo conforme o suporte a f16 da GPU. */
export function pickModelId(supportsF16: boolean): string {
  return supportsF16 ? LLM_MODEL_ID : LLM_MODEL_ID_NO_F16;
}
