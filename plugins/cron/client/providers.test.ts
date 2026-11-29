import { describe, expect, it } from "vitest";

import { type ProviderCatalog, providerOptions } from "./providers";

function fakePaseo(models: { provider: string; id: string; label: string; isSelectable?: boolean }[]): ProviderCatalog {
  return {
    providers: {
      listAvailable: async () => ({
        providers: [
          { provider: "pi", available: true },
          { provider: "codex", available: false },
        ],
        fetchedAt: "",
        requestId: "",
      }),
      listModels: async () => ({
        provider: "pi",
        models,
        fetchedAt: "",
        requestId: "",
      }),
    },
  } as ProviderCatalog;
}

describe("providerOptions", () => {
  it("offers selectable models from available providers", async () => {
    const paseo = fakePaseo([
      { provider: "pi", id: "flash", label: "Flash" },
      { provider: "pi", id: "hidden", label: "Hidden", isSelectable: false },
    ]);
    expect(await providerOptions(paseo, "")).toEqual([{ label: "Flash", value: "pi/flash" }]);
  });

  it("keeps a custom value that discovery does not offer", async () => {
    const paseo = fakePaseo([]);
    expect(await providerOptions(paseo, "pi/custom")).toEqual([
      { label: "pi/custom", value: "pi/custom" },
      { label: "pi", value: "pi" },
    ]);
  });

  it("falls back to a bare provider when it has no selectable models", async () => {
    const paseo = fakePaseo([{ provider: "pi", id: "hidden", label: "Hidden", isSelectable: false }]);
    expect(await providerOptions(paseo, "")).toEqual([{ label: "pi", value: "pi" }]);
  });
});
