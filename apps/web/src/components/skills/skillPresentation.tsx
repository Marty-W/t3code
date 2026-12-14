import {
  formatSkillBytes,
  type SkillOriginFilter,
} from "@t3tools/client-runtime/skills/list-state";
import type { SkillCatalogItem, SkillOrigin } from "@t3tools/client-runtime/skills/types";
import { msg, useGT, useMessages } from "gt-react";

import { Badge } from "~/components/ui/badge";

export const SKILL_ORIGIN_FILTERS: readonly SkillOriginFilter[] = [
  "all",
  "core",
  "t3-pstack",
  "openbot",
  "repo-local",
  "external",
];

export const SKILL_ORIGIN_LABELS = {
  all: msg({ context: "skill filter" })`All`,
  core: msg({ context: "skill origin" })`Core`,
  "t3-pstack": "t3-pstack",
  openbot: "OpenBot",
  "repo-local": msg("Repo-local"),
  external: msg({ context: "skill origin" })`External`,
} as const;

function skillOriginFilterKey(origin: SkillOrigin): Exclude<SkillOriginFilter, "all"> {
  return origin === "openbot-managed" || origin === "openbot-local" ? "openbot" : origin;
}

export function SkillBadges({
  item,
  showTypedBytes = false,
}: {
  readonly item: SkillCatalogItem;
  readonly showTypedBytes?: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const originKey = skillOriginFilterKey(item.origin);
  const originLabel = SKILL_ORIGIN_LABELS[originKey];
  const originText = typeof originLabel === "string" ? originLabel : messages(originLabel);

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge variant="outline" size="sm">
        {originText}
      </Badge>
      <Badge variant="secondary" size="sm">
        {item.invoke === "auto"
          ? gt`auto · ${{ bytes: formatSkillBytes(item.descBytes) }}`
          : gt({ context: "skill invocation" })`typed`}
      </Badge>
      {showTypedBytes && item.invoke === "typed" ? (
        <Badge variant="outline" size="sm">
          {formatSkillBytes(item.descBytes)}
        </Badge>
      ) : null}
    </span>
  );
}
