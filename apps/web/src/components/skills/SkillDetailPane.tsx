import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { buildSkillTestDraft, pickSkillEditProject } from "@t3tools/client-runtime/skills/citation";
import {
  resolveSkillLinkTargetPath,
  resolveSkillMarkdownLink,
} from "@t3tools/client-runtime/skills/links";
import {
  collectEffectiveSkillQueue,
  parseSkillMarkdownSections,
  type SkillMarkdownSection,
  type SkillReviewQueueState,
} from "@t3tools/client-runtime/skills/tweak";
import {
  skillReviewQueueAtom,
  upsertSkillReviewNote,
} from "@t3tools/client-runtime/skills/tweak-store";
import type {
  SkillCatalogItem,
  SkillCatalogProject,
  SkillDocumentState,
  SkillQueuedNote,
  SkillWorkspaceIo,
} from "@t3tools/client-runtime/skills/types";
import {
  AuthFilesystemReadScope,
  type EnvironmentId,
  type ProjectId,
  type ScopedProjectRef,
} from "@t3tools/contracts";
import { fileBasename } from "@t3tools/shared/path";
import { msg, T, useGT, Var } from "gt-react";
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  FileDiffIcon,
  ListTreeIcon,
  PlayIcon,
  PlusIcon,
  SquareArrowOutUpRightIcon,
} from "lucide-react";
import {
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { fileMarkdownBaseDir } from "~/components/files/FileMarkdownPreview";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { toastManager } from "~/components/ui/toast";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useScratchProject } from "~/hooks/useScratchProject";
import { m } from "~/i18n/messages";
import { observeResize } from "~/lib/observeResize";
import { cn, randomUUID } from "~/lib/utils";
import { useRemoteOpenState, type RemoteOpenState } from "~/remoteOpen";
import { useEnvironmentScope } from "~/state/session";
import { SkillDiffDialog, type SkillDiffFileContentsLoader } from "./SkillDiffDialog";
import { SkillEditPane } from "./SkillEditPane";
import { resolveSkillQueueKey } from "./skillInspectModalStore";
import {
  buildSkillNvimUrl,
  launchSkillInNvim,
  resolveSkillActiveAbsolutePath,
} from "./skillNvimOpen";
import { SkillBadges } from "./skillPresentation";
import { SkillReviewQueueFooter } from "./SkillReviewQueueFooter";
import { SkillSelectionToolbar } from "./SkillSelectionToolbar";
import { useWebSkillDocument } from "./useWebSkillDocument";

export type SkillDetailMode = "read" | "edit";

export interface SkillEditPaneContext {
  readonly skill: SkillCatalogItem;
  readonly state: Extract<SkillDocumentState, { readonly status: "ready" }>;
  readonly queueKey: string;
  readonly queue: SkillReviewQueueState;
  readonly originalDescription: string;
  readonly originalInvoke: SkillCatalogItem["invoke"];
}

export interface SkillReviewFooterContext {
  readonly skill: SkillCatalogItem;
  readonly queueKey: string;
  readonly queue: SkillReviewQueueState;
  readonly notes: readonly SkillQueuedNote[];
  readonly loading: boolean;
}

function findHeadingElement(
  container: HTMLElement,
  section: SkillMarkdownSection,
  sectionIndex: number,
  sections: readonly SkillMarkdownSection[],
): HTMLElement | null {
  const headings = Array.from(container.querySelectorAll<HTMLElement>("h2")).filter(
    (el) => el.closest("blockquote") === null,
  );
  const targetText = section.heading.trim().toLowerCase();
  let occurrence = 0;
  for (let i = 0; i < sectionIndex; i += 1) {
    if (sections[i]?.heading.trim().toLowerCase() === targetText) occurrence += 1;
  }
  let matched = 0;
  for (const el of headings) {
    if ((el.textContent ?? "").trim().toLowerCase() === targetText) {
      if (matched === occurrence) return el;
      matched += 1;
    }
  }
  return headings[sectionIndex] ?? null;
}

