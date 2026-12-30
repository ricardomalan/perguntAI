import { describe, expect, it } from "vitest";
import { LLM_MODEL_ID, LLM_MODEL_ID_NO_F16, pickModelId } from "./constants";

describe("pickModelId", () => {
  it("f16 -> q4f16_1; sem f16 -> q4f32_1 equivalente", () => {
    expect(pickModelId(true)).toBe(LLM_MODEL_ID);
    expect(pickModelId(false)).toBe(LLM_MODEL_ID_NO_F16);
    expect(LLM_MODEL_ID).toContain("q4f16_1");
    expect(LLM_MODEL_ID_NO_F16).toContain("q4f32_1");
    expect(LLM_MODEL_ID.replace("q4f16_1", "")).toBe(LLM_MODEL_ID_NO_F16.replace("q4f32_1", ""));
  });
});

describe("catálogo do WebLLM", () => {
  it("os dois ids existem em prebuiltAppConfig.model_list", async () => {
    const { prebuiltAppConfig } = await import("@mlc-ai/web-llm");
    const ids = prebuiltAppConfig.model_list.map((m) => m.model_id);
    expect(ids).toContain(LLM_MODEL_ID);
    expect(ids).toContain(LLM_MODEL_ID_NO_F16);
  });
});
