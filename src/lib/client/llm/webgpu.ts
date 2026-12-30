export type WebGpuSupport =
  | { supported: true; f16: boolean }
  | { supported: false; f16: false };

type GpuAdapterLike = { features?: { has(name: string): boolean } };
type GpuLike = { requestAdapter(): Promise<GpuAdapterLike | null> };

/**
 * Detecta WebGPU: `navigator.gpu` + `requestAdapter()`. Sem WebGPU (ou sem
 * adaptador) o app simplesmente não oferece a IA no navegador.
 * `f16` indica a extensão `shader-f16`, que decide qual variante do modelo usar.
 */
export async function detectWebGpu(): Promise<WebGpuSupport> {
  const none: WebGpuSupport = { supported: false, f16: false };
  if (typeof navigator === "undefined") return none;
  const gpu = (navigator as { gpu?: GpuLike }).gpu;
  if (!gpu || typeof gpu.requestAdapter !== "function") return none;
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return none;
    return { supported: true, f16: adapter.features?.has("shader-f16") ?? false };
  } catch {
    return none;
  }
}

/** `navigator.connection.saveData` (Chrome/Android): o visitante pediu economia de dados. */
export function isSaveDataEnabled(): boolean {
  if (typeof navigator === "undefined") return false;
  return (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
}
