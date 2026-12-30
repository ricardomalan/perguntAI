// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LLM_ENABLED_STORAGE_KEY, LLM_MODEL_ID, LLM_MODEL_ID_NO_F16 } from "./constants";

const engineMock = vi.hoisted(() => ({
  isModelCached: vi.fn(async () => false),
  loadLlmEngine: vi.fn(),
}));
const gpuMock = vi.hoisted(() => ({
  detectWebGpu: vi.fn(),
  isSaveDataEnabled: vi.fn(() => false),
}));

vi.mock("./engine", () => engineMock);
vi.mock("./webgpu", () => gpuMock);

import { LlmProvider, useLlm } from "./llm-provider";

const wrapper = ({ children }: { children: ReactNode }) => <LlmProvider>{children}</LlmProvider>;

function fakeEngine() {
  return {
    modelId: "m",
    generate: vi.fn(async () => "texto"),
    dispose: vi.fn(),
  };
}

/** localStorage em memória (o do Node/jsdom varia conforme a versão). */
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

beforeEach(() => {
  Object.defineProperty(window, "localStorage", {
    value: memoryStorage(),
    configurable: true,
  });
  gpuMock.detectWebGpu.mockResolvedValue({ supported: true, f16: true });
  gpuMock.isSaveDataEnabled.mockReturnValue(false);
  engineMock.isModelCached.mockReset();
  engineMock.isModelCached.mockResolvedValue(false);
  engineMock.loadLlmEngine.mockReset();
});
afterEach(cleanup);

describe("LlmProvider", () => {
  it("sem WebGPU: 'unsupported' e nada é carregado", async () => {
    gpuMock.detectWebGpu.mockResolvedValue({ supported: false, f16: false });
    const { result } = renderHook(() => useLlm(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("unsupported"));
    expect(engineMock.loadLlmEngine).not.toHaveBeenCalled();
  });

  it("com WebGPU: fica 'idle' e NÃO baixa nada sem o clique do visitante", async () => {
    const { result } = renderHook(() => useLlm(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("idle"));
    expect(engineMock.loadLlmEngine).not.toHaveBeenCalled();
    expect(engineMock.isModelCached).not.toHaveBeenCalled();
  });

  it("enable() carrega o modelo (q4f16) e lembra a escolha", async () => {
    const engine = fakeEngine();
    engineMock.loadLlmEngine.mockResolvedValue(engine);
    const { result } = renderHook(() => useLlm(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("idle"));

    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.enable();
    });
    expect(outcome).toBe("ready");
    expect(result.current.status).toBe("ready");
    expect(engineMock.loadLlmEngine).toHaveBeenCalledTimes(1);
    expect(engineMock.loadLlmEngine.mock.calls[0]![0]).toBe(LLM_MODEL_ID);
    expect(window.localStorage.getItem(LLM_ENABLED_STORAGE_KEY)).toBe("1");

    await expect(result.current.generate([], { onToken: () => {} })).resolves.toBe("texto");
  });

  it("GPU sem shader-f16 usa a variante q4f32", async () => {
    gpuMock.detectWebGpu.mockResolvedValue({ supported: true, f16: false });
    engineMock.loadLlmEngine.mockResolvedValue(fakeEngine());
    const { result } = renderHook(() => useLlm(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("idle"));
    await act(async () => void (await result.current.enable()));
    expect(engineMock.loadLlmEngine.mock.calls[0]![0]).toBe(LLM_MODEL_ID_NO_F16);
  });

  it("carregamentos simultâneos compartilham um só download", async () => {
    let resolve: (e: ReturnType<typeof fakeEngine>) => void = () => {};
    engineMock.loadLlmEngine.mockImplementation(() => new Promise((r) => (resolve = r)));
    const { result } = renderHook(() => useLlm(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("idle"));
    let a: Promise<string> = Promise.resolve("");
    let b: Promise<string> = Promise.resolve("");
    act(() => {
      a = result.current.enable();
      b = result.current.enable();
    });
    expect(engineMock.loadLlmEngine).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("loading");
    await act(async () => {
      resolve(fakeEngine());
      await Promise.all([a, b]);
    });
    expect(result.current.status).toBe("ready");
  });

  it("cancelar volta a 'idle', esquece a escolha e aborta o carregamento", async () => {
    let signal: AbortSignal | undefined;
    engineMock.loadLlmEngine.mockImplementation(
      (_id: string, opts: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal = opts.signal;
          opts.signal.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const { result } = renderHook(() => useLlm(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("idle"));
    let outcome: Promise<string> = Promise.resolve("");
    act(() => {
      outcome = result.current.enable();
    });
    expect(result.current.status).toBe("loading");
    act(() => result.current.cancel());
    await expect(outcome).resolves.toBe("cancelled");
    expect(signal?.aborted).toBe(true);
    expect(result.current.status).toBe("idle");
    expect(window.localStorage.getItem(LLM_ENABLED_STORAGE_KEY)).toBeNull();
  });

  it("falha ao carregar vira 'error' e permite tentar de novo", async () => {
    engineMock.loadLlmEngine.mockRejectedValueOnce(new Error("OOM"));
    const { result } = renderHook(() => useLlm(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("idle"));
    await act(async () => void (await result.current.enable()));
    expect(result.current.status).toBe("error");
    engineMock.loadLlmEngine.mockResolvedValueOnce(fakeEngine());
    await act(async () => void (await result.current.enable()));
    expect(result.current.status).toBe("ready");
  });

  it("escolha lembrada + modelo em cache: carrega sozinho nas próximas visitas", async () => {
    window.localStorage.setItem(LLM_ENABLED_STORAGE_KEY, "1");
    engineMock.isModelCached.mockResolvedValue(true);
    engineMock.loadLlmEngine.mockResolvedValue(fakeEngine());
    const { result } = renderHook(() => useLlm(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(engineMock.isModelCached).toHaveBeenCalledWith(LLM_MODEL_ID);
  });

  it("escolha lembrada, mas modelo fora do cache: não baixa e pede o consentimento de novo", async () => {
    window.localStorage.setItem(LLM_ENABLED_STORAGE_KEY, "1");
    engineMock.isModelCached.mockResolvedValue(false);
    const { result } = renderHook(() => useLlm(), { wrapper });
    await waitFor(() => expect(engineMock.isModelCached).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current.status).toBe("idle");
    expect(engineMock.loadLlmEngine).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(LLM_ENABLED_STORAGE_KEY)).toBeNull();
  });

  it("expõe o aviso de economia de dados", async () => {
    gpuMock.isSaveDataEnabled.mockReturnValue(true);
    const { result } = renderHook(() => useLlm(), { wrapper });
    await waitFor(() => expect(result.current.saveData).toBe(true));
  });

  it("só uma geração por vez", async () => {
    const engine = fakeEngine();
    let release: (t: string) => void = () => {};
    engine.generate.mockImplementation(() => new Promise<string>((r) => (release = r)));
    engineMock.loadLlmEngine.mockResolvedValue(engine);
    const { result } = renderHook(() => useLlm(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe("idle"));
    await act(async () => void (await result.current.enable()));
    let first: Promise<string> = Promise.resolve("");
    act(() => {
      first = result.current.generate([], { onToken: () => {} });
    });
    await expect(result.current.generate([], { onToken: () => {} })).rejects.toMatchObject({
      name: "LlmNotReadyError",
    });
    await act(async () => {
      release("fim");
      await first;
    });
    expect(result.current.busy).toBe(false);
  });
});
