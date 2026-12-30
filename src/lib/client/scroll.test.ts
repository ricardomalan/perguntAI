import { describe, expect, it } from "vitest";
import { isNearBottom, topAlignedScroll } from "./scroll";

describe("isNearBottom", () => {
  it("perto do fim", () => {
    expect(isNearBottom({ scrollHeight: 1000, scrollTop: 400, clientHeight: 500 })).toBe(false);
    expect(isNearBottom({ scrollHeight: 1000, scrollTop: 450, clientHeight: 500 })).toBe(true);
    expect(isNearBottom({ scrollHeight: 1000, scrollTop: 500, clientHeight: 500 })).toBe(true);
  });
  it("conteúdo menor que a área rolável conta como fim", () => {
    expect(isNearBottom({ scrollHeight: 300, scrollTop: 0, clientHeight: 500 })).toBe(true);
  });
  it("limite configurável", () => {
    expect(isNearBottom({ scrollHeight: 1000, scrollTop: 400, clientHeight: 500 }, 100)).toBe(true);
  });
});

describe("topAlignedScroll", () => {
  it("leva o topo do elemento para perto do topo da área", () => {
    expect(topAlignedScroll({ containerTop: 50, elementTop: 650, scrollTop: 200 })).toBe(788);
  });
  it("nunca é negativo", () => {
    expect(topAlignedScroll({ containerTop: 50, elementTop: 55, scrollTop: 0 })).toBe(0);
  });
});
