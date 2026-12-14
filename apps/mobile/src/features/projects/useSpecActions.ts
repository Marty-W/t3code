import { StackActions, useNavigation } from "@react-navigation/native";
import {
  AuthOrchestrationOperateScope,
  type IssueDetail,
  type IssueSummary,
} from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";

import * as Dialog from "../../components/ui/Dialog";
import { issueEnvironment, refreshIssueLists } from "../../state/issues";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  createNewTaskDraft,
  rememberComposerDraftSelection,
  setComposerDraftText,
} from "../../state/use-composer-drafts";
import { issueTarget, type IssueParams } from "../issues/issueParams";
import { issueCommandError, useIssueAccess } from "../issues/issuePresentation";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { buildSpecResumeDraft } from "./projectBriefingPrompt";
import type { SpecEntry } from "./specCatalogState";
import { specStateTargets } from "./specStateTargets";
import { refreshProjectsIssuesSweep } from "./useProjectsIssuesSweep";

export function useSpecActions(params: IssueParams, detail: IssueDetail | null) {
  const gt = useGT();
  const navigation = useNavigation();
  const selectDetail = useSelectWorkspaceDetail();
  const target = issueTarget(params);
  const access = useIssueAccess(params, detail);
  const canOperate = useEnvironmentScope(target.environmentId, AuthOrchestrationOperateScope);
  const setState = useAtomCommand(issueEnvironment.setState, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const isAllScope = params.scope.toUpperCase() === "ALL" || detail?.scope.toUpperCase() === "ALL";
  const targets =
    detail && access
      ? specStateTargets(isAllScope ? "ALL" : params.scope, detail.state, access.states)
      : null;

  function resumeSpec({
    spec,
    navigationMode,
  }: {
    readonly spec: Pick<SpecEntry, "ownerProject"> & {
      readonly entry: Pick<IssueSummary, "displayKey" | "title">;
    };
    readonly navigationMode: "push" | "select";
  }) {
    const { ownerProject, entry } = spec;
    if (!ownerProject || !canOperate || isAllScope) return;
    const project = { environmentId: ownerProject.environmentId, projectId: ownerProject.id };
    const draftId = createNewTaskDraft(project);
    const text = buildSpecResumeDraft({ key: entry.displayKey, title: entry.title });
    setComposerDraftText(draftId, text);
    rememberComposerDraftSelection(draftId, text, { start: text.length, end: text.length });
    const draft = { draftId, ...project };
    if (navigationMode === "push") navigation.dispatch(StackActions.push("Thread", { draft }));
    else selectDetail({ name: "Thread", params: { draft } });
  }

  async function move(state: string) {
    if (busy) return;
    setBusy(true);
    const result = await setState({ ...target, input: { ...target.input, state } });
    setBusy(false);
    const failure = issueCommandError(result);
    if (failure !== null) {
      Dialog.alert(gt`Could not update spec`, failure);
      return;
    }
    refreshIssueLists(target.environmentId);
    refreshProjectsIssuesSweep();
  }

  function dropSpec() {
    if (!targets?.drop || busy) return;
    const state = targets.drop;
    Dialog.confirm({
      title: gt`Drop spec`,
      message: gt`This sets ${{ key: detail?.displayKey ?? params.issueKey }} to Canceled. You can restore it to Todo at any time.`,
      destructive: true,
      confirmText: gt`Drop spec`,
      onConfirm: () => void move(state),
    });
  }

  const action = (state: string | undefined) => (state ? () => void move(state) : undefined);
  return {
    busy,
    isAllScope,
    blocked: access?.blocked,
    canResume: canOperate && !isAllScope,
    resumeSpec,
    parkSpec: action(targets?.park),
    unparkSpec: action(targets?.unpark),
    restoreSpec: action(targets?.restore),
    dropSpec: targets?.drop ? dropSpec : undefined,
  };
}
