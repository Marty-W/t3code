import { StackActions, useNavigation } from "@react-navigation/native";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import type { AppBarAction } from "../../components/ui/AppBar.types";
import * as Dialog from "../../components/ui/Dialog";
import { m } from "../../i18n/messages";
import { useEnvironmentServerConfig } from "../../state/entities";
import { projectEnvironment } from "../../state/projects";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { useWorkspaceEnvironments } from "../../state/workspace";

export function useAddProjectAction() {
  const gt = useGT();
  const navigation = useNavigation();
  const connected = useWorkspaceEnvironments().some((env) => env.connectionState === "connected");
  return {
    icon: "plus",
    accessibilityLabel: gt`Add project`,
    disabled: !connected,
    onPress: () => navigation.dispatch(StackActions.push("AddProject")),
  } satisfies AppBarAction;
}

export function useOrganizeProjects(allMembers: readonly EnvironmentProject[]) {
  const gt = useGT();
  const organizeProject = useAtomCommand(projectEnvironment.update, {
    label: "project update",
    reportFailure: true,
  });
  const [isOrganizing, setIsOrganizing] = useState(false);
  const organize = async (input: { readonly pinned?: boolean; readonly archived?: boolean }) => {
    setIsOrganizing(true);
    for (const member of allMembers) {
      if (!readEnvironmentScope(member.environmentId, AuthOrchestrationOperateScope)) {
        Dialog.alert(gt`Failed to update project`, gt`This connection can no longer change it.`);
        break;
      }
      const result = await organizeProject({
        environmentId: member.environmentId,
        input: { projectId: member.id, ...input },
      });
      if (result._tag === "Failure") {
        if (!isAtomCommandInterrupted(result)) {
          const error = squashAtomCommandFailure(result);
          Dialog.alert(
            gt`Failed to update "${{ project: member.title }}"`,
            error instanceof Error
              ? (errorDisplayMessage(error, m) ?? error.message)
              : gt`An error occurred.`,
          );
        }
        break;
      }
    }
    setIsOrganizing(false);
  };
  return { organize, isOrganizing };
}

export function useProjectOrganization(project: EnvironmentProject) {
  const canOperate = useEnvironmentScope(project.environmentId, AuthOrchestrationOperateScope);
  const serverConfig = useEnvironmentServerConfig(project.environmentId);
  const actions = useOrganizeProjects([project]);
  return canOperate && serverConfig?.environment.capabilities.projectOrganization ? actions : null;
}

export function useProjectActions(project: EnvironmentProject) {
  const gt = useGT();
  const organization = useProjectOrganization(project);
  if (!organization) return [];
  const { organize, isOrganizing } = organization;
  const pinned = project.pinnedAt != null;
  const archived = project.archivedAt != null;
  return [
    {
      icon: pinned ? "pin.slash" : "pin",
      accessibilityLabel: pinned ? gt`Unpin project` : gt`Pin project`,
      selected: pinned,
      disabled: isOrganizing,
      onPress: () => void organize({ pinned: !pinned }),
    },
    {
      icon: archived ? "arrow.uturn.backward" : "archivebox",
      accessibilityLabel: archived ? gt`Unarchive project` : gt`Archive project`,
      disabled: isOrganizing,
      onPress: () => void organize({ archived: !archived }),
    },
  ] satisfies AppBarAction[];
}
