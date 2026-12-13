import type { ProviderInstanceId } from "@t3tools/contracts";
import { mFallback, msg, type M } from "gt-react-native";
import type { SkillCatalogItem, SkillCatalogSummary, SkillOrigin } from "./skillTypes";

export type SkillOriginFilter =
  | "all"
  | "core"
  | "t3-pstack"
  | "openbot"
  | "repo-local"
  | "external";
export type SkillInvokeFilter = "all" | "auto" | "typed";
export type SkillProviderFilter = "all" | ProviderInstanceId;
export interface SkillListFilter {
  readonly query: string;
  readonly origin: SkillOriginFilter;
  readonly invoke: SkillInvokeFilter;
  readonly provider: SkillProviderFilter;
}

export const DEFAULT_SKILL_LIST_FILTER: SkillListFilter = {
  query: "",
  origin: "all",
  invoke: "all",
  provider: "all",
};

export function matchesSkillOriginFilter(origin: SkillOrigin, filter: SkillOriginFilter): boolean {
  return (
    filter === "all" ||
    filter === origin ||
    (filter === "openbot" && (origin === "openbot-managed" || origin === "openbot-local"))
  );
}

export function filterSkillsCatalog(
  items: readonly SkillCatalogItem[],
  filter: SkillListFilter,
): readonly SkillCatalogItem[] {
  const query = filter.query.trim().toLowerCase();
  return items.filter(
    (item) =>
      matchesSkillOriginFilter(item.origin, filter.origin) &&
      (filter.invoke === "all" || item.invoke === filter.invoke) &&
      (filter.provider === "all" || item.providers.includes(filter.provider)) &&
      (!query ||
        [item.name, item.description, item.rawPath, item.workspace?.relativeDir, item.origin].some(
          (value) => value?.toLowerCase().includes(query),
        )),
  );
}

export function formatSkillBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${Number((bytes / 1024).toFixed(1))} KB`;
}

export function formatSkillByteSummary(
  summary: SkillCatalogSummary,
  providerFilter: SkillProviderFilter,
  resolve: M = mFallback,
): { readonly autoSkillCount: number; readonly autoDescBytes: number; readonly label: string } {
  const entry =
    providerFilter === "all"
      ? {
          autoSkillCount: summary.byOrigin.reduce(
            (total, origin) => total + origin.autoSkillCount,
            0,
          ),
          autoDescBytes: summary.totalAutoDescBytes,
        }
      : summary.byProvider.find((provider) => provider.providerId === providerFilter);
  const autoSkillCount = entry?.autoSkillCount ?? 0;
  const autoDescBytes = entry?.autoDescBytes ?? 0;
  const label = resolve(
    msg`Auto: ${{ count: autoSkillCount }} · Descriptions: ${{ bytes: formatSkillBytes(autoDescBytes) }}`,
  );
  return { autoSkillCount, autoDescBytes, label };
}
