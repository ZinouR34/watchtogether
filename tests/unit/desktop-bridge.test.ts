import { describe, expect, it } from "vitest";
import { snapRefreshRate } from "@/lib/desktop/bridge";

describe("snapRefreshRate", () => {
  it("snaps rAF measurements to common display rates", () => {
    expect(snapRefreshRate(59.4)).toBe(60);
    expect(snapRefreshRate(118.7)).toBe(120);
    expect(snapRefreshRate(143.2)).toBe(144);
    expect(snapRefreshRate(239)).toBe(240);
  });

  it("keeps unusual rates as measured", () => {
    expect(snapRefreshRate(50)).toBe(50);
    expect(snapRefreshRate(30.2)).toBe(30);
  });
});
