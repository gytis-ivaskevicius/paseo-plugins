import type { usePaseo } from "@getpaseo/plugin/client";

type Paseo = ReturnType<typeof usePaseo>;

export type ProviderCatalog = {
  providers: Pick<Paseo["providers"], "listAvailable" | "listModels">;
};

export interface ProviderOption {
  label: string;
  value: string;
}

export async function providerOptions(paseo: ProviderCatalog, current: string): Promise<ProviderOption[]> {
  const availability = await paseo.providers.listAvailable();
  if (availability.error) throw new Error(availability.error);

  const names = availability.providers.filter((entry) => entry.available).map((entry) => entry.provider);
  const modelOptions = await Promise.allSettled(
    names.map(async function list(name) {
      const result = await paseo.providers.listModels(name as Parameters<Paseo["providers"]["listModels"]>[0]);
      if (result.error) return [];
      const selectable = (result.models ?? []).filter((model) => model.isSelectable !== false);
      return selectable.length === 0
        ? [{ label: name, value: name }]
        : selectable.map((model) => ({ label: model.label, value: `${name}/${model.id}` }));
    }),
  );
  const options = modelOptions.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  const unique = Array.from(new Map(options.map((option) => [option.value, option])).values()).sort((a, b) =>
    a.label.localeCompare(b.label),
  );
  return current !== "" && !unique.some((option) => option.value === current)
    ? [{ label: current, value: current }, ...unique]
    : unique;
}