export function SkillDetailPane({
  environmentId,
  skill,
  catalogItems,
  totalAutoDescBytes,
  catalogIsLoading,
  catalogError,
  onRefreshCatalog,
  projects,
  initialFilePath,
  mode = "read",
  onModeChange,
  renderEditPane,
  renderReviewFooter,
  headerActions,
  onSelectSkill,
  onActiveFileChange,
  onNewSkill,
  canCreateSkill = false,
  onBack,
  readScrollRef,
  refreshNonce,
  onPaneActivate,
  hidden = false,
  io,
  canReadFiles: canReadFilesOverride,
  onOpenNewThread,
  onQuoteInThread: onQuoteInThreadOverride,
  onOpenScratchProject,
  onOpenInNvim,
  remoteOpenState: remoteOpenStateOverride,
  loadDiffFileContents,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly skill: SkillCatalogItem | null;
  readonly catalogItems: readonly SkillCatalogItem[];
  readonly totalAutoDescBytes?: number | undefined;
  readonly catalogIsLoading: boolean;
  readonly catalogError: string | null;
  readonly onRefreshCatalog: () => void;
  readonly projects: readonly SkillCatalogProject[];
  readonly initialFilePath?: string | null | undefined;
  readonly mode?: SkillDetailMode;
  readonly onModeChange?: (mode: SkillDetailMode) => void;
  readonly renderEditPane?: (context: SkillEditPaneContext) => ReactNode;
  readonly renderReviewFooter?: (context: SkillReviewFooterContext) => ReactNode;
  readonly headerActions?: ReactNode;
  readonly onSelectSkill: (skill: SkillCatalogItem, initialFile?: string) => void;
  readonly onActiveFileChange?: (filePath: string) => void;
  readonly onNewSkill?: (() => void) | undefined;
  readonly canCreateSkill?: boolean;
  readonly onBack?: (() => void) | undefined;
  readonly readScrollRef?: RefObject<HTMLDivElement | null>;
  readonly refreshNonce?: number | undefined;
  readonly onPaneActivate?: (() => void) | undefined;
  readonly hidden?: boolean;
  readonly io?: SkillWorkspaceIo | null | undefined;
  readonly canReadFiles?: boolean | undefined;
  readonly onOpenNewThread?:
    | ((projectRef: ScopedProjectRef, options: { readonly prompt: string }) => Promise<unknown>)
    | undefined;
  readonly onQuoteInThread?: ((markdown: string) => void) | undefined;
  readonly onOpenScratchProject?:
    | ((
        environmentId: EnvironmentId,
        failureTitle?: string,
      ) => Promise<{ readonly id: ProjectId } | null>)
    | undefined;
  readonly onOpenInNvim?: ((url: string) => Promise<boolean>) | undefined;
  readonly remoteOpenState?: RemoteOpenState | undefined;
  readonly loadDiffFileContents?: SkillDiffFileContentsLoader | undefined;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const scopeCanReadFiles = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const canReadFiles = canReadFilesOverride ?? scopeCanReadFiles;
  const detectedRemoteOpenState = useRemoteOpenState(environmentId);
  const remoteOpenState = remoteOpenStateOverride ?? detectedRemoteOpenState;
  const defaultNewThread = useNewThreadHandler();
  const openNewThread = onOpenNewThread ?? defaultNewThread;
  const { openScratchProject: defaultOpenScratch } = useScratchProject();
  const openScratch = onOpenScratchProject ?? defaultOpenScratch;
  const [testingSkill, setTestingSkill] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [outlineOverride, setOutlineOverride] = useState<boolean | null>(null);
  const [isCompactDetail, setIsCompactDetail] = useState(false);
  const [activeHeading, setActiveHeading] = useState<{
    readonly scope: string;
    readonly id: string;
  } | null>(null);
  const [scrollViewport, setScrollViewport] = useState<HTMLDivElement | null>(null);
  const [detailSection, setDetailSection] = useState<HTMLElement | null>(null);
  const markdownContainerRef = useRef<HTMLDivElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Measures the detail pane width via observeResize to auto-collapse the heading outline on narrow screens.
  useLayoutEffect(() => {
    if (!detailSection) return;
    const measure = () => {
      const width = detailSection.clientWidth;
      if (width > 0) {
        setIsCompactDetail(width < 680);
      }
    };
    measure();
    return observeResize(detailSection, measure);
  }, [detailSection]);

  const outlineOpen = outlineOverride ?? !isCompactDetail;

  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: {
      target: "skill-path",
      unavailableMessage: msg("Clipboard API is unavailable while copying skill path."),
      failureMessage: msg("Failed to copy skill path to the clipboard."),
    },
    onCopy: () => {
      toastManager.add({ type: "success", title: m(msg("Path copied")) });
    },
    onError: (error) => {
      toastManager.add({
        type: "error",
        title: m(msg("Could not copy path")),
        description: error.message,
      });
    },
  });

  const { state, refresh, selectFile } = useWebSkillDocument({
    environmentId,
    skill,
    initialFilePath: initialFilePath ?? null,
    io,
    refreshNonce,
  });

  const queueKey =
    environmentId !== null && skill
      ? resolveSkillQueueKey(environmentId, skill, projects)
      : "__none__";
  const queue = useAtomValue(skillReviewQueueAtom(queueKey));

  const workspace = skill?.workspace ?? null;
  const owningProject = workspace
    ? (projects.find((project) => project.id === workspace.projectId) ?? null)
    : null;
  const editProject = skill ? pickSkillEditProject(skill, projects) : null;

  const loadedSkillFrontmatter =
    state.status === "ready" || state.status === "loading" || state.status === "error"
      ? state.skillFrontmatter
      : undefined;
  const original = loadedSkillFrontmatter ?? skill;
  const originalDescription = original?.description ?? "";
  const originalInvoke = original?.invoke ?? "auto";

  const effectiveQueue =
    workspace && skill
      ? collectEffectiveSkillQueue({
          queue,
          skillMdPath: workspace.skillMdPath,
          originalDescription,
          originalInvoke,
        })
      : [];

  const supportingFiles =
    state.status === "ready" || state.status === "error"
      ? state.supportingFiles
      : state.status === "loading"
        ? (state.supportingFiles ?? [])
        : [];
  const activeFile =
    state.status === "ready" || state.status === "error" || state.status === "loading"
      ? state.activeFilePath
      : null;
  const activeHeadingScope = `${skill?.id ?? ""}:${activeFile ?? ""}`;
  const activeHeadingId = activeHeading?.scope === activeHeadingScope ? activeHeading.id : null;

  const sections =
    state.status === "ready"
      ? parseSkillMarkdownSections(state.body).filter((section) => section.id !== "overview")
      : [];

  const handleSelectFile = (relativePath: string) => {
    selectFile(relativePath);
    onActiveFileChange?.(relativePath);
    setActiveHeading(null);
    onPaneActivate?.();
    readScrollRef?.current?.focus({ preventScroll: true });
  };

  const handleModeSelection = (nextMode: SkillDetailMode) => {
    onModeChange?.(nextMode);
  };

  const handleTestSkill = async () => {
    if (!environmentId || !skill || testingSkill) return;
    setTestingSkill(true);
    const scratch = await openScratch(environmentId, m(msg("Could not start test thread")));
    setTestingSkill(false);
    const draft = buildSkillTestDraft(skill, scratch?.id ?? null, projects);
    if (!draft) {
      toastManager.add({
        type: "error",
        title: m(msg("No projects available")),
        description: m(msg("Add a project to test this skill.")),
      });
      return;
    }
    await openNewThread(scopeProjectRef(environmentId, draft.projectId), {
      prompt: draft.text,
    });
  };

  const resolveSkillLink = (href: string): (() => void) | null => {
    if (state.status !== "ready") return null;
    const resolved = resolveSkillMarkdownLink({
      href,
      skill: state.skill,
      activeFilePath: state.activeFilePath,
      supportingFiles: state.supportingFiles,
      catalogItems,
    });
    if (resolved.kind === "supporting-file") {
      return () => handleSelectFile(resolved.relativePath);
    }
    if (resolved.kind === "skill") {
      return () => {
        onPaneActivate?.();
        onSelectSkill(resolved.skill, resolved.initialFile);
        readScrollRef?.current?.focus({ preventScroll: true });
      };
    }
    if (catalogIsLoading) {
      const targetPath = resolveSkillLinkTargetPath({
        href,
        skill: state.skill,
        activeFilePath: state.activeFilePath,
      });
      if (targetPath && /(?:^|\/)skill\.md$/i.test(targetPath)) {
        const siblingName = fileBasename(targetPath.replace(/\/skill\.md$/i, ""));
        const match = catalogItems.find(
          (item) => item.name.toLowerCase() === siblingName.toLowerCase(),
        );
        if (match) return () => onSelectSkill(match);
      }
    }
    return null;
  };

  const scrollToHeading = (section: SkillMarkdownSection, index: number) => {
    setActiveHeading({ scope: activeHeadingScope, id: section.id });
    onPaneActivate?.();
    const container = markdownContainerRef.current;
    if (container) {
      const target = findHeadingElement(container, section, index, sections);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    readScrollRef?.current?.focus({ preventScroll: true });
  };

  const handleQueueAnnotation = (quote: string, note: string) => {
    if (!skill || !environmentId || state.status !== "ready") return;
    upsertSkillReviewNote(registry, queueKey, {
      id: `annotation:${randomUUID()}`,
      source: "annotation",
      file: state.activeFilePath,
      quote,
      note: note.trim() || gt`Review this passage`,
    });
    toastManager.add({ type: "success", title: m(msg("Note queued")) });
  };

  const handleQuoteInThread = (markdown: string) => {
    if (onQuoteInThreadOverride) {
      onQuoteInThreadOverride(markdown);
      return;
    }
    if (!environmentId || !editProject) return;
    void openNewThread(scopeProjectRef(environmentId, editProject.id), {
      prompt: markdown,
    });
  };

  if (!skill) {
    return (
      <section
        ref={setDetailSection}
        aria-label={gt`Skill detail`}
        className={cn(
          "min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-2 p-8 text-center",
          hidden ? "hidden" : "flex",
        )}
      >
        {catalogIsLoading ? (
          <p className="text-sm text-muted-foreground">
            <T>Loading skills…</T>
          </p>
        ) : (
          <>
            <p className="text-sm font-medium text-foreground">
              <T>Select a skill</T>
            </p>
            <p className="max-w-sm text-xs text-muted-foreground">
              <T>Choose a skill from the catalog to read its instructions and supporting files.</T>
            </p>
            {onNewSkill && canCreateSkill ? (
              <Button type="button" size="sm" variant="outline" onClick={onNewSkill}>
                <PlusIcon />
                {gt`New skill`}
              </Button>
            ) : null}
          </>
        )}
      </section>
    );
  }

  const activeFileEntry = activeFile
    ? supportingFiles.find((entry) => entry.relativePath === activeFile)
    : undefined;
  const activeFileLabel = activeFile
    ? (activeFileEntry?.skillRelativePath ?? fileBasename(activeFile))
    : "";
  const effectiveMode: SkillDetailMode = mode === "edit" && workspace ? "edit" : "read";
  const currentTotalAutoBytes =
    totalAutoDescBytes ??
    catalogItems.reduce(
      (sum, item) => sum + (item.enabled && item.invoke === "auto" ? item.descBytes : 0),
      0,
    );
  const activeAbsolutePath = resolveSkillActiveAbsolutePath(
    skill,
    activeFile ?? initialFilePath ?? workspace?.skillMdPath ?? null,
  );
  const nvimUrl =
    environmentId !== null ? buildSkillNvimUrl(remoteOpenState, activeAbsolutePath) : null;
  const handleOpenInNvim = () => {
    void launchSkillInNvim({ url: nvimUrl, openUrl: onOpenInNvim });
  };

  return (
    <section
      ref={setDetailSection}
      aria-label={skill.name}
      data-skill-detail=""
      onPointerDownCapture={onPaneActivate}
      onFocusCapture={onPaneActivate}
      className={cn(
        "h-full min-h-0 min-w-0 flex-1 flex-col bg-background",
        hidden ? "hidden" : "flex",
      )}
    >
      <header className="flex shrink-0 flex-col gap-2 border-b border-border px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {onBack ? (
            <Button type="button" size="xs" variant="ghost" aria-label={gt`Back`} onClick={onBack}>
              <ArrowLeftIcon />
              {gt`Back`}
            </Button>
          ) : null}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <h2 className="truncate text-base font-semibold text-foreground">{skill.name}</h2>
            <SkillBadges item={skill} showTypedBytes />
            {skill.origin === "t3-pstack" ? (
              <Badge variant="warning" size="sm">
                {gt`forks on edit`}
              </Badge>
            ) : null}
            {owningProject ? (
              <Badge variant="outline" size="sm">
                {owningProject.title}
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {workspace ? (
              <ToggleGroup
                variant="segmented"
                aria-label={gt`Skill view mode`}
                value={[effectiveMode]}
                onValueChange={(values) => {
                  const next = values[0];
                  if (next === "read" || next === "edit") handleModeSelection(next);
                }}
              >
                <Toggle value="read" data-skill-mode="read">
                  {gt({ context: "verb, read a skill" })`Read`}
                </Toggle>
                <Toggle value="edit" data-skill-mode="edit">
                  {gt({ context: "verb, edit a skill" })`Edit`}
                </Toggle>
              </ToggleGroup>
            ) : null}

            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!environmentId || testingSkill}
              onClick={() => void handleTestSkill()}
            >
              <PlayIcon />
              {gt({ context: "verb, test a skill in a scratch thread" })`Test`}
            </Button>

            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!workspace || !environmentId || !canReadFiles}
              onClick={() => setDiffOpen(true)}
            >
              <FileDiffIcon />
              {gt`Diff`}
            </Button>

            {onNewSkill ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={!canCreateSkill}
                onClick={onNewSkill}
              >
                <PlusIcon />
                {gt`New skill`}
              </Button>
            ) : null}

            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-skill-open-nvim=""
                  disabled={nvimUrl === null}
                  onClick={handleOpenInNvim}
                >
                  <SquareArrowOutUpRightIcon />
                  {gt`Open in nvim`}
                </Button>
              }
              label={
                nvimUrl !== null
                  ? gt`Open in nvim (o) · ${{ path: activeAbsolutePath }}`
                  : gt`No SSH or remote host is configured for this environment.`
              }
              side="bottom"
            />

            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-label={gt`Copy path`}
                  onClick={() => copyToClipboard(skill.rawPath)}
                >
                  {isCopied ? <CheckIcon /> : <CopyIcon />}
                  {isCopied ? gt`Copied` : gt`Copy path`}
                </Button>
              }
              label={skill.rawPath}
              side="bottom"
            />
            {headerActions}
          </div>
        </div>

        <p className="truncate font-mono text-xs text-muted-foreground">{skill.rawPath}</p>

        {workspace &&
        activeFile &&
        (supportingFiles.length > 0 || activeFile !== workspace.skillMdPath) ? (
          <div
            role="tablist"
            aria-label={gt`Skill files`}
            className="flex flex-nowrap items-center gap-1 overflow-x-auto pt-0.5 pb-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeFile === workspace.skillMdPath}
              data-skill-file-tab={workspace.skillMdPath}
              onClick={() => handleSelectFile(workspace.skillMdPath)}
              className={cn(
                "shrink-0 cursor-pointer whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                activeFile === workspace.skillMdPath
                  ? "border-primary/40 bg-primary/12 font-medium text-foreground"
                  : "border-transparent bg-muted/50 text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {fileBasename(workspace.skillMdPath)}
            </button>
            {supportingFiles.map((file) => {
              const selected = activeFile === file.relativePath;
              return (
                <button
                  key={file.relativePath}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-skill-file-tab={file.relativePath}
                  onClick={() => handleSelectFile(file.relativePath)}
                  className={cn(
                    "shrink-0 cursor-pointer whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    selected
                      ? "border-primary/40 bg-primary/12 font-medium text-foreground"
                      : "border-transparent bg-muted/50 text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {file.skillRelativePath}
                </button>
              );
            })}
          </div>
        ) : null}
      </header>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {effectiveMode === "edit" && state.status === "ready" ? (
          renderEditPane ? (
            renderEditPane({
              skill,
              state,
              queueKey,
              queue,
              originalDescription,
              originalInvoke,
            })
          ) : (
            <SkillEditPane
              skill={skill}
              state={state}
              queueKey={queueKey}
              queue={queue}
              originalDescription={originalDescription}
              originalInvoke={originalInvoke}
              currentTotalAutoBytes={currentTotalAutoBytes}
              onOpenInNvim={handleOpenInNvim}
              canOpenInNvim={nvimUrl !== null}
            />
          )
        ) : (
          <>
            <div
              ref={(node) => {
                setScrollViewport(node);
                if (readScrollRef) readScrollRef.current = node;
              }}
              tabIndex={-1}
              data-skill-read-scroll=""
              className={cn(
                "min-h-0 min-w-0 flex-1 overflow-y-auto outline-none scrollbar-gutter-both",
                isCompactDetail ? "px-4 py-4" : "px-6 py-5",
              )}
            >
              {environmentId === null ? (
                <div className="py-12 text-center">
                  <p className="text-sm font-medium text-foreground">
                    <T>Environment offline</T>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <T>Reconnect to read this skill.</T>
                  </p>
                </div>
              ) : state.status === "loading" ||
                ((state.status === "idle" || state.status === "metadata-only") &&
                  catalogIsLoading) ? (
                <div className="mx-auto flex max-w-3xl flex-col gap-3">
                  <div className="h-6 w-48 animate-pulse rounded bg-muted/50" />
                  <div className="h-4 w-full animate-pulse rounded bg-muted/40" />
                  <div className="h-4 w-5/6 animate-pulse rounded bg-muted/40" />
                  <div className="h-24 w-full animate-pulse rounded bg-muted/30" />
                </div>
              ) : state.status === "metadata-only" ? (
                <div className="mx-auto flex max-w-3xl flex-col gap-3">
                  {skill.description ? (
                    <p className="text-sm leading-relaxed text-foreground">{skill.description}</p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    <T>
                      Only metadata is available. This skill is outside your project workspaces.
                    </T>
                  </p>
                </div>
              ) : state.status === "error" ? (
                <div className="mx-auto flex max-w-md flex-col items-center gap-2 py-12 text-center">
                  <p className="text-sm font-medium text-foreground">
                    <T>Could not load skill</T>
                  </p>
                  <p className="text-xs text-muted-foreground">{state.message}</p>
                  <Button type="button" size="xs" variant="outline" onClick={refresh}>
                    {gt`Retry`}
                  </Button>
                </div>
              ) : state.status === "ready" && workspace ? (
                <div className="mx-auto flex max-w-3xl flex-col gap-3">
                  {state.truncated ? (
                    <p className="rounded-md border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
                      <T>Preview truncated</T>
                    </p>
                  ) : null}
                  {skill.description && state.activeFilePath === workspace.skillMdPath ? (
                    <p className="rounded-lg border border-border/70 bg-muted/30 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                      {skill.description}
                    </p>
                  ) : null}
                  <div ref={markdownContainerRef} data-skill-citation-source="">
                    <ChatMarkdown
                      text={state.body}
                      cwd={workspace.cwd}
                      environmentId={environmentId}
                      imageBaseDir={fileMarkdownBaseDir(workspace.cwd, state.activeFilePath)}
                      resolveCustomLink={resolveSkillLink}
                    />
                  </div>
                </div>
              ) : (
                <div className="mx-auto flex max-w-md flex-col items-center gap-2 py-12 text-center">
                  <p className="text-sm font-medium text-foreground">
                    <T>Could not load skill</T>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {catalogError ?? gt`This skill is not in the catalog.`}
                  </p>
                  <Button type="button" size="xs" variant="outline" onClick={onRefreshCatalog}>
                    {gt`Retry`}
                  </Button>
                </div>
              )}
            </div>

            {state.status === "ready" && sections.length > 0 ? (
              <aside
                aria-label={gt`Heading outline`}
                data-skill-outline=""
                className={cn(
                  "flex shrink-0 flex-col border-l border-border",
                  outlineOpen
                    ? isCompactDetail
                      ? "absolute inset-y-0 right-0 z-20 w-52 bg-background shadow-lg"
                      : "w-52 bg-sidebar/20"
                    : "w-9 items-center bg-sidebar/20",
                )}
              >
                <div className="flex items-center justify-between gap-1 border-b border-border px-2.5 py-2">
                  {outlineOpen ? (
                    <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <ListTreeIcon aria-hidden className="size-3.5" />
                      <T>
                        Outline (<Var>{sections.length}</Var>)
                      </T>
                    </span>
                  ) : null}
                  <SharedTooltipTrigger
                    render={
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost-muted"
                        aria-label={outlineOpen ? gt`Collapse outline` : gt`Expand outline`}
                        aria-expanded={outlineOpen}
                        onClick={() => setOutlineOverride(!outlineOpen)}
                      >
                        {outlineOpen ? <ChevronRightIcon /> : <ListTreeIcon />}
                      </Button>
                    }
                    label={outlineOpen ? gt`Collapse outline` : gt`Expand outline`}
                    side="left"
                  />
                </div>
                {outlineOpen ? (
                  <nav className="min-h-0 flex-1 overflow-y-auto p-2">
                    <ul className="flex flex-col gap-0.5">
                      {sections.map((section, index) => {
                        const active = activeHeadingId === section.id;
                        return (
                          <li key={section.id}>
                            <button
                              type="button"
                              data-skill-outline-item={section.id}
                              onClick={() => scrollToHeading(section, index)}
                              className={cn(
                                "w-full cursor-pointer truncate rounded-md px-2 py-1 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                                active
                                  ? "bg-accent font-medium text-foreground"
                                  : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                              )}
                            >
                              {section.heading}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </nav>
                ) : null}
              </aside>
            ) : null}

            {state.status === "ready" && workspace ? (
              <SkillSelectionToolbar
                viewport={scrollViewport}
                skill={skill}
                filePath={state.activeFilePath}
                fileLabel={activeFileLabel}
                resetKey={`${environmentId}:${skill.id}:${state.activeFilePath}`}
                canQuoteInThread={
                  Boolean(onQuoteInThreadOverride) ||
                  (environmentId !== null && editProject !== null)
                }
                onQueueAnnotation={handleQueueAnnotation}
                onQuoteInThread={handleQuoteInThread}
              />
            ) : null}
          </>
        )}
      </div>

      {effectiveQueue.length > 0 ? (
        renderReviewFooter ? (
          renderReviewFooter({
            skill,
            queueKey,
            queue,
            notes: effectiveQueue,
            loading: state.status === "loading",
          })
        ) : (
          <SkillReviewQueueFooter
            key={queueKey}
            environmentId={environmentId}
            skill={skill}
            queueKey={queueKey}
            notes={effectiveQueue}
            editProject={editProject}
            loading={state.status === "loading"}
            onOpenNewThread={openNewThread}
          />
        )
      ) : null}

      {diffOpen && workspace && environmentId && canReadFiles ? (
        <SkillDiffDialog
          open={diffOpen}
          onOpenChange={setDiffOpen}
          environmentId={environmentId}
          skillName={skill.name}
          workspace={workspace}
          draftNotes={effectiveQueue}
          loadDiffFileContents={loadDiffFileContents}
        />
      ) : null}
    </section>
  );
}
