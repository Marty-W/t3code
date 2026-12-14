import { StackActions, useNavigation } from "@react-navigation/native";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { settlePromise, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { useState } from "react";
import * as Dialog from "../../components/ui/Dialog";
import { usePaneRole } from "../../components/ui/Pane";
import { m } from "../../i18n/messages";
import { makeTurnCommandMetadata } from "../../lib/commandMetadata";
import { readEnvironmentScope } from "../../state/session";
import { enqueueThreadOutboxMessage } from "../../state/thread-outbox";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { submittedThreadParams } from "../threads/thread-route-state";
import { useNewTaskProjectDefaults } from "../threads/use-new-task-project-defaults";
import { buildProjectBriefingMessage } from "./projectBriefing";

export function useProjectBriefAndIterate(
  project: EnvironmentProject,
  options?: { readonly navigationMode?: "push" | "select" },
) {
  const gt = useGT();
  const navigation = useNavigation();
  const paneRole = usePaneRole();
  const projectDefaults = useNewTaskProjectDefaults(project);
  const selectDetail = useSelectWorkspaceDetail();
  const [submitting, setSubmitting] = useState(false);

  async function briefAndIterate(overrides?: {
    readonly openSpecCount?: number | null;
    readonly triageCount?: number | null;
  }) {
    if (submitting) return;
    if (!readEnvironmentScope(project.environmentId, AuthOrchestrationOperateScope)) {
      Dialog.alert(
        gt`Cannot start briefing`,
        gt`This connection cannot start threads in this project.`,
      );
      return;
    }
    const message = buildProjectBriefingMessage({
      ...overrides,
      project,
      serverConfig: projectDefaults.serverConfig,
      workspaceMode: projectDefaults.defaultWorkspaceMode,
      startFromOrigin: projectDefaults.projectSettings.settings.newWorktreesStartFromOrigin,
      metadata: makeTurnCommandMetadata(),
    });
    if (!message) {
      Dialog.alert(
        gt`Cannot start briefing`,
        gt`No model is available for this project. Check your provider settings.`,
      );
      return;
    }
    setSubmitting(true);
    const queued = await settlePromise(() => enqueueThreadOutboxMessage(message));
    setSubmitting(false);
    if (AsyncResult.isFailure(queued)) {
      Dialog.alert(
        gt`Could not queue task`,
        errorDisplayMessage(squashAtomCommandFailure(queued), m) ??
          gt`The task could not be saved to the outbox.`,
      );
      return;
    }
    if (navigation.isFocused() || paneRole === "sidebar") {
      const params = submittedThreadParams(String(message.environmentId), String(message.threadId));
      if (options?.navigationMode === "push" && paneRole !== "sidebar") {
        navigation.dispatch(StackActions.push("Thread", params));
      } else {
        selectDetail({ name: "Thread", params });
      }
    }
  }
  return { briefAndIterate, submitting };
}
