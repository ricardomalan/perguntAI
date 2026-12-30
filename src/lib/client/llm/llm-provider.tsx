"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { LLM_ENABLED_STORAGE_KEY, pickModelId } from "./constants";
import {
  isModelCached,
  loadLlmEngine,
  type GenerateOptions,
  type LlmEngine,
  type LoadProgress,
} from "./engine";
import type { LlmChatMessage } from "./prompt";
import { detectWebGpu, isSaveDataEnabled } from "./webgpu";

/**
 * Estado compartilhado da IA no navegador: um único engine para todas as mensagens.
 *
 *  checking     detectando WebGPU
 *  unsupported  sem WebGPU: a UI não oferece nada (o modo A segue normal)
 *  idle         suportado, nada baixado/carregado (precisa do consentimento)
 *  loading      baixando/inicializando o modelo
 *  ready        pronto para gerar
 *  error        falha ao carregar (o visitante pode tentar de novo)
 */
export type LlmStatus = "checking" | "unsupported" | "idle" | "loading" | "ready" | "error";

/** Resultado de `enable()`: o modelo ficou pronto, o visitante cancelou ou falhou. */
export type LlmLoadResult = "ready" | "cancelled" | "error";

export type LlmGenerateOptions = Pick<GenerateOptions, "onToken" | "signal" | "maxTokens" | "temperature">;

export type LlmApi = {
  status: LlmStatus;
  progress: LoadProgress | null;
  /** Economia de dados ativada no navegador (mostrar aviso extra no consentimento). */
  saveData: boolean;
  /** Já há uma geração em andamento (o engine atende uma por vez). */
  busy: boolean;
  /**
   * Ação explícita do visitante: baixa (se preciso) e carrega o modelo. Se já está
   * carregando, apenas espera o mesmo carregamento (um só download).
   */
  enable: () => Promise<LlmLoadResult>;
  /** Cancela o download/carregamento em andamento. */
  cancel: () => void;
  generate: (messages: LlmChatMessage[], options: LlmGenerateOptions) => Promise<string>;
};

export class LlmNotReadyError extends Error {
  constructor(reason: "not_ready" | "busy") {
    super(reason);
    this.name = "LlmNotReadyError";
  }
}

const DEFAULT_API: LlmApi = {
  status: "unsupported",
  progress: null,
  saveData: false,
  busy: false,
  enable: () => Promise.resolve("error"),
  cancel: () => {},
  generate: () => Promise.reject(new LlmNotReadyError("not_ready")),
};

const LlmContext = createContext<LlmApi>(DEFAULT_API);

/** Sem provider, o LLM aparece como "unsupported" (nada é oferecido). */
export function useLlm(): LlmApi {
  return useContext(LlmContext);
}

function readEnabledFlag(): boolean {
  try {
    return window.localStorage.getItem(LLM_ENABLED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeEnabledFlag(enabled: boolean) {
  try {
    if (enabled) window.localStorage.setItem(LLM_ENABLED_STORAGE_KEY, "1");
    else window.localStorage.removeItem(LLM_ENABLED_STORAGE_KEY);
  } catch {
    // localStorage indisponível (modo privado etc.): só não lembramos a escolha.
  }
}

export function LlmProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<LlmStatus>("checking");
  const [progress, setProgress] = useState<LoadProgress | null>(null);
  const [saveData, setSaveData] = useState(false);
  const [busy, setBusy] = useState(false);

  const modelId = useRef<string | null>(null);
  const engine = useRef<LlmEngine | null>(null);
  const loader = useRef<AbortController | null>(null);
  const loading = useRef<Promise<LlmLoadResult> | null>(null);
  const busyRef = useRef(false);
  const mounted = useRef(true);

  const load = useCallback((): Promise<LlmLoadResult> => {
    if (engine.current) return Promise.resolve("ready");
    if (loading.current) return loading.current;
    const id = modelId.current;
    if (!id) return Promise.resolve("error");

    const controller = new AbortController();
    loader.current = controller;
    setStatus("loading");
    setProgress({ progress: 0, text: "" });

    const run = async (): Promise<LlmLoadResult> => {
      try {
        const loaded = await loadLlmEngine(id, {
          signal: controller.signal,
          onProgress: (p) => {
            if (mounted.current && loader.current === controller) setProgress(p);
          },
        });
        if (!mounted.current || controller.signal.aborted) {
          loaded.dispose();
          return "cancelled";
        }
        engine.current = loaded;
        setStatus("ready");
        return "ready";
      } catch {
        if (controller.signal.aborted) return "cancelled";
        if (mounted.current) setStatus("error");
        return "error";
      } finally {
        if (loader.current === controller) loader.current = null;
        if (mounted.current) setProgress(null);
      }
    };
    const promise = run().finally(() => {
      if (loading.current === promise) loading.current = null;
    });
    loading.current = promise;
    return promise;
  }, []);

  // Detecta WebGPU e, se o visitante já ativou antes e o modelo ainda está no
  // cache, carrega sozinho. Sem cache, pede o consentimento de novo.
  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    (async () => {
      setSaveData(isSaveDataEnabled());
      const gpu = await detectWebGpu();
      if (cancelled) return;
      if (!gpu.supported) {
        setStatus("unsupported");
        return;
      }
      modelId.current = pickModelId(gpu.f16);
      setStatus("idle");
      if (readEnabledFlag()) {
        if (await isModelCached(modelId.current)) {
          if (!cancelled) void load();
        } else {
          writeEnabledFlag(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      mounted.current = false;
      loader.current?.abort();
      loader.current = null;
      loading.current = null;
      engine.current?.dispose();
      engine.current = null;
    };
  }, [load]);

  const enable = useCallback((): Promise<LlmLoadResult> => {
    if (!modelId.current) return Promise.resolve("error");
    writeEnabledFlag(true);
    return load();
  }, [load]);

  const cancel = useCallback(() => {
    loader.current?.abort();
    loader.current = null;
    writeEnabledFlag(false);
    setProgress(null);
    setStatus((s) => (s === "loading" ? "idle" : s));
  }, []);

  const generate = useCallback<LlmApi["generate"]>(async (messages, options) => {
    const current = engine.current;
    if (!current) throw new LlmNotReadyError("not_ready");
    if (busyRef.current) throw new LlmNotReadyError("busy");
    busyRef.current = true;
    setBusy(true);
    try {
      return await current.generate(messages, options);
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);

  const value = useMemo<LlmApi>(
    () => ({ status, progress, saveData, busy, enable, cancel, generate }),
    [status, progress, saveData, busy, enable, cancel, generate],
  );

  return <LlmContext.Provider value={value}>{children}</LlmContext.Provider>;
}
