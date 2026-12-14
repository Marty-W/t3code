import { RegistryContext } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { buildSkillIterationPrompt } from "@t3tools/client-runtime/skills/tweak";
import {
  clearSkillReviewQueue,
  removeSkillReviewNote,
  setSkillTriggerDraft,
} from "@t3tools/client-runtime/skills/tweak-store";
import type {
  SkillCatalogItem,
  SkillCatalogProject,
  SkillQueuedNote,
} from "@t3tools/client-runtime/skills/types";
import type { EnvironmentId, ScopedProjectRef } from "@t3tools/contracts";
import { fileBasename } from "@t3tools/shared/path";
import { msg, part, plural, useGT } from "gt-react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  MessageSquarePlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useContext, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { toastManager } from "~/components/ui/toast";
import { m } from "~/i18n/messages";

export function SkillReviewQueueFooter({
  environmentId,
  skill,
  queueKey,
  notes,
  editProject,
  loading,
  onOpenNewThread,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly skill: SkillCatalogItem;
  readonly queueKey: string;
  readonly notes: readonly SkillQueuedNote[];
  readonly editProject: SkillCatalogProject | null;
  readonly loading: boolean;
  readonly onOpenNewThread: (
    projectRef: ScopedProjectRef,
    options: { readonly prompt: string },
  ) => Promise<unknown>;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const [expanded, setExpanded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const count = notes.length;
  const workspace = skill.workspace;
  const canIterate =
    !submitting && !loading && environmentId !== null && editProject !== null && workspace !== null;

  const sourceLabel = (source: SkillQueuedNote["source"]) => {
    switch (source) {
      case "trigger-edit":
        return gt`Frontmatter`;
      case "fulltext-edit":
        return gt({ context: "noun, queued file edit" })`Edit`;
      case "section-tweak":
        return gt`Section`;
      case "annotation":
        return gt({ context: "noun, queued passage note" })`Note`;
    }
  };

  const handleIterate = async () => {
    if (!canIterate || !environmentId || !editProject || !workspace) return;
    const prompt = buildSkillIterationPrompt({
      skill,
      skillMdPath: workspace.skillMdPath,
      projectWorkspaceRoot: editProject.workspaceRoot,
      notes,
    });
    setSubmitting(true);
    const outcome = await onOpenNewThread(scopeProjectRef(environmentId, editProject.id), {
      prompt,
    }).then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    setSubmitting(false);
    if (!outcome.ok) {
      toastManager.add({
        type: "error",
        title: m(msg("Could not start iteration thread")),
        description: outcome.error instanceof Error ? outcome.error.message : String(outcome.error),
      });
      return;
    }
    clearSkillReviewQueue(registry, queueKey);
  };

  const iterateButton = (
    <Button
      type="button"
      size="xs"
      variant="default"
      data-skill-iterate-button=""
      disabled={!canIterate}
      onClick={() => void handleIterate()}
    >
      <MessageSquarePlusIcon />
      {submitting ? gt`Opening thread…` : gt`Iterate in T3`}
    </Button>
  );

  return (
    <div
      data-skill-review-queue-footer=""
      className="shrink-0 border-t border-border bg-muted/30 px-5 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          data-skill-queue-toggle=""
          onClick={() => setExpanded((value) => !value)}
          className="flex min-w-0 cursor-pointer items-center gap-1.5 text-xs font-medium text-foreground hover:text-foreground/80"
        >
          {expanded ? (
            <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <Badge variant="info" size="sm">
            {count}
          </Badge>
          <span>
            {gt`${plural({ count }, { one: part`${{ count }} queued change`, other: part`${{ count }} queued changes` })}`}
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            disabled={submitting}
            onClick={() => clearSkillReviewQueue(registry, queueKey)}
          >
            <Trash2Icon />
            {gt`Clear`}
          </Button>

          {!editProject && !loading ? (
            <SharedTooltipTrigger
              render={iterateButton}
              label={gt`Add a project to iterate on this skill.`}
              side="top"
            />
          ) : (
            iterateButton
          )}
        </div>
      </div>

      {expanded ? (
        <ul className="mt-2 flex max-h-48 flex-col gap-1.5 overflow-y-auto">
          {notes.map((item) => {
            const isTrigger = item.source === "trigger-edit";
            const isDiff =
              item.source === "fulltext-edit" ||
              (item.source === "section-tweak" && item.editedText !== undefined);
            return (
              <li
                key={item.id}
                data-skill-queue-item={item.source}
                className="flex items-start justify-between gap-2 rounded-md border border-border bg-background/80 px-2.5 py-1.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" size="sm">
                      {sourceLabel(item.source)}
                    </Badge>
                    <span className="truncate font-mono text-2xs text-muted-foreground">
                      {fileBasename(item.file)}
                    </span>
                  </div>
                  {item.quote ? (
                    <p className="mt-1 line-clamp-1 border-l-2 border-primary/50 pl-2 text-2xs text-muted-foreground">
                      {item.quote}
                    </p>
                  ) : null}
                  {isDiff ? (
                    <pre className="mt-1 line-clamp-4 overflow-hidden font-mono text-2xs leading-4 whitespace-pre-wrap text-muted-foreground">
                      {item.note}
                    </pre>
                  ) : (
                    <p className="mt-1 whitespace-pre-wrap text-foreground">{item.note}</p>
                  )}
                </div>
                <Button
                  type="button"
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={gt`Remove queued item`}
                  disabled={submitting}
                  onClick={() =>
                    isTrigger
                      ? setSkillTriggerDraft(registry, queueKey, null)
                      : removeSkillReviewNote(registry, queueKey, item.id)
                  }
                >
                  <XIcon />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
