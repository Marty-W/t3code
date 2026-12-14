import type { SkillCatalogItem } from "@t3tools/client-runtime/skills/types";
import type { EnvironmentId } from "@t3tools/contracts";
import { useMemo } from "react";
import { createMobileSkillWorkspaceIo } from "./skillWorkspaceIo";
import { useSkillDocumentWithIo } from "./useSkillDocumentWithIo";

export {
  listSkillSupportingFiles,
  loadSkillDocument,
  useSkillDocumentWithIo,
} from "./useSkillDocumentWithIo";

export function useSkillDocument(input: {
  readonly environmentId: EnvironmentId | null;
  readonly skill: SkillCatalogItem | null;
  readonly initialFilePath?: string | null;
}) {
  const { environmentId } = input;
  const io = useMemo(
    () => (environmentId === null ? null : createMobileSkillWorkspaceIo(environmentId)),
    [environmentId],
  );
  return useSkillDocumentWithIo({ skill: input.skill, initialFilePath: input.initialFilePath, io });
}
