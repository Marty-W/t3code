import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { visibleLinkedThreads } from "@t3tools/client-runtime/state/threads";
import { AuthOrchestrationOperateScope, threadIssueKeysEqual } from "@t3tools/contracts";
import type {
  EnvironmentId,
  IssueDetail,
  IssueRef,
  ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import { Link2Icon, Link2OffIcon, MessageSquareIcon } from "lucide-react";
import { msg, T, useGT, plural, part } from "gt-react";
import { useRef, useState } from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { m } from "~/i18n/messages";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  useAnyEnvironmentHiding,
  useEnvironmentThreadRefs,
  useServerConfigs,
  useThreadShell,
} from "~/state/entities";
import { issueEnvironment } from "~/state/issues";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { environmentThreadShells, threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";

import { readableFailure } from "../pullRequest/pullRequestDetail.logic";
import { ThreadLinkPicker } from "../ThreadLinkPicker";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { toastManager } from "../ui/toast";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function useIssueLinkedThreads(
  environmentId: EnvironmentId,
  key: {
    readonly tracker: IssueRef["tracker"];
    readonly host: string | undefined;
    readonly scope: string;
    readonly key: string;
  },
) {
  const listsThreads =
    useServerConfigs().get(environmentId)?.environment.capabilities.issueLinkedThreads === true;
  const hiddenKeys = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom);
  const hidingAnywhere = useAnyEnvironmentHiding();
  const loadedThreadRefs = useEnvironmentThreadRefs(environmentId);
  const queryKey =
    listsThreads && key.host !== undefined
      ? { tracker: key.tracker, host: key.host, scope: key.scope, key: key.key }
      : null;
  const relationsAtom =
    queryKey !== null ? issueEnvironment.linkedThreads({ environmentId, input: queryKey }) : null;
  const relations = useEnvironmentQuery(relationsAtom);
  const cacheKey =
    queryKey === null
      ? null
      : `${environmentId}\u0000${queryKey.tracker}\u0000${queryKey.host}\u0000${queryKey.scope}\u0000${queryKey.key}`;
  const [lastRelations, setLastRelations] = useState<{
    readonly key: string;
    readonly data: typeof relations.data;
  } | null>(null);
  if (
    cacheKey !== null &&
    relations.data !== null &&
    (lastRelations?.key !== cacheKey || lastRelations.data !== relations.data)
  ) {
    setLastRelations({ key: cacheKey, data: relations.data });
  }
  const retainedData = lastRelations?.key === cacheKey ? lastRelations.data : null;
  const effectiveRelations = relations.data ?? retainedData;
  const threads = visibleLinkedThreads(
    effectiveRelations?.threads ?? [],
    environmentId,
    loadedThreadRefs,
    hiddenKeys,
    hidingAnywhere,
  );
  return {
    listsThreads,
    relationsAtom,
    relations,
    relationsKnown: effectiveRelations !== null,
    threads,
  };
}

/**
 * The threads an issue is linked to, and the control that links it to one more: the thread it is
 * shown beside, or one picked from the environment when it is shown on its own.
 */
export function IssueThreadLinks({
  environmentId,
  reference,
  issue,
  threadRef,
}: {
  environmentId: EnvironmentId;
  reference: IssueRef & { readonly host: string };
  issue: Pick<IssueDetail, "url" | "displayKey" | "title">;
  threadRef: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const thread = useThreadShell(threadRef?.environmentId === environmentId ? threadRef : null);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const link = useAtomCommand(threadEnvironment.linkIssue, { reportFailure: false });
  const unlink = useAtomCommand(threadEnvironment.unlinkIssue, { reportFailure: false });
  const key = {
    tracker: reference.tracker,
    host: reference.host,
    scope: reference.scope,
    key: reference.key,
  };
  const {
    listsThreads,
    relationsAtom,
    relations,
    relationsKnown,
    threads: linkedThreads,
  } = useIssueLinkedThreads(environmentId, key);
  const [pending, setPending] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const linkedHere = (thread?.issues ?? []).some((existing) => threadIssueKeysEqual(existing, key));
  const changeLink = async (threadId: ThreadId, remove: boolean) => {
    if (pending) return;
    setPending(true);
    const result = await (remove
      ? unlink({ environmentId, input: { threadId, ...key } })
      : link({
          environmentId,
          input: {
            threadId,
            ...key,
            projectId: reference.projectId,
            url: issue.url,
            displayKey: issue.displayKey,
            title: issue.title,
            source: "manual",
          },
        }));
    setPending(false);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: remove ? m(msg("Could not unlink the issue")) : m(msg("Could not link the issue")),
        description: readableFailure(
          squashAtomCommandFailure(result),
          m(msg("The server refused it.")),
        ),
      });
      return;
    }
    if (listsThreads && relationsAtom !== null) appAtomRegistry.refresh(relationsAtom);
    setPickerOpen(false);
  };

  const linkedThreadsLabel =
    linkedThreads.length > 0
      ? gt`${plural(
          { count: linkedThreads.length },
          {
            one: part`Linked from ${{ count: linkedThreads.length }} thread`,
            other: part`Linked from ${{ count: linkedThreads.length }} threads`,
          },
        )}`
      : gt`Linked threads`;
  return (
    <>
      {linkedThreads.length > 0 || (!relationsKnown && relations.error !== null) ? (
        <SharedTooltipTrigger
          render={
            <Button
              size="xs"
              variant="ghost"
              aria-label={linkedThreadsLabel}
              onClick={() =>
                openCommandPalette({
                  query: issue.url,
                  ...(relationsKnown
                    ? { linkedThreads: { environmentId, threads: linkedThreads } }
                    : {}),
                })
              }
            >
              <MessageSquareIcon aria-hidden className="size-3.5" />
              <span aria-hidden>{linkedThreads.length || "?"}</span>
            </Button>
          }
          label={gt`${{ label: linkedThreadsLabel }}. Search in the command palette.`}
        />
      ) : null}
      {canOperate ? (
        <SharedTooltipTrigger
          render={
            <Button
              ref={triggerRef}
              size="icon-xs"
              variant="ghost"
              aria-label={linkedHere ? gt`Unlink from thread` : gt`Link to thread`}
              aria-pressed={thread === null ? undefined : linkedHere}
              disabled={pending}
              onClick={() => {
                if (thread === null) setPickerOpen(true);
                else void changeLink(thread.id, linkedHere);
              }}
            />
          }
          label={
            linkedHere ? (
              <T>Unlink from this thread</T>
            ) : thread === null ? (
              gt`Link to thread`
            ) : (
              <T>Link to this thread</T>
            )
          }
        >
          {linkedHere ? (
            <Link2OffIcon aria-hidden className="size-3.5" />
          ) : (
            <Link2Icon aria-hidden className="size-3.5" />
          )}
        </SharedTooltipTrigger>
      ) : null}
      {pickerOpen ? (
        <Dialog open onOpenChange={setPickerOpen}>
          <DialogPopup className="max-w-md" finalFocus={triggerRef} showCloseButton={false}>
            <DialogTitle className="sr-only">
              <T>Link issue to a thread</T>
            </DialogTitle>
            <ThreadLinkPicker
              environmentId={environmentId}
              pending={pending}
              isLinked={(candidate) =>
                (candidate.issues ?? []).some((existing) => threadIssueKeysEqual(existing, key))
              }
              onSelect={(threadId) => void changeLink(threadId, false)}
            />
          </DialogPopup>
        </Dialog>
      ) : null}
    </>
  );
}
