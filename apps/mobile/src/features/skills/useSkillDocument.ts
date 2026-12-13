import type { EnvironmentId } from "@t3tools/contracts";
import { useMemo } from "react";
import { useSkillDocumentWithIo } from "./skillDocument";
import type { SkillCatalogItem } from "./skillTypes";
import { createMobileSkillWorkspaceIo } from "./skillWorkspaceIo";

export {
  useSkillDocumentWithIo,
  loadSkillDocument,
  listSkillSupportingFiles,
} from "./skillDocument";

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
