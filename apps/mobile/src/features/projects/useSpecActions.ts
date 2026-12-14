import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation } from "@react-navigation/native";
import {
  AuthOrchestrationOperateScope,
  type IssueDetail,
  type IssueSummary,
} from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { use, useState } from "react";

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
import { specParams } from "./specParams";
import { specStateTargets } from "./specStateTargets";
import { refreshProjectsIssuesSweep } from "./useProjectsIssuesSweep";

export function useSpecActions(params: IssueParams, detail: IssueDetail | null) {
  const access = useIssueAccess(params, detail);
  const isAllScope = params.scope.toUpperCase() === "ALL" || detail?.scope.toUpperCase() === "ALL";
  const targets =
    detail && access
      ? specStateTargets(isAllScope ? "ALL" : params.scope, detail.state, access.states)
      : null;
  const commands = useSpecCommands(
    params,
    isAllScope,
    targets,
    detail?.displayKey ?? params.issueKey,
  );
  return { ...commands, blocked: access?.blocked };
}

export function useSortSpecActions(spec: SpecEntry) {
  const { initialSummary: _, ...params } = specParams(spec);
  const canWrite = useAtomValue(issueEnvironment.setState.permissionAtom(spec.entry.environmentId));
  const supportsDirectMove = canWrite && spec.writable && spec.entry.tracker === "linear";
  const commands = useSpecCommands(
    params,
    spec.isAllScope,
    supportsDirectMove ? { park: "Parked", drop: "Canceled" } : null,
    spec.entry.displayKey,
    true,
  );
  return commands.canResume || commands.parkSpec || commands.dropSpec ? commands : null;
}

function useSpecCommands(
  params: IssueParams,
  isAllScope: boolean,
  targets: Partial<ReturnType<typeof specStateTargets>> | null,
  displayKey: string,
  resolveFromDetail = false,
) {
  const gt = useGT();
  const navigation = useNavigation();
  const registry = use(RegistryContext);
  const selectDetail = useSelectWorkspaceDetail();
  const target = issueTarget(params);
  const canOperate = useEnvironmentScope(target.environmentId, AuthOrchestrationOperateScope);
  const setState = useAtomCommand(issueEnvironment.setState, { reportFailure: false });
  const [busy, setBusy] = useState(false);

  async function resolveWorkflowState(action: "park" | "drop", fallback: string) {
    if (!resolveFromDetail) return fallback;
    const detailAtom = issueEnvironment.detail(target);
    const readDetail = () => {
      const current = registry.get(detailAtom);
      return AsyncResult.isSuccess(current) ? current.value : null;
    };
    const detail =
      readDetail() ??
      (await new Promise<IssueDetail | null>((resolve) => {
        let settled = false;
        const finish = (value: IssueDetail | null) => {
          if (settled) return;
          settled = true;
          cancel();
          resolve(value);
        };
        const cancel = registry.subscribe(
          detailAtom,
          (value) => {
            if (AsyncResult.isSuccess(value)) finish(value.value);
            else if (AsyncResult.isFailure(value) || !value.waiting) finish(null);
          },
          { immediate: true },
        );
      }));
    if (!detail) return fallback;
    const resolved = specStateTargets(
      isAllScope ? "ALL" : params.scope,
      detail.state,
      detail.states,
    );
    return resolved[action] ?? fallback;
  }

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

  async function move(state: string, kind?: "park" | "drop") {
    if (busy) return;
    setBusy(true);
    const targetState = kind ? await resolveWorkflowState(kind, state) : state;
    const result = await setState({ ...target, input: { ...target.input, state: targetState } });
    setBusy(false);
    const failure = issueCommandError(result);
    if (failure !== null) {
      Dialog.alert(gt`Could not update spec`, failure);
      return;
    }
    Atom.batch(() => {
      refreshIssueLists(target.environmentId);
      refreshProjectsIssuesSweep();
    });
  }

  function dropSpec() {
    if (!targets?.drop || busy) return;
    const state = targets.drop;
    Dialog.confirm({
      title: gt`Drop spec`,
      message: gt`This sets ${{ key: displayKey }} to Canceled. You can restore it to Todo at any time.`,
      destructive: true,
      confirmText: gt`Drop spec`,
      onConfirm: () => void move(state, "drop"),
    });
  }

  const action = (state: string | undefined, kind?: "park") =>
    state ? () => void move(state, kind) : undefined;
  return {
    busy,
    isAllScope,
    canResume: canOperate && !isAllScope,
    resumeSpec,
    parkSpec: action(targets?.park, "park"),
    unparkSpec: action(targets?.unpark),
    restoreSpec: action(targets?.restore),
    dropSpec: targets?.drop ? dropSpec : undefined,
  };
}
