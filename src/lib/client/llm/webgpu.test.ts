import { afterEach, describe, expect, it, vi } from "vitest";
import { detectWebGpu, isSaveDataEnabled } from "./webgpu";

afterEach(() => vi.unstubAllGlobals());

const stubNavigator = (nav: object) => vi.stubGlobal("navigator", nav);

describe("detectWebGpu", () => {
  it("sem navigator.gpu: não suportado", async () => {
    stubNavigator({});
    expect(await detectWebGpu()).toEqual({ supported: false, f16: false });
  });

  it("requestAdapter devolve null: não suportado", async () => {
    stubNavigator({ gpu: { requestAdapter: async () => null } });
    expect(await detectWebGpu()).toEqual({ supported: false, f16: false });
  });

  it("requestAdapter lança erro: não suportado", async () => {
    stubNavigator({
      gpu: {
        requestAdapter: async () => {
          throw new Error("blocked");
        },
      },
    });
    expect((await detectWebGpu()).supported).toBe(false);
  });

  it("com adaptador e shader-f16: suportado com f16", async () => {
    stubNavigator({
      gpu: { requestAdapter: async () => ({ features: new Set(["shader-f16"]) }) },
    });
    expect(await detectWebGpu()).toEqual({ supported: true, f16: true });
  });

  it("com adaptador sem shader-f16: suportado sem f16 (usa q4f32)", async () => {
    stubNavigator({ gpu: { requestAdapter: async () => ({ features: new Set() }) } });
    expect(await detectWebGpu()).toEqual({ supported: true, f16: false });
  });
});

describe("isSaveDataEnabled", () => {
  it("lê navigator.connection.saveData", () => {
    stubNavigator({ connection: { saveData: true } });
    expect(isSaveDataEnabled()).toBe(true);
    stubNavigator({ connection: { saveData: false } });
    expect(isSaveDataEnabled()).toBe(false);
    stubNavigator({});
    expect(isSaveDataEnabled()).toBe(false);
  });
});
